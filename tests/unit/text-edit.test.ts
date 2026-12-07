import { expect, test } from 'vitest'
import { applyPrepared, createSession, redo, undo, type Preparation } from '../../src/application/editor/revisions'
import { prepareTextEdit, sectionToEditText } from '../../src/application/editor/text-edit'
import type { Result } from '../../src/domain/music/diagnostics'
import { resolveRepeats } from '../../src/domain/music/repeats'
import { createAppearanceMap } from '../../src/domain/presentation/presentation'
import { projectWithSong } from '../fixtures/project'
import { makeSong } from '../fixtures/song'

function value<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(JSON.stringify(result.issues))
  return result.value
}

function prepared(result: Preparation) {
  if (result.kind !== 'prepared') throw new Error(JSON.stringify(result))
  return result.change
}

function idGenerator() {
  let count = 0
  return () => `new-${++count}`
}

test('preserva âncoras e propriedades e adota as durações do texto', () => {
  const song = makeSong([[['A'], [
    { symbol: 'D', duration: { numerator: 1, denominator: 3 }, annotation: 'Solo' },
    { symbol: 'F', duration: { numerator: 1, denominator: 2 } },
  ], ['G']], [['C']]])
  const [section, untouchedSection] = song.sections
  const [intro, changed, end] = section.measures
  const [d, f] = changed.events
  const oldStyle = { color: '#4a1865', bold: true }
  const session = createSession({
    ...projectWithSong({ ...song, sections: [{ ...section, annotation: 'Tema' }, untouchedSection] }),
    presentation: {
      chords: createAppearanceMap({ [d.id]: oldStyle }),
      sections: createAppearanceMap({ [section.id]: { bold: true } }),
    },
  })

  const target = { kind: 'section', sectionId: section.id } as const
  const text = value(sectionToEditText(session.current, section.id))
  expect(text).toBe('[Seção 1]\nA | D@1/3 F@1/2 | G |')
  expect(prepareTextEdit(session, target, text, idGenerator())).toEqual({ kind: 'unchanged' })

  const change = prepared(prepareTextEdit(session, target, '[Ponte]\nA | D@3/4 F | G |', idGenerator()))
  const edited = value(applyPrepared(session, change, false))
  expect(edited.current.song.sections).toEqual([{
    id: section.id,
    name: 'Ponte',
    annotation: 'Tema',
    measures: [intro, { id: changed.id, events: [
      { ...d, duration: { numerator: 3, denominator: 4 } },
      { id: f.id, kind: 'chord', symbol: 'F' },
    ] }, end],
  }, untouchedSection])
  expect(edited.current.presentation).toEqual(session.current.presentation)
  expect(edited.undo).toEqual([session.current])
})

test('avisa sobre duplicatas ambíguas e mantém personalizações nos compassos adjacentes', () => {
  const song = makeSong([[[{ symbol: 'C', annotation: 'Antes' }], [
    { symbol: 'F', annotation: 'Primeiro' }, { symbol: 'F', annotation: 'Segundo' },
  ], [{ symbol: 'C', annotation: 'Depois' }]]])
  const [section] = song.sections
  const [left, ambiguous, right] = section.measures
  const [leftChord] = left.events
  const [first, second] = ambiguous.events
  const [rightChord] = right.events
  const leftStyle = { bold: true }
  const rightStyle = { color: '#123456' }
  const session = createSession({
    ...projectWithSong(song),
    presentation: {
      chords: createAppearanceMap({
        [leftChord.id]: leftStyle,
        [first.id]: { underline: true },
        [second.id]: { color: '#ff0000' },
        [rightChord.id]: rightStyle,
      }),
      sections: createAppearanceMap(),
    },
  })

  const change = prepared(prepareTextEdit(session, { kind: 'section', sectionId: section.id }, '[Intro]\nC | F | C |', idGenerator()))
  expect(change.losses).toEqual([first.id, second.id].map(eventId => ({
    sectionId: section.id,
    measureId: ambiguous.id,
    eventId,
    properties: ['annotation', 'appearance'],
  })))
  expect(applyPrepared(session, change, false)).toMatchObject({ ok: false, issues: [{ code: 'confirmation-required' }] })
  expect(session.current.song).toEqual(song)
  expect(session.undo).toHaveLength(0)

  const confirmed = value(applyPrepared(session, change, true))
  expect(confirmed.current.song.sections[0].measures).toEqual([left, {
    id: ambiguous.id, events: [{ id: 'new-1', kind: 'chord', symbol: 'F' }],
  }, right])
  expect(confirmed.current.presentation.chords).toEqual({ [leftChord.id]: leftStyle, [rightChord.id]: rightStyle })
  expect(confirmed.undo).toEqual([session.current])
  expect(undo(confirmed).current).toEqual(session.current)
  expect(redo(undo(confirmed)).current).toEqual(confirmed.current)
})

