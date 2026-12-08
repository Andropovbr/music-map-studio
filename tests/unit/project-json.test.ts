import { expect, test, vi } from 'vitest'
import { createProject, type Project } from '../../src/application/document/project'
import { decodeProject, encodeProject } from '../../src/infrastructure/persistence/project-json'
import { projectWithSong } from '../fixtures/project'
import { makeSong } from '../fixtures/song'

const literalInAnnotation = 'Toque o tema em "numerator": 9007199254740990.1\nDepois repita.'
const measurePath = 'song.sections[0].measures[0]'
const eventPath = `${measurePath}.events[0]`

test('round_trip_v1_preserva_projeto', () => {
  const firstChord = { symbol: 'F', duration: { numerator: 1, denominator: 3 }, annotation: literalInAnnotation }
  const song = makeSong([[[firstChord, 'F'], ['%']]])
  const [section] = song.sections
  const [chord] = section.measures[0].events
  const base = projectWithSong(song)
  const project: Project = {
    ...base,
    song: {
      ...song,
      title: 'Always',
      artist: 'Intérprete',
      key: 'F',
      sections: [{ ...section, annotation: 'Ponte\nFinal' }],
    },
    presentation: {
      chords: { [chord.id]: { color: '#FF0000', bold: true, underline: true } },
      sections: { [section.id]: { color: '#00AABB', bold: false } },
    },
    printSettings: {
      ...base.printSettings,
      orientation: 'landscape',
      margins: 'narrow',
      chordFontPt: 17.5,
      showDurations: true,
      colorMode: 'monochrome',
    },
  }

  const encoded = encodeProject(project)

  expect(decodeProject(encoded)).toEqual({ ok: true, value: project })
  expect(JSON.parse(encoded).song.sections[0].measures[0].events[1]).not.toHaveProperty('duration')
})

test('exporta apenas o projeto atual', () => {
  const project = createProject('song')
  const withHistory = { ...project, undo: [createProject('other')], redo: [], revision: 'revision' }

  expect(JSON.parse(encodeProject(withHistory))).toEqual(project)
})

test('rejeita JSON malformado e localiza a versão incompatível', () => {
  const project = createProject('song')

  expect(decodeProject('{')).toMatchObject({ ok: false, issues: [expect.objectContaining({ path: '$' })] })
  expect(decodeProject(JSON.stringify({ ...project, schemaVersion: 2 }))).toMatchObject({
    ok: false, issues: [expect.objectContaining({ path: 'schemaVersion' })],
  })
})

test('rejeita invariantes musicais e referências inválidas com diagnósticos localizados', () => {
  const longChord = { symbol: 'F', duration: { numerator: 5, denominator: 1 } }
  const song = makeSong([[[longChord], [], ['D']], [], [['A']]])
  const [section] = song.sections
  const [first, empty, third] = section.measures
  const sectionWithDuplicate = { ...section, measures: [first, empty, { ...third, id: first.id }] }
  const project = {
    ...projectWithSong(song),
    song: { ...song, sections: [sectionWithDuplicate, ...song.sections.slice(1)] },
    presentation: { chords: { missing: { bold: true } }, sections: {} },
  }

  expect(decodeProject(JSON.stringify(project))).toMatchObject({
    ok: false,
    issues: expect.arrayContaining([
      expect.objectContaining({ code: 'measure-over-capacity', measureId: first.id, path: measurePath }),
      expect.objectContaining({ code: 'empty-measure', measureId: empty.id }),
      expect.objectContaining({ code: 'duplicate-id', measureId: first.id }),
      expect.objectContaining({ code: 'empty-section', sectionId: song.sections[1].id }),
      expect.objectContaining({ code: 'invalid-appearance-reference', path: 'presentation.chords["missing"]' }),
    ]),
  })
})

