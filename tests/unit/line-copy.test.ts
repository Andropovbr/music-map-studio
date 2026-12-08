import { describe, expect, it, vi } from 'vitest'
import { buildCandidate } from '../../src/application/editor/edits'
import {
  copyCountErrorMessage,
  maximumCopyCount,
  parseCopyCount,
  prepareLineCopies,
} from '../../src/application/editor/line-copy'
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
import { duplicateLineStatus } from '../../src/features/song-editor/line-copy-status'
import { projectWithSong } from '../fixtures/project'
import { makeSong } from '../fixtures/song'

const repeatWork = vi.hoisted(() => ({ projections: 0, comparisons: 0, impactSequences: 0 }))

vi.mock(import('../../src/domain/music/repeats'), async importOriginal => {
  const actual = await importOriginal()
  return {
    ...actual,
    effectiveChord(chord: Parameters<typeof actual.effectiveChord>[0]) {
      repeatWork.projections++
      return actual.effectiveChord(chord)
    },
    sameEffectiveChords(...sequences: Parameters<typeof actual.sameEffectiveChords>) {
      repeatWork.comparisons++
      return actual.sameEffectiveChords(...sequences)
    },
    resolveRepeats(...args: Parameters<typeof actual.resolveRepeats>) {
      const resolved = actual.resolveRepeats(...args)
      repeatWork.impactSequences += new Set(resolved.values()).size
      return resolved
    },
  }
})

