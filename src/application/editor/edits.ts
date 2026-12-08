import type { Diagnostic, Result } from '../../domain/music/diagnostics'
import { scaleDuration } from '../../domain/music/duration'
import {
  moveMeasurePreservingLines,
  removeMeasurePreservingLines,
  withoutLineBreak,
  type Section,
  type TimeSignature,
} from '../../domain/music/song'
import { validateSong, validateTimeSignature } from '../../domain/music/validate-song'
import {
  createAppearanceMap,
  pruneAppearance,
  type ChordAppearance,
  type PrintSettings,
} from '../../domain/presentation/presentation'
import type { Project } from '../document/project'

type ChordStyles = Readonly<Record<string, ChordAppearance | null | undefined>>

export type ProjectEdit = Readonly<
  | { kind: 'metadata'; title: string; artist?: string; key?: string }
  | { kind: 'timeSignature'; timeSignature: TimeSignature }
  | { kind: 'insertSection'; index: number; section: Section }
  | { kind: 'replaceSection'; sectionId: string; section: Section; chordStyles?: ChordStyles }
  | { kind: 'removeSection'; sectionId: string }
  | { kind: 'moveSection'; sectionId: string; toIndex: number }
  | { kind: 'moveMeasure'; measureId: string; toSectionId: string; toIndex: number }
  | { kind: 'print'; settings: PrintSettings }
>

function withSections(current: Project, sections: readonly Section[]): Project {
  return { ...current, song: { ...current.song, sections } }
}

function missingSection(sectionId: string): Result<Project> {
  return { ok: false, issues: [{ code: 'section-not-found', message: 'A seção não existe no projeto.', sectionId }] }
}

function isValidIndex(index: number, maximum: number): boolean {
  return Number.isInteger(index) && index >= 0 && index <= maximum
}

function invalidIndex(path: 'index' | 'toIndex'): Result<Project> {
  return { ok: false, issues: [{ code: 'invalid-edit-index', message: 'A posição está fora da lista.', path }] }
}

function insertAt<T>(items: readonly T[], index: number, item: T): T[] {
  return [...items.slice(0, index), item, ...items.slice(index)]
}

function copySection(section: Section): Section {
  const { id, name, annotation, measures } = section
  return {
    id,
    name,
    ...(annotation === undefined ? {} : { annotation }),
    measures: measures.map(measure => ({
      id: measure.id,
      ...(measure.lineBreakBefore === undefined ? {} : { lineBreakBefore: measure.lineBreakBefore }),
      events: measure.events.map(event => {
        const { id, kind } = event
        if (kind === 'repeat') return { id, kind }

        const { symbol, annotation, duration } = event
        return {
          id,
          kind,
          symbol,
          ...(annotation === undefined ? {} : { annotation }),
          ...(duration === undefined ? {} : {
            duration: { numerator: duration.numerator, denominator: duration.denominator },
          }),
        }
      }),
    })),
  }
}

function withTimeSignature(current: Project, signature: TimeSignature): Result<Project> {
  const { numerator, denominator } = signature
  const timeSignature = { numerator, denominator }
  const signatureIssues = validateTimeSignature(timeSignature)
  if (signatureIssues.length > 0) return { ok: false, issues: signatureIssues }

  const song = { ...current.song, timeSignature }
  const previousDenominator = current.song.timeSignature.denominator
  if (previousDenominator === denominator) return { ok: true, value: { ...current, song } }

  const issues: Diagnostic[] = []
  const unconvertedMeasures = new Set<string>()
  song.sections = song.sections.map((section, sectionIndex) => {
    const measures = section.measures.map((measure, measureIndex) => {
      const events = measure.events.map((event, eventIndex) => {
        if (event.kind !== 'chord' || event.duration === undefined) return event

        const duration = scaleDuration(event.duration, previousDenominator, denominator)
        if (duration === undefined) {
          const measurePath = `song.sections[${sectionIndex}].measures[${measureIndex}]`
          unconvertedMeasures.add(measurePath)
          issues.push({
            code: 'duration-out-of-range',
            message: 'A duração convertida não pode ser representada como uma fração de inteiros seguros.',
            sectionId: section.id,
            measureId: measure.id,
            eventId: event.id,
            path: `${measurePath}.events[${eventIndex}].duration`,
          })
          return event
        }
        return { ...event, duration }
      })
      return events.every((event, index) => event === measure.events[index]) ? measure : { ...measure, events }
    })
    return measures.every((measure, index) => measure === section.measures[index]) ? section : { ...section, measures }
  })

  if (issues.length > 0) {
    // Compassos com conversão incompleta ainda misturam durações em unidades diferentes.
    const capacityIssues = validateSong(song).filter(issue =>
      issue.code === 'measure-over-capacity' && issue.path !== undefined && !unconvertedMeasures.has(issue.path),
    )
    return { ok: false, issues: [...issues, ...capacityIssues] }
  }
  return { ok: true, value: { ...current, song } }
}

