import { expect, test } from 'vitest'
import { validateProject, type Project } from '../../src/application/document/project'
import { buildCandidate, type ProjectEdit } from '../../src/application/editor/edits'
import { moveMeasurePreservingLines, removeMeasurePreservingLines } from '../../src/domain/music/song'
import type { ChordAppearance } from '../../src/domain/presentation/presentation'
import { projectWithSong } from '../fixtures/project'
import { makeSong } from '../fixtures/song'

function freeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child)
    Object.freeze(value)
  }
  return value
}

function candidate(project: Project, edit: ProjectEdit): Project {
  const result = buildCandidate(project, edit)
  if (!result.ok) throw new Error(JSON.stringify(result.issues))
  return result.value
}

function withInheritedGetters<T extends object>(fields: T): T {
  const prototype = {}
  for (const field of Object.keys(fields) as (keyof T)[]) {
    Object.defineProperty(prototype, field, { get: () => fields[field] })
  }
  return Object.create(prototype) as T
}

test('monta_revisao_composta_sem_mutar_origem', () => {
  const song = makeSong([[['F', { symbol: 'D', annotation: 'Tema' }, 'G']], [['A']]])
  const [section, untouched] = song.sections
  const [measure] = section.measures
  const [f, d, g] = measure.events
  if (d.kind !== 'chord') throw new Error('A fixture deve conter o acorde D.')
  const project = freeze({
    ...projectWithSong(song),
    presentation: {
      chords: { [f.id]: { bold: true }, [g.id]: { underline: true } },
      sections: { [section.id]: { bold: true } },
    },
  })
  const before = structuredClone(project)

  const revised = candidate(project, {
    kind: 'replaceSection',
    sectionId: section.id,
    section: {
      ...section,
      name: 'Refrão',
      measures: [{ ...measure, events: [{ ...d, duration: { numerator: 1, denominator: 3 } }, f] }],
    },
    chordStyles: { [d.id]: { color: '#ff0000' }, [f.id]: null },
  })

  expect(revised.song.sections[0]).toMatchObject({
    id: section.id,
    name: 'Refrão',
    measures: [{ id: measure.id, events: [
      { id: d.id, symbol: 'D', annotation: 'Tema', duration: { numerator: 1, denominator: 3 } },
      { id: f.id, symbol: 'F' },
    ] }],
  })
  expect(revised.song.sections[1]).toBe(untouched)
  expect(revised.presentation).toEqual({
    chords: { [d.id]: { color: '#ff0000' } },
    sections: { [section.id]: { bold: true } },
  })
  expect(project).toEqual(before)
})

test('move_preservando_ids_e_estilos', () => {
  const song = makeSong([[[{ symbol: 'F', annotation: 'Tema' }], ['D']], [['G'], ['A']], [['C']]])
  const [intro, chorus, bridge] = song.sections
  const [f, d] = intro.measures
  const [g, a] = chorus.measures
  const [chord] = f.events
  const project = freeze({
    ...projectWithSong(song),
    presentation: { chords: { [chord.id]: { underline: true } }, sections: { [chorus.id]: { bold: true } } },
  })

  const movedSection = candidate(project, { kind: 'moveSection', sectionId: intro.id, toIndex: 2 })
  expect(movedSection.song.sections.map(section => section.id)).toEqual([chorus.id, bridge.id, intro.id])

  const movedMeasure = candidate(movedSection, {
    kind: 'moveMeasure', measureId: f.id, toSectionId: chorus.id, toIndex: 1,
  })
  expect(movedMeasure.song.sections[0].measures).toEqual([g, f, a])
  expect(movedMeasure.song.sections[0].measures[1].events[0]).toBe(chord)
  expect(movedMeasure.song.sections[1]).toBe(bridge)
  expect(movedMeasure.song.sections[2].measures).toEqual([d])
  expect(movedMeasure.presentation).toBe(project.presentation)

  const reordered = candidate(movedMeasure, {
    kind: 'moveMeasure', measureId: g.id, toSectionId: chorus.id, toIndex: 2,
  })
  expect(reordered.song.sections[0].measures).toEqual([f, a, g])
})