test('não escolhe um compasso entre dois compassos repetidos sem âncora', () => {
  const song = makeSong([[['A'], [{ symbol: 'F', annotation: 'Dúvida' }], ['F'], ['G']]])
  const [section] = song.sections
  const [left, first, , right] = section.measures
  const session = createSession(projectWithSong(song))
  const change = prepared(prepareTextEdit(session, { kind: 'section', sectionId: section.id }, '[Intro]\nA | F | G |', idGenerator()))

  expect(change.losses).toEqual([{
    sectionId: section.id, measureId: first.id, eventId: first.events[0].id, properties: ['annotation'],
  }])
  const [keptLeft, replacement, keptRight] = change.candidate.song.sections[0].measures
  expect(keptLeft).toEqual(left)
  expect(keptRight).toEqual(right)
  expect(replacement.id).toMatch(/^new-/u)
  expect(replacement.events).toEqual([{ id: expect.stringMatching(/^new-/u), kind: 'chord', symbol: 'F' }])
})

test('preserva sequências repetidas intactas entre âncoras após inserir um compasso', () => {
  const song = makeSong([[['A'], [{ symbol: 'F', annotation: 'Primeiro' }], [{ symbol: 'F', annotation: 'Segundo' }], ['G']]])
  const [section] = song.sections
  const session = createSession(projectWithSong(song))
  const change = prepared(prepareTextEdit(session, { kind: 'section', sectionId: section.id }, '[Seção 1]\nD | A | F | F | G |', idGenerator()))

  expect(change.losses).toEqual([])
  expect(change.candidate.song.sections[0].measures.slice(1)).toEqual(section.measures)
})

test('preserva uma sequência repetida intacta antes de compassos reordenados', () => {
  const song = makeSong([[[{ symbol: 'F', annotation: 'Primeiro' }], [{ symbol: 'F', annotation: 'Segundo' }], ['A'], ['D']]])
  const [section] = song.sections
  const [first, second, a, d] = section.measures
  const session = createSession(projectWithSong(song))
  const change = prepared(prepareTextEdit(session, { kind: 'section', sectionId: section.id }, '[Seção 1]\nF | F | D | A |', idGenerator()))

  expect(change.losses).toEqual([])
  expect(change.candidate.song.sections[0].measures).toEqual([first, second, d, a])
})

test.each([
  { description: 'sem outras mudanças', tail: [], text: 'C | A |' },
  { description: 'com alteração em outro compasso', tail: [['D']], text: 'C | A | D@1 |' },
  { description: 'com duração alterada dentro do bloco', tail: [], text: 'C@1 | A |', duration: { numerator: 1, denominator: 1 } },
])('mantém cada cifra no seu compasso reordenado $description', ({ tail, text, duration }) => {
  const song = makeSong([[
    [{ symbol: 'A', annotation: 'Isolado' }],
    [{ symbol: 'C', annotation: 'Meio' }],
    ['B', { symbol: 'A', annotation: 'Interno' }, 'B'],
    ...tail,
  ]])
  const [section] = song.sections
  const [single, center, phrase] = section.measures
  const session = createSession({
    ...projectWithSong(song),
    presentation: {
      chords: createAppearanceMap({ [single.events[0].id]: { bold: true }, [phrase.events[1].id]: { underline: true } }),
      sections: createAppearanceMap(),
    },
  })
  const change = prepared(prepareTextEdit(session, { kind: 'section', sectionId: section.id }, '[Seção 1]\nB A B | ' + text, idGenerator()))

  const edited = value(applyPrepared(session, change, false)).current
  const changedCenter = duration === undefined ? center : { ...center, events: [{ ...center.events[0], duration }] }
  expect(edited.song.sections[0].measures.slice(0, 3)).toEqual([phrase, changedCenter, single])
  expect(edited.presentation).toEqual(session.current.presentation)
})