function measureRepeatWork(prepare: () => Preparation) {
  repeatWork.projections = 0
  repeatWork.comparisons = 0
  repeatWork.impactSequences = 0
  const change = prepared(prepare())
  return { change, ...repeatWork }
}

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
  it('produz um novo anúncio após cada duplicação da mesma linha', () => {
    const song = songFromNotation('[Intro]\nC |')
    const [section] = song.sections
    const [measure] = section.measures
    const initial = createSession(projectWithSong(song))
    const newId = idGenerator()

    const firstChange = prepared(prepareLineCopies(initial, section.id, measure.id, 1, newId))
    const first = value(applyPrepared(initial, firstChange, false))
    const secondChange = prepared(prepareLineCopies(first, section.id, measure.id, 1, newId))
    const second = value(applyPrepared(first, secondChange, false))

    const firstStatus = duplicateLineStatus(first.current.song, section.id)
    const secondStatus = duplicateLineStatus(second.current.song, section.id)
    expect(firstStatus).not.toBe(secondStatus)
    expect(firstStatus).toBe('Linha duplicada. A seção 1 (Intro) agora tem 2 compassos.')
    expect(secondStatus).toBe('Linha duplicada. A seção 1 (Intro) agora tem 3 compassos.')
  })

  it('distingue seções com o mesmo nome e a mesma quantidade de compassos', () => {
    const song = songFromNotation('[Refrão]\nC | C |\n[Refrão]\nG | G |')
    const [first, second] = song.sections

    expect(duplicateLineStatus(song, first.id)).not.toBe(duplicateLineStatus(song, second.id))
  })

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

  it.each([256, 2048])('evita reprojetar a origem compartilhada ao copiar uma linha com %i repetições', repeatCount => {
    const song = songFromNotation(`[Intro]\n${'C@1/32 '.repeat(128)}|\n${'% | '.repeat(repeatCount)}`)
    const [intro] = song.sections
    const session = createSession(projectWithSong(song))

    const { change, projections, comparisons, impactSequences } = measureRepeatWork(() =>
      prepareLineCopies(session, intro.id, intro.measures[1].id, 20, idGenerator()),
    )

    const added = change.candidate.song.sections[0].measures.slice(intro.measures.length)
    expect(added).toHaveLength(20 * repeatCount)
    expect(added.every(measure => measure.events[0].kind === 'repeat')).toBe(true)
    expect(added.filter(measure => measure.lineBreakBefore)).toHaveLength(20)
    expect(change.repeatImpacts).toEqual([])
    expect.soft(projections, 'projeções na preparação das cópias').toBe(0)
    expect.soft(comparisons, 'comparações na cópia e na avaliação de impactos').toBe(1)
    expect(impactSequences, 'uma sequência efetiva por versão avaliada').toBe(2)
  })

  it.each([
    { finalDuration: '1/2', firstCopiedKind: 'repeat' },
    { finalDuration: '1/4', firstCopiedKind: 'chord' },
  ])('compara uma vez as origens entre seções quando a cópia começa com $firstCopiedKind', ({ finalDuration, firstCopiedKind }) => {
    const repeatCount = 64
    const song = songFromNotation(`[Intro]\nC@1/2 E |\n[Verso]\n${'% | '.repeat(repeatCount)}C@${finalDuration} E |\n% |`)
    const [intro, verso] = song.sections
    const [sourceMeasure] = intro.measures
    const [sourceChord, secondChord] = sourceMeasure.events
    if (sourceChord.kind !== 'chord') throw new Error('Esperava um acorde explícito na origem.')
    const origin = { ...sourceChord, annotation: 'Tema' }
    const appearance = { color: '#116633', bold: true }
    const session = createSession({
      ...projectWithSong({
        ...song,
        sections: [{ ...intro, measures: [{ ...sourceMeasure, events: [origin, secondChord] }] }, verso],
      }),
      presentation: { chords: createAppearanceMap({ [origin.id]: appearance }), sections: createAppearanceMap() },
    })

    for (const copies of [1, 20]) {
      const { change, projections, comparisons, impactSequences } = measureRepeatWork(() =>
        prepareLineCopies(session, verso.id, verso.measures[0].id, copies, idGenerator()),
      )
      const applied = value(applyPrepared(session, change, false))
      const updated = applied.current.song.sections[1].measures
      const lineLength = repeatCount + 1

      expect(updated).toHaveLength(verso.measures.length + lineLength * copies)
      expect(updated.at(-1)).toEqual(verso.measures.at(-1))
      expect(change.repeatImpacts).toEqual([])
      for (let start = lineLength; start < updated.length - 1; start += lineLength) {
        const first = updated[start]
        expect(first.lineBreakBefore).toBe(true)
        expect(first.events[0].kind).toBe(firstCopiedKind)
        expect(updated[start + 1].events[0].kind).toBe('repeat')
        if (firstCopiedKind === 'chord') {
          expect(first.events).toMatchObject([
            { kind: 'chord', symbol: 'C', duration: { numerator: 1, denominator: 2 }, annotation: 'Tema' },
            { kind: 'chord', symbol: 'E' },
          ])
          expect(first.events[0].id).not.toBe(origin.id)
          expect(applied.current.presentation.chords[first.events[0].id]).toEqual(appearance)
        }
      }

      expect.soft(projections, `${copies} cópias, dois acordes por origem`).toBe(4)
      expect.soft(comparisons, `${copies} cópias, um par na cópia e dois pares de impacto`).toBe(3)
      expect.soft(impactSequences, `${copies} cópias, duas sequências efetivas por versão avaliada`).toBe(4)
    }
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

  it('fixa N = 1 e N = 3 cópias com IDs únicos, equivalência musical e Desfazer/Refazer em lote único', () => {
    const song = songFromNotation('[Intro]\nC@1/3 E |\n% | % | G@2 |\n% |')
    const [intro] = song.sections
    const [line1Measure, line2First, line2Second, line2Third, line3Measure] = intro.measures
    const [cEvent, eEvent] = line1Measure.events
    const [gEvent] = line2Third.events
    if (cEvent.kind !== 'chord' || eEvent.kind !== 'chord' || gEvent.kind !== 'chord') {
      throw new Error('Esperava acordes explícitos na fixture.')
    }

    const baseProject = projectWithSong({
      ...song,
      sections: [{
        ...intro,
        measures: [
          { ...line1Measure, events: [{ ...cEvent, annotation: 'Ataque' }, eEvent] },
          line2First,
          line2Second,
          { ...line2Third, events: [{ ...gEvent, annotation: 'Final' }] },
          line3Measure,
        ],
      }],
    })
    const session = createSession(freeze({
      ...baseProject,
      presentation: {
        chords: createAppearanceMap({
          [cEvent.id]: { color: '#aa1122', bold: true },
          [gEvent.id]: { underline: true },
        }),
        sections: createAppearanceMap(),
      },
    }))
    const originalResolved = resolveRepeats(session.current.song)
    const originalLineResolved = [line2First, line2Second, line2Third].map(measure =>
      originalResolved.get(measure.events[0].id) ?? measure.events,
    )

    const singleApplied = value(applyPrepared(
      session,
      prepared(prepareLineCopies(session, intro.id, line2First.id, 1, idGenerator('n1'))),
      false,
    ))
    expect(formatNotation(singleApplied.current.song.sections)).toBe(
      '[Intro]\nC@1/3 E |\n% | % | G@2 |\nC@1/3 E | % | G@2 |\n% |',
    )

    const batchChange = prepared(prepareLineCopies(session, intro.id, line2First.id, 3, idGenerator('n3')))
    expect(batchChange.repeatImpacts).toEqual([])
    const batchApplied = value(applyPrepared(session, batchChange, false))
    const [updatedIntro] = batchApplied.current.song.sections

    expect(formatNotation([updatedIntro])).toBe(
      '[Intro]\nC@1/3 E |\n% | % | G@2 |\nC@1/3 E | % | G@2 |\nC@1/3 E | % | G@2 |\nC@1/3 E | % | G@2 |\n% |',
    )
    expect(updatedIntro.measures.slice(0, 4)).toEqual(session.current.song.sections[0].measures.slice(0, 4))
    expect(updatedIntro.measures.at(-1)).toEqual(line3Measure)

    const batchResolved = resolveRepeats(batchApplied.current.song)
    for (let copyIndex = 0; copyIndex < 3; copyIndex++) {
      const start = 4 + copyIndex * 3
      const copyMeasures = updatedIntro.measures.slice(start, start + 3)
      expect(copyMeasures[0].lineBreakBefore).toBe(true)
      expect(copyMeasures[1].lineBreakBefore).toBeUndefined()
      expect(copyMeasures[2].lineBreakBefore).toBeUndefined()

      expect(copyMeasures[0].events).toMatchObject([
        { kind: 'chord', symbol: 'C', duration: parseDuration('1/3'), annotation: 'Ataque' },
        { kind: 'chord', symbol: 'E' },
      ])
      expect(batchApplied.current.presentation.chords[copyMeasures[0].events[0].id]).toEqual({
        color: '#aa1122',
        bold: true,
      })
      expect(copyMeasures[1].events).toMatchObject([{ kind: 'repeat' }])
      expect(batchResolved.get(copyMeasures[1].events[0].id)).toEqual(originalLineResolved[1])
      expect(copyMeasures[2].events).toMatchObject([
        { kind: 'chord', symbol: 'G', duration: parseDuration('2'), annotation: 'Final' },
      ])
      expect(batchApplied.current.presentation.chords[copyMeasures[2].events[0].id]).toEqual({
        underline: true,
      })
    }

    const allIds = updatedIntro.measures.flatMap(measure => [
      measure.id,
      ...measure.events.map(event => event.id),
    ])
    expect(new Set(allIds).size).toBe(allIds.length)

    const undone = undo(batchApplied)
    expect(undone.current).toEqual(session.current)
    const redone = redo(undone)
    expect(redone.current).toEqual(batchApplied.current)
  })

  it('rejeita contagem vazia, zero, negativa, fracionária e acima do limite sem consumir IDs', () => {
    expect(maximumCopyCount).toBe(20)
    for (const invalidText of ['', '   ', '0', '-1', '-10', '1.5', '2,5', '21', '100', 'abc', '1e2']) {
      expect(parseCopyCount(invalidText)).toBeUndefined()
    }
    expect(parseCopyCount('1')).toBe(1)
    expect(parseCopyCount(' 3 ')).toBe(3)
    expect(parseCopyCount('20')).toBe(20)

    const song = songFromNotation('[Intro]\nC |')
    const [intro] = song.sections
    const [firstMeasure] = intro.measures
    const session = createSession(freeze(projectWithSong(song)))

    let generatedIds = 0
    const trackedNewId = () => {
      generatedIds += 1
      return `copy-${generatedIds}`
    }

    for (const invalidCount of [Number(''), Number.NaN, 0, -1, 1.5, maximumCopyCount + 1]) {
      expect(prepareLineCopies(session, intro.id, firstMeasure.id, invalidCount, trackedNewId)).toEqual({
        kind: 'invalid',
        issues: [{
          code: 'invalid-copy-count',
          message: copyCountErrorMessage,
          sectionId: intro.id,
          measureId: firstMeasure.id,
        }],
      })
    }
    expect(generatedIds).toBe(0)

    const maxApplied = value(applyPrepared(
      session,
      prepared(prepareLineCopies(session, intro.id, firstMeasure.id, maximumCopyCount, trackedNewId)),
      false,
    ))
    expect(maxApplied.current.song.sections[0].measures).toHaveLength(1 + maximumCopyCount)
  })
})
