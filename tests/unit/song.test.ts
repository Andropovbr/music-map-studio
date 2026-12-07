import { expect, test } from 'vitest'
import { parseDuration } from '../../src/domain/music/duration'
import { resolveRepeats, sameEffectiveChords } from '../../src/domain/music/repeats'
import { createSong, measureLines, type Measure } from '../../src/domain/music/song'
import { validateSong, validateTimeSignature } from '../../src/domain/music/validate-song'
import { makeSong } from '../fixtures/song'

const one = { numerator: 1, denominator: 1 }
const half = { numerator: 1, denominator: 2 }
const tiny = { numerator: 1, denominator: Number.MAX_SAFE_INTEGER }

test('cria uma música válida vazia em 4/4', () => {
  const song = createSong('song')
  expect(song).toMatchObject({ id: 'song', timeSignature: { numerator: 4, denominator: 4 }, sections: [] })
  expect(validateSong(song)).toEqual([])
})

test('valida numerador e denominador da fórmula', () => {
  for (const denominator of [1, 2, 4, 8, 16, 32]) {
    expect(validateTimeSignature({ numerator: Number.MAX_SAFE_INTEGER, denominator })).toEqual([])
  }
  for (const denominator of [3, 64]) {
    expect(validateTimeSignature({ numerator: 4, denominator })).toMatchObject([
      { path: 'song.timeSignature.denominator' },
    ])
  }
  for (const numerator of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, NaN, Infinity]) {
    const song = makeSong([[[{ symbol: 'A', duration: half }]]], { numerator, denominator: 4 })
    expect(validateSong(song)).toMatchObject([{ path: 'song.timeSignature.numerator' }])
  }
})

test('localiza excesso de duração quando somente o denominador da fórmula é inválido', () => {
  const song = makeSong([[[{ symbol: 'A', duration: { numerator: 2, denominator: 1 } }]]], {
    numerator: 1,
    denominator: 3,
  })
  const [section] = song.sections

  expect(validateSong(song)).toMatchObject([
    { code: 'invalid-time-signature-denominator', path: 'song.timeSignature.denominator' },
    { code: 'measure-over-capacity', sectionId: section.id, measureId: section.measures[0].id },
  ])
})

test('valida_estrutura_e_duracoes', () => {
  const song = makeSong([[
    ['A', 'D'],
    [{ symbol: 'F', duration: half, annotation: 'Tocar tema do teclado' }, 'G'],
    [{ symbol: 'A', duration: one }, 'D'],
  ]], { numerator: 1, denominator: 4 })

  expect(validateSong(song)).toEqual([])
  expect(song.sections[0].measures[1].events).toMatchObject([
    { kind: 'chord', symbol: 'F', duration: half, annotation: 'Tocar tema do teclado' },
    { kind: 'chord', symbol: 'G' },
  ])
  expect(song.sections[0].measures[1].events[1]).not.toHaveProperty('duration')
})

test('lista_compassos_invalidos', () => {
  const song = makeSong([
    [[], [{ symbol: 'A', duration: one }, { symbol: 'F', duration: tiny }, 'G']],
    [],
    [[{ symbol: 'Bb', duration: { numerator: 2, denominator: 1 } }]],
  ], { numerator: 1, denominator: 4 })
  const [intro, empty, chorus] = song.sections

  expect(validateSong(song)).toMatchObject([
    { code: 'empty-measure', sectionId: intro.id, measureId: intro.measures[0].id },
    { code: 'measure-over-capacity', sectionId: intro.id, measureId: intro.measures[1].id },
    { code: 'empty-section', sectionId: empty.id },
    { code: 'measure-over-capacity', sectionId: chorus.id, measureId: chorus.measures[0].id },
  ])
})

