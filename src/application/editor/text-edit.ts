import type { Diagnostic, Result } from '../../domain/music/diagnostics'
import { formatDuration } from '../../domain/music/duration'
import type { Measure, MeasureEvent, Section } from '../../domain/music/song'
import {
  formatNotation,
  parseNotation,
  type NotationEvent,
  type NotationMeasure,
  type NotationSection,
} from '../../domain/notation/notation'
import { createAppearanceMap } from '../../domain/presentation/presentation'
import type { Project } from '../document/project'
import { buildCandidate } from './edits'
import { prepareCandidate, type Preparation, type ReplacementLoss, type Session } from './revisions'

export type TextTarget = { kind: 'append' } | { kind: 'section'; sectionId: string }

type TextKeys = { exact: string; withoutDuration: string }
type Match = { before: number; after: number }
type Range = { beforeStart: number; beforeEnd: number; afterStart: number; afterEnd: number }
type EventPosition<T extends NotationEvent = NotationEvent> = TextKeys & { measure: number; index: number; event: T }

function eventKeys(event: NotationEvent): TextKeys {
  if (event.kind === 'repeat') return { exact: '%', withoutDuration: '%' }
  return {
    exact: JSON.stringify([event.symbol, event.duration === undefined ? null : formatDuration(event.duration)]),
    withoutDuration: JSON.stringify(event.symbol),
  }
}

function measureKeys(measure: NotationMeasure): TextKeys {
  const events = measure.events.map(eventKeys)
  return {
    exact: JSON.stringify(events.map(event => event.exact)),
    withoutDuration: JSON.stringify(events.map(event => event.withoutDuration)),
  }
}

function groupIndices(keys: readonly TextKeys[], field: keyof TextKeys, start = 0, end = keys.length) {
  const groups = new Map<string, number[]>()
  for (let index = start; index < end; index++) {
    const key = keys[index][field]
    const group = groups.get(key)
    if (group === undefined) groups.set(key, [index])
    else group.push(index)
  }
  return groups
}

function uniqueMatches(before: Map<string, number[]>, after: Map<string, number[]>): Match[] {
  const matches: Match[] = []
  for (const [key, indices] of after) {
    const previous = before.get(key)
    if (indices.length === 1 && previous?.length === 1) {
      matches.push({ before: previous[0], after: indices[0] })
    }
  }
  return matches
}

function orderedSubsetMatches(
  before: readonly TextKeys[],
  after: readonly TextKeys[],
  { beforeStart, beforeEnd, afterStart, afterEnd }: Range,
): Match[] | undefined {
  const inserted = beforeEnd - beforeStart <= afterEnd - afterStart
  const shorter = inserted ? before : after
  const longer = inserted ? after : before
  const shortStart = inserted ? beforeStart : afterStart
  const shortEnd = inserted ? beforeEnd : afterEnd
  const longStart = inserted ? afterStart : beforeStart
  const longEnd = inserted ? afterEnd : beforeEnd

  const earliest: number[] = []
  let index = longStart
  for (let offset = shortStart; offset < shortEnd; offset++) {
    while (index < longEnd && longer[index].exact !== shorter[offset].exact) index++
    if (index === longEnd) return undefined
    earliest.push(index++)
  }

  // As buscas nos dois sentidos delimitam todas as posições possíveis de cada item.
  const matches: Match[] = []
  index = longEnd - 1
  for (let offset = shortEnd - 1; offset >= shortStart; offset--) {
    while (longer[index].exact !== shorter[offset].exact) index--
    if (earliest[offset - shortStart] === index) {
      matches.push(inserted ? { before: offset, after: index } : { before: index, after: offset })
    }
    index--
  }
  return matches
}