test('converte_formula_sem_perder_fracao', () => {
  const song = makeSong([[[{ symbol: 'F', duration: { numerator: 1, denominator: 3 } }, 'D'], ['%']]])
  const project = freeze(projectWithSong(song))
  const [section] = song.sections
  const [measure, repeatedMeasure] = section.measures
  const [f, d] = measure.events
  const sixEighths = candidate(project, { kind: 'timeSignature', timeSignature: { numerator: 6, denominator: 8 } })
  const [convertedF, unchangedD] = sixEighths.song.sections[0].measures[0].events

  expect(sixEighths.song.timeSignature).toEqual({ numerator: 6, denominator: 8 })
  expect(convertedF).toEqual({ ...f, duration: { numerator: 2, denominator: 3 } })
  expect(unchangedD).toBe(d)
  expect(unchangedD).not.toHaveProperty('duration')
  expect(sixEighths.song.sections[0].measures[1]).toBe(repeatedMeasure)
  expect(candidate(sixEighths, { kind: 'timeSignature', timeSignature: { numerator: 4, denominator: 4 } })).toEqual(project)

  const threeQuarters = candidate(project, { kind: 'timeSignature', timeSignature: { numerator: 3, denominator: 4 } })
  expect(threeQuarters.song.sections).toBe(song.sections)
  const twelveEighths = candidate(threeQuarters, { kind: 'timeSignature', timeSignature: { numerator: 12, denominator: 8 } })
  expect(twelveEighths.song.sections[0].measures[0].events[0]).toEqual({ ...f, duration: { numerator: 2, denominator: 3 } })
  expect(candidate(twelveEighths, { kind: 'timeSignature', timeSignature: { numerator: 3, denominator: 4 } })).toEqual(threeQuarters)
})

test('identifica duração impossível de representar após mudar o denominador', () => {
  const song = makeSong([[[{ symbol: 'F', duration: { numerator: 1, denominator: Number.MAX_SAFE_INTEGER } }]]])
  const project = freeze(projectWithSong(song))
  const before = structuredClone(project)
  const [section] = song.sections
  const [measure] = section.measures
  const [chord] = measure.events

  const result = buildCandidate(project, { kind: 'timeSignature', timeSignature: { numerator: 2, denominator: 2 } })

  expect(result).toMatchObject({ ok: false, issues: [{ sectionId: section.id, measureId: measure.id, eventId: chord.id }] })
  expect(project).toEqual(before)
})

test('identifica todos os compassos problemáticos quando uma duração convertida fica fora da faixa', () => {
  const song = makeSong([[
    [{ symbol: 'C', duration: { numerator: 1, denominator: Number.MAX_SAFE_INTEGER } }],
    [{ symbol: 'D', duration: { numerator: 4, denominator: 1 } }],
    [{ symbol: 'E', duration: { numerator: 3, denominator: 1 } }, 'F'],
    [{ symbol: 'G', duration: { numerator: 2, denominator: 1 } }, 'A'],
    ['B'],
    ['%'],
  ]])
  const project = freeze(projectWithSong(song))
  const before = structuredClone(project)
  const [section] = song.sections
  const [outOfRange, full, partial] = section.measures

  const result = buildCandidate(project, { kind: 'timeSignature', timeSignature: { numerator: 1, denominator: 2 } })

  expect(result).toMatchObject({
    ok: false,
    issues: [
      { code: 'duration-out-of-range', sectionId: section.id, measureId: outOfRange.id, eventId: outOfRange.events[0].id },
      { code: 'measure-over-capacity', sectionId: section.id, measureId: full.id, measureNumber: 2 },
      { code: 'measure-over-capacity', sectionId: section.id, measureId: partial.id, measureNumber: 3 },
    ],
  })
  expect(project).toEqual(before)
})

test('preserva o diagnóstico de faixa quando a soma das durações está no limite exato', () => {
  const denominator = Number.MAX_SAFE_INTEGER
  const song = makeSong([[[
    { symbol: 'C', duration: { numerator: 1, denominator } },
    { symbol: 'D', duration: { numerator: denominator - 1, denominator } },
    { symbol: 'E', duration: { numerator: 1, denominator: 1 } },
  ]]])
  const [measure] = song.sections[0].measures
  const project = projectWithSong(song)

  expect(buildCandidate(project, { kind: 'timeSignature', timeSignature: { numerator: 1, denominator: 2 } })).toMatchObject({
    ok: false,
    issues: [{ code: 'duration-out-of-range', measureId: measure.id }],
  })
})