test('localiza componentes de duração inválidos e frações fora da forma reduzida', () => {
  const invalidDurations = [
    { numerator: 0, denominator: 1 },
    { numerator: 1, denominator: 0 },
    { numerator: 1.5, denominator: 1 },
    { numerator: 1, denominator: Number.MAX_SAFE_INTEGER + 1 },
    { numerator: 2, denominator: 4 },
  ]
  const song = makeSong([[invalidDurations.map(duration => ({ symbol: 'A', duration }))]])
  const [section] = song.sections
  const [measure] = section.measures

  expect(validateSong(song)).toMatchObject(measure.events.map(event => ({
    code: 'invalid-duration', sectionId: section.id, measureId: measure.id, eventId: event.id,
  })))
})

test('localiza IDs de entidade duplicados na ordem global', () => {
  const song = makeSong([[['A']], [['F']]])
  const [first, second] = song.sections
  const [measure] = first.measures
  const source = {
    ...song,
    sections: [first, { ...second, id: first.id, measures: [measure] }],
  }

  expect(validateSong(source)).toMatchObject([
    { code: 'duplicate-id', sectionId: first.id },
    { code: 'duplicate-id', sectionId: first.id, measureId: measure.id },
    { code: 'duplicate-id', sectionId: first.id, measureId: measure.id, eventId: measure.events[0].id },
  ])
  expect(validateSong({ ...song, id: first.id })).toEqual([])
})

test('reserva o símbolo % e localiza repetições misturadas ou sem predecessor', () => {
  const song = makeSong([[['%'], ['A', '%'], [{ symbol: '%' }]]])
  const [section] = song.sections
  const [initial, mixed, reserved] = section.measures

  expect(validateSong(song)).toMatchObject([
    {
      code: 'repeat-without-predecessor', sectionId: section.id,
      measureId: initial.id, eventId: initial.events[0].id,
    },
    {
      code: 'mixed-repeat', sectionId: section.id, measureId: mixed.id, eventId: mixed.events[1].id,
    },
    {
      code: 'reserved-chord-symbol', sectionId: section.id,
      measureId: reserved.id, eventId: reserved.events[0].id,
    },
  ])
})

test('localiza acorde sem símbolo', () => {
  const song = makeSong([[[' ']]])
  const [section] = song.sections
  const [measure] = section.measures

  expect(validateSong(song)).toMatchObject([
    { code: 'empty-chord-symbol', sectionId: section.id, measureId: measure.id, eventId: measure.events[0].id },
  ])
})

test('resolve_repeticoes_na_ordem_global', () => {
  const song = makeSong([
    [[{ symbol: 'A', duration: half, annotation: 'Solo' }, 'D'], ['%']],
    [['%'], ['G'], ['%']],
  ])
  const [intro, chorus] = song.sections
  const content = [{ symbol: 'A', duration: half }, { symbol: 'D' }]

  expect(validateSong(song)).toEqual([])
  expect([...resolveRepeats(song)]).toEqual([
    [intro.measures[1].events[0].id, content],
    [chorus.measures[0].events[0].id, content],
    [chorus.measures[2].events[0].id, [{ symbol: 'G' }]],
  ])
})

test('não resolve repetição sem conteúdo efetivo no compasso anterior', () => {
  const song = makeSong([[['%'], ['A'], [], ['%'], ['G'], ['%', '%'], ['%']]])
  const [section] = song.sections

  expect(resolveRepeats(song).size).toBe(0)
  expect(validateSong(song).filter(issue => issue.code === 'repeat-without-predecessor')).toMatchObject(
    [0, 3, 6].map(index => ({ measureId: section.measures[index].id })),
  )
})

test('compartilha uma sequência efetiva em uma cadeia longa de repetições', () => {
  const symbols = Array.from({ length: 128 }, (_, index) => `C${index}`)
  const chain = Array.from({ length: 1024 }, () => ['%'])
  const song = makeSong([[symbols, ...chain], chain])
  const repeats = resolveRepeats(song)
  const [first] = repeats.values()

  expect(repeats.size).toBe(2048)
  expect(first).toEqual(symbols.map(symbol => ({ symbol })))
  expect(new Set(repeats.values()).size).toBe(1)
})