function matchingEdges(
  before: readonly TextKeys[],
  after: readonly TextKeys[],
  { beforeStart, beforeEnd, afterStart, afterEnd }: Range,
  oldExact: ReadonlyMap<string, number[]>,
  newExact: ReadonlyMap<string, number[]>,
): Match[] {
  const edges: Match[] = []
  const counts = new Map<string, number>()
  function add(oldIndex: number, newIndex: number) {
    edges.push({ before: oldIndex, after: newIndex })
    const key = before[oldIndex].exact
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }

  const length = Math.min(beforeEnd - beforeStart, afterEnd - afterStart)
  let prefix = 0
  while (prefix < length && before[beforeStart + prefix].exact === after[afterStart + prefix].exact) {
    add(beforeStart + prefix, afterStart + prefix)
    prefix++
  }
  for (let offset = 1; offset <= length - prefix; offset++) {
    if (before[beforeEnd - offset].exact !== after[afterEnd - offset].exact) break
    add(beforeEnd - offset, afterEnd - offset)
  }

  // As extremidades só identificam duplicatas quando contêm todas as ocorrências da chave.
  return edges.filter(({ before: index }) => {
    const key = before[index].exact
    const count = counts.get(key)!
    return count > 1 && count === oldExact.get(key)?.length && count === newExact.get(key)?.length
  })
}

function matchSequence(
  before: readonly TextKeys[],
  after: readonly TextKeys[],
  { partialMeasures, matchRepeatedEdges = true }: {
    partialMeasures?: readonly Match[]
    matchRepeatedEdges?: boolean
  } = {},
) {
  const matches = new Map<number, number>()
  const pending: Range[] = [{ beforeStart: 0, beforeEnd: before.length, afterStart: 0, afterEnd: after.length }]
  const replacements: Match[] = []

  while (pending.length > 0) {
    const range = pending.pop()!
    const { beforeStart, beforeEnd, afterStart, afterEnd } = range
    if (beforeStart >= beforeEnd || afterStart >= afterEnd) continue

    const subsetMatches = orderedSubsetMatches(before, after, range)
    if (subsetMatches !== undefined) {
      for (const { before, after } of subsetMatches) matches.set(after, before)
      continue
    }

    const oldExact = groupIndices(before, 'exact', beforeStart, beforeEnd)
    const newExact = groupIndices(after, 'exact', afterStart, afterEnd)
    const exact = uniqueMatches(oldExact, newExact)
    if (matchRepeatedEdges) exact.push(...matchingEdges(before, after, range, oldExact, newExact))
    let anchors = exact.length > 0 ? exact : uniqueMatches(
      groupIndices(before, 'withoutDuration', beforeStart, beforeEnd),
      groupIndices(after, 'withoutDuration', afterStart, afterEnd),
    )
    if (anchors.length === 0 && partialMeasures !== undefined) {
      anchors = partialMeasures.filter(({ before, after }) =>
        before >= beforeStart && before < beforeEnd && after >= afterStart && after < afterEnd,
      )
    }

    if (anchors.length === 0) {
      if (partialMeasures !== undefined && beforeEnd - beforeStart === 1 && afterEnd - afterStart === 1) {
        replacements.push({ before: beforeStart, after: afterStart })
      }
      continue
    }

    for (const anchor of anchors) matches.set(anchor.after, anchor.before)
    // Após reordenações, só examine intervalos delimitados pelas mesmas duas âncoras.
    anchors.push({ before: beforeStart - 1, after: afterStart - 1 }, { before: beforeEnd, after: afterEnd })
    const oldOrder = anchors.slice().sort((left, right) => left.before - right.before)
    const oldRanks = new Map(oldOrder.map((anchor, index) => [anchor.before, index]))
    const newOrder = anchors.sort((left, right) => left.after - right.after)
    for (let index = 1; index < newOrder.length; index++) {
      const left = newOrder[index - 1]
      const right = newOrder[index]
      if (oldRanks.get(left.before)! + 1 === oldRanks.get(right.before)) {
        pending.push({ beforeStart: left.before + 1, beforeEnd: right.before, afterStart: left.after + 1, afterEnd: right.after })
      }
    }
  }

  // Uma identidade única também pode sobreviver à reordenação das âncoras.
  const matchedBefore = new Set(matches.values())
  const moved = uniqueMatches(
    groupIndices(before, 'withoutDuration', 0, before.length),
    groupIndices(after, 'withoutDuration', 0, after.length),
  )
  for (const match of [...moved, ...(partialMeasures ?? []), ...replacements]) {
    if (matches.has(match.after) || matchedBefore.has(match.before)) continue
    matches.set(match.after, match.before)
    matchedBefore.add(match.before)
  }
  return matches
}