test('rejeita fórmula inválida e mantém o projeto de origem', () => {
  const project = freeze(projectWithSong(makeSong([[[{ symbol: 'F', duration: { numerator: 1, denominator: 3 } }]]])))
  const before = structuredClone(project)

  expect(buildCandidate(project, { kind: 'timeSignature', timeSignature: { numerator: 4, denominator: 0 } })).toMatchObject({
    ok: false, issues: [{ code: 'invalid-time-signature-denominator' }],
  })
  expect(project).toEqual(before)
})

test('entrega candidato com rascunho incompleto ou capacidade excedida à validação final', () => {
  const project = freeze(projectWithSong(makeSong([[[{ symbol: 'F', duration: { numerator: 4, denominator: 1 } }]]])))
  const empty = { id: 'new', name: 'Interlúdio', measures: [] }
  const inserted = candidate(project, { kind: 'insertSection', index: 0, section: empty })
  expect(inserted.song.sections).toEqual([empty, project.song.sections[0]])
  expect(validateProject(inserted)).toMatchObject([{ code: 'empty-section', sectionId: 'new' }])

  const narrower = candidate(project, { kind: 'timeSignature', timeSignature: { numerator: 3, denominator: 4 } })
  expect(validateProject(narrower)).toMatchObject([{ code: 'measure-over-capacity' }])
})

test('rejeita IDs ausentes e índices inválidos antes de montar um candidato', () => {
  const project = freeze(projectWithSong(makeSong([[['F']]])))
  const [section] = project.song.sections
  const [measure] = section.measures
  const edits: readonly ProjectEdit[] = [
    { kind: 'replaceSection', sectionId: 'missing', section },
    { kind: 'removeSection', sectionId: 'missing' },
    { kind: 'moveSection', sectionId: 'missing', toIndex: 0 },
    { kind: 'moveMeasure', measureId: 'missing', toSectionId: section.id, toIndex: 0 },
    { kind: 'moveMeasure', measureId: measure.id, toSectionId: 'missing', toIndex: 0 },
    { kind: 'insertSection', index: -1, section },
    { kind: 'moveSection', sectionId: section.id, toIndex: 1 },
    { kind: 'moveMeasure', measureId: measure.id, toSectionId: section.id, toIndex: 0.5 },
  ]

  for (const edit of edits) expect(buildCandidate(project, edit)).toMatchObject({ ok: false, issues: [expect.any(Object)] })
  expect(project.song.sections).toEqual([section])
})

test('remove estilos órfãos de acordes e seções sem descartar os restantes', () => {
  const song = makeSong([[['F']], [['D']]])
  const [intro, chorus] = song.sections
  const [f] = intro.measures[0].events
  const [d] = chorus.measures[0].events
  const project = freeze({
    ...projectWithSong(song),
    presentation: {
      chords: { [f.id]: { bold: true }, [d.id]: { underline: true } },
      sections: { [intro.id]: { bold: true }, [chorus.id]: { color: '#0000ff' } },
    },
  })

  const removed = candidate(project, { kind: 'removeSection', sectionId: intro.id })

  expect(removed.song.sections).toEqual([chorus])
  expect(removed.presentation).toEqual({
    chords: { [d.id]: { underline: true } },
    sections: { [chorus.id]: { color: '#0000ff' } },
  })
})

test('aplica e remove estilos por IDs especiais mantendo chaves próprias', () => {
  const song = makeSong([[['F', 'D']]])
  const [section] = song.sections
  const [measure] = section.measures
  const [f, d] = measure.events
  const specialSection = {
    ...section,
    measures: [{ ...measure, events: [{ ...f, id: '__proto__' }, { ...d, id: 'constructor' }] }],
  }
  const project = freeze({
    ...projectWithSong({ ...song, sections: [specialSection] }),
    presentation: { chords: { ['__proto__']: { bold: true }, constructor: { underline: true } }, sections: {} },
  })
  const chordStyles = JSON.parse('{"__proto__":{"color":"#ff0000"},"constructor":null}') as Record<string, ChordAppearance | null>

  const revised = candidate(project, { kind: 'replaceSection', sectionId: section.id, section: specialSection, chordStyles })

  expect(revised.presentation.chords['__proto__']).toEqual({ color: '#ff0000' })
  expect(revised.presentation.chords['constructor']).toBeUndefined()
  expect(JSON.stringify(revised.presentation.chords)).toBe('{"__proto__":{"color":"#ff0000"}}')
  expect(project.presentation.chords['__proto__']).toEqual({ bold: true })
})

