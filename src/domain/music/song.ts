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
}>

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