export type IdKind = 'section' | 'measure' | NotationEvent['kind']
export type AllocateId = (kind: IdKind) => string

export function idAllocator(project: Project, newId: () => string) {
  const used: Record<IdKind, Set<string>> = {
    section: new Set(), measure: new Set(), chord: new Set(), repeat: new Set(),
  }
  for (const section of project.song.sections) {
    used.section.add(section.id)
    for (const measure of section.measures) {
      used.measure.add(measure.id)
      for (const event of measure.events) used[event.kind].add(event.id)
    }
  }

  const issues: Diagnostic[] = []
  const allocate: AllocateId = kind => {
    const id = newId()
    if (used[kind].has(id)) {
      issues.push({ code: 'duplicate-id', message: `O identificador ${id} já pertence a outra ocorrência.` })
    }
    used[kind].add(id)
    return id
  }
  return { allocate, issues }
}

function materializeEvent(event: NotationEvent, allocate: AllocateId, oldEvent?: MeasureEvent): MeasureEvent {
  const id = oldEvent?.id ?? allocate(event.kind)
  const annotation = oldEvent?.kind === 'chord' ? oldEvent.annotation : undefined
  return event.kind === 'chord' && annotation !== undefined ? { ...event, id, annotation } : { ...event, id }
}

function materializeMeasure(measure: NotationMeasure, allocate: AllocateId): Measure {
  return {
    id: allocate('measure'),
    events: measure.events.map(event => materializeEvent(event, allocate)),
    ...(measure.lineBreakBefore ? { lineBreakBefore: true } : {}),
  }
}

function eventPositions<T extends NotationEvent>(measures: readonly { events: readonly T[] }[]): EventPosition<T>[] {
  return measures.flatMap((item, measure) => item.events.map((event, index) =>
    ({ ...eventKeys(event), measure, index, event }),
  ))
}

function uniqueEventMatches(
  before: readonly EventPosition<MeasureEvent>[],
  after: readonly EventPosition[],
  field: keyof TextKeys,
) {
  return uniqueMatches(groupIndices(before, field), groupIndices(after, field))
    .map(match => ({ before: before[match.before], after: after[match.after] }))
}

function addMeasureLink(groups: Map<number, Set<number>>, measure: number, other: number) {
  const group = groups.get(measure)
  if (group === undefined) groups.set(measure, new Set([other]))
  else group.add(other)
}

function partialMeasureMatches(chords: readonly { before: EventPosition; after: EventPosition }[]): Match[] {
  const destinations = new Map<number, Set<number>>()
  const sources = new Map<number, Set<number>>()
  for (const { before, after } of chords) {
    addMeasureLink(destinations, before.measure, after.measure)
    addMeasureLink(sources, after.measure, before.measure)
  }

  const matches: Match[] = []
  for (const [before, candidates] of destinations) {
    const [after] = candidates
    // Uma cifra isolada não determina a identidade de compassos fundidos ou divididos.
    if (candidates.size === 1 && sources.get(after)?.size === 1) matches.push({ before, after })
  }
  return matches
}

function completeMeasureMatches(before: readonly TextKeys[], after: readonly TextKeys[]): Match[] {
  const exact = uniqueMatches(groupIndices(before, 'exact'), groupIndices(after, 'exact'))
  const exactBefore = new Set(exact.map(match => match.before))
  const unique = [
    ...exact,
    ...uniqueMatches(groupIndices(before, 'withoutDuration'), groupIndices(after, 'withoutDuration'))
      .filter(match => !exactBefore.has(match.before)),
  ]
  if (unique.length === Math.min(before.length, after.length)) return unique

  const oldOrder = unique.slice().sort((left, right) => left.before - right.before)
  const newOrder = unique.sort((left, right) => left.after - right.after)
  const newRanks = new Map(newOrder.map((match, index) => [match.after, index]))
  const intact: Match[] = []
  let start = 0
  let furthest = 0
  for (const [end, match] of oldOrder.entries()) {
    furthest = Math.max(furthest, newRanks.get(match.after)!)
    if (furthest !== end) continue

    // Um bloco completo que muda de ordem oferece mais evidência do que cifras isoladas.
    const size = end - start
    if (size > 0 && match.before - oldOrder[start].before === size
      && newOrder[end].after - newOrder[start].after === size) {
      intact.push(...oldOrder.slice(start, end + 1))
    }
    start = end + 1
  }
  return intact
}

