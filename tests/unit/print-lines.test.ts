import { expect, test } from 'vitest'
import type { Project } from '../../src/application/document/project'
import { effectiveChord, resolveRepeats } from '../../src/domain/music/repeats'
import type { Measure } from '../../src/domain/music/song'
import { createAppearanceMap, type ChordAppearance, type PrintSettings } from '../../src/domain/presentation/presentation'
import { projectPrintLines } from '../../src/features/printing/print-lines'
import { encodeProject } from '../../src/infrastructure/persistence/project-json'
import { projectWithSong } from '../fixtures/project'
import { makeSong, type EventInput } from '../fixtures/song'

type Line = readonly (readonly EventInput[])[]

function projectFromLines(...sections: (readonly Line[])[]): Project {
  const song = makeSong(sections.map(lines => lines.flat()))
  return projectWithSong({
    ...song,
    sections: song.sections.map((section, index) => {
      let offset = 0
      const measures = sections[index].flatMap(line => {
        const start = offset
        offset += line.length
        return section.measures.slice(start, offset).map((measure, index) =>
          start > 0 && index === 0 ? { ...measure, lineBreakBefore: true as const } : measure,
        )
      })
      return { ...section, measures }
    }),
  })
}

function repeatCounts(project: Project, showAllLines = false) {
  return projectPrintLines(project, { showAllLines }).map(({ groups }) => groups.map(group => group.repeatCount))
}

function readEffectiveMeasures(project: Project) {
  const repeats = resolveRepeats(project.song)
  return (measures: readonly Measure[]) => measures.map(({ events }) =>
    events.flatMap(event => {
      if (event.kind === 'chord') return [effectiveChord(event)]
      const resolved = repeats.get(event.id)
      if (resolved === undefined) throw new Error(`Unresolved repeat ${event.id}`)
      return resolved
    }),
  )
}

const repeatedLine: Line = [['D'], ['A/E'], ['G'], ['%']]
const one = { numerator: 1, denominator: 1 }
const two = { numerator: 2, denominator: 1 }
const c1 = { symbol: 'C', duration: one }
const c2 = { symbol: 'C', duration: two }

test('usa a primeira linha e numera todas as ocorrências, inclusive o % depois do grupo', () => {
  const project = projectFromLines(
    [repeatedLine, repeatedLine, repeatedLine, repeatedLine, [['%']]],
    [[['G']]],
  )
  const [intro, next] = project.song.sections
  const [first, second] = projectPrintLines(project, { showAllLines: false })

  expect(first.section).toBe(intro)
  expect(second.section).toBe(next)
  expect(first.groups).toEqual([
    { measures: intro.measures.slice(0, 4), repeatCount: 4, firstMeasureNumber: 1, lastMeasureNumber: 16 },
    { measures: intro.measures.slice(16), repeatCount: 1, firstMeasureNumber: 17, lastMeasureNumber: 17 },
  ])
  expect(first.groups[0].measures[0]).toBe(intro.measures[0])
  expect(readEffectiveMeasures(project)(first.groups[1].measures)).toEqual([[{ symbol: 'G' }]])
  expect(second.groups).toEqual([
    { measures: next.measures, repeatCount: 1, firstMeasureNumber: 1, lastMeasureNumber: 1 },
  ])
})

test('limita os grupos a linhas adjacentes da mesma seção, inclusive com nomes iguais', () => {
  const c: Line = [['C']]
  const base = projectFromLines([c, c, [['F']], c], [c, c])
  const project = {
    ...base,
    song: { ...base.song, sections: base.song.sections.map(section => ({ ...section, name: 'Verso' })) },
  }
  const projected = projectPrintLines(project, { showAllLines: false })

  expect(repeatCounts(project)).toEqual([[2, 1, 1], [2]])
  expect(projected[0].section).toBe(project.song.sections[0])
  expect(projected[1].section).toBe(project.song.sections[1])
})

test('mantém uma única linha explícita mesmo com compassos suficientes para várias fileiras visuais', () => {
  const project = projectFromLines([Array.from({ length: 24 }, () => ['C'])])
  const [section] = project.song.sections
  const [result] = projectPrintLines(project, { showAllLines: false })

  expect(result.groups).toEqual([
    { measures: section.measures, repeatCount: 1, firstMeasureNumber: 1, lastMeasureNumber: 24 },
  ])
})

