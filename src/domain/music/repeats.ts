import { scaleDuration, type Duration } from './duration'
import type { ChordEvent, SongDocument } from './song'

export type EffectiveChord = Readonly<{
  symbol: string
  duration?: Duration
}>

export function effectiveChord(chord: ChordEvent): EffectiveChord {
  return chord.duration === undefined ? { symbol: chord.symbol } : { symbol: chord.symbol, duration: chord.duration }
}

/**
 * Resolve cada repetição `%` em ordem global para os eventos explícitos de origem,
 * preservando anotações e IDs necessários ao copiar linhas sem alterar `resolveRepeats`.
 */
export function resolveRepeatSources(song: SongDocument): ReadonlyMap<string, readonly ChordEvent[]> {
  const repeats = new Map<string, readonly ChordEvent[]>()
  let previous: readonly ChordEvent[] | undefined

  for (const section of song.sections) {
    for (const measure of section.measures) {
      const [first] = measure.events
      if (measure.events.length === 1 && first.kind === 'repeat') {
        if (previous !== undefined) repeats.set(first.id, previous)
      } else if (measure.events.length > 0 && measure.events.every(event => event.kind === 'chord')) {
        previous = measure.events
      } else {
        previous = undefined
      }
    }
  }

  return repeats
}

export function resolveRepeats(song: SongDocument): ReadonlyMap<string, readonly EffectiveChord[]> {
  const repeats = new Map<string, readonly EffectiveChord[]>()
  const sequences = new WeakMap<readonly ChordEvent[], readonly EffectiveChord[]>()
  for (const [id, source] of resolveRepeatSources(song)) {
    let chords = sequences.get(source)
    if (chords === undefined) {
      chords = Object.freeze(source.map(({ symbol, duration }) => {
        const chord = duration === undefined ? { symbol } : { symbol, duration: Object.freeze({ ...duration }) }
        return Object.freeze(chord)
      }))
      sequences.set(source, chords)
    }
    repeats.set(id, chords)
  }
  return repeats
}

function sameDuration(left: Duration | undefined, right: Duration | undefined): boolean {
  if (left === undefined || right === undefined) return left === right

  const reducedLeft = scaleDuration(left, 1, 1)
  const reducedRight = scaleDuration(right, 1, 1)
  return reducedLeft !== undefined && reducedRight !== undefined
    && reducedLeft.numerator === reducedRight.numerator
    && reducedLeft.denominator === reducedRight.denominator
}

export function sameEffectiveChords(left: readonly EffectiveChord[], right: readonly EffectiveChord[]): boolean {
  return left.length === right.length && left.every((chord, index) =>
    chord.symbol === right[index].symbol && sameDuration(chord.duration, right[index].duration),
  )
}
