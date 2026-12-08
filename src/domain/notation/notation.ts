import type { Result } from '../music/diagnostics'
import { formatDuration, parseDuration } from '../music/duration'
import { measureLines, type ChordEvent, type RepeatMeasureEvent, type Section } from '../music/song'

export type NotationEvent = Omit<ChordEvent, 'id' | 'annotation'> | Omit<RepeatMeasureEvent, 'id'>
export type NotationMeasure = Readonly<{ events: readonly NotationEvent[]; lineBreakBefore?: true }>
export type NotationSection = Readonly<{ name: string; measures: readonly NotationMeasure[] }>

const note = '[A-G][#b♯♭]?'
const modifier = /maj|min|dim|aug|sus|add|omit|alt|no|m|M|Δ|°|ø|[+-]|6\/9|\d|[#b♯♭]\d|\((?:maj|[#b♯♭])?\d+(?:,[#b♯♭]?\d+)*\)/u
const chordSymbol = new RegExp(`^${note}(?:${modifier.source})*(?:/${note})?$`, 'u')
const measureToken = /\||("(?:[^"\\]|\\[\s\S])*")[^\s|]*|[^\s|]+/gu
const controlOrLineSeparator = /[\p{Cc}\p{Zl}\p{Zp}]/gu

function syntaxError(code: string, message: string, line: number, column: number): Result<never> {
  return { ok: false, issues: [{ code, message, line, column }] }
}

function parseQuotedString(text: string): string | undefined {
  try {
    const value: unknown = JSON.parse(text)
    return typeof value === 'string' ? value : undefined
  } catch {
    return undefined
  }
}

function parseEvent(
  token: string,
  quotedPrefix: string | undefined,
  line: number,
  column: number,
): Result<NotationEvent> {
  const suffix = token.indexOf('@', quotedPrefix?.length ?? 0)
  const symbolText = suffix === -1 ? token : token.slice(0, suffix)
  if (symbolText === '%') {
    if (suffix !== -1) {
      return syntaxError('repeat-duration', 'O símbolo % não aceita duração.', line, column + suffix)
    }
    return { ok: true, value: { kind: 'repeat' } }
  }

  let symbol = symbolText
  if (symbolText.startsWith('"')) {
    const decoded = parseQuotedString(symbolText)
    if (decoded === undefined) {
      return syntaxError('invalid-quoted-chord-symbol', 'Escreva a cifra entre aspas duplas com escapes JSON válidos.', line, column)
    }
    const trimmed = decoded.trim()
    if (trimmed === '') {
      return syntaxError('empty-chord-symbol', 'Informe o símbolo do acorde.', line, column)
    }
    if (trimmed === '%') {
      return syntaxError('reserved-chord-symbol', 'O símbolo % é reservado à repetição de compasso.', line, column)
    }
    symbol = decoded
  } else if (!chordSymbol.test(symbol)) {
    return syntaxError('invalid-chord-symbol', `A cifra ${symbol || token} é inválida.`, line, column)
  }
  if (suffix === -1) return { ok: true, value: { kind: 'chord', symbol } }

  const duration = parseDuration(token.slice(suffix + 1))
  if (!duration) {
    return syntaxError('invalid-duration', 'Informe uma duração positiva válida.', line, column + suffix + 1)
  }
  return { ok: true, value: { kind: 'chord', symbol, duration } }
}

export function parseNotation(text: string): Result<readonly NotationSection[]> {
  type DraftSection = { name: string; measures: NotationMeasure[] }
  const sections: DraftSection[] = []
  let section: DraftSection | undefined

  for (const [index, rawLine] of text.split(/\r\n?|\n/u).entries()) {
    const line = index + 1
    const trimmed = rawLine.trim()
    if (!trimmed) continue

    const firstColumn = rawLine.length - rawLine.trimStart().length + 1
    if (trimmed.startsWith('[')) {
      if (!trimmed.endsWith(']')) {
        return syntaxError('invalid-section-header', 'Escreva o nome da seção entre colchetes em uma linha própria.', line, firstColumn)
      }
      const nameText = trimmed.slice(1, -1)
      const name = nameText.startsWith('"') ? parseQuotedString(nameText) : nameText
      if (name === undefined) {
        return syntaxError('invalid-quoted-section-name', 'Escreva o nome entre aspas duplas com escapes JSON válidos.', line, firstColumn + 1)
      }
      section = { name, measures: [] }
      sections.push(section)
      continue
    }
    if (!section) {
      return syntaxError('missing-section-header', 'Abra uma seção com [Nome] antes dos compassos.', line, firstColumn)
    }

    let events: NotationEvent[] = []
    let isNewLine = section.measures.length > 0
    function pushMeasure() {
      section!.measures.push(isNewLine ? { events, lineBreakBefore: true } : { events })
      isNewLine = false
      events = []
    }
    for (const { 0: token, 1: quotedPrefix, index: tokenIndex } of rawLine.matchAll(measureToken)) {
      const column = tokenIndex + 1
      if (token === '|') {
        if (events.length === 0) {
          return syntaxError('empty-measure', 'Adicione um acorde ou uma repetição ao compasso.', line, column)
        }
        pushMeasure()
        continue
      }

      const event = parseEvent(token, quotedPrefix, line, column)
      if (!event.ok) return event
      if (events.length > 0 && (events[0].kind === 'repeat' || event.value.kind === 'repeat')) {
        return syntaxError('mixed-repeat', 'O símbolo % deve ocupar o compasso inteiro.', line, column)
      }
      events.push(event.value)
    }
    if (events.length > 0) pushMeasure()
  }

  return { ok: true, value: sections }
}

function formatQuotedString(value: string): string {
  return JSON.stringify(value).replace(controlOrLineSeparator, character => {
    const hex = character.charCodeAt(0).toString(16).padStart(4, '0')
    return `\\u${hex}`
  })
}

function formatEvent(event: NotationEvent): string {
  if (event.kind === 'repeat') return '%'
  const symbol = chordSymbol.test(event.symbol) ? event.symbol : formatQuotedString(event.symbol)
  if (event.duration === undefined) return symbol
  return `${symbol}@${formatDuration(event.duration)}`
}

export function formatNotation(sections: readonly Section[]): string {
  return sections.map(section => {
    const name = section.name.startsWith('"') || section.name.search(controlOrLineSeparator) !== -1
      ? formatQuotedString(section.name)
      : section.name
    const header = `[${name}]`
    if (section.measures.length === 0) return header
    const lines = measureLines(section.measures).map(line =>
      line.map(measure => `${measure.events.map(formatEvent).join(' ')} |`).join(' '),
    )
    return `${header}\n${lines.join('\n')}`
  }).join('\n\n')
}