function withReplacement(current: Project, index: number, section: Section, chordStyles?: ChordStyles): Project {
  const sections = current.song.sections.slice()
  sections[index] = section
  const candidate = withSections(current, sections)
  const presentation = pruneAppearance(candidate.song, current.presentation)
  if (chordStyles === undefined) return { ...candidate, presentation }

  const chords = createAppearanceMap(presentation.chords)
  for (const [id, appearance] of Object.entries(chordStyles)) {
    if (appearance === null) {
      delete chords[id]
    } else if (appearance !== undefined) {
      const { color, bold, underline } = appearance
      chords[id] = {
        ...(color === undefined ? {} : { color }),
        ...(bold === undefined ? {} : { bold }),
        ...(underline === undefined ? {} : { underline }),
      }
    }
  }
  return { ...candidate, presentation: { ...presentation, chords } }
}

function moveMeasure(current: Project, edit: Extract<ProjectEdit, { kind: 'moveMeasure' }>): Result<Project> {
  const sections = current.song.sections
  const destination = sections.find(section => section.id === edit.toSectionId)
  if (destination === undefined) return missingSection(edit.toSectionId)

  const source = sections.find(section => section.measures.some(measure => measure.id === edit.measureId))
  if (source === undefined) {
    return {
      ok: false,
      issues: [{ code: 'measure-not-found', message: 'O compasso não existe no projeto.', measureId: edit.measureId }],
    }
  }

  const fromIndex = source.measures.findIndex(measure => measure.id === edit.measureId)
  const sameSection = source === destination
  const maximum = sameSection ? destination.measures.length - 1 : destination.measures.length
  if (!isValidIndex(edit.toIndex, maximum)) return invalidIndex('toIndex')
  if (sameSection && fromIndex === edit.toIndex) return { ok: true, value: current }

  if (sameSection) {
    const reorderedMeasures = moveMeasurePreservingLines(source.measures, fromIndex, edit.toIndex)
    const reordered = sections.map(section => section === source ? { ...section, measures: reorderedMeasures } : section)
    return { ok: true, value: withSections(current, reordered) }
  }

  const sourceMeasures = removeMeasurePreservingLines(source.measures, fromIndex)
  const destinationMeasures = insertAt(destination.measures, edit.toIndex, withoutLineBreak(source.measures[fromIndex]))
  const reordered = sections.map(section => {
    if (section === destination) return { ...section, measures: destinationMeasures }
    if (section === source) return { ...section, measures: sourceMeasures }
    return section
  })
  return { ok: true, value: withSections(current, reordered) }
}

export function buildCandidate(current: Project, edit: ProjectEdit): Result<Project> {
  const sections = current.song.sections

  switch (edit.kind) {
    case 'metadata': {
      const song = { ...current.song, title: edit.title }
      if (edit.artist === undefined) delete song.artist
      else song.artist = edit.artist
      if (edit.key === undefined) delete song.key
      else song.key = edit.key
      return { ok: true, value: { ...current, song } }
    }
    case 'timeSignature':
      return withTimeSignature(current, edit.timeSignature)
    case 'insertSection':
      if (!isValidIndex(edit.index, sections.length)) return invalidIndex('index')
      return { ok: true, value: withSections(current, insertAt(sections, edit.index, copySection(edit.section))) }
    case 'replaceSection':
    case 'removeSection':
    case 'moveSection': {
      const index = sections.findIndex(section => section.id === edit.sectionId)
      if (index === -1) return missingSection(edit.sectionId)
      if (edit.kind === 'replaceSection') {
        const section = copySection(edit.section)
        if (section.id !== edit.sectionId) {
          return {
            ok: false,
            issues: [{
              code: 'section-id-mismatch',
              message: 'A seção editada deve manter o identificador original.',
              sectionId: edit.sectionId,
              path: `song.sections[${index}].id`,
            }],
          }
        }
        return { ok: true, value: withReplacement(current, index, section, edit.chordStyles) }
      }

      const remaining = sections.slice()
      const [section] = remaining.splice(index, 1)
      if (edit.kind === 'moveSection') {
        if (!isValidIndex(edit.toIndex, remaining.length)) return invalidIndex('toIndex')
        if (index === edit.toIndex) return { ok: true, value: current }
        return { ok: true, value: withSections(current, insertAt(remaining, edit.toIndex, section)) }
      }

      const candidate = withSections(current, remaining)
      return { ok: true, value: { ...candidate, presentation: pruneAppearance(candidate.song, candidate.presentation) } }
    }
    case 'moveMeasure':
      return moveMeasure(current, edit)
    case 'print': {
      const { paper, orientation, margins, chordFontPt, sectionFontPt, annotationFontPt, showDurations, colorMode } = edit.settings
      const printSettings = { paper, orientation, margins, chordFontPt, sectionFontPt, annotationFontPt, showDurations, colorMode }
      return { ok: true, value: { ...current, printSettings } }
    }
  }
}