function reconcileMeasureMatches(
  proposed: ReadonlyMap<number, number>,
  previousMeasures: ReadonlyMap<MeasureEvent, number>,
  eventMatches: readonly ReadonlyMap<number, MeasureEvent>[],
) {
  const destinations = new Map<number, Set<number>>()
  const sources = new Map<number, Set<number>>()
  for (const [after, matches] of eventMatches.entries()) {
    for (const event of matches.values()) {
      const before = previousMeasures.get(event)!
      addMeasureLink(destinations, before, after)
      addMeasureLink(sources, after, before)
    }
  }

  const matches = new Map<number, number>()
  const matchedBefore = new Set<number>()
  const visited = new Set<number>()
  for (const start of destinations.keys()) {
    if (visited.has(start)) continue
    const beforeGroup = new Set([start])
    const afterGroup = new Set<number>()
    // Reúna toda a região afetada antes de manter os IDs pela ordem dos compassos.
    for (const before of beforeGroup) {
      visited.add(before)
      for (const after of destinations.get(before)!) {
        if (afterGroup.has(after)) continue
        afterGroup.add(after)
        for (const source of sources.get(after)!) beforeGroup.add(source)
      }
    }
    if (beforeGroup.size !== afterGroup.size) continue
    const oldOrder = [...beforeGroup].sort((left, right) => left - right)
    const newOrder = [...afterGroup].sort((left, right) => left - right)
    let previousEnd = -1
    const preservesOrder = oldOrder.every((before, index) => {
      const targets = destinations.get(before)!
      if (!targets.has(newOrder[index])) return false
      let end = previousEnd
      for (const after of targets) {
        if (after < previousEnd) return false
        end = Math.max(end, after)
      }
      previousEnd = end
      return true
    })
    if (!preservesOrder) continue
    for (const [index, before] of oldOrder.entries()) {
      matches.set(newOrder[index], before)
      matchedBefore.add(before)
    }
  }

  for (const [after, before] of proposed) {
    if (matches.has(after) || matchedBefore.has(before)) continue
    if ((sources.has(after) || destinations.has(before)) && !destinations.get(before)?.has(after)) continue
    matches.set(after, before)
    matchedBefore.add(before)
  }
  return matches
}

function stableRepeatSlots(
  section: Section,
  draft: NotationSection,
  previousMeasures: ReadonlyMap<MeasureEvent, number>,
  eventMatches: readonly ReadonlyMap<number, MeasureEvent>[],
): number[] {
  if (section.measures.length !== draft.measures.length || !section.measures.every((measure, index) =>
    measure.events[0]?.kind === draft.measures[index].events[0]?.kind,
  )) return []

  const crossings = Array<number>(section.measures.length).fill(0)
  const retained = new Set<number>()
  const relocated = new Set<number>()
  for (const [after, matches] of eventMatches.entries()) {
    for (const event of matches.values()) {
      const before = previousMeasures.get(event)!
      if (before === after) {
        retained.add(before)
      } else {
        relocated.add(before)
        relocated.add(after)
        crossings[Math.min(before, after)]++
        crossings[Math.max(before, after)]--
      }
    }
  }

  // Um % permanece no mesmo lugar apenas se nenhum evento reconhecido passou por ele.
  const stable: number[] = []
  let active = 0
  let stablePredecessor = true
  for (const [index, measure] of section.measures.entries()) {
    active += crossings[index]
    if (measure.events[0]?.kind === 'chord') {
      stablePredecessor = retained.has(index) || !relocated.has(index)
    } else if (active === 0 && stablePredecessor && measure.events[0]?.kind === 'repeat') {
      stable.push(index)
    }
  }
  return stable
}

