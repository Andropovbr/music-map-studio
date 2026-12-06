import { describe, expect, it } from 'vitest'
import type { Project } from '../../src/application/document/project'
import { buildCandidate, type ProjectEdit } from '../../src/application/editor/edits'
import {
  applyPrepared,
  createSession,
  prepareCandidate,
  redo,
  undo,
  type Preparation,
  type PreparedChange,
  type Session,
} from '../../src/application/editor/revisions'
import type { Result } from '../../src/domain/music/diagnostics'
import { parseDuration } from '../../src/domain/music/duration'
import type { MeasureEvent } from '../../src/domain/music/song'
import { createAppearanceMap } from '../../src/domain/presentation/presentation'
import { projectWithSong } from '../fixtures/project'
import { makeSong } from '../fixtures/song'

function value<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(JSON.stringify(result.issues))
  return result.value
}

function prepared(result: Preparation): PreparedChange {
  if (result.kind !== 'prepared') throw new Error(JSON.stringify(result))
  return result.change
}

function prepareEdit(session: Session, edit: ProjectEdit): PreparedChange {
  return prepared(prepareCandidate(session, value(buildCandidate(session.current, edit))))
}

function withoutMeasure(project: Project, index: number): Project {
  const [section] = project.song.sections
  return value(buildCandidate(project, {
    kind: 'replaceSection',
    sectionId: section.id,
    section: { ...section, measures: section.measures.filter((_, measureIndex) => measureIndex !== index) },
  }))
}

