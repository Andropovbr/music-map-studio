import type { Diagnostic } from '../../domain/music/diagnostics'
import { createSong, type SongDocument } from '../../domain/music/song'
import { validateSong } from '../../domain/music/validate-song'
import {
  createAppearanceMap,
  defaultPrintSettings,
  validatePresentation,
  type Presentation,
  type PrintSettings,
} from '../../domain/presentation/presentation'

export type Project = Readonly<{
  schemaVersion: 1
  song: SongDocument
  presentation: Presentation
  printSettings: PrintSettings
}>

export function createProject(songId: string): Project {
  return {
    schemaVersion: 1,
    song: createSong(songId),
    presentation: { chords: createAppearanceMap(), sections: createAppearanceMap() },
    printSettings: defaultPrintSettings(),
  }
}

export function validateProject(project: Project): readonly Diagnostic[] {
  return [
    ...validateSong(project.song),
    ...validatePresentation(project.song, project.presentation, project.printSettings),
  ]
}
