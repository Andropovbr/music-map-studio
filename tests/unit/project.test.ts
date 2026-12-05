import { expect, test } from 'vitest'
import { createProject, validateProject, type Project } from '../../src/application/document/project'
import { createAppearanceMap, pruneAppearance, type Presentation } from '../../src/domain/presentation/presentation'
import { projectWithSong } from '../fixtures/project'
import { makeSong } from '../fixtures/song'

test('cria projeto válido com versão 1 e impressão A4 por padrão', () => {
  const project = createProject('song')

  expect(project).toEqual({
    schemaVersion: 1,
    song: { id: 'song', title: '', timeSignature: { numerator: 4, denominator: 4 }, sections: [] },
    presentation: { chords: {}, sections: {} },
    printSettings: {
      paper: 'A4',
      orientation: 'portrait',
      margins: 'normal',
      chordFontPt: 14,
      sectionFontPt: 16,
      annotationFontPt: 10,
      showDurations: false,
      colorMode: 'color',
    },
  })
  expect(validateProject(project)).toEqual([])
})

test('isola_estilo_por_id', () => {
  const song = makeSong([[[{ symbol: 'F', annotation: 'Tocar tema do teclado' }, 'F']]])
  const [section] = song.sections
  const [measure] = section.measures
  const [firstF, secondF] = measure.events
  const project = projectWithSong(song)
  const presentation = {
    chords: { [firstF.id]: { color: '#ff0000', bold: true, underline: true } },
    sections: { [section.id]: { color: '#BEEF00', bold: true } },
  }
  const styledProject = { ...project, presentation }

  expect(validateProject(styledProject)).toEqual([])
  expect(styledProject.presentation.chords[secondF.id]).toBeUndefined()
  expect(styledProject.song.sections[0].measures[0].events).toEqual([
    { id: firstF.id, kind: 'chord', symbol: 'F', annotation: 'Tocar tema do teclado' },
    { id: secondF.id, kind: 'chord', symbol: 'F' },
  ])

  const reorderedSong = {
    ...song,
    sections: [{ ...section, measures: [{ ...measure, events: [secondF, firstF] }] }],
  }
  expect(pruneAppearance(reorderedSong, presentation)).toEqual(presentation)
  expect(reorderedSong.sections[0].measures[0].events[1]).toMatchObject({
    id: firstF.id, annotation: 'Tocar tema do teclado',
  })
})

test('preserva_musica_ao_ajustar_impressao', () => {
  const song = makeSong([[['F']]])
  const [chord] = song.sections[0].measures[0].events
  const project = {
    ...projectWithSong(song),
    presentation: { chords: { [chord.id]: { color: '#ff0000' } }, sections: {} },
  }
  const projectWithChangedPrint: Project = {
    ...project,
    printSettings: {
      ...project.printSettings,
      orientation: 'landscape',
      margins: 'narrow',
      chordFontPt: 17.5,
      showDurations: true,
      colorMode: 'monochrome',
    },
  }

  expect(validateProject(projectWithChangedPrint)).toEqual([])
  expect(projectWithChangedPrint.song).toEqual(project.song)
  expect(projectWithChangedPrint.presentation.chords[chord.id]).toEqual({ color: '#ff0000' })
})

test('rejeita_referencia_invalida', () => {
  const song = makeSong([[['F'], ['%']]])
  const [chord] = song.sections[0].measures[0].events
  const [repeat] = song.sections[0].measures[1].events
  const project = projectWithSong(song)
  const invalid = {
    ...project,
    presentation: {
      chords: { missing: { bold: true }, [repeat.id]: { color: '#0000ff' } },
      sections: { [chord.id]: { bold: true } },
    },
    printSettings: { ...project.printSettings, chordFontPt: 0, sectionFontPt: -1, annotationFontPt: Infinity },
  }

  expect(validateProject(invalid)).toEqual(expect.arrayContaining([
    expect.objectContaining({ eventId: 'missing', path: 'presentation.chords["missing"]' }),
    expect.objectContaining({ eventId: repeat.id, path: `presentation.chords["${repeat.id}"]` }),
    expect.objectContaining({ sectionId: chord.id, path: `presentation.sections["${chord.id}"]` }),
    expect.objectContaining({ path: 'printSettings.chordFontPt' }),
    expect.objectContaining({ path: 'printSettings.sectionFontPt' }),
    expect.objectContaining({ path: 'printSettings.annotationFontPt' }),
  ]))
})