describe('revisões do editor', () => {
  it('valida o resultado final da edição composta', () => {
    const session = createSession(projectWithSong(makeSong([[['A']]])))
    const [section] = session.current.song.sections
    const overCapacity = makeSong([[[
      { symbol: 'A', duration: parseDuration('3') },
      { symbol: 'D', duration: parseDuration('2') },
      'F',
    ]]]).sections[0]
    const candidate = value(buildCandidate(session.current, {
      kind: 'replaceSection', sectionId: section.id, section: overCapacity,
    }))

    expect(prepareCandidate(session, candidate)).toMatchObject({
      kind: 'invalid',
      issues: [{ code: 'measure-over-capacity', sectionId: section.id, measureId: section.measures[0].id }],
    })
    expect(session.current.song.sections[0].measures[0].events).toHaveLength(1)
    expect(session.undo).toHaveLength(0)

    const atCapacity = makeSong([[[
      { symbol: 'A', duration: parseDuration('3') },
      { symbol: 'D', duration: parseDuration('1') },
      'F',
    ]]]).sections[0]
    const change = prepareEdit(session, { kind: 'replaceSection', sectionId: section.id, section: atCapacity })
    const applied = value(applyPrepared(session, change, false))
    expect(applied.current.song.sections[0]).toEqual(atCapacity)
    expect(applied.undo).toEqual([session.current])
  })

  it('valida também os mapas de aparência e os ajustes de impressão', () => {
    const session = createSession(projectWithSong(makeSong([[['A']]])))
    const candidate: Project = {
      ...session.current,
      presentation: { ...session.current.presentation, chords: createAppearanceMap({ missing: { bold: true } }) },
      printSettings: { ...session.current.printSettings, annotationFontPt: 0 },
    }

    expect(prepareCandidate(session, candidate)).toMatchObject({
      kind: 'invalid',
      issues: [
        { code: 'invalid-appearance-reference', eventId: 'missing' },
        { code: 'invalid-print-font-size', path: 'printSettings.annotationFontPt' },
      ],
    })
  })

  it('propaga a mudança de predecessor pela cadeia de repetições entre seções', () => {
    const session = createSession(projectWithSong(makeSong([[['A'], ['D'], ['%']], [['%']]])))
    const change = prepared(prepareCandidate(session, withoutMeasure(session.current, 1)))

    expect(change.repeatImpacts).toMatchObject([
      {
        eventId: 'section-1-measure-3-event-1', sectionId: 'section-1', measureId: 'section-1-measure-3',
        before: [{ symbol: 'D' }], after: [{ symbol: 'A' }],
      },
      {
        eventId: 'section-2-measure-1-event-1', sectionId: 'section-2', measureId: 'section-2-measure-1',
        before: [{ symbol: 'D' }], after: [{ symbol: 'A' }],
      },
    ])
    expect(applyPrepared(session, change, false)).toMatchObject({ ok: false })
    expect(session.current.song.sections[0].measures).toHaveLength(3)
    expect(session.undo).toHaveLength(0)
    expect(session.redo).toHaveLength(0)
    const applied = value(applyPrepared(session, change, true))
    expect(applied.current.song.sections[0].measures).toHaveLength(2)
    expect(undo(applied).current).toEqual(session.current)
    expect(redo(undo(applied)).current).toEqual(applied.current)
  })

  it('detecta impacto ao inserir um compasso ou reordenar seções', () => {
    const session = createSession(projectWithSong(makeSong([[['A']], [['D']], [['%']]])))
    const [section] = session.current.song.sections
    const [measure] = section.measures
    const inserted = prepareEdit(session, {
      kind: 'replaceSection', sectionId: 'section-2', section: {
        ...session.current.song.sections[1],
        measures: [...session.current.song.sections[1].measures, {
          ...measure, id: 'inserted-measure', events: [{ id: 'inserted-chord', kind: 'chord', symbol: 'E' }],
        }],
      },
    })
    const reordered = prepareEdit(session, { kind: 'moveSection', sectionId: 'section-2', toIndex: 2 })

    expect(inserted.repeatImpacts).toMatchObject([{ before: [{ symbol: 'D' }], after: [{ symbol: 'E' }] }])
    expect(reordered.repeatImpacts).toMatchObject([{ before: [{ symbol: 'D' }], after: [{ symbol: 'A' }] }])
  })

  it.each<{ operation: string; event: MeasureEvent; symbol: string }>([
    { operation: 'substitui a ocorrência', event: { kind: 'chord', id: 'new-chord', symbol: 'E' }, symbol: 'E' },
    { operation: 'troca o tipo', event: { kind: 'repeat', id: 'section-1-measure-2-event-1' }, symbol: 'A' },
  ])('detecta impactos quando $operation dentro do mesmo compasso', ({ event, symbol }) => {
    const session = createSession(projectWithSong(makeSong([[['A'], ['D'], ['%'], ['%']]])))
    const [section] = session.current.song.sections
    const [first, predecessor, ...repeats] = section.measures
    const change = prepareEdit(session, {
      kind: 'replaceSection', sectionId: section.id,
      section: { ...section, measures: [first, { ...predecessor, events: [event] }, ...repeats] },
    })

    expect(change.repeatImpacts).toMatchObject([
      { eventId: 'section-1-measure-3-event-1', before: [{ symbol: 'D' }], after: [{ symbol }] },
      { eventId: 'section-1-measure-4-event-1', before: [{ symbol: 'D' }], after: [{ symbol }] },
    ])
    expect(applyPrepared(session, change, false)).toMatchObject({ ok: false })
  })

  it('detecta impactos ao reordenar ocorrências em um compasso', () => {
    const session = createSession(projectWithSong(makeSong([[['A', 'D'], ['%']]])))
    const [section] = session.current.song.sections
    const [predecessor, repeat] = section.measures
    const [first, second] = predecessor.events
    const change = prepareEdit(session, {
      kind: 'replaceSection', sectionId: section.id,
      section: { ...section, measures: [{ ...predecessor, events: [second, first] }, repeat] },
    })

    expect(change.repeatImpacts).toMatchObject([
      { before: [{ symbol: 'A' }, { symbol: 'D' }], after: [{ symbol: 'D' }, { symbol: 'A' }] },
    ])
  })

  it('aplica edição pontual quando ID e tipo da ocorrência são preservados', () => {
    const session = createSession(projectWithSong(makeSong([[['A'], ['%']]])))
    const [section] = session.current.song.sections
    const [predecessor, repeat] = section.measures
    const change = prepareEdit(session, {
      kind: 'replaceSection', sectionId: section.id,
      section: {
        ...section,
        measures: [{ ...predecessor, events: [{ kind: 'chord', id: predecessor.events[0].id, symbol: 'E' }] }, repeat],
      },
    })

    expect(change.repeatImpacts).toEqual([])
    expect(applyPrepared(session, change, false).ok).toBe(true)
  })

  it('compara durações explícitas efetivas em uma substituição textual', () => {
    const session = createSession(projectWithSong(makeSong([[['A', { symbol: 'D', duration: parseDuration('1/3') }], ['%']]])))
    const candidate = projectWithSong(makeSong([[['A', { symbol: 'D', duration: parseDuration('2/3') }], ['%']]]))
    const change = prepared(prepareCandidate(session, candidate, { textReplacement: true }))

    expect(change.repeatImpacts).toMatchObject([{
      before: [{ symbol: 'A' }, { symbol: 'D', duration: { numerator: 1, denominator: 3 } }],
      after: [{ symbol: 'A' }, { symbol: 'D', duration: { numerator: 2, denominator: 3 } }],
    }])
    expect(applyPrepared(session, change, false)).toMatchObject({ ok: false })
  })

  it('aplica mudança estrutural entre predecessores musicalmente equivalentes', () => {
    const session = createSession(projectWithSong(makeSong([[
      [{ symbol: 'A', duration: parseDuration('0.5'), annotation: 'primeira' }],
      [{ symbol: 'A', duration: parseDuration('2/4'), annotation: 'segunda' }],
      ['%'],
    ]])))
    const change = prepared(prepareCandidate(session, withoutMeasure(session.current, 1)))

    expect(change.repeatImpacts).toEqual([])
    expect(applyPrepared(session, change, false).ok).toBe(true)
  })

  it('rejeita repetição sobrevivente sem predecessor', () => {
    const session = createSession(projectWithSong(makeSong([[['A'], ['%']]])))

    expect(prepareCandidate(session, withoutMeasure(session.current, 0))).toMatchObject({
      kind: 'invalid', issues: [{ code: 'repeat-without-predecessor', eventId: 'section-1-measure-2-event-1' }],
    })
  })

  it('converte a unidade da fórmula sem pedir confirmação de repetição', () => {
    const session = createSession(projectWithSong(makeSong([[[{ symbol: 'A', duration: parseDuration('1/3') }], ['%']]])))
    const change = prepareEdit(session, { kind: 'timeSignature', timeSignature: { numerator: 6, denominator: 8 } })

    expect(change.repeatImpacts).toEqual([])
    const applied = value(applyPrepared(session, change, false))
    expect(applied.current.song.sections[0].measures[0].events[0]).toMatchObject({ duration: { numerator: 2, denominator: 3 } })
  })

  it('reconhece o mesmo conteúdo com frações normalizadas e mapas reordenados', () => {
    const first = 'section-1-measure-1-event-1'
    const second = 'section-1-measure-1-event-2'
    const original = projectWithSong(makeSong([[[{ symbol: 'A', duration: parseDuration('1/2') }, 'D']]]))
    const session = createSession({
      ...original,
      presentation: { ...original.presentation, chords: createAppearanceMap({ [first]: { color: '#ffffff', bold: true }, [second]: { underline: true } }) },
    })
    const candidate = projectWithSong(makeSong([[[{ symbol: 'A', duration: parseDuration('2/4') }, 'D']]]))

    expect(prepareCandidate(session, session.current)).toEqual({ kind: 'unchanged' })
    expect(prepareCandidate(session, {
      ...candidate,
      presentation: { ...candidate.presentation, chords: createAppearanceMap({ [second]: { underline: true }, [first]: { bold: true, color: '#ffffff' } }) },
    })).toEqual({ kind: 'unchanged' })
    expect(undo(session)).toBe(session)
    expect(redo(session)).toBe(session)
  })

  it('exige confirmação para perda de personalização por ocorrência', () => {
    const session = createSession(projectWithSong(makeSong([[[{ symbol: 'F', annotation: 'primeiro' }, 'F']]])))
    const losses = [{ sectionId: 'section-1', measureId: 'section-1-measure-1', eventId: 'section-1-measure-1-event-1', properties: ['annotation'] as const }]
    const change = prepared(prepareCandidate(session, projectWithSong(makeSong([[['F']]])), { textReplacement: true, losses }))

    expect(change.losses).toEqual(losses)
    expect(applyPrepared(session, change, false)).toMatchObject({ ok: false })
    expect(value(applyPrepared(session, change, true)).undo).toEqual([session.current])
  })

  it('preserva a revisão preparada quando o rascunho de origem é alterado', () => {
    const session = createSession(projectWithSong(makeSong([[['A']]])))
    const section = session.current.song.sections[0]
    const event = { kind: 'chord' as const, id: '__proto__', symbol: 'D' }
    const appearance = { color: '#abcdef' }
    const candidate: Project = {
      ...session.current,
      song: { ...session.current.song, sections: [{ ...section, measures: [{ ...section.measures[0], events: [event] }] }] },
      presentation: { ...session.current.presentation, chords: createAppearanceMap({ ['__proto__']: appearance }) },
    }
    const change = prepared(prepareCandidate(session, candidate))
    event.symbol = '%'
    appearance.color = 'inválida'

    const applied = value(applyPrepared(session, change, false))
    expect(applied.current.song.sections[0].measures[0].events[0]).toMatchObject({ id: '__proto__', symbol: 'D' })
    expect(applied.current.presentation.chords['__proto__']).toEqual({ color: '#abcdef' })
    expect(applied.current.presentation.chords.constructor).toBeUndefined()
  })

  it('recusa aplicar uma cópia da revisão preparada com outro candidato', () => {
    const session = createSession(projectWithSong(makeSong([[['A']]])))
    const change = prepareEdit(session, { kind: 'metadata', title: 'Título preparado' })
    const edited = { ...change, candidate: projectWithSong(makeSong([[[]]])) }

    expect(applyPrepared(session, edited, true)).toMatchObject({ ok: false })
    expect(session.undo).toHaveLength(0)
    expect(value(applyPrepared(session, change, false)).current.song.title).toBe('Título preparado')
  })

  it('recusa omitir impactos de uma mudança que exige confirmação', () => {
    const session = createSession(projectWithSong(makeSong([[['A'], ['D'], ['%']]])))
    const change = prepared(prepareCandidate(session, withoutMeasure(session.current, 1)))
    const edited = { ...change, repeatImpacts: [] }

    expect(applyPrepared(session, edited, false)).toMatchObject({ ok: false })
    expect(session.current.song.sections[0].measures).toHaveLength(3)
    expect(value(applyPrepared(session, change, true)).current.song.sections[0].measures).toHaveLength(2)
  })

  it('recusa uma revisão antiga mesmo após Desfazer ou Refazer', () => {
    const session = createSession(projectWithSong(makeSong([[['A'], ['D'], ['%']]])))
    const pending = prepared(prepareCandidate(session, withoutMeasure(session.current, 1)))
    const edited = value(applyPrepared(session, prepareEdit(session, { kind: 'metadata', title: 'Novo título' }), false))
    const transit = prepareEdit(edited, { kind: 'metadata', title: 'Outro título' })
    const undone = undo(edited)
    const redone = redo(undone)

    expect(undone.current).toEqual(session.current)
    expect(redone.current).toEqual(edited.current)
    expect(applyPrepared(edited, pending, true)).toMatchObject({ ok: false })
    expect(applyPrepared(undone, pending, true)).toMatchObject({ ok: false })
    expect(applyPrepared(redone, transit, true)).toMatchObject({ ok: false })
  })

  it('mantém as 50 versões anteriores e descarta Refazer ao iniciar outro ramo', () => {
    const initial = projectWithSong(makeSong([[[{ symbol: 'F', annotation: 'Ponte', duration: parseDuration('1/3') }]]]))
    const [section] = initial.song.sections
    const firstId = section.measures[0].events[0].id
    let session = createSession({
      ...initial,
      presentation: { chords: createAppearanceMap({ [firstId]: { bold: true } }), sections: createAppearanceMap({ [section.id]: { color: '#abcdef' } }) },
    })
    for (let edit = 1; edit <= 50; edit++) {
      session = value(applyPrepared(session, prepareEdit(session, { kind: 'metadata', title: `Versão ${edit}` }), false))
    }
    const printable = prepareEdit(session, { kind: 'print', settings: { ...session.current.printSettings, chordFontPt: 20 } })
    session = value(applyPrepared(session, printable, false))
    expect(session.undo).toHaveLength(50)
    expect(undo(session).current.printSettings.chordFontPt).toBe(14)
    expect(redo(undo(session)).current.printSettings.chordFontPt).toBe(20)

    for (let edit = 0; edit < 50; edit++) session = undo(session)
    expect(session.current.song.title).toBe('Versão 1')
    expect(session.current.song.sections).toEqual(initial.song.sections)
    expect(session.current.presentation.chords[firstId]).toEqual({ bold: true })
    expect(session.current.presentation.sections[section.id]).toEqual({ color: '#abcdef' })
    expect(undo(session)).toBe(session)

    const branch = prepareEdit(session, { kind: 'metadata', title: 'Outro caminho' })
    session = value(applyPrepared(session, branch, false))
    expect(session.redo).toHaveLength(0)
    expect(undo(session).current.song.title).toBe('Versão 1')
  })
})