test('protege acordes efetivos compartilhados sem congelar a duração de origem', () => {
  const duration = { numerator: 1, denominator: 2 }
  const song = makeSong([[[{ symbol: 'A', duration }, 'D'], ['%'], ['%']]])
  const [first, second] = resolveRepeats(song).values()

  expect(Reflect.set(first!, 0, { symbol: 'G' })).toBe(false)
  expect(Reflect.set(first![0], 'symbol', 'G')).toBe(false)
  expect(Reflect.set(first![0].duration!, 'numerator', 2)).toBe(false)
  expect(Reflect.set(duration, 'numerator', 2)).toBe(true)
  expect(second).toEqual([{ symbol: 'A', duration: half }, { symbol: 'D' }])
})

test('compara símbolos em ordem e durações exatas mantendo duração indefinida distinta', () => {
  const left = [{ symbol: 'A', duration: half }, { symbol: 'D' }]

  expect(sameEffectiveChords(left, [{ symbol: 'A', duration: parseDuration('0.5') }, { symbol: 'D' }])).toBe(true)
  expect(sameEffectiveChords(left, [{ symbol: 'A', duration: { numerator: 2, denominator: 4 } }, { symbol: 'D' }])).toBe(true)
  expect(sameEffectiveChords(left, [{ symbol: 'D' }, { symbol: 'A', duration: half }])).toBe(false)
  expect(sameEffectiveChords(left, [{ symbol: 'A' }, { symbol: 'D' }])).toBe(false)
  expect(sameEffectiveChords(left, [{ symbol: 'A', duration: tiny }, { symbol: 'D' }])).toBe(false)
  expect(sameEffectiveChords(left, [{ symbol: 'A', duration: half }])).toBe(false)
})

test('agrupa compassos em linhas explícitas com measureLines', () => {
  const [m1, m2, m3, m4] = makeSong([[['C'], ['%'], ['G'], ['Am']]]).sections[0].measures

  expect(measureLines([])).toEqual([])
  expect(measureLines([m1, m2, m3])).toEqual([[m1, m2, m3]])

  const secondStart: Measure = { ...m2, lineBreakBefore: true }
  const fourthStart: Measure = { ...m4, lineBreakBefore: true }
  expect(measureLines([m1, secondStart, m3, fourthStart])).toEqual([
    [m1],
    [secondStart, m3],
    [fourthStart],
  ])

  const nonCanonicalStart: Measure = { ...m1, lineBreakBefore: true }
  expect(measureLines([nonCanonicalStart, m2])).toEqual([[nonCanonicalStart, m2]])
})

test('valida lineBreakBefore na posição canônica e rejeita valores inválidos', () => {
  const base = makeSong([[['C'], ['%'], ['G']]])
  const [section] = base.sections
  const [m1, m2, m3] = section.measures

  const valid = {
    ...base,
    sections: [{ ...section, measures: [m1, { ...m2, lineBreakBefore: true as const }, m3] }],
  }
  expect(validateSong(valid)).toEqual([])

  const invalidLeading = {
    ...base,
    sections: [{ ...section, measures: [{ ...m1, lineBreakBefore: true as const }, m2, m3] }],
  }
  expect(validateSong(invalidLeading)).toMatchObject([{
    sectionId: section.id,
    measureId: m1.id,
    path: 'song.sections[0].measures[0].lineBreakBefore',
  }])

  const invalidType = {
    ...base,
    sections: [{ ...section, measures: [m1, { ...m2, lineBreakBefore: false as unknown as true }, m3] }],
  }
  expect(validateSong(invalidType)).toMatchObject([{
    sectionId: section.id,
    measureId: m2.id,
    path: 'song.sections[0].measures[1].lineBreakBefore',
  }])
})
