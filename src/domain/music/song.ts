import type { Duration } from './duration'

export type TimeSignature = Readonly<{
  numerator: number
  denominator: number
}>

export type ChordEvent = Readonly<{
  id: string
  kind: 'chord'
  symbol: string
  duration?: Duration
  annotation?: string
}>

export type RepeatMeasureEvent = Readonly<{
  id: string
  kind: 'repeat'
}>

export type MeasureEvent = ChordEvent | RepeatMeasureEvent

export type Measure = Readonly<{
  id: string
  events: readonly MeasureEvent[]
  lineBreakBefore?: true
}>

export function measureLines(measures: readonly Measure[]): readonly (readonly Measure[])[] {
  const lines: Measure[][] = []
  for (const measure of measures) {
    if (lines.length === 0 || measure.lineBreakBefore) lines.push([measure])
    else lines[lines.length - 1].push(measure)
  }
  return lines
}

export function withoutLineBreak(measure: Measure): Measure {
  if (measure.lineBreakBefore === undefined) return measure
  const { lineBreakBefore: _, ...rest } = measure
  return rest
}

function withLineBreak(measure: Measure, lineBreakBefore: true | undefined): Measure {
  if (measure.lineBreakBefore === lineBreakBefore) return measure
  return lineBreakBefore === undefined ? withoutLineBreak(measure) : { ...measure, lineBreakBefore }
}

export function removeMeasurePreservingLines(measures: readonly Measure[], index: number): Measure[] {
  const removed = measures[index]
  const remaining = measures.filter((_, itemIndex) => itemIndex !== index)
  if (remaining.length === 0) return remaining
  if (index === 0) {
    return remaining[0].lineBreakBefore === undefined
      ? remaining
      : [withoutLineBreak(remaining[0]), ...remaining.slice(1)]
  }
  if (removed?.lineBreakBefore && index < remaining.length && remaining[index].lineBreakBefore === undefined) {
    remaining[index] = { ...remaining[index], lineBreakBefore: true }
  }
  return remaining
}

export function moveMeasurePreservingLines(measures: readonly Measure[], from: number, to: number): Measure[] {
  const reordered = measures.slice()
  const [moved] = reordered.splice(from, 1)
  reordered.splice(to, 0, moved)
  return reordered.map((measure, index) => withLineBreak(measure, measures[index]?.lineBreakBefore))
}

export type Section = Readonly<{
  id: string
  name: string
  annotation?: string
  measures: readonly Measure[]
}>

export type SongDocument = Readonly<{
  id: string
  title: string
  artist?: string
  key?: string
  timeSignature: TimeSignature
  sections: readonly Section[]
}>

export function createSong(id: string): SongDocument {
  return { id, title: '', timeSignature: { numerator: 4, denominator: 4 }, sections: [] }
}