test.each([
  ['schemaVersion', '"1"'],
  ['song.timeSignature.numerator', '9007199254740990.1'],
  ['song.timeSignature.numerator', '9007199254740992'],
  ['song.timeSignature.numerator', '"4"'],
  ['song.timeSignature.denominator', '4.0'],
  ['song.timeSignature.denominator', '4e0'],
  ['song.timeSignature.denominator', '3'],
  [`${eventPath}.duration.numerator`, '9007199254740990.1'],
  [`${eventPath}.duration.numerator`, '9007199254740992'],
  [`${eventPath}.duration.numerator`, '"2"'],
  [`${eventPath}.duration.denominator`, '9007199254740992'],
  [`${eventPath}.duration.denominator`, '0'],
  [`${eventPath}.duration.denominator`, '-1'],
])('rejeita o literal %s = %s', (path, literal) => {
  const duration = { numerator: 2, denominator: 4 }
  const song = makeSong([[[{ symbol: 'F', duration }]]])
  const project = projectWithSong(song)
  const field = path.slice(path.lastIndexOf('.') + 1)
  const marker = 'literal-original'
  const records: Record<string, unknown> = { schemaVersion: project, numerator: song.timeSignature, denominator: song.timeSignature }
  const record = path.includes('.duration.') ? duration : records[field]
  const source = JSON.stringify(project, function (key, value: unknown) {
    return key === field && this === record ? marker : value
  }).replace(JSON.stringify(marker), literal)

  expect(decodeProject(source)).toMatchObject({ ok: false, issues: [expect.objectContaining({ path })] })
})

test('reduz a duração 2/4 e aceita o maior inteiro seguro na fórmula', () => {
  const song = makeSong([[[{ symbol: 'F', duration: { numerator: 2, denominator: 4 } }]]], {
    numerator: Number.MAX_SAFE_INTEGER, denominator: 4,
  })

  expect(decodeProject(JSON.stringify(projectWithSong(song)))).toMatchObject({
    ok: true,
    value: {
      song: {
        timeSignature: { numerator: Number.MAX_SAFE_INTEGER, denominator: 4 },
        sections: [{ measures: [{ events: [{ duration: { numerator: 1, denominator: 2 } }] }] }],
      },
    },
  })
})

test.each([
  ['song.title', '"title":""', '"title":null'],
  [`${eventPath}.kind`, '"kind":"chord"', '"kind":"skip"'],
  [`${eventPath}.annotation`, '"annotation":"nota"', '"annotation":false'],
  ['presentation.chords', '"chords":{"section-1-measure-1-event-1":{"bold":true}}', '"chords":[]'],
  ['presentation.chords["section-1-measure-1-event-1"].bold', '"bold":true', '"bold":"true"'],
  ['printSettings.showDurations', '"showDurations":false', '"showDurations":0'],
  ['printSettings.chordFontPt', '"chordFontPt":14', '"chordFontPt":"14"'],
])('rejeita campos com tipo inválido em %s', (path, original, replacement) => {
  const song = makeSong([[[{ symbol: 'F', annotation: 'nota' }]]])
  const [chord] = song.sections[0].measures[0].events
  const project = { ...projectWithSong(song), presentation: { chords: { [chord.id]: { bold: true } }, sections: {} } }
  const source = JSON.stringify(project).replace(original, replacement)

  expect(decodeProject(source)).toMatchObject({ ok: false, issues: [expect.objectContaining({ path })] })
})

test('rejeita objetos no lugar da lista de seções', () => {
  const base = createProject('song')
  const project = { ...base, song: { ...base.song, sections: {} } }

  expect(decodeProject(JSON.stringify(project))).toMatchObject({
    ok: false, issues: [expect.objectContaining({ path: 'song.sections' })],
  })
})

test.each([
  ['symbol', 'F'],
  ['annotation', 'Tocar o tema'],
  ['duration', { numerator: '2', denominator: 4 }],
])('rejeita o campo de acorde %s em uma repetição', (field, value) => {
  const song = makeSong([[['F'], ['%']]])
  const [section] = song.sections
  const [first, repeated] = section.measures
  const [repeat] = repeated.events
  const invalidRepeat = { ...repeated, events: [{ ...repeat, [field]: value }] }
  const project = projectWithSong({ ...song, sections: [{ ...section, measures: [first, invalidRepeat] }] })

  expect(decodeProject(JSON.stringify(project))).toMatchObject({
    ok: false,
    issues: [expect.objectContaining({ path: `song.sections[0].measures[1].events[0].${field}` })],
  })
})

