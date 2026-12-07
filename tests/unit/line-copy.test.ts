import { describe, expect, it } from 'vitest'
import { buildCandidate } from '../../src/application/editor/edits'
import { prepareLineCopies } from '../../src/application/editor/line-copy'
import {
  applyPrepared,
  createSession,
  prepareCandidate,
  redo,
  undo,
  type Preparation,
  type PreparedChange,
} from '../../src/application/editor/revisions'
import type { Result } from '../../src/domain/music/diagnostics'
import { parseDuration } from '../../src/domain/music/duration'
import { resolveRepeats } from '../../src/domain/music/repeats'
import type { Measure, SongDocument } from '../../src/domain/music/song'
import { formatNotation, parseNotation } from '../../src/domain/notation/notation'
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

function freeze<T>(target: T): T {
  if (target !== null && typeof target === 'object') {
    for (const child of Object.values(target)) freeze(child)
    Object.freeze(target)
  }
  return target
}

function idGenerator(prefix = 'copy') {
  let count = 0
  return () => `${prefix}-${++count}`
}

function songFromNotation(text: string): SongDocument {
  const parsed = value(parseNotation(text))
  return {
    id: 'song',
    title: '',
    timeSignature: { numerator: 4, denominator: 4 },
    sections: parsed.map((section, sectionIndex) => {
      const sectionId = `section-${sectionIndex + 1}`
      return {
        id: sectionId,
        name: section.name,
        measures: section.measures.map((measure, measureIndex) => {
          const measureId = `${sectionId}-measure-${measureIndex + 1}`
          return {
            id: measureId,
            ...(measure.lineBreakBefore ? { lineBreakBefore: true as const } : {}),
            events: measure.events.map((event, eventIndex) => ({
              ...event,
              id: `${measureId}-event-${eventIndex + 1}`,
            })),
          }
        }),
      }
    }),
  }
}