test('restaura cada linha na ordem original no modo expandido e preserva o JSON v1 e os IDs', () => {
  const project = projectFromLines([repeatedLine, repeatedLine, [['%']]], [repeatedLine])
  const encoded = encodeProject(project)
  projectPrintLines(project, { showAllLines: false })
  const [first, second] = projectPrintLines(project, { showAllLines: true })
  const [intro, next] = project.song.sections

  expect(first.groups).toEqual([
    { measures: intro.measures.slice(0, 4), repeatCount: 1, firstMeasureNumber: 1, lastMeasureNumber: 4 },
    { measures: intro.measures.slice(4, 8), repeatCount: 1, firstMeasureNumber: 5, lastMeasureNumber: 8 },
    { measures: intro.measures.slice(8), repeatCount: 1, firstMeasureNumber: 9, lastMeasureNumber: 9 },
  ])
  expect(second.groups).toEqual([
    { measures: next.measures, repeatCount: 1, firstMeasureNumber: 1, lastMeasureNumber: 4 },
  ])
  first.groups.flatMap(group => group.measures).forEach((measure, index) => {
    expect(measure).toBe(intro.measures[index])
  })
  expect(encodeProject(project)).toBe(encoded)
  expect(JSON.parse(encoded).schemaVersion).toBe(1)
})

test('compara os % no contexto original, inclusive com predecessor na seção anterior', () => {
  const verseLine: Line = [['%'], ['%'], ['G']]
  const base = projectFromLines([[['C'], ['%']]], [verseLine, verseLine, [['%']], [['%']]])
  const project = {
    ...base,
    song: {
      ...base.song,
      sections: base.song.sections.map((section, index) => ({ ...section, name: ['Intro', 'Verso'][index] })),
    },
  }
  const readEffective = readEffectiveMeasures(project)
  const original = project.song.sections.map(section => readEffective(section.measures))
  const [intro, verse] = projectPrintLines(project, { showAllLines: false })

  const c = [{ symbol: 'C' }]
  const g = [{ symbol: 'G' }]
  expect(original).toEqual([[c, c], [c, c, g, g, g, g, g, g]])
  expect(verse.groups).toMatchObject([
    { repeatCount: 1, firstMeasureNumber: 1, lastMeasureNumber: 3 },
    { repeatCount: 1, firstMeasureNumber: 4, lastMeasureNumber: 6 },
    { repeatCount: 2, firstMeasureNumber: 7, lastMeasureNumber: 8 },
  ])
  const expanded = [intro, verse].map(({ groups }) => groups.flatMap(({ measures, repeatCount }) => {
    const line = readEffective(measures)
    return Array.from({ length: repeatCount }, () => line).flat()
  }))
  expect(expanded).toEqual(original)
})

test('agrupa linhas só de % usando o conteúdo da seção anterior', () => {
  const repeats: Line = [['%'], ['%']]
  const project = projectFromLines([[[c1, { symbol: 'G', duration: two }], ['%']]], [repeats, repeats])
  const [, secondSection] = projectPrintLines(project, { showAllLines: false })

  expect(secondSection.groups).toEqual([
    {
      measures: project.song.sections[1].measures.slice(0, 2),
      repeatCount: 2,
      firstMeasureNumber: 1,
      lastMeasureNumber: 4,
    },
  ])
})

test('distingue cifra explícita de % mesmo quando soam igual e agrupa cadeias equivalentes', () => {
  const project = projectFromLines([[['C']], [['%']], [['%']], [['%']]])

  expect(repeatCounts(project)).toEqual([[1, 3]])
})

test('distingue a duração efetiva de % com a mesma cifra', () => {
  const line: Line = [['%'], [c2]]
  const project = projectFromLines([[[c1]]], [line, line, line])

  expect(repeatCounts(project)).toEqual([[1], [1, 2]])
})

test('ignora nota e aparência da origem de % ao comparar seu som', () => {
  const line: Line = [['%'], [c1]]
  const base = projectFromLines([[[{ ...c1, annotation: 'Solo' }]], line, line])
  const sourceId = base.song.sections[0].measures[0].events[0].id
  const project = {
    ...base,
    presentation: {
      ...base.presentation,
      chords: createAppearanceMap({ [sourceId]: { color: '#112233', bold: true, underline: true } }),
    },
  }

  expect(repeatCounts(project)).toEqual([[1, 2]])
})