function repeatRunMatches(
  before: readonly Measure[],
  after: readonly NotationMeasure[],
  previousMeasures: ReadonlyMap<MeasureEvent, number>,
  eventMatches: readonly ReadonlyMap<number, MeasureEvent>[],
): Match[] {
  function countRepeats(measures: readonly NotationMeasure[], start: number) {
    let count = 0
    while (measures[start + count]?.events[0]?.kind === 'repeat') count++
    return count
  }

  const matches: Match[] = []
  for (const [target, events] of eventMatches.entries()) {
    const first = events.get(0)
    if (first?.kind !== 'chord' || after[target + 1]?.events[0]?.kind !== 'repeat') continue
    const source = previousMeasures.get(first)!
    const previous = before[source].events
    if (previous.length !== after[target].events.length || !previous.every((event, index) => events.get(index) === event)) continue

    const count = countRepeats(after, target + 1)
    if (countRepeats(before, source + 1) !== count) continue
    for (let offset = 1; offset <= count; offset++) matches.push({ before: source + offset, after: target + offset })
  }
  return matches
}

function possibleRepeatOrigins(
  before: readonly Measure[],
  after: readonly Measure[],
  previousMeasures: ReadonlyMap<MeasureEvent, number>,
  eventMatches: readonly ReadonlyMap<number, MeasureEvent>[],
  matchedEvents: ReadonlySet<MeasureEvent>,
) {
  const possibleSources = new Map<string, readonly string[]>()
  const firstTarget = Array<number>(before.length).fill(after.length)
  const lastTarget = Array<number>(before.length).fill(-1)
  for (const [target, matches] of eventMatches.entries()) {
    for (const event of matches.values()) {
      const source = previousMeasures.get(event)!
      firstTarget[source] = Math.min(firstTarget[source], target)
      lastTarget[source] = Math.max(lastTarget[source], target)
    }
  }

  const firstLaterTarget = Array<number>(before.length + 1).fill(after.length)
  for (let index = before.length - 1; index >= 0; index--) {
    firstLaterTarget[index] = Math.min(firstTarget[index], firstLaterTarget[index + 1])
  }

  // Use como fronteira apenas um compasso que nenhum evento reconhecido cruzou.
  const boundaries: Match[] = []
  let lastEarlierTarget = -1
  for (const [source, target] of firstTarget.entries()) {
    if (target === lastTarget[source] && lastEarlierTarget < target && target < firstLaterTarget[source + 1]) {
      boundaries.push({ before: source, after: target })
    }
    lastEarlierTarget = Math.max(lastEarlierTarget, lastTarget[source])
  }
  boundaries.push({ before: before.length, after: after.length })

  const regions: { sources: string[]; targets: string[] }[] = []
  let previousStart = 0
  let nextStart = 0
  for (const boundary of boundaries) {
    const sources = before.slice(previousStart, boundary.before).flatMap(({ events: [event] }) =>
      event.kind === 'repeat' && !matchedEvents.has(event) ? [event.id] : [],
    )
    const targets: string[] = []
    for (let index = nextStart; index < boundary.after; index++) {
      const [event] = after[index].events
      if (event.kind === 'repeat' && !eventMatches[index].has(0)) targets.push(event.id)
    }
    regions.push({ sources, targets })
    previousStart = boundary.before + 1
    nextStart = boundary.after + 1
  }

  // Um bloco movido pode deixar repetições de lados opostos sem contraparte local.
  const sourcesWithoutTargets = regions.flatMap(({ sources, targets }) => targets.length === 0 ? sources : [])
  const surplusSources = regions.flatMap(({ sources, targets }) => sources.length > targets.length ? sources : [])
  for (const { sources, targets } of regions) {
    const alternatives = targets.length > sources.length
      ? [...sources, ...(sources.length === 0 ? surplusSources : sourcesWithoutTargets)]
      : sources
    if (alternatives.length > 0) {
      for (const id of targets) possibleSources.set(id, alternatives)
    }
  }
  return possibleSources
}

