import {
  effectiveChord, memoizeRepeatComparison, resolveRepeatSources, sameEffectiveChords, type EffectiveChord,
} from '../../domain/music/repeats'
import { measureLines, type ChordEvent, type Measure, type MeasureEvent } from '../../domain/music/song'
import { createAppearanceMap, type ChordAppearance } from '../../domain/presentation/presentation'
import type { Project } from '../document/project'
import { buildCandidate } from './edits'
import { prepareCandidate, type Preparation, type Session } from './revisions'
import { idAllocator, type AllocateId } from './text-edit'

export const maximumCopyCount = 20
export const copyCountErrorMessage = `Informe um número inteiro entre 1 e ${maximumCopyCount} para copiar a linha.`

/**
 * Converte a contagem textual em inteiro válido de 1 a `maximumCopyCount`.
 */
export function parseCopyCount(raw: string): number | undefined {
  const trimmed = raw.trim()
  if (!/^-?\d+$/.test(trimmed)) return undefined
  const count = Number(trimmed)
  return Number.isSafeInteger(count) && count >= 1 && count <= maximumCopyCount ? count : undefined
}

function cloneChordEvent(
  source: ChordEvent,
  allocate: AllocateId,
  existingStyles: Project['presentation']['chords'],
  nextStyles: Record<string, ChordAppearance | undefined>,
): ChordEvent {
  const id = allocate('chord')
  const appearance = existingStyles[source.id]
  if (appearance !== undefined) nextStyles[id] = appearance
  return {
    id,
    kind: 'chord',
    symbol: source.symbol,
    ...(source.duration === undefined ? {} : {
      duration: { numerator: source.duration.numerator, denominator: source.duration.denominator },
    }),
    ...(source.annotation === undefined ? {} : { annotation: source.annotation }),
  }
}

function measureEffectiveSource(
  measure: Measure,
  repeatSources: ReadonlyMap<string, readonly ChordEvent[]>,
): readonly ChordEvent[] | undefined {
  const [first] = measure.events
  if (measure.events.length === 1 && first.kind === 'repeat') {
    return repeatSources.get(first.id)
  }
  if (measure.events.length > 0 && measure.events.every(event => event.kind === 'chord')) {
    return measure.events
  }
  return undefined
}

/**
 * Prepara a inserção de `copies` ocorrências de uma linha explícita logo após a
 * origem, materializando `%` cujo conteúdo efetivo divergir do predecessor na cópia.
 */
export function prepareLineCopies(
  session: Session,
  sectionId: string,
  firstMeasureId: string,
  copies: number,
  newId: () => string,
): Preparation {
  if (!Number.isInteger(copies) || copies < 1 || copies > maximumCopyCount) {
    return {
      kind: 'invalid',
      issues: [{
        code: 'invalid-copy-count',
        message: copyCountErrorMessage,
        sectionId,
        measureId: firstMeasureId,
      }],
    }
  }

  const project = session.current
  const section = project.song.sections.find(item => item.id === sectionId)
  if (section === undefined) {
    return { kind: 'invalid', issues: [{ code: 'section-not-found', message: 'A seção não existe no projeto.', sectionId }] }
  }

  const lines = measureLines(section.measures)
  const sourceLine = lines.find(line => line[0].id === firstMeasureId)
  if (sourceLine === undefined) {
    const existsInSection = section.measures.some(measure => measure.id === firstMeasureId)
    return {
      kind: 'invalid',
      issues: [existsInSection
        ? { code: 'invalid-line-start', message: 'O compasso informado não inicia uma linha.', sectionId, measureId: firstMeasureId }
        : { code: 'measure-not-found', message: 'O compasso não existe no projeto.', sectionId, measureId: firstMeasureId }],
    }
  }

  const repeatSources = resolveRepeatSources(project.song)
  const projections = new WeakMap<readonly ChordEvent[], readonly EffectiveChord[]>()
  function projectSequence(source: readonly ChordEvent[]): readonly EffectiveChord[] {
    const existing = projections.get(source)
    if (existing !== undefined) return existing

    const projected = source.map(effectiveChord)
    projections.set(source, projected)
    return projected
  }
  const compareSources = memoizeRepeatComparison<ChordEvent>((left, right) =>
    sameEffectiveChords(projectSequence(left), projectSequence(right)),
  )
  const { allocate, issues: idIssues } = idAllocator(project, newId)
  const chordStyles = createAppearanceMap<ChordAppearance>()
  const copiedMeasures: Measure[] = []
  let previousChords = measureEffectiveSource(sourceLine[sourceLine.length - 1], repeatSources)

  for (let copyIndex = 0; copyIndex < copies; copyIndex++) {
    for (const [measureOffset, sourceMeasure] of sourceLine.entries()) {
      const [first] = sourceMeasure.events
      let events: MeasureEvent[]

      if (sourceMeasure.events.length === 1 && first.kind === 'repeat') {
        const originalSource = repeatSources.get(first.id)
        if (
          originalSource !== undefined
          && previousChords !== undefined
          && (originalSource === previousChords || compareSources(originalSource, previousChords))
        ) {
          events = [{ id: allocate('repeat'), kind: 'repeat' }]
        } else if (originalSource !== undefined) {
          events = originalSource.map(chord => cloneChordEvent(chord, allocate, project.presentation.chords, chordStyles))
          previousChords = originalSource
        } else {
          events = [{ id: allocate('repeat'), kind: 'repeat' }]
          previousChords = undefined
        }
      } else if (sourceMeasure.events.length > 0 && sourceMeasure.events.every(event => event.kind === 'chord')) {
        events = sourceMeasure.events.map(chord => cloneChordEvent(chord, allocate, project.presentation.chords, chordStyles))
        previousChords = sourceMeasure.events
      } else {
        events = sourceMeasure.events.map(event => event.kind === 'repeat'
          ? { id: allocate('repeat'), kind: 'repeat' }
          : cloneChordEvent(event, allocate, project.presentation.chords, chordStyles))
        previousChords = undefined
      }

      copiedMeasures.push({
        id: allocate('measure'),
        events,
        ...(measureOffset === 0 ? { lineBreakBefore: true as const } : {}),
      })
    }
  }

  if (idIssues.length > 0) return { kind: 'invalid', issues: idIssues }

  const lastSourceMeasure = sourceLine[sourceLine.length - 1]
  const insertAtIndex = section.measures.findIndex(measure => measure.id === lastSourceMeasure.id) + 1
  const measures = [
    ...section.measures.slice(0, insertAtIndex),
    ...copiedMeasures,
    ...section.measures.slice(insertAtIndex),
  ]
  const candidate = buildCandidate(project, {
    kind: 'replaceSection',
    sectionId: section.id,
    section: { ...section, measures },
    chordStyles,
  })
  if (!candidate.ok) return { kind: 'invalid', issues: candidate.issues }
  return prepareCandidate(session, candidate.value)
}