test('pede confirmação para duplicatas com durações alteradas dentro de um compasso reordenado', () => {
  const song = makeSong([[
    [{ symbol: 'A', annotation: 'Isolado' }],
    ['C', { symbol: 'F', annotation: 'Primeira' }, { symbol: 'F', annotation: 'Segunda' }],
    ['B', { symbol: 'A', annotation: 'Interno' }, 'B'],
  ]])
  const [section] = song.sections
  const [single, center, phrase] = section.measures
  const [c, ...ambiguous] = center.events
  const session = createSession(projectWithSong(song))
  const change = prepared(prepareTextEdit(session, { kind: 'section', sectionId: section.id }, '[Seção 1]\nB A B | C F@1 F@2 | A |', idGenerator()))

  expect(change.losses).toEqual(ambiguous.map(event => ({
    sectionId: section.id, measureId: center.id, eventId: event.id, properties: ['annotation'],
  })))
  expect(applyPrepared(session, change, false)).toMatchObject({ ok: false, issues: [{ code: 'confirmation-required' }] })
  const edited = value(applyPrepared(session, change, true))
  const [movedPhrase, changedCenter, movedSingle] = edited.current.song.sections[0].measures
  expect([movedPhrase, movedSingle]).toEqual([phrase, single])
  expect(changedCenter.id).toBe(center.id)
  expect(changedCenter.events[0]).toEqual(c)
})

test('usa IDs novos quando compassos trocam cifras sem uma correspondência inequívoca', () => {
  const song = makeSong([[['A', 'B'], ['C', 'D']]])
  const [section] = song.sections
  const [[a, b], [c, d]] = section.measures.map(measure => measure.events)
  const session = createSession(projectWithSong(song))
  const change = prepared(prepareTextEdit(session, { kind: 'section', sectionId: section.id }, '[Seção 1]\nC B | A D |', idGenerator()))

  expect(value(applyPrepared(session, change, false)).current.song.sections[0].measures).toEqual([
    { id: 'new-1', events: [c, b] },
    { id: 'new-2', events: [a, d] },
  ])
})

test('reconhece um compasso reordenado cuja duração mudou', () => {
  const song = makeSong([[['A'], [{ symbol: 'D', annotation: 'Tema' }], ['G']]])
  const [section] = song.sections
  const [a, d, g] = section.measures
  const session = createSession(projectWithSong(song))
  const change = prepared(prepareTextEdit(session, { kind: 'section', sectionId: section.id }, '[Seção 1]\nD@2 | A | C | G |', idGenerator()))

  expect(change.candidate.song.sections[0].measures).toEqual([{
    ...d,
    events: [{ ...d.events[0], duration: { numerator: 2, denominator: 1 } }],
  }, a, { id: 'new-1', events: [{ id: 'new-2', kind: 'chord', symbol: 'C' }] }, g])
})

test('reconhece compassos parcialmente editados pelas cifras únicas que permanecem', () => {
  const song = makeSong([[[{ symbol: 'A', annotation: 'Melodia' }, 'C'], [{ symbol: 'D', annotation: 'Baixo' }, 'E']]])
  const [section] = song.sections
  const [first, second] = section.measures
  const [a] = first.events
  const [d] = second.events
  const session = createSession({
    ...projectWithSong(song),
    presentation: {
      chords: createAppearanceMap({ [a.id]: { bold: true }, [d.id]: { underline: true } }),
      sections: createAppearanceMap(),
    },
  })
  const change = prepared(prepareTextEdit(session, { kind: 'section', sectionId: section.id }, '[Seção 1]\nA G | D B |', idGenerator()))

  const edited = value(applyPrepared(session, change, false)).current
  expect(edited.song.sections[0].measures).toEqual([
    { id: first.id, events: [a, { id: 'new-1', kind: 'chord', symbol: 'G' }] },
    { id: second.id, events: [d, { id: 'new-2', kind: 'chord', symbol: 'B' }] },
  ])
  expect(edited.presentation).toEqual(session.current.presentation)
})

test('avisa quando uma cifra ambígua migra para um compasso já reconhecido', () => {
  const song = makeSong([[[
    { symbol: 'F', annotation: 'Primeiro' }, 'F',
  ], [{ symbol: 'A', annotation: 'Fora do trecho' }], [{ symbol: 'D', annotation: 'Apoio' }]]])
  const [section] = song.sections
  const [ambiguous, untouched, edited] = section.measures
  const [first, second] = ambiguous.events
  const session = createSession({
    ...projectWithSong(song),
    presentation: { chords: createAppearanceMap({ [second.id]: { bold: true } }), sections: createAppearanceMap() },
  })
  const change = prepared(prepareTextEdit(session, { kind: 'section', sectionId: section.id }, '[Seção 1]\nA | F D |', idGenerator()))

  expect(change.losses).toEqual([
    { sectionId: section.id, measureId: ambiguous.id, eventId: first.id, properties: ['annotation'] },
    { sectionId: section.id, measureId: ambiguous.id, eventId: second.id, properties: ['appearance'] },
  ])
  expect(applyPrepared(session, change, false).ok).toBe(false)
  expect(change.candidate.song.sections[0].measures).toEqual([untouched, {
    id: edited.id,
    events: [{ id: 'new-1', kind: 'chord', symbol: 'F' }, ...edited.events],
  }])
})