function replaceSection(project: Project, section: Section, draft: NotationSection, allocate: AllocateId) {
  const previousEvents = eventPositions(section.measures)
  const nextEvents = eventPositions(draft.measures)
  const previousMeasureByEvent = new Map(previousEvents.map(({ event, measure }) => [event, measure]))
  const previousChords = previousEvents.filter(({ event }) => event.kind === 'chord')
  const nextChords = nextEvents.filter(({ event }) => event.kind === 'chord')
  const uniqueChords = uniqueEventMatches(previousChords, nextChords, 'withoutDuration')
  const previousMeasures = section.measures.map(measureKeys)
  const nextMeasures = draft.measures.map(measureKeys)
  const complete = completeMeasureMatches(previousMeasures, nextMeasures)
  const proposedMeasures = new Map(complete.map(({ after, before }) => [after, before]))
  const completeBefore = new Set(proposedMeasures.values())
  const remainingMeasures = [...matchSequence(previousMeasures, nextMeasures, { partialMeasures: partialMeasureMatches(uniqueChords) })]
    .filter(([after, before]) => !proposedMeasures.has(after) && !completeBefore.has(before))
  for (const [after, before] of remainingMeasures) proposedMeasures.set(after, before)
  const matchedEvents = new Set<MeasureEvent>()
  const eventMatches = draft.measures.map(() => new Map<number, MeasureEvent>())
  function matchEvent(before: MeasureEvent, measure: number, index: number) {
    if (matchedEvents.has(before) || eventMatches[measure].has(index)) return
    eventMatches[measure].set(index, before)
    matchedEvents.add(before)
  }

  const durationChanges: { event: MeasureEvent; measure: number; index: number; before: string; after: string }[] = []
  function matchMeasureEvents(beforeMeasure: number, afterMeasure: number) {
    const previous = section.measures[beforeMeasure].events
    if (previous[0]?.kind === 'repeat') return
    const beforeKeys = previous.map(eventKeys)
    const afterKeys = draft.measures[afterMeasure].events.map(eventKeys)
    for (const [after, before] of matchSequence(beforeKeys, afterKeys)) {
      if (beforeKeys[before].exact === afterKeys[after].exact) {
        matchEvent(previous[before], afterMeasure, after)
      } else {
        durationChanges.push({
          event: previous[before], measure: afterMeasure, index: after,
          before: beforeKeys[before].exact, after: afterKeys[after].exact,
        })
      }
    }
  }

  for (const { before, after } of complete) matchMeasureEvents(before, after)

  // Cifras iguais dentro de uma sequência estável mantêm seus IDs ao cruzar uma barra.
  for (const [nextIndex, previousIndex] of matchSequence(previousEvents, nextEvents, { matchRepeatedEdges: false })) {
    const before = previousEvents[previousIndex]
    const after = nextEvents[nextIndex]
    if (before.event.kind === 'chord' && before.exact === after.exact) matchEvent(before.event, after.measure, after.index)
  }

  for (const [after, before] of remainingMeasures) matchMeasureEvents(before, after)

  const remainingPrevious = () => previousChords.filter(({ event }) => !matchedEvents.has(event))
  const remainingNext = () => nextChords.filter(({ measure, index }) => !eventMatches[measure].has(index))
  for (const { before, after } of uniqueEventMatches(remainingPrevious(), remainingNext(), 'exact')) {
    matchEvent(before.event, after.measure, after.index)
  }

  // Uma mudança de duração não resolve uma correspondência exata ainda ambígua.
  const previousExact = new Set(remainingPrevious().map(({ exact }) => exact))
  const nextExact = new Set(remainingNext().map(({ exact }) => exact))
  for (const match of durationChanges) {
    if (previousExact.has(match.after) || nextExact.has(match.before)) continue
    matchEvent(match.event, match.measure, match.index)
  }
  for (const { before, after } of uniqueChords) {
    matchEvent(before.event, after.measure, after.index)
  }
  for (const { before, after } of repeatRunMatches(section.measures, draft.measures, previousMeasureByEvent, eventMatches)) {
    matchEvent(section.measures[before].events[0], after, 0)
  }
  for (const [after, before] of proposedMeasures) {
    const [event] = section.measures[before].events
    if (event.kind === 'repeat' && draft.measures[after].events[0]?.kind === 'repeat') matchEvent(event, after, 0)
  }
  for (const slot of stableRepeatSlots(section, draft, previousMeasureByEvent, eventMatches)) {
    matchEvent(section.measures[slot].events[0], slot, 0)
  }

  const appearances = createAppearanceMap(project.presentation.chords)
  const ambiguousSymbols = new Set(nextChords.flatMap(({ event, measure, index }) =>
    event.kind === 'chord' && !eventMatches[measure].has(index) ? [event.symbol] : [],
  ))
  const losses: ReplacementLoss[] = []
  for (const measure of section.measures) {
    for (const event of measure.events) {
      if (event.kind !== 'chord' || matchedEvents.has(event) || !ambiguousSymbols.has(event.symbol)) continue
      const properties: ReplacementLoss['properties'][number][] = []
      if (event.annotation !== undefined) properties.push('annotation')
      if (appearances[event.id] !== undefined) properties.push('appearance')
      if (properties.length > 0) losses.push({ sectionId: section.id, measureId: measure.id, eventId: event.id, properties })
    }
  }

  const measureMatches = reconcileMeasureMatches(proposedMeasures, previousMeasureByEvent, eventMatches)
  const measures = draft.measures.map((measure, index): Measure => {
    const previousIndex = measureMatches.get(index)
    return {
      id: previousIndex === undefined ? allocate('measure') : section.measures[previousIndex].id,
      events: measure.events.map((event, eventIndex) => materializeEvent(event, allocate, eventMatches[index].get(eventIndex))),
      ...(measure.lineBreakBefore ? { lineBreakBefore: true } : {}),
    }
  })
  const possibleRepeatSources = possibleRepeatOrigins(section.measures, measures, previousMeasureByEvent, eventMatches, matchedEvents)
  return { section: { ...section, name: draft.name, measures }, losses, possibleRepeatSources }
}

