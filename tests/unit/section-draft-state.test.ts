import { expect, test } from 'vitest'
import type { Measure } from '../../src/domain/music/song'
import { removeDraftMeasure } from '../../src/features/song-editor/section-draft-state'
import { makeSong } from '../fixtures/song'

test('remove o destino do compasso novo ao restaurar os compassos confirmados', () => {
  const [section] = makeSong([[['C']], [['G']]]).sections
  const added: Measure = { id: 'added-measure', events: [] }
  const destinations = new Map([[added.id, 'section-2']])

  const result = removeDraftMeasure([...section.measures, added], destinations, 1)

  expect(result.measures).toEqual(section.measures)
  expect(result.destinations.size).toBe(0)
  expect(destinations.get(added.id)).toBe('section-2')
})

test('preserva o destino de outro compasso quando remove uma transferência pendente', () => {
  const [section] = makeSong([[['C'], ['F']], [['G']]]).sections
  const [kept, removed] = section.measures
  const destinations = new Map([[kept.id, 'section-2'], [removed.id, 'section-2']])

  const result = removeDraftMeasure(section.measures, destinations, 1)

  expect(result.measures).toEqual([kept])
  expect([...result.destinations]).toEqual([[kept.id, 'section-2']])
})
