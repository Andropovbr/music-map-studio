import type { Diagnostic } from './diagnostics'
import { scaleDuration, sumExceedsCapacity, type Duration } from './duration'
import type { SongDocument, TimeSignature } from './song'

const timeSignatureDenominators = [1, 2, 4, 8, 16, 32]

function isValidTimeSignatureNumerator(numerator: number): boolean {
  return Number.isSafeInteger(numerator) && numerator > 0
}

export function validateTimeSignature(signature: TimeSignature): readonly Diagnostic[] {
  const issues: Diagnostic[] = []
  if (!isValidTimeSignatureNumerator(signature.numerator)) {
    issues.push({
      code: 'invalid-time-signature-numerator',
      message: 'O numerador da fórmula de compasso deve ser um inteiro positivo na faixa segura.',
      path: 'song.timeSignature.numerator',
    })
  }
  if (!timeSignatureDenominators.includes(signature.denominator)) {
    issues.push({
      code: 'invalid-time-signature-denominator',
      message: 'O denominador da fórmula de compasso deve ser 1, 2, 4, 8, 16 ou 32.',
      path: 'song.timeSignature.denominator',
    })
  }
  return issues
}

export function validateSong(song: SongDocument): readonly Diagnostic[] {
  const issues = [...validateTimeSignature(song.timeSignature)]
  const capacity = song.timeSignature.numerator
  const hasValidCapacity = isValidTimeSignatureNumerator(capacity)
  const sectionIds = new Set<string>()
  const measureIds = new Set<string>()
  const eventIds = { chord: new Set<string>(), repeat: new Set<string>() }
  let hasPredecessor = false

  function checkDuplicateId(id: string, seen: Set<string>, location: Omit<Diagnostic, 'code' | 'message'>) {
    if (seen.has(id)) {
      issues.push({ code: 'duplicate-id', message: `O identificador ${id} está duplicado.`, ...location })
    }
    seen.add(id)
  }

  for (const [sectionIndex, section] of song.sections.entries()) {
    const sectionLocation = {
      sectionId: section.id,
      sectionName: section.name,
      sectionNumber: sectionIndex + 1,
      path: `song.sections[${sectionIndex}]`,
    }
    checkDuplicateId(section.id, sectionIds, { ...sectionLocation, path: `${sectionLocation.path}.id` })
    if (section.measures.length === 0) {
      issues.push({ code: 'empty-section', message: 'Adicione pelo menos um compasso à seção.', ...sectionLocation })
    }

    for (const [measureIndex, measure] of section.measures.entries()) {
      const measureLocation = {
        ...sectionLocation,
        measureId: measure.id,
        measureNumber: measureIndex + 1,
        path: `${sectionLocation.path}.measures[${measureIndex}]`,
      }
      checkDuplicateId(measure.id, measureIds, { ...measureLocation, path: `${measureLocation.path}.id` })
      if (measure.lineBreakBefore !== undefined) {
        if (measure.lineBreakBefore !== true) {
          issues.push({
            code: 'invalid-line-break',
            message: 'A quebra de linha só pode usar o valor true.',
            ...measureLocation,
            path: `${measureLocation.path}.lineBreakBefore`,
          })
        } else if (measureIndex === 0) {
          issues.push({
            code: 'invalid-leading-line-break',
            message: 'O primeiro compasso da seção não pode ter quebra de linha antes dele.',
            ...measureLocation,
            path: `${measureLocation.path}.lineBreakBefore`,
          })
        }
      }
      if (measure.events.length === 0) {
        issues.push({ code: 'empty-measure', message: 'Adicione um acorde ou uma repetição ao compasso.', ...measureLocation })
        hasPredecessor = false
        continue
      }

      const durations: Duration[] = []
      let containsRepeat = false
      for (const [eventIndex, event] of measure.events.entries()) {
        const eventLocation = {
          ...measureLocation,
          eventId: event.id,
          path: `${measureLocation.path}.events[${eventIndex}]`,
        }
        checkDuplicateId(event.id, eventIds[event.kind], { ...eventLocation, path: `${eventLocation.path}.id` })

        if (event.kind === 'repeat') {
          if (measure.events.length !== 1) {
            issues.push({ code: 'mixed-repeat', message: 'O símbolo % deve ocupar o compasso inteiro.', ...eventLocation })
          } else if (!hasPredecessor) {
            issues.push({
              code: 'repeat-without-predecessor',
              message: 'O símbolo % precisa de um compasso anterior com acordes para repetir.',
              ...eventLocation,
            })
          }
          containsRepeat = true
          continue
        }

        const symbol = event.symbol.trim()
        if (symbol === '%') {
          issues.push({
            code: 'reserved-chord-symbol',
            message: 'O símbolo % é reservado à repetição de compasso.',
            ...eventLocation,
            path: `${eventLocation.path}.symbol`,
          })
        } else if (symbol === '') {
          issues.push({
            code: 'empty-chord-symbol', message: 'Informe o símbolo do acorde.',
            ...eventLocation, path: `${eventLocation.path}.symbol`,
          })
        }

        const { duration } = event
        if (duration === undefined) continue
        const reduced = scaleDuration(duration, 1, 1)
        if (reduced?.numerator === duration.numerator && reduced?.denominator === duration.denominator) {
          durations.push(duration)
        } else {
          issues.push({
            code: 'invalid-duration',
            message: 'A duração deve ser uma fração positiva reduzida com componentes na faixa segura.',
            ...eventLocation,
            path: `${eventLocation.path}.duration`,
          })
        }
      }

      if (hasValidCapacity && sumExceedsCapacity(durations, capacity)) {
        issues.push({
          code: 'measure-over-capacity',
          message: 'A soma das durações explícitas excede a capacidade do compasso.',
          ...measureLocation,
        })
      }

      if (!containsRepeat) hasPredecessor = true
      else if (measure.events.length !== 1) hasPredecessor = false
    }
  }

  return issues
}