test('atualiza metadados e impressão em ramos independentes', () => {
  const song = { ...makeSong([[['F']]]), title: 'Ensaio', artist: 'Banda', key: 'F' }
  const project = freeze(projectWithSong(song))
  const named = candidate(project, { kind: 'metadata', title: 'Always', key: 'D' })
  expect(named.song).toEqual({ id: song.id, title: 'Always', key: 'D', timeSignature: song.timeSignature, sections: song.sections })
  expect(named.song).not.toHaveProperty('artist')
  expect(named.printSettings).toBe(project.printSettings)

  const settings = { ...project.printSettings, orientation: 'landscape', colorMode: 'monochrome' } as const
  const printable = candidate(named, { kind: 'print', settings })
  expect(printable.printSettings).toEqual(settings)
  expect(printable.song).toBe(named.song)
  expect(printable.presentation).toBe(project.presentation)
})

test.each(['insertSection', 'replaceSection'] as const)('isola o rascunho musical em %s', kind => {
  const project = freeze(projectWithSong(makeSong([[['F']]])))
  const [originalSection] = project.song.sections
  const duration = { numerator: 1, denominator: 3 }
  const chord = { id: 'draft-chord', kind: 'chord' as const, symbol: 'D', duration, annotation: 'Tema' }
  const repeat = { id: 'draft-repeat', kind: 'repeat' as const }
  const chordEvents = [chord]
  const repeatEvents = [repeat]
  const chordMeasure = { id: 'draft-measure-1', events: chordEvents }
  const repeatMeasure = { id: 'draft-measure-2', events: repeatEvents }
  const measures = [chordMeasure, repeatMeasure]
  const section = { id: kind === 'insertSection' ? 'draft-section' : originalSection.id, name: 'Refrão', measures }
  const before = structuredClone(section)
  const edit = kind === 'insertSection'
    ? { kind, section, index: 0 }
    : { kind, section, sectionId: originalSection.id }
  const revised = candidate(project, edit)

  section.name = 'Outro nome'
  measures.reverse()
  chordMeasure.id = 'outro-compasso'
  repeatMeasure.id = 'outro-compasso-de-repetição'
  chordEvents.push({ ...chord, id: 'acorde-extra' })
  repeatEvents.push({ ...repeat, id: 'repetição-extra' })
  chord.symbol = '%'
  chord.annotation = 'Outra anotação'
  duration.numerator = 0
  repeat.id = 'outra-repetição'

  expect(revised.song.sections[0]).toEqual(before)
  expect(validateProject(revised)).toEqual([])
})

test('isola atualizações de aparência vindas do rascunho com ID especial', () => {
  const song = makeSong([[['F']]])
  const [section] = song.sections
  const [measure] = section.measures
  const [f] = measure.events
  const draft = { ...section, measures: [{ ...measure, events: [{ ...f, id: '__proto__' }] }] }
  const project = freeze(projectWithSong(song))
  const appearance = { color: '#ff0000', bold: true }
  const chordStyles = { ['__proto__']: appearance }
  const revised = candidate(project, { kind: 'replaceSection', sectionId: section.id, section: draft, chordStyles })

  appearance.color = 'inválida'
  appearance.bold = false
  chordStyles['__proto__'] = { color: '#0000ff', bold: false }

  expect(revised.presentation.chords['__proto__']).toEqual({ color: '#ff0000', bold: true })
  expect(revised.presentation.chords['constructor']).toBeUndefined()
  expect(validateProject(revised)).toEqual([])
})

test.each([4, 8])('isola a fórmula do rascunho com denominador %i', denominator => {
  const project = freeze(projectWithSong(makeSong([[[{ symbol: 'F', duration: { numerator: 1, denominator: 3 } }]]])))
  const timeSignature = { numerator: 6, denominator }
  const revised = candidate(project, { kind: 'timeSignature', timeSignature })

  timeSignature.numerator = 0
  timeSignature.denominator = 3

  expect(revised.song.timeSignature).toEqual({ numerator: 6, denominator })
  expect(validateProject(revised)).toEqual([])
})