test('preserva uma cifra única quando a barra de compasso muda', () => {
  const song = makeSong([[['A', { symbol: 'F', annotation: 'Solo' }], ['D']]])
  const [section] = song.sections
  const [left, right] = section.measures
  const [a, f] = left.events
  const [d] = right.events
  const session = createSession(projectWithSong(song))
  const change = prepared(prepareTextEdit(session, { kind: 'section', sectionId: section.id }, '[Seção 1]\nA | F D |', idGenerator()))

  expect(change.losses).toEqual([])
  expect(change.candidate.song.sections[0].measures.flatMap(measure => measure.events)).toEqual([a, f, d])
})

test('prioriza a cifra de mesma duração ao mover uma barra e remover uma duplicata', () => {
  const song = makeSong([[['A', {
    symbol: 'F', duration: { numerator: 1, denominator: 1 }, annotation: 'Principal',
  }], [{ symbol: 'F', duration: { numerator: 2, denominator: 1 }, annotation: 'Cortada' }, 'B']]])
  const [section] = song.sections
  const [left, right] = section.measures
  const [a, kept] = left.events
  const [removed, b] = right.events
  const session = createSession({
    ...projectWithSong(song),
    presentation: {
      chords: createAppearanceMap({ [kept.id]: { underline: true }, [removed.id]: { bold: true } }),
      sections: createAppearanceMap(),
    },
  })
  const change = prepared(prepareTextEdit(session, { kind: 'section', sectionId: section.id }, '[Seção 1]\nA | F@1 B |', idGenerator()))

  const edited = value(applyPrepared(session, change, false)).current
  expect(edited.song.sections[0].measures.map(measure => measure.events)).toEqual([[a], [kept, b]])
  expect(edited.presentation.chords).toEqual({ [kept.id]: { underline: true } })
})

test.each([
  {
    description: 'com durações distintas',
    before: [['A', { symbol: 'F', duration: { numerator: 1, denominator: 1 }, annotation: 'Primeiro' }],
      [{ symbol: 'F', duration: { numerator: 2, denominator: 1 }, annotation: 'Segundo' }, 'B']],
    after: 'A | F@1 F@2 B |',
    splitAt: 1,
  },
  {
    description: 'com duplicatas indistinguíveis',
    before: [['A', { symbol: 'F', annotation: 'Primeiro' }], [{ symbol: 'F', annotation: 'Segundo' }, 'B']],
    after: 'A | F F B |',
    splitAt: 1,
  },
  {
    description: 'com um compasso cujo conteúdo passa para outra posição',
    before: [[{ symbol: 'F', annotation: 'Primeiro' }], ['A', { symbol: 'F', annotation: 'Segundo' }]],
    after: 'F A | F |',
    splitAt: 2,
  },
])('preserva a sequência de IDs ao deslocar uma barra $description', ({ before, after, splitAt }) => {
  const song = makeSong([before])
  const [section] = song.sections
  const events = section.measures.flatMap(measure => measure.events)
  const session = createSession(projectWithSong(song))
  const change = prepared(prepareTextEdit(session, { kind: 'section', sectionId: section.id }, '[Seção 1]\n' + after, idGenerator()))

  const edited = value(applyPrepared(session, change, false)).current
  const [first, second] = section.measures
  expect(edited.song.sections[0].measures).toEqual([
    { id: first.id, events: events.slice(0, splitAt) },
    { id: second.id, events: events.slice(splitAt) },
  ])
})

test.each([
  { description: 'uma inserção', before: [], after: 'G |' },
  { description: 'uma mudança de duração', before: [['D']], after: 'D@1 |' },
  { description: 'outra edição de cifras', before: [['D', 'E']], after: 'D G |' },
])('preserva as ocorrências separadas por uma barra quando também há $description', ({ before, after }) => {
  const song = makeSong([[
    [{ symbol: 'F', annotation: 'Primeira' }],
    ['A', { symbol: 'F', annotation: 'Segunda' }],
    ...before,
  ]])
  const [section] = song.sections
  const [first, second] = section.measures
  const [firstF] = first.events
  const [a, secondF] = second.events
  const session = createSession({
    ...projectWithSong(song),
    presentation: {
      chords: createAppearanceMap({ [firstF.id]: { bold: true }, [secondF.id]: { underline: true } }),
      sections: createAppearanceMap(),
    },
  })
  const change = prepared(prepareTextEdit(session, { kind: 'section', sectionId: section.id }, '[Seção 1]\nF A | F | ' + after, idGenerator()))

  const edited = value(applyPrepared(session, change, false)).current
  expect(edited.song.sections[0].measures.slice(0, 2)).toEqual([
    { id: first.id, events: [firstF, a] },
    { id: second.id, events: [secondF] },
  ])
  expect(edited.presentation).toEqual(session.current.presentation)
})