test('localiza cores inválidas e agrega diagnósticos musicais', () => {
  const song = makeSong([[['F'], []]])
  const [section] = song.sections
  const [measure, empty] = section.measures
  const [chord] = measure.events
  const project = projectWithSong(song)
  const invalid = {
    ...project,
    presentation: {
      chords: { [chord.id]: { color: '#f00' } },
      sections: { [section.id]: { color: '#0000zz' } },
    },
    printSettings: { ...project.printSettings, chordFontPt: NaN },
  }

  expect(validateProject(invalid)).toEqual(expect.arrayContaining([
    expect.objectContaining({ code: 'empty-measure', measureId: empty.id }),
    expect.objectContaining({ path: `presentation.chords["${chord.id}"].color` }),
    expect.objectContaining({ path: `presentation.sections["${section.id}"].color` }),
    expect.objectContaining({ path: 'printSettings.chordFontPt' }),
  ]))
})

test('rejeita opções de impressão fora do contrato', () => {
  const project = createProject('song')
  const invalid = {
    ...project.printSettings, paper: 'Letter', orientation: 'square', margins: 'wide',
    colorMode: 'sepia', showDurations: 'yes',
  } as unknown as Project['printSettings']

  expect(validateProject({ ...project, printSettings: invalid }).map(issue => issue.path)).toEqual(
    expect.arrayContaining([
      'printSettings.paper', 'printSettings.orientation', 'printSettings.margins',
      'printSettings.colorMode', 'printSettings.showDurations',
    ]),
  )
})

test('limpa_estilos_orfaos', () => {
  const song = makeSong([[['F', 'F']], [['A']]])
  const [intro, chorus] = song.sections
  const [measure] = intro.measures
  const [firstF, secondF] = measure.events
  const [a] = chorus.measures[0].events
  const presentation: Presentation = {
    chords: {
      [firstF.id]: { bold: true },
      [secondF.id]: { color: '#ff0000' },
      [a.id]: { underline: true },
    },
    sections: {
      [intro.id]: { bold: true },
      [chorus.id]: { color: '#0000ff' },
    },
  }
  const songWithoutFirstF = {
    ...song,
    sections: [{ ...intro, measures: [{ ...measure, events: [secondF] }] }],
  }

  expect(pruneAppearance(songWithoutFirstF, presentation)).toEqual({
    chords: { [secondF.id]: { color: '#ff0000' } },
    sections: { [intro.id]: { bold: true } },
  })
  expect(Object.keys(presentation.chords)).toEqual([firstF.id, secondF.id, a.id])
  expect(Object.keys(presentation.sections)).toEqual([intro.id, chorus.id])
})

test('projeto novo fornece mapas esparsos sem valores herdados', () => {
  const { presentation } = createProject('song')

  for (const appearances of [presentation.chords, presentation.sections]) {
    expect(appearances['constructor']).toBeUndefined()
    expect(appearances['__proto__']).toBeUndefined()
  }
})

test('a limpeza preserva estilos com IDs especiais e mantém IDs sem estilo ausentes', () => {
  const song = makeSong([[['F', 'A']], [['D']]])
  const [intro, chorus] = song.sections
  const [measure] = intro.measures
  const [first, second] = measure.events
  const songWithSpecialIds = {
    ...song,
    sections: [
      {
        ...intro,
        id: 'constructor',
        measures: [{ ...measure, events: [{ ...first, id: '__proto__' }, { ...second, id: 'constructor' }] }],
      },
      { ...chorus, id: '__proto__' },
    ],
  }
  const presentation = JSON.parse('{"chords":{"__proto__":{"bold":true}},"sections":{"constructor":{"color":"#ff0000"}}}')
  const pruned = pruneAppearance(songWithSpecialIds, presentation)

  expect(pruned.chords['__proto__']).toEqual({ bold: true })
  expect(pruned.chords['constructor']).toBeUndefined()
  expect(pruned.sections['constructor']).toEqual({ color: '#ff0000' })
  expect(pruned.sections['__proto__']).toBeUndefined()
  expect(JSON.stringify(pruned)).toBe(JSON.stringify(presentation))
})

test('aplica e relê estilos com chaves especiais no formato JSON de apresentação', () => {
  const project = createProject('song')
  const chords = createAppearanceMap(project.presentation.chords)
  const chordId = '__proto__'
  chords[chordId] = { color: '#ff0000' }

  const json = JSON.stringify(chords)
  const reloaded = createAppearanceMap(JSON.parse(json) as Presentation['chords'])

  expect(json).toBe('{"__proto__":{"color":"#ff0000"}}')
  expect(reloaded[chordId]).toEqual({ color: '#ff0000' })
  expect(reloaded['constructor']).toBeUndefined()
  expect(project.presentation.chords[chordId]).toBeUndefined()
})
