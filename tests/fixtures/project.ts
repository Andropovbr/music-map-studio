import { createProject, type Project } from '../../src/application/document/project'
import type { SongDocument } from '../../src/domain/music/song'

export function projectWithSong(song: SongDocument): Project {
  return { ...createProject(song.id), song }
}