test('pede confirmação quando uma cifra personalizada tem mais de uma correspondência exata em outro compasso', () => {
  const song = makeSong([[['A',
    { symbol: 'F', duration: { numerator: 1, denominator: 1 }, annotation: 'Primeira' },
    { symbol: 'F', duration: { numerator: 1, denominator: 1 }, annotation: 'Segunda' },
  ], [{ symbol: 'F', duration: { numerator: 2, denominator: 1 } }, 'B']]])
  const [section] = song.sections
  const [left] = section.measures
  const [, first, second] = left.events
  const session = createSession(projectWithSong(song))
  const change = prepared(prepareTextEdit(session, { kind: 'section', sectionId: section.id }, '[Seção 1]\nA | F@1 B |', idGenerator()))

  expect(change.losses).toEqual([first, second].map(event => ({
    sectionId: section.id, measureId: left.id, eventId: event.id, properties: ['annotation'],
  })))
  expect(applyPrepared(session, change, false)).toMatchObject({ ok: false, issues: [{ code: 'confirmation-required' }] })
})

test.each([
  { layout: 'eventos', before: [['F', 'G', 'F', 'G']], after: 'F G F G F |' },
  { layout: 'compassos', before: [['F'], ['G'], ['F'], ['G']], after: 'F | G | F | G | F |' },
])('preserva o único alinhamento ordenado ao adicionar a uma sequência de $layout repetidos', ({ before, after }) => {
  const song = makeSong([before.map((measure, measureIndex) => measure.map((symbol, eventIndex) => ({
    symbol, annotation: `${measureIndex}-${eventIndex}`,
  })))])
  const [section] = song.sections
  const session = createSession(projectWithSong(song))
  const change = prepared(prepareTextEdit(session, { kind: 'section', sectionId: section.id }, `[Seção 1]\n${after}`, idGenerator()))

  expect(change.losses).toEqual([])
  const revised = change.candidate.song.sections[0].measures
  expect(revised.slice(0, section.measures.length).map(measure => measure.id)).toEqual(section.measures.map(measure => measure.id))
  expect(revised.flatMap(measure => measure.events)).toEqual([
    ...section.measures.flatMap(measure => measure.events),
    { id: expect.stringMatching(/^new-/u), kind: 'chord', symbol: 'F' },
  ])
})

test('pede confirmação quando uma reordenação troca o contexto de cifras duplicadas na extremidade', () => {
  const song = makeSong([[[{ symbol: 'F', annotation: 'Primeiro' }, 'A', { symbol: 'F', annotation: 'Segundo' }, 'D']]])
  const [section] = song.sections
  const [measure] = section.measures
  const [first, a, second, d] = measure.events
  const session = createSession(projectWithSong(song))
  const change = prepared(prepareTextEdit(session, { kind: 'section', sectionId: section.id }, '[Seção 1]\nF D F A |', idGenerator()))

  expect(change.losses).toEqual([first, second].map(event => ({
    sectionId: section.id, measureId: measure.id, eventId: event.id, properties: ['annotation'],
  })))
  expect(applyPrepared(session, change, false).ok).toBe(false)
  expect(change.candidate.song.sections[0].measures[0]).toEqual({
    id: measure.id,
    events: [{ id: 'new-1', kind: 'chord', symbol: 'F' }, d, { id: 'new-2', kind: 'chord', symbol: 'F' }, a],
  })
})

test('adota IDs especiais e remove apenas estilos órfãos', () => {
  const original = makeSong([[[{ symbol: 'F', annotation: 'Tema' }, 'D']]])
  const [section] = original.sections
  const [measure] = section.measures
  const [f, d] = measure.events
  const song = {
    ...original,
    sections: [{ ...section, id: 'constructor', measures: [{ ...measure, events: [{ ...f, id: '__proto__' }, d] }] }],
  }
  const oldStyle = { underline: true }
  const sectionStyle = { bold: true }
  const session = createSession({
    ...projectWithSong(song),
    presentation: {
      chords: createAppearanceMap({ ['__proto__']: oldStyle, [d.id]: { bold: true } }),
      sections: createAppearanceMap({ constructor: sectionStyle }),
    },
  })

  const change = prepared(prepareTextEdit(session, { kind: 'section', sectionId: 'constructor' }, '[Seção 1]\nF@2 C |', () => 'toString'))
  const edited = value(applyPrepared(session, change, false)).current
  expect(edited.song.sections[0].measures[0].events).toEqual([
    { id: '__proto__', kind: 'chord', symbol: 'F', annotation: 'Tema', duration: { numerator: 2, denominator: 1 } },
    { id: 'toString', kind: 'chord', symbol: 'C' },
  ])
  expect(edited.presentation.chords['__proto__']).toEqual(oldStyle)
  expect(edited.presentation.chords[d.id]).toBeUndefined()
  expect(edited.presentation.chords.toString).toBeUndefined()
  expect(edited.presentation.sections['constructor']).toEqual(sectionStyle)
})