test.each<{ name: string; left: Line; right: Line; counts: number[] }>([
  { name: 'duração ausente e explícita', left: [['C']], right: [[c1]], counts: [1, 1] },
  { name: 'durações explícitas diferentes', left: [[c1]], right: [[c2]], counts: [1, 1] },
  { name: 'compassos parciais iguais', left: [[c1]], right: [[c1]], counts: [2] },
  { name: 'limites dos compassos com a mesma contagem', left: [[c1, 'D'], ['E']], right: [[c1], ['D', 'E']], counts: [1, 1] },
  { name: 'um compasso ou dois', left: [[c1, { ...c1, symbol: 'D' }]], right: [[c1], [{ ...c1, symbol: 'D' }]], counts: [1, 1] },
  { name: 'ordem dos acordes', left: [['C', 'D']], right: [['D', 'C']], counts: [1, 1] },
])('compara $name', ({ left, right, counts }) => {
  expect(repeatCounts(projectFromLines([left, right]))).toEqual([counts])
})

test.each([
  { left: undefined, right: '', counts: [2] },
  { left: undefined, right: ' ', counts: [1, 1] },
  { left: 'Solo', right: 'Refrão', counts: [1, 1] },
  { left: 'Solo', right: 'Solo ', counts: [1, 1] },
])('compara anotações $left e $right', ({ left, right, counts }) => {
  const project = projectFromLines([
    [['G', { symbol: 'C', annotation: left }]],
    [['G', { symbol: 'C', annotation: right }]],
  ])

  expect(repeatCounts(project)).toEqual([counts])
})

test.each<{ name: string; left?: ChordAppearance; right: ChordAppearance; counts: number[] }>([
  { name: 'cor ausente e definida', right: { color: '#aabbcc' }, counts: [1, 1] },
  { name: 'cores diferentes', left: { color: '#aabbcc' }, right: { color: '#112233' }, counts: [1, 1] },
  { name: 'caixa do hexadecimal', left: { color: '#AabbCC' }, right: { color: '#aabbcc' }, counts: [2] },
  { name: 'negrito ausente e falso', right: { bold: false }, counts: [1, 1] },
  { name: 'negrito verdadeiro e falso', left: { bold: true }, right: { bold: false }, counts: [1, 1] },
  { name: 'sublinhado ausente e falso', right: { underline: false }, counts: [2] },
  { name: 'sublinhado falso e verdadeiro', left: { underline: false }, right: { underline: true }, counts: [1, 1] },
])('compara aparência por ID com $name', ({ left, right, counts }) => {
  const base = projectFromLines([[['G', 'C']], [['G', 'C']]])
  const [first, second] = base.song.sections[0].measures
  const project = {
    ...base,
    presentation: {
      ...base.presentation,
      chords: createAppearanceMap({ [first.events[1].id]: left, [second.events[1].id]: right }),
    },
  }

  expect(repeatCounts(project)).toEqual([counts])
})

test.each<Partial<PrintSettings>>([
  { showDurations: true },
  { colorMode: 'monochrome' },
  { orientation: 'landscape' },
  { showDurations: true, colorMode: 'monochrome', orientation: 'landscape' },
])('mantém os dois modos de projeção com configurações %j', settings => {
  const base = projectFromLines([[['C']], [[c1]], [[c2]], [[c2]], [[c2]], [[c2]]])
  const measures = base.song.sections[0].measures
  const chords = createAppearanceMap<ChordAppearance>({
    [measures[4].events[0].id]: { color: '#112233' },
    [measures[5].events[0].id]: { color: '#112233' },
  })
  const project = {
    ...base,
    presentation: { ...base.presentation, chords },
    printSettings: { ...base.printSettings, ...settings },
  }

  expect(repeatCounts(project)).toEqual([[1, 1, 2, 2]])
  expect(repeatCounts(project, true)).toEqual([[1, 1, 1, 1, 1, 1]])
})

test('mantém uma seção sem compassos com uma lista de grupos vazia', () => {
  const project = projectFromLines([])

  expect(projectPrintLines(project, { showAllLines: false })).toEqual([
    { section: project.song.sections[0], groups: [] },
  ])
})
