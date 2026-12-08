import type { SongDocument } from '../../domain/music/song'

export function duplicateLineStatus(song: SongDocument, sectionId: string): string {
  const sectionIndex = song.sections.findIndex(section => section.id === sectionId)
  const section = song.sections[sectionIndex]
  if (section === undefined) return 'Linha duplicada.'

  const name = section.name.trim() || 'Seção sem nome'
  return `Linha duplicada. A seção ${sectionIndex + 1} (${name}) agora tem ${section.measures.length} compassos.`
}