function missingSection(sectionId: string): Diagnostic {
  return { code: 'section-not-found', message: 'A seção não existe no projeto.', sectionId }
}

export function sectionToEditText(project: Project, sectionId: string): Result<string> {
  const section = project.song.sections.find(item => item.id === sectionId)
  if (section === undefined) return { ok: false, issues: [missingSection(sectionId)] }
  return { ok: true, value: formatNotation([section]) }
}

export function prepareTextEdit(session: Session, target: TextTarget, text: string, newId: () => string): Preparation {
  const parsed = parseNotation(text)
  if (!parsed.ok) return { kind: 'invalid', issues: parsed.issues }

  const project = session.current
  if (target.kind === 'append') {
    const { allocate, issues } = idAllocator(project, newId)
    let candidate = project
    for (const draft of parsed.value) {
      const section = {
        id: allocate('section'),
        name: draft.name,
        measures: draft.measures.map(measure => materializeMeasure(measure, allocate)),
      }
      const result = buildCandidate(candidate, { kind: 'insertSection', index: candidate.song.sections.length, section })
      if (!result.ok) return { kind: 'invalid', issues: result.issues }
      candidate = result.value
    }
    if (issues.length > 0) return { kind: 'invalid', issues }
    return prepareCandidate(session, candidate)
  }

  const section = project.song.sections.find(item => item.id === target.sectionId)
  if (section === undefined) return { kind: 'invalid', issues: [missingSection(target.sectionId)] }
  if (parsed.value.length !== 1) {
    return { kind: 'invalid', issues: [{
      code: 'single-section-required', message: 'Revise uma seção por vez.', sectionId: section.id,
    }] }
  }

  const { allocate, issues } = idAllocator(project, newId)
  const replacement = replaceSection(project, section, parsed.value[0], allocate)
  if (issues.length > 0) return { kind: 'invalid', issues }
  const result = buildCandidate(project, { kind: 'replaceSection', sectionId: section.id, section: replacement.section })
  if (!result.ok) return { kind: 'invalid', issues: result.issues }
  return prepareCandidate(session, result.value, {
    textReplacement: true,
    losses: replacement.losses,
    possibleRepeatSources: replacement.possibleRepeatSources,
  })
}