describe('cópia de linha', () => {
  it('materializa % divergente e preserva % posterior com seu ID e resultado', () => {
    const song = songFromNotation('[Intro]\nC |\n% | G |\n% |')
    const [intro] = song.sections
    const [line1Measure, line2Start, line2End, afterRepeat] = intro.measures
    const session = createSession(freeze(projectWithSong(song)))
    const beforeRepeats = resolveRepeats(session.current.song)

    const change = prepared(prepareLineCopies(session, intro.id, line2Start.id, 1, idGenerator()))
    expect(change.repeatImpacts).toEqual([])
    const applied = value(applyPrepared(session, change, false))
    const [updatedIntro] = applied.current.song.sections

    expect(formatNotation([updatedIntro])).toBe('[Intro]\nC |\n% | G |\nC | G |\n% |')
    expect(updatedIntro.measures[0]).toEqual(line1Measure)
    expect(updatedIntro.measures[1]).toEqual(line2Start)
    expect(updatedIntro.measures[2]).toEqual(line2End)
    expect(updatedIntro.measures[3].lineBreakBefore).toBe(true)
    expect(updatedIntro.measures[4].lineBreakBefore).toBeUndefined()
    expect(updatedIntro.measures[5]).toEqual(afterRepeat)

    const afterRepeats = resolveRepeats(applied.current.song)
    expect(afterRepeats.get(afterRepeat.events[0].id)).toEqual(beforeRepeats.get(afterRepeat.events[0].id))
    expect(afterRepeats.get(afterRepeat.events[0].id)).toEqual([{ symbol: 'G' }])
  })

  it('materializa o primeiro % de uma cadeia e mantém o segundo % quando o predecessor coincide', () => {
    const song = songFromNotation('[Intro]\nC@1/3 E |\n% | % | G@2 |')
    const [intro] = song.sections
    const [sourceMeasure, line2Start] = intro.measures
    const [sourceC, sourceE] = sourceMeasure.events
    const line2G = intro.measures[3].events[0]
    if (sourceC.kind !== 'chord' || sourceE.kind !== 'chord' || line2G.kind !== 'chord') {
      throw new Error('Esperava acordes explícitos na fixture.')
    }

    const baseProject = projectWithSong({
      ...song,
      sections: [{
        ...intro,
        measures: [
          { ...sourceMeasure, events: [
            { ...sourceC, annotation: 'Ataque seco' },
            { ...sourceE, annotation: 'Ligado' },
          ] },
          intro.measures[1],
          intro.measures[2],
          { ...intro.measures[3], events: [{ ...line2G, annotation: 'Segurar' }] },
        ],
      }],
    })
    const session = createSession({
      ...baseProject,
      presentation: {
        chords: createAppearanceMap({
          [sourceC.id]: { color: '#aa1122', bold: true },
          [sourceE.id]: { underline: true },
          [line2G.id]: { color: '#2244aa' },
        }),
        sections: createAppearanceMap(),
      },
    })

    const change = prepared(prepareLineCopies(session, intro.id, line2Start.id, 1, idGenerator()))
    const applied = value(applyPrepared(session, change, false))
    const [updatedIntro] = applied.current.song.sections

    expect(formatNotation([updatedIntro])).toBe('[Intro]\nC@1/3 E |\n% | % | G@2 |\nC@1/3 E | % | G@2 |')
    const [copyFirst, copySecond, copyThird] = updatedIntro.measures.slice(4)
    expect(copyFirst.lineBreakBefore).toBe(true)
    expect(copySecond.lineBreakBefore).toBeUndefined()
    expect(copyThird.lineBreakBefore).toBeUndefined()
    expect(copySecond.events).toMatchObject([{ kind: 'repeat' }])
    expect(copySecond.events[0].id).not.toBe(intro.measures[1].events[0].id)

    const [copiedC, copiedE] = copyFirst.events
    const [copiedG] = copyThird.events
    expect(copiedC).toMatchObject({
      kind: 'chord', symbol: 'C', duration: { numerator: 1, denominator: 3 }, annotation: 'Ataque seco',
    })
    expect(copiedE).toMatchObject({ kind: 'chord', symbol: 'E', annotation: 'Ligado' })
    expect(copiedE).not.toHaveProperty('duration')
    expect(copiedG).toMatchObject({
      kind: 'chord', symbol: 'G', duration: { numerator: 2, denominator: 1 }, annotation: 'Segurar',
    })
    expect(applied.current.presentation.chords[copiedC.id]).toEqual({ color: '#aa1122', bold: true })
    expect(applied.current.presentation.chords[copiedE.id]).toEqual({ underline: true })
    expect(applied.current.presentation.chords[copiedG.id]).toEqual({ color: '#2244aa' })
  })

  it('copia literalmente sequência só de % quando o predecessor no ponto de inserção coincide', () => {
    const song = songFromNotation('[Intro]\nC |\n% | % |')
    const [intro] = song.sections
    const [, line2Start, line2Second] = intro.measures
    const session = createSession(projectWithSong(song))

    const change = prepared(prepareLineCopies(session, intro.id, line2Start.id, 1, idGenerator()))
    const applied = value(applyPrepared(session, change, false))
    const [updatedIntro] = applied.current.song.sections

    expect(formatNotation([updatedIntro])).toBe('[Intro]\nC |\n% | % |\n% | % |')
    const [copyFirst, copySecond] = updatedIntro.measures.slice(3)
    expect(copyFirst.lineBreakBefore).toBe(true)
    expect(copyFirst.events[0].kind).toBe('repeat')
    expect(copySecond.events[0].kind).toBe('repeat')
    expect(copyFirst.id).not.toBe(line2Start.id)
    expect(copySecond.id).not.toBe(line2Second.id)
    expect(copyFirst.events[0].id).not.toBe(line2Start.events[0].id)
    expect(copySecond.events[0].id).not.toBe(line2Second.events[0].id)
  })

  it('materializa cadeia entre seções preservando anotações, durações e aparências explícitas', () => {
    const song = songFromNotation('[Intro]\nC@1/2 E |\n% |\n[Verso]\n% | G |')
    const [intro, verso] = song.sections
    const [cEvent, eEvent] = intro.measures[0].events
    if (cEvent.kind !== 'chord' || eEvent.kind !== 'chord') throw new Error('Esperava acordes explícitos.')

    const project = projectWithSong({
      ...song,
      sections: [
        {
          ...intro,
          measures: [
            { ...intro.measures[0], events: [{ ...cEvent, annotation: 'Tema' }, eEvent] },
            intro.measures[1],
          ],
        },
        verso,
      ],
    })
    const session = createSession({
      ...project,
      presentation: {
        chords: createAppearanceMap({ [cEvent.id]: { color: '#116633', bold: true } }),
        sections: createAppearanceMap(),
      },
    })

    const change = prepared(prepareLineCopies(session, verso.id, verso.measures[0].id, 1, idGenerator()))
    const applied = value(applyPrepared(session, change, false))
    const [, updatedVerso] = applied.current.song.sections

    expect(formatNotation([updatedVerso])).toBe('[Verso]\n% | G |\nC@1/2 E | G |')
    const [copiedC, copiedE] = updatedVerso.measures[2].events
    expect(copiedC).toMatchObject({
      kind: 'chord', symbol: 'C', duration: parseDuration('1/2'), annotation: 'Tema',
    })
    expect(copiedE).toMatchObject({ kind: 'chord', symbol: 'E' })
    expect(applied.current.presentation.chords[copiedC.id]).toEqual({ color: '#116633', bold: true })
  })

  it('distingue cifras iguais com durações diferentes ao decidir materialização de %', () => {
    const song = songFromNotation('[Intro]\nC@1/2 |\n% | C@1/4 |\n% | C |')
    const [intro] = song.sections
    const [, line2Start, , line3Start] = intro.measures
    const session = createSession(projectWithSong(song))

    const afterDiffFraction = value(applyPrepared(
      session,
      prepared(prepareLineCopies(session, intro.id, line2Start.id, 1, idGenerator('a'))),
      false,
    ))
    expect(formatNotation(afterDiffFraction.current.song.sections)).toBe(
      '[Intro]\nC@1/2 |\n% | C@1/4 |\nC@1/2 | C@1/4 |\n% | C |',
    )

    const afterUndefinedDuration = value(applyPrepared(
      afterDiffFraction,
      prepared(prepareLineCopies(afterDiffFraction, intro.id, line3Start.id, 1, idGenerator('b'))),
      false,
    ))
    expect(formatNotation(afterUndefinedDuration.current.song.sections)).toBe(
      '[Intro]\nC@1/2 |\n% | C@1/4 |\nC@1/2 | C@1/4 |\n% | C |\nC@1/4 | C |',
    )
  })

  it('não muta a origem, gera IDs distintos, rejeita colisões e revisão obsoleta e restaura IDs no Refazer', () => {
    const base = makeSong([[
      [{ symbol: 'C', annotation: 'Base' }],
      [{ symbol: 'G', duration: parseDuration('1/2'), annotation: 'Fim' }],
    ]])
    const [intro] = base.sections
    const [firstMeasure, secondMeasure] = intro.measures
    const [cEvent] = firstMeasure.events
    const [gEvent] = secondMeasure.events
    const initialProject = freeze({
      ...projectWithSong(base),
      presentation: {
        chords: createAppearanceMap({ [cEvent.id]: { bold: true }, [gEvent.id]: { color: '#ff0000' } }),
        sections: createAppearanceMap({ [intro.id]: { color: '#0055aa' } }),
      },
    })
    const snapshotBefore = structuredClone(initialProject)
    const session = createSession(initialProject)

    expect(prepareLineCopies(session, 'missing-section', firstMeasure.id, 1, idGenerator())).toMatchObject({
      kind: 'invalid',
      issues: [{ code: 'section-not-found' }],
    })
    expect(prepareLineCopies(session, intro.id, secondMeasure.id, 1, idGenerator())).toMatchObject({
      kind: 'invalid',
      issues: [{ sectionId: intro.id, measureId: secondMeasure.id }],
    })
    const collisionResult = prepareLineCopies(session, intro.id, firstMeasure.id, 1, () => cEvent.id)
    expect(collisionResult.kind).toBe('invalid')
    if (collisionResult.kind === 'invalid') {
      expect(collisionResult.issues[0]).toMatchObject({ code: 'duplicate-id' })
    }

    const change = prepared(prepareLineCopies(session, intro.id, firstMeasure.id, 1, idGenerator()))
    const staleOther = value(applyPrepared(
      session,
      prepared(prepareCandidate(session, value(buildCandidate(session.current, { kind: 'metadata', title: 'Alterado' })))),
      false,
    ))
    expect(applyPrepared(staleOther, change, false)).toMatchObject({
      ok: false,
      issues: [{ code: 'stale-revision' }],
    })

    const applied = value(applyPrepared(session, change, false))
    expect(initialProject).toEqual(snapshotBefore)
    expect(session.current).toEqual(snapshotBefore)

    const updatedSection = applied.current.song.sections[0]
    expect(updatedSection.measures.slice(0, 2)).toEqual([firstMeasure, secondMeasure])
    const copiedIds = updatedSection.measures.slice(2).flatMap(measure => [
      measure.id,
      ...measure.events.map(event => event.id),
    ])
    const originalIds = new Set([intro.id, firstMeasure.id, secondMeasure.id, cEvent.id, gEvent.id])
    expect(new Set(copiedIds).size).toBe(copiedIds.length)
    expect(copiedIds.every(id => !originalIds.has(id))).toBe(true)

    const undone = undo(applied)
    expect(undone.current).toEqual(session.current)
    const redone = redo(undone)
    expect(redone.current).toEqual(applied.current)

    // Outra mudança estrutural após a cópia continua pedindo confirmação ao alterar % sobrevivente.
    const songWithRepeat = songFromNotation('[Intro]\nC |\n% | G |\n% |')
    const [repeatIntro] = songWithRepeat.sections
    const baseRepeatSession = createSession(projectWithSong(songWithRepeat))
    const repeatSession = value(applyPrepared(
      baseRepeatSession,
      prepared(prepareLineCopies(
        baseRepeatSession,
        repeatIntro.id,
        repeatIntro.measures[1].id,
        1,
        idGenerator('r'),
      )),
      false,
    ))
    const currentIntro = repeatSession.current.song.sections[0]
    const removedLastCopyMeasure = value(buildCandidate(repeatSession.current, {
      kind: 'replaceSection',
      sectionId: currentIntro.id,
      section: {
        ...currentIntro,
        measures: currentIntro.measures.filter((_, index) => index !== 4),
      },
    }))
    const structuralImpact = prepared(prepareCandidate(repeatSession, removedLastCopyMeasure))
    expect(structuralImpact.repeatImpacts).toMatchObject([{
      eventId: repeatIntro.measures[3].events[0].id,
      before: [{ symbol: 'G' }],
      after: [{ symbol: 'C' }],
    }])
    expect(applyPrepared(repeatSession, structuralImpact, false)).toMatchObject({
      ok: false,
      issues: [{ code: 'confirmation-required' }],
    })
  })
})
