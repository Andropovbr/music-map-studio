import type { Duration } from '../../src/domain/music/duration'
import { createSong, type MeasureEvent, type SongDocument, type TimeSignature } from '../../src/domain/music/song'

export type EventInput = string | Readonly<{ symbol: string; duration?: Duration; annotation?: string }>

function makeEvent(input: EventInput, id: string): MeasureEvent {
  if (input === '%') return { id, kind: 'repeat' }
  if (typeof input === 'string') return { id, kind: 'chord', symbol: input }
  return { id, kind: 'chord', ...input }
}

export function makeSong(
  rows: readonly (readonly (readonly EventInput[])[])[],
  timeSignature?: TimeSignature,
): SongDocument {
  const song = createSong('song')
  return {
    ...song,
    timeSignature: timeSignature ?? song.timeSignature,
    sections: rows.map((measures, sectionIndex) => {
      const sectionId = `section-${sectionIndex + 1}`
      return {
        id: sectionId,
        name: `Seção ${sectionIndex + 1}`,
        measures: measures.map((events, measureIndex) => {
          const measureId = `${sectionId}-measure-${measureIndex + 1}`
          return {
            id: measureId,
            events: events.map((event, eventIndex) => makeEvent(event, `${measureId}-event-${eventIndex + 1}`)),
          }
        }),
      }
    }),
  }
}
