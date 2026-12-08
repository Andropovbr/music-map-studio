import { removeMeasurePreservingLines, type Measure } from '../../domain/music/song'

export function removeDraftMeasure(
  measures: readonly Measure[],
  destinations: ReadonlyMap<string, string>,
  index: number,
): { measures: readonly Measure[]; destinations: ReadonlyMap<string, string> } {
  const removed = measures[index]
  const remaining = removeMeasurePreservingLines(measures, index)
  if (removed === undefined || !destinations.has(removed.id)) return { measures: remaining, destinations }

  const nextDestinations = new Map(destinations)
  nextDestinations.delete(removed.id)
  return { measures: remaining, destinations: nextDestinations }
}