test('protege os mapas de aparência com IDs que são nomes de propriedades herdadas', () => {
  const song = makeSong([[['F']]])
  const [section] = song.sections
  const [measure] = section.measures
  const [chord] = measure.events
  const specialMeasure = { ...measure, events: [{ ...chord, id: '__proto__' }] }
  const specialSection = { ...section, id: 'constructor', measures: [specialMeasure] }
  const project = {
    ...projectWithSong(song),
    song: { ...song, sections: [specialSection] },
    presentation: { chords: { ['__proto__']: { bold: true } }, sections: { constructor: { color: '#ff0000' } } },
  }

  const decoded = decodeProject(JSON.stringify(project))

  expect(decoded).toEqual({ ok: true, value: project })
  if (!decoded.ok) return
  const { chords, sections } = decoded.value.presentation
  expect(Object.getPrototypeOf(chords)).toBeNull()
  expect(Object.getPrototypeOf(sections)).toBeNull()
  expect(chords['constructor']).toBeUndefined()
  expect(sections['__proto__']).toBeUndefined()
})

test('diagnostica quando o leitor JSON não oferece o literal original', () => {
  const source = JSON.stringify(createProject('song'))
  const parse = JSON.parse
  const legacyParser = vi.spyOn(JSON, 'parse').mockImplementation((text, reviver) =>
    parse(text, function (key, value) { return reviver?.call(this, key, value) ?? value }),
  )

  const decoded = (() => {
    try {
      return decodeProject(source)
    } finally {
      legacyParser.mockRestore()
    }
  })()

  expect(decoded).toMatchObject({ ok: false, issues: [expect.objectContaining({ code: 'missing-json-number-source' })] })
})

test('lê projeto V1 sem marca e preserva lineBreakBefore válido no round-trip', () => {
  const baseSong = makeSong([[['C'], ['%'], ['G']]])
  const [section] = baseSong.sections
  const [m1, m2, m3] = section.measures

  const legacyProject = projectWithSong(baseSong)
  expect(decodeProject(JSON.stringify(legacyProject))).toEqual({ ok: true, value: legacyProject })

  const brokenProject = projectWithSong({
    ...baseSong,
    sections: [{ ...section, measures: [m1, { ...m2, lineBreakBefore: true }, m3] }],
  })
  const encoded = encodeProject(brokenProject)
  expect(decodeProject(encoded)).toEqual({ ok: true, value: brokenProject })
  const parsed = JSON.parse(encoded)
  expect(parsed.song.sections[0].measures[0]).not.toHaveProperty('lineBreakBefore')
  expect(parsed.song.sections[0].measures[1].lineBreakBefore).toBe(true)
})

test.each([
  ['false', 'false'],
  ['"true"', '"true"'],
  ['1', '1'],
  ['null', 'null'],
])('rejeita lineBreakBefore com tipo ou valor inválido (%s) no caminho JSON', (_label, literal) => {
  const song = makeSong([[['C'], ['%']]])
  const [section] = song.sections
  const [m1, m2] = section.measures
  const project = projectWithSong({
    ...song,
    sections: [{ ...section, measures: [m1, { ...m2, lineBreakBefore: true }] }],
  })
  const source = encodeProject(project).replace('"lineBreakBefore": true', `"lineBreakBefore": ${literal}`)

  expect(decodeProject(source)).toMatchObject({
    ok: false,
    issues: [expect.objectContaining({ path: 'song.sections[0].measures[1].lineBreakBefore' })],
  })
})

test('rejeita lineBreakBefore no primeiro compasso da seção no caminho JSON', () => {
  const song = makeSong([[['C'], ['G']]])
  const [section] = song.sections
  const [m1, m2] = section.measures
  const project = projectWithSong({
    ...song,
    sections: [{ ...section, measures: [{ ...m1, lineBreakBefore: true }, m2] }],
  })

  expect(decodeProject(JSON.stringify(project))).toMatchObject({
    ok: false,
    issues: [expect.objectContaining({ path: 'song.sections[0].measures[0].lineBreakBefore' })],
  })
})
