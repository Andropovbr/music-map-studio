import { scaleDuration, type Duration } from './duration'
import type { SongDocument } from './song'

export type EffectiveChord = Readonly<{
  symbol: string
  duration?: Duration
}>

export function resolveRepeats(song: SongDocument): ReadonlyMap<string, readonly EffectiveChord[]> {
  const repeats = new Map<string, readonly EffectiveChord[]>()
  let previous: readonly EffectiveChord[] | undefined

  for (const section of song.sections) {
    for (const measure of section.measures) {
      const [first] = measure.events
      if (measure.events.length === 1 && first.kind === 'repeat') {
        if (previous !== undefined) repeats.set(first.id, previous)
      } else if (measure.events.length > 0 && measure.events.every(event => event.kind === 'chord')) {
        previous = measure.events.map(({ symbol, duration }) =>
          duration === undefined ? { symbol } : { symbol, duration },
        )
      } else {
        previous = undefined
      }
    }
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