test('isola as configurações de impressão recebidas do rascunho', () => {
  const project = freeze(projectWithSong(makeSong([[['F']]])))
  const settings = { ...project.printSettings, chordFontPt: 18 }
  settings.orientation = 'landscape'
  const revised = candidate(project, { kind: 'print', settings })

  settings.orientation = 'portrait'
  settings.chordFontPt = 0

  expect(revised.printSettings).toEqual({ ...project.printSettings, orientation: 'landscape', chordFontPt: 18 })
  expect(validateProject(revised)).toEqual([])
})

test('rejeita a troca de identidade em uma substituição de seção', () => {
  const project = freeze(projectWithSong(makeSong([[['F']]])))
  const [section] = project.song.sections
  const before = structuredClone(project)
  const result = buildCandidate(project, {
    kind: 'replaceSection', sectionId: section.id, section: { ...section, id: 'outra-seção' },
  })

  expect(result).toMatchObject({ ok: false, issues: [{ sectionId: section.id, path: 'song.sections[0].id' }] })
  expect(project).toEqual(before)
})

test('monta uma fórmula válida a partir de uma classe com getters', () => {
  class CompoundMeter {
    get numerator() { return 6 }
    get denominator() { return 8 }
  }
  const project = projectWithSong(makeSong([[[{ symbol: 'F', duration: { numerator: 1, denominator: 3 } }]]]))
  const revised = candidate(project, { kind: 'timeSignature', timeSignature: new CompoundMeter() })

  expect(revised.song.timeSignature).toEqual({ numerator: 6, denominator: 8 })
  expect(revised.song.sections[0].measures[0].events[0]).toMatchObject({ duration: { numerator: 2, denominator: 3 } })
  expect(validateProject(revised)).toEqual([])
})

test.each(['insertSection', 'replaceSection'] as const)('preserva os campos musicais herdados em %s', kind => {
  const project = projectWithSong(makeSong([[['F']]]))
  const sectionId = kind === 'insertSection' ? 'draft-section' : project.song.sections[0].id
  const chord = { id: 'draft-chord', kind: 'chord' as const, symbol: 'D', duration: { numerator: 1, denominator: 3 }, annotation: 'Tema' }
  const repeat = { id: 'draft-repeat', kind: 'repeat' as const }
  const measures = [
    { id: 'draft-measure', events: [chord] },
    { id: 'draft-repeat-measure', events: [repeat] },
  ]
  const editableFields = { id: sectionId, name: 'Refrão', annotation: 'Duas vezes' }
  const section = withInheritedGetters({
    ...editableFields,
    measures: [
      withInheritedGetters({
        id: 'draft-measure',
        events: [withInheritedGetters({ ...chord, duration: withInheritedGetters(chord.duration) })],
      }),
      withInheritedGetters({ id: 'draft-repeat-measure', events: [withInheritedGetters(repeat)] }),
    ],
  })
  const edit = kind === 'insertSection' ? { kind, index: 0, section } : { kind, sectionId, section }
  const revised = candidate(project, edit)

  expect(revised.song.sections[0]).toEqual({ ...editableFields, measures })
  expect(validateProject(revised)).toEqual([])
})

test('preserva propriedades herdadas do estilo de um acorde com ID especial', () => {
  const project = projectWithSong(makeSong([[['F']]]))
  const [section] = project.song.sections
  const [measure] = section.measures
  const [f] = measure.events
  const appearance = { color: '#ff0000', bold: false, underline: true }
  const revised = candidate(project, {
    kind: 'replaceSection',
    sectionId: section.id,
    section: { ...section, measures: [{ ...measure, events: [{ ...f, id: '__proto__' }] }] },
    chordStyles: { ['__proto__']: withInheritedGetters(appearance) },
  })

  expect(revised.presentation.chords['__proto__']).toEqual(appearance)
  expect(revised.presentation.chords['constructor']).toBeUndefined()
})

test('preserva configurações de impressão herdadas', () => {
  const project = projectWithSong(makeSong([[['F']]]))
  const settings = { ...project.printSettings, orientation: 'landscape', chordFontPt: 18, showDurations: true } as const
  const revised = candidate(project, { kind: 'print', settings: withInheritedGetters(settings) })

  expect(revised.printSettings).toEqual(settings)
  expect(validateProject(revised)).toEqual([])
})