test('recusa reciclar o ID de uma ocorrência que acabou de ser removida', () => {
  const song = makeSong([[['A', 'D']]])
  const [section] = song.sections
  const [, removed] = section.measures[0].events
  const session = createSession(projectWithSong(song))

  expect(prepareTextEdit(session, { kind: 'section', sectionId: section.id }, '[Seção 1]\nA F |', () => removed.id)).toMatchObject({
    kind: 'invalid', issues: [{ code: 'duplicate-id' }],
  })
})

test('valida o fragmento no contexto e adiciona todas as seções como uma operação', () => {
  const song = makeSong([[['A']]])
  const [original] = song.sections
  const session = createSession(projectWithSong(song))
  const text = '[Ponte]\n% |\n[Seção 1]\nA |'
  const ids = ['bridge', 'repeat-measure', 'repeat-event', 'new-section', 'new-measure', 'new-event'].values()
  const change = prepared(prepareTextEdit(session, { kind: 'append' }, text, () => ids.next().value!))
  const edited = value(applyPrepared(session, change, false))

  expect(edited.current.song.sections).toEqual([original, {
    id: 'bridge', name: 'Ponte', measures: [{ id: 'repeat-measure', events: [{ id: 'repeat-event', kind: 'repeat' }] }],
  }, {
    id: 'new-section', name: 'Seção 1', measures: [{ id: 'new-measure', events: [{ id: 'new-event', kind: 'chord', symbol: 'A' }] }],
  }])
  expect(edited.undo).toEqual([session.current])

  const empty = createSession(projectWithSong(makeSong([])))
  expect(prepareTextEdit(empty, { kind: 'append' }, text, idGenerator())).toMatchObject({
    kind: 'invalid', issues: [{ code: 'repeat-without-predecessor' }],
  })
})

test('mantém as repetições nas mesmas posições e confirma quando seus acordes mudam', () => {
  const song = makeSong([[['A'], ['%'], ['D'], ['%']]])
  const [section] = song.sections
  const [, first, , second] = section.measures
  const session = createSession(projectWithSong(song))
  const change = prepared(prepareTextEdit(session, { kind: 'section', sectionId: section.id }, '[Seção 1]\nC | % | G | % |', idGenerator()))

  expect(change.repeatImpacts).toEqual([
    { eventId: first.events[0].id, sectionId: section.id, measureId: first.id, before: [{ symbol: 'A' }], after: [{ symbol: 'C' }] },
    { eventId: second.events[0].id, sectionId: section.id, measureId: second.id, before: [{ symbol: 'D' }], after: [{ symbol: 'G' }] },
  ])
  expect(applyPrepared(session, change, false)).toMatchObject({ ok: false, issues: [{ code: 'confirmation-required' }] })
  const edited = value(applyPrepared(session, change, true)).current.song.sections[0]
  expect([edited.measures[1], edited.measures[3]]).toEqual([first, second])
})

test('pede confirmação sobre o conteúdo de uma repetição com mais de uma origem possível', () => {
  const song = makeSong([[['A'], ['%'], ['D'], ['%']]])
  const [section] = song.sections
  const [, first, , second] = section.measures
  const session = createSession(projectWithSong(song))
  const change = prepared(prepareTextEdit(session, { kind: 'section', sectionId: section.id }, '[Seção 1]\nC | G | % |', idGenerator()))
  const repeat = change.candidate.song.sections[0].measures[2]

  expect(repeat.events[0].id).toMatch(/^new-/u)
  expect(change.repeatImpacts).toEqual([
    {
      eventId: repeat.events[0].id, sectionId: section.id, measureId: repeat.id,
      before: [{ symbol: 'A' }], after: [{ symbol: 'G' }], possiblePreviousEventId: first.events[0].id,
    },
    {
      eventId: repeat.events[0].id, sectionId: section.id, measureId: repeat.id,
      before: [{ symbol: 'D' }], after: [{ symbol: 'G' }], possiblePreviousEventId: second.events[0].id,
    },
  ])
  expect(applyPrepared(session, change, false)).toMatchObject({ ok: false, issues: [{ code: 'confirmation-required' }] })
})

