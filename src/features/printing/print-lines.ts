import type { Project } from '../../application/document/project'
import { resolveRepeats, sameEffectiveChords } from '../../domain/music/repeats'
import { measureLines, type Measure, type Section } from '../../domain/music/song'

type PrintLineGroup = Readonly<{
  measures: readonly Measure[]
  repeatCount: number
  firstMeasureNumber: number
  lastMeasureNumber: number
}>

type PrintSection = Readonly<{
  section: Section
  groups: readonly PrintLineGroup[]
}>

function sameLine(
  left: readonly Measure[],
  right: readonly Measure[],
  repeats: ReturnType<typeof resolveRepeats>,
  chordStyles: Project['presentation']['chords'],
): boolean {
  return left.length === right.length && left.every((measure, measureIndex) => {
    const otherEvents = right[measureIndex].events
    return measure.events.length === otherEvents.length && measure.events.every((event, eventIndex) => {
      const other = otherEvents[eventIndex]
      if (event.kind === 'repeat' && other.kind === 'repeat') {
        const effective = repeats.get(event.id)
        const otherEffective = repeats.get(other.id)
        return effective !== undefined && otherEffective !== undefined
          && (effective === otherEffective || sameEffectiveChords(effective, otherEffective))
      }

      if (event.kind !== 'chord' || other.kind !== 'chord') return false

      const style = chordStyles[event.id]
      const otherStyle = chordStyles[other.id]
      return (event.annotation ?? '') === (other.annotation ?? '')
        && style?.color?.toLowerCase() === otherStyle?.color?.toLowerCase()
        && style?.bold === otherStyle?.bold
        && (style?.underline ?? false) === (otherStyle?.underline ?? false)
        && sameEffectiveChords([event], [other])
    })
  })
}

export function projectPrintLines(
  project: Project,
  { showAllLines }: { showAllLines: boolean },
): readonly PrintSection[] {
  const repeats = showAllLines ? undefined : resolveRepeats(project.song)

  return project.song.sections.map(section => {
    const groups: PrintLineGroup[] = []
    let lastMeasureNumber = 0

    for (const measures of measureLines(section.measures)) {
      const firstMeasureNumber = lastMeasureNumber + 1
      lastMeasureNumber += measures.length
      const previous = groups.at(-1)

      if (repeats !== undefined && previous !== undefined
        && sameLine(previous.measures, measures, repeats, project.presentation.chords)) {
        groups[groups.length - 1] = { ...previous, repeatCount: previous.repeatCount + 1, lastMeasureNumber }
      } else {
        groups.push({ measures, repeatCount: 1, firstMeasureNumber, lastMeasureNumber })
      }
    }

    return { section, groups }
  })
}