test('preserva lineBreakBefore em insertSection e replaceSection', () => {
  const song = makeSong([[['C'], ['G']]])
  const [section] = song.sections
  const [c, g] = section.measures
  const project = freeze(projectWithSong(song))
  const broken = { ...section, measures: [c, { ...g, lineBreakBefore: true as const }] }

  const replaced = candidate(project, { kind: 'replaceSection', sectionId: section.id, section: broken })
  expect(replaced.song.sections[0].measures[1].lineBreakBefore).toBe(true)

  const inserted = candidate(project, {
    kind: 'insertSection',
    index: 1,
    section: { id: 'bridge', name: 'Ponte', measures: [
      { id: 'b1', events: [{ id: 'bc1', kind: 'chord', symbol: 'Am' }] },
      { id: 'b2', events: [{ id: 'bc2', kind: 'chord', symbol: 'F' }], lineBreakBefore: true },
    ] },
  })
  expect(inserted.song.sections[1].measures[1].lineBreakBefore).toBe(true)
})

test('mantém linhas válidas ao remover, esvaziar, reordenar e transferir compassos', () => {
  const base = makeSong([[['A'], ['B'], ['C'], ['D'], ['E']], [['F']]])
  const [introBase, chorus] = base.sections
  const [a, b, c, d, e] = introBase.measures
  const intro = {
    ...introBase,
    measures: [a, b, { ...c, lineBreakBefore: true as const }, d, { ...e, lineBreakBefore: true as const }],
  }
  const project = freeze(projectWithSong({ ...base, sections: [intro, chorus] }))

  // Remover início da linha 2 (C) promove D para início da linha 2
  const afterRemoveStart = removeMeasurePreservingLines(intro.measures, 2)
  expect(afterRemoveStart).toEqual([a, b, { ...d, lineBreakBefore: true }, { ...e, lineBreakBefore: true }])

  // Remover o único compasso restante da linha 2 (D) faz a linha desaparecer
  const afterEmptyLine = removeMeasurePreservingLines(afterRemoveStart, 2)
  expect(afterEmptyLine).toEqual([a, b, { ...e, lineBreakBefore: true }])

  // Remover primeiro compasso da seção quando ele forma uma linha sozinho omite a marca do novo primeiro
  const afterRemoveFirst = removeMeasurePreservingLines([a, { ...b, lineBreakBefore: true }], 0)
  expect(afterRemoveFirst).toEqual([b])
  expect(afterRemoveFirst[0]).not.toHaveProperty('lineBreakBefore')

  // Reordenar preserva a distribuição das linhas nas posições existentes
  const reordered = moveMeasurePreservingLines(intro.measures, 2, 1)
  expect(reordered).toEqual([
    a,
    c,
    { ...b, lineBreakBefore: true },
    d,
    { ...e, lineBreakBefore: true },
  ])
  expect(reordered[1]).not.toHaveProperty('lineBreakBefore')

  // Transferir início de linha (C) para o fim de outra seção promove D e entra na última linha do destino
  const transferred = candidate(project, {
    kind: 'moveMeasure',
    measureId: c.id,
    toSectionId: chorus.id,
    toIndex: chorus.measures.length,
  })
  expect(transferred.song.sections[0].measures).toEqual([
    a,
    b,
    { ...d, lineBreakBefore: true },
    { ...e, lineBreakBefore: true },
  ])
  expect(transferred.song.sections[1].measures).toEqual([chorus.measures[0], c])
  expect(transferred.song.sections[1].measures[1]).not.toHaveProperty('lineBreakBefore')
  expect(validateProject(transferred)).toEqual([])

  // Reordenar na mesma seção via moveMeasure preserva a distribuição das linhas
  const sameSectionMoved = candidate(project, {
    kind: 'moveMeasure',
    measureId: c.id,
    toSectionId: intro.id,
    toIndex: 1,
  })
  expect(sameSectionMoved.song.sections[0].measures).toEqual([
    a,
    c,
    { ...b, lineBreakBefore: true },
    d,
    { ...e, lineBreakBefore: true },
  ])
})
