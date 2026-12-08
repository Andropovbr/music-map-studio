import type { Diagnostic, Result } from '../../domain/music/diagnostics'
import { scaleDuration } from '../../domain/music/duration'
import { memoizeRepeatComparison, resolveRepeats, sameEffectiveChords, type EffectiveChord } from '../../domain/music/repeats'
import type { Measure, SongDocument } from '../../domain/music/song'
import { createAppearanceMap } from '../../domain/presentation/presentation'
import { validateProject, type Project } from '../document/project'

export type Session = Readonly<{
  current: Project
  undo: readonly Project[]
  redo: readonly Project[]
  revision: symbol
}>

export type RepeatImpact = Readonly<{
  eventId: string
  sectionId: string
  measureId: string
  before: readonly EffectiveChord[]
  after: readonly EffectiveChord[]
  possiblePreviousEventId?: string
}>

export type ReplacementLoss = Readonly<{
  sectionId: string
  measureId?: string
  eventId?: string
  properties: readonly ('annotation' | 'appearance')[]
}>

const preparedChangeBrand = Symbol()

export type PreparedChange = Readonly<{
  [preparedChangeBrand]: true
  baseRevision: symbol
  candidate: Project
  losses: readonly ReplacementLoss[]
  repeatImpacts: readonly RepeatImpact[]
}>

export type Preparation =
  | Readonly<{ kind: 'invalid'; issues: readonly Diagnostic[] }>
  | Readonly<{ kind: 'unchanged' }>
  | Readonly<{ kind: 'prepared'; change: PreparedChange }>

const historyLimit = 50
const issuedChanges = new WeakSet<PreparedChange>()

function freezeTree<T extends object>(value: T): Readonly<T> {
  if (Object.isFrozen(value)) return value
  for (const child of Object.values(value)) {
    if (child !== null && typeof child === 'object') freezeTree(child)
  }
  return Object.freeze(value)
}

function snapshotProject(source: Project): Project {
  const project = structuredClone(source)
  return freezeTree({
    ...project,
    presentation: {
      chords: createAppearanceMap(project.presentation.chords),
      sections: createAppearanceMap(project.presentation.sections),
    },
  })
}

function nextSession(current: Project, undo: Project[], redo: Project[]): Session {
  return Object.freeze({ current, undo: Object.freeze(undo), redo: Object.freeze(redo), revision: Symbol() })
}

export function createSession(project: Project): Session {
  return nextSession(snapshotProject(project), [], [])
}

function sameContent(left: unknown, right: unknown): boolean {
  if (left === right) return true
  if (Array.isArray(left)) {
    return Array.isArray(right) && left.length === right.length
      && left.every((item, index) => sameContent(item, right[index]))
  }
  if (left === null || right === null || typeof left !== 'object' || typeof right !== 'object' || Array.isArray(right)) {
    return false
  }

  const leftEntries = Object.entries(left).filter(([, value]) => value !== undefined)
  const rightEntries = Object.entries(right).filter(([, value]) => value !== undefined)
  const rightValues = new Map(rightEntries)
  return leftEntries.length === rightEntries.length && leftEntries.every(([key, value]) =>
    rightValues.has(key) && sameContent(value, rightValues.get(key)),
  )
}

function sameMeasureStructure(left: Measure, right: Measure): boolean {
  return left.id === right.id && left.events.length === right.events.length
    && left.events.every((event, index) => event.id === right.events[index].id && event.kind === right.events[index].kind)
}

function sameStructure(left: SongDocument, right: SongDocument): boolean {
  return left.sections.length === right.sections.length && left.sections.every((section, sectionIndex) => {
    const other = right.sections[sectionIndex]
    return section.id === other.id && section.measures.length === other.measures.length
      && section.measures.every((measure, measureIndex) => sameMeasureStructure(measure, other.measures[measureIndex]))
  })
}

function sameRepeatContent(
  before: readonly EffectiveChord[],
  after: readonly EffectiveChord[],
  beforeUnit: number,
  afterUnit: number,
): boolean {
  if (beforeUnit === afterUnit) return sameEffectiveChords(before, after)

  const converted: EffectiveChord[] = []
  for (const chord of before) {
    if (chord.duration === undefined) {
      converted.push(chord)
      continue
    }
    const duration = scaleDuration(chord.duration, beforeUnit, afterUnit)
    if (duration === undefined) return false
    converted.push({ symbol: chord.symbol, duration })
  }
  return sameEffectiveChords(converted, after)
}

