import type { Diagnostic } from '../music/diagnostics'
import type { SongDocument } from '../music/song'

export type ChordAppearance = Readonly<{
  color?: string
  bold?: boolean
  underline?: boolean
}>

export type SectionAppearance = Readonly<{
  color?: string
  bold?: boolean
}>

type AppearanceMap<T> = Record<string, T | undefined>

export type Presentation = Readonly<{
  chords: Readonly<AppearanceMap<ChordAppearance>>
  sections: Readonly<AppearanceMap<SectionAppearance>>
}>

export type PrintSettings = Readonly<{
  paper: 'A4'
  orientation: 'portrait' | 'landscape'
  margins: 'normal' | 'narrow'
  chordFontPt: number
  sectionFontPt: number
  annotationFontPt: number
  showDurations: boolean
  colorMode: 'color' | 'monochrome'
}>

/**
 * Use ao criar um mapa esparso, copiar estilos para edição ou reconstruir o
 * mapa após validar o JSON. Cada ID é uma chave própria e serializável.
 */
export function createAppearanceMap<T>(source?: Readonly<AppearanceMap<T>>): AppearanceMap<T> {
  const appearances: AppearanceMap<T> = Object.create(null)
  return Object.assign(appearances, source)
}

export function defaultPrintSettings(): PrintSettings {
  return {
    paper: 'A4',
    orientation: 'portrait',
    margins: 'normal',
    chordFontPt: 14,
    sectionFontPt: 16,
    annotationFontPt: 10,
    showDurations: false,
    colorMode: 'color',
  }
}

function appearanceTargets(song: SongDocument) {
  const chords = new Set<string>()
  const sections = new Set<string>()

  for (const section of song.sections) {
    sections.add(section.id)
    for (const measure of section.measures) {
      for (const event of measure.events) {
        if (event.kind === 'chord') chords.add(event.id)
      }
    }
  }
  return { chords, sections }
}

function validatePrintSettings(settings: PrintSettings): readonly Diagnostic[] {
  const issues: Diagnostic[] = []
  function invalidSetting(field: keyof PrintSettings, message: string) {
    issues.push({ code: 'invalid-print-setting', message, path: `printSettings.${field}` })
  }

  if (settings.paper !== 'A4') invalidSetting('paper', 'Selecione o papel A4.')
  if (settings.orientation !== 'portrait' && settings.orientation !== 'landscape') {
    invalidSetting('orientation', 'Selecione a orientação retrato ou paisagem.')
  }
  if (settings.margins !== 'normal' && settings.margins !== 'narrow') {
    invalidSetting('margins', 'Selecione margens normais ou estreitas.')
  }
  if (typeof settings.showDurations !== 'boolean') {
    invalidSetting('showDurations', 'Informe se as durações devem ser exibidas.')
  }
  if (settings.colorMode !== 'color' && settings.colorMode !== 'monochrome') {
    invalidSetting('colorMode', 'Selecione o modo colorido ou monocromático.')
  }

  for (const field of ['chordFontPt', 'sectionFontPt', 'annotationFontPt'] as const) {
    const size = settings[field]
    if (!Number.isFinite(size) || size <= 0) {
      issues.push({
        code: 'invalid-print-font-size',
        message: 'O tamanho da fonte deve ser um número positivo e finito.',
        path: `printSettings.${field}`,
      })
    }
  }
  return issues
}

export function validatePresentation(
  song: SongDocument,
  presentation: Presentation,
  printSettings: PrintSettings,
): readonly Diagnostic[] {
  const issues: Diagnostic[] = []
  const targets = appearanceTargets(song)

  function validateEntry(
    exists: boolean,
    color: string | undefined,
    location: { path: string; eventId?: string; sectionId?: string },
  ) {
    if (!exists) {
      issues.push({
        code: 'invalid-appearance-reference',
        message: 'A aparência deve apontar para uma ocorrência existente do tipo indicado.',
        ...location,
      })
    }
    if (color !== undefined && !/^#[0-9a-f]{6}$/i.test(color)) {
      issues.push({
        code: 'invalid-appearance-color',
        message: 'Use uma cor hexadecimal no formato #RRGGBB.',
        ...location,
        path: `${location.path}.color`,
      })
    }
  }

  for (const [id, appearance] of Object.entries(presentation.chords)) {
    if (appearance === undefined) continue
    validateEntry(targets.chords.has(id), appearance.color, {
      eventId: id,
      path: `presentation.chords[${JSON.stringify(id)}]`,
    })
  }
  for (const [id, appearance] of Object.entries(presentation.sections)) {
    if (appearance === undefined) continue
    validateEntry(targets.sections.has(id), appearance.color, {
      sectionId: id,
      path: `presentation.sections[${JSON.stringify(id)}]`,
    })
  }
  return [...issues, ...validatePrintSettings(printSettings)]
}

function pruneMap<T>(source: Readonly<AppearanceMap<T>>, validIds: ReadonlySet<string>): AppearanceMap<T> {
  const appearances = createAppearanceMap<T>()
  for (const [id, appearance] of Object.entries(source)) {
    if (appearance !== undefined && validIds.has(id)) appearances[id] = appearance
  }
  return appearances
}

export function pruneAppearance(song: SongDocument, presentation: Presentation): Presentation {
  const targets = appearanceTargets(song)
  return {
    chords: pruneMap(presentation.chords, targets.chords),
    sections: pruneMap(presentation.sections, targets.sections),
  }
}