test('aceita substituir repetições ambíguas quando todas repetem o mesmo conteúdo', () => {
  const song = makeSong([[['A'], ['%'], ['%']]])
  const [section] = song.sections
  const session = createSession(projectWithSong(song))
  const change = prepared(prepareTextEdit(session, { kind: 'section', sectionId: section.id }, '[Seção 1]\nA | % |', idGenerator()))

  expect(change.repeatImpacts).toEqual([])
  const edited = value(applyPrepared(session, change, false)).current.song.sections[0]
  expect(edited.measures[1].events[0].id).toMatch(/^new-/u)
})

test('limita origens de repetições ambíguas aos intervalos separados por compassos reconhecidos', () => {
  const song = makeSong([[['A'], ['%'], ['%'], ['D'], ['%'], ['%']]])
  const [section] = song.sections
  const [a, , , d] = section.measures
  const session = createSession(projectWithSong(song))
  const change = prepared(prepareTextEdit(session, { kind: 'section', sectionId: section.id }, '[Seção 1]\nA | % | D | % |', idGenerator()))

  expect(change.repeatImpacts).toEqual([])
  const edited = value(applyPrepared(session, change, false)).current.song.sections[0]
  expect([edited.measures[0], edited.measures[2]]).toEqual([a, d])
  expect(edited.measures[1].events[0].id).toMatch(/^new-/u)
  expect(edited.measures[3].events[0].id).toMatch(/^new-/u)
})

test('move as repetições com seus predecessores quando os blocos reordenados são reconhecíveis', () => {
  const song = makeSong([[['A'], ['%'], ['D'], ['%']]])
  const [section] = song.sections
  const [a, first, d, second] = section.measures
  const session = createSession(projectWithSong(song))
  const change = prepared(prepareTextEdit(session, { kind: 'section', sectionId: section.id }, '[Seção 1]\nD | % | A | % |', idGenerator()))

  expect(change.repeatImpacts).toEqual([])
  expect(value(applyPrepared(session, change, false)).current.song.sections[0].measures).toEqual([d, second, a, first])
})

test.each([
  { description: 'uma cadeia', source: [['A'], ['%']], replacement: 'C | % |', before: ['A'], after: ['C'] },
  {
    description: 'mais de uma cadeia',
    source: [['A'], ['%'], ['F'], ['%'], ['%']],
    replacement: 'C | % | % | G | % |',
    before: ['A', 'F', 'F'],
    after: ['C', 'C', 'G'],
  },
])('compara repetições que ficaram sem correspondência depois de mover $description', ({ source, replacement, before, after }) => {
  const song = makeSong([[...source, ['D'], ['%']]])
  const [section] = song.sections
  const [d, keptRepeat] = section.measures.slice(-2)
  const originalRepeats = section.measures.slice(0, -2).flatMap(measure => measure.events)
    .filter(event => event.kind === 'repeat')
  const session = createSession(projectWithSong(song))
  const change = prepared(prepareTextEdit(session, { kind: 'section', sectionId: section.id }, '[Seção 1]\nD | % | ' + replacement, idGenerator()))

  const edited = change.candidate.song.sections[0]
  expect(edited.measures.slice(0, 2)).toEqual([d, keptRepeat])
  const newRepeats = edited.measures.slice(2).filter(measure => measure.events[0].kind === 'repeat')
  expect(change.repeatImpacts).toEqual(newRepeats.flatMap((measure, index) => originalRepeats.map((event, origin) => ({
    eventId: measure.events[0].id, sectionId: section.id, measureId: measure.id,
    before: [{ symbol: before[origin] }], after: [{ symbol: after[index] }], possiblePreviousEventId: event.id,
  }))))
  expect(applyPrepared(session, change, false)).toMatchObject({ ok: false, issues: [{ code: 'confirmation-required' }] })
})

test('mantém origem incerta quando predecessores parcialmente reordenados cruzam repetições', () => {
  const song = makeSong([[['A', 'B'], ['%'], ['D', 'E'], ['%']]])
  const [section] = song.sections
  const session = createSession(projectWithSong(song))
  const change = prepared(prepareTextEdit(
    session, { kind: 'section', sectionId: section.id }, '[Seção 1]\nD C | % | A G | % |', idGenerator(),
  ))

  const edited = change.candidate.song.sections[0]
  expect(edited.measures[1].events[0].id).toMatch(/^new-/u)
  expect(edited.measures[3].events[0].id).toMatch(/^new-/u)
  expect(change.repeatImpacts).toHaveLength(4)
  expect(applyPrepared(session, change, false)).toMatchObject({ ok: false, issues: [{ code: 'confirmation-required' }] })
})