function compareRepeats(
  current: SongDocument,
  candidate: SongDocument,
  possibleRepeatSources?: ReadonlyMap<string, readonly string[]>,
): RepeatImpact[] {
  const previousRepeats = resolveRepeats(current)
  // New repeats can only have an impact when a text edit matched them to a previous repeat.
  const nextRepeats = resolveRepeats(candidate, eventId =>
    previousRepeats.has(eventId) || possibleRepeatSources?.has(eventId) === true,
  )
  const impacts: RepeatImpact[] = []
  const compareContent = memoizeRepeatComparison<EffectiveChord>((before, after) =>
    sameRepeatContent(before, after, current.timeSignature.denominator, candidate.timeSignature.denominator),
  )

  for (const section of candidate.sections) {
    for (const measure of section.measures) {
      const [event] = measure.events
      if (event.kind !== 'repeat') continue

      const before = previousRepeats.get(event.id)
      const after = nextRepeats.get(event.id)
      if (after === undefined) continue
      const location = { eventId: event.id, sectionId: section.id, measureId: measure.id }

      if (before !== undefined) {
        if (!compareContent(before, after)) {
          impacts.push({ ...location, before, after })
        }
        continue
      }

      for (const possiblePreviousEventId of possibleRepeatSources?.get(event.id) ?? []) {
        const possibleBefore = previousRepeats.get(possiblePreviousEventId)
        if (possibleBefore !== undefined && !compareContent(possibleBefore, after)) {
          impacts.push({ ...location, before: possibleBefore, after, possiblePreviousEventId })
        }
      }
    }
  }
  return impacts
}

export function prepareCandidate(
  session: Session,
  candidate: Project,
  options?: {
    textReplacement?: boolean
    losses?: readonly ReplacementLoss[]
    possibleRepeatSources?: ReadonlyMap<string, readonly string[]>
  },
): Preparation {
  const issues = validateProject(candidate)
  if (issues.length > 0) return { kind: 'invalid', issues }
  if (sameContent(session.current, candidate)) return { kind: 'unchanged' }

  const snapshot = snapshotProject(candidate)
  const repeatImpacts = options?.textReplacement || !sameStructure(session.current.song, snapshot.song)
    ? compareRepeats(session.current.song, snapshot.song, options?.possibleRepeatSources)
    : []
  const change = freezeTree({
    [preparedChangeBrand]: true as const,
    baseRevision: session.revision,
    candidate: snapshot,
    losses: structuredClone(options?.losses ?? []),
    repeatImpacts,
  })
  issuedChanges.add(change)
  return { kind: 'prepared', change }
}

export function applyPrepared(session: Session, change: PreparedChange, confirmed: boolean): Result<Session> {
  if (!issuedChanges.has(change)) {
    return {
      ok: false,
      issues: [{ code: 'invalid-prepared-change', message: 'Prepare a alteração novamente antes de aplicar.' }],
    }
  }
  if (change.baseRevision !== session.revision) {
    return {
      ok: false,
      issues: [{ code: 'stale-revision', message: 'O projeto mudou. Revise a alteração novamente antes de aplicar.' }],
    }
  }
  if (!confirmed && (change.losses.length > 0 || change.repeatImpacts.length > 0)) {
    return {
      ok: false,
      issues: [{ code: 'confirmation-required', message: 'Confirme os impactos antes de aplicar a alteração.' }],
    }
  }
  const history = [...session.undo, session.current].slice(-historyLimit)
  return { ok: true, value: nextSession(change.candidate, history, []) }
}

export function undo(session: Session): Session {
  const previous = session.undo.at(-1)
  if (previous === undefined) return session
  return nextSession(previous, session.undo.slice(0, -1), [...session.redo, session.current])
}

export function redo(session: Session): Session {
  const next = session.redo.at(-1)
  if (next === undefined) return session
  return nextSession(next, [...session.undo, session.current], session.redo.slice(0, -1))
}