test('detecta impactos de duração sobre repetições fora da seção editada', () => {
  const song = makeSong([[[{ symbol: 'A', duration: { numerator: 1, denominator: 1 } }]], [['%'], ['%']]])
  const [section, repeats] = song.sections
  const session = createSession(projectWithSong(song))
  const change = prepared(prepareTextEdit(session, { kind: 'section', sectionId: section.id }, '[Seção 1]\nA@2 |', idGenerator()))

  expect(change.repeatImpacts).toEqual(repeats.measures.map(measure => ({
    eventId: measure.events[0].id,
    measureId: measure.id,
    sectionId: repeats.id,
    before: [{ symbol: 'A', duration: { numerator: 1, denominator: 1 } }],
    after: [{ symbol: 'A', duration: { numerator: 2, denominator: 1 } }],
  })))
  expect(applyPrepared(session, change, false).ok).toBe(false)
})

test('propaga erros de sintaxe e exige uma única seção na revisão', () => {
  const session = createSession(projectWithSong(makeSong([[['A']]])))
  const target = { kind: 'section', sectionId: 'section-1' } as const
  const newId = () => { throw new Error('Um rascunho inválido não deve alocar IDs.') }

  expect(prepareTextEdit(session, target, '[Intro]\nA ||', newId)).toMatchObject({
    kind: 'invalid', issues: [{ code: 'empty-measure', line: 2, column: 4 }],
  })
  expect(prepareTextEdit(session, target, '', newId).kind).toBe('invalid')
  expect(prepareTextEdit(session, target, '[Intro]\nA |\n[Ponte]\nD |', newId).kind).toBe('invalid')
  expect(prepareTextEdit(session, { ...target, sectionId: 'ausente' }, '[Intro]\nA |', newId)).toMatchObject({
    kind: 'invalid', issues: [{ code: 'section-not-found', sectionId: 'ausente' }],
  })
  expect(sectionToEditText(session.current, 'ausente')).toMatchObject({
    ok: false, issues: [{ code: 'section-not-found', sectionId: 'ausente' }],
  })
})

test('reedição só de quebra preserva IDs, anotações, estilos, ordem e conteúdo efetivo em segmentos repetidos', () => {
  const song = makeSong([[
    [{ symbol: 'C', annotation: 'Primeira' }],
    ['%'],
    [{ symbol: 'C', annotation: 'Segunda' }],
    ['%'],
  ]])
  const [section] = song.sections
  const [m1, m2, m3, m4] = section.measures
  const [c1] = m1.events
  const [c2] = m3.events
  const session = createSession({
    ...projectWithSong(song),
    presentation: {
      chords: createAppearanceMap({
        [c1.id]: { bold: true },
        [c2.id]: { color: '#ff0000', underline: true },
      }),
      sections: createAppearanceMap({ [section.id]: { color: '#006644' } }),
    },
  })
  const expectedRepeats = [...resolveRepeats(session.current.song)]
  const target = { kind: 'section', sectionId: section.id } as const

  const change = prepared(prepareTextEdit(
    session,
    target,
    '[Seção 1]\nC |\n% | C |\n% |',
    () => { throw new Error('Reedição só de quebra não deve alocar IDs.') },
  ))
  expect(change.losses).toEqual([])
  expect(change.repeatImpacts).toEqual([])

  const edited = value(applyPrepared(session, change, false))
  expect(edited.current.song.sections[0].measures).toEqual([
    m1,
    { ...m2, lineBreakBefore: true },
    m3,
    { ...m4, lineBreakBefore: true },
  ])
  expect(edited.current.presentation).toEqual(session.current.presentation)
  expect([...resolveRepeats(edited.current.song)]).toEqual(expectedRepeats)
  expect(value(sectionToEditText(edited.current, section.id))).toBe('[Seção 1]\nC |\n% | C |\n% |')
  expect(prepareTextEdit(edited, target, '[Seção 1]\r\n\r\nC |\r% | C |\n% |', idGenerator())).toEqual({ kind: 'unchanged' })

  const undone = undo(edited)
  expect(undone.current).toEqual(session.current)
  expect(redo(undone).current).toEqual(edited.current)
})

test('entrada rápida materializa quebras explícitas ao adicionar seção', () => {
  const session = createSession(projectWithSong(makeSong([])))
  const change = prepared(prepareTextEdit(session, { kind: 'append' }, '[Intro]\nC |\n% | G |', idGenerator()))
  const edited = value(applyPrepared(session, change, false))
  const [intro] = edited.current.song.sections

  expect(intro.measures).toMatchObject([
    { events: [{ symbol: 'C' }] },
    { events: [{ kind: 'repeat' }], lineBreakBefore: true },
    { events: [{ symbol: 'G' }] },
  ])
  expect(intro.measures[0]).not.toHaveProperty('lineBreakBefore')
  expect(intro.measures[2]).not.toHaveProperty('lineBreakBefore')
})
