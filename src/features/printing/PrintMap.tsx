import { useEffect, useId, useRef, type CSSProperties, type ReactElement, type ReactNode } from 'react'
import type { Project } from '../../application/document/project'
import { formatDuration } from '../../domain/music/duration'
import type { Measure } from '../../domain/music/song'
import type { ChordAppearance } from '../../domain/presentation/presentation'
import { projectPrintLines } from './print-lines'
import './print.css'

const paperDimensions = {
  portrait: { width: '210mm', height: '297mm' },
  landscape: { width: '297mm', height: '210mm' },
}

const pageMargins = { normal: '15mm', narrow: '8mm' }
const graphemes = new Intl.Segmenter()
// U+2800 has no raised dots and is semantically blank despite falling outside Unicode White_Space.
const glyphLikeCodePoint = /[^\p{Default_Ignorable_Code_Point}\p{White_Space}\p{Control}\p{Format}\u2800]/u

function appearanceStyle(appearance: ChordAppearance | undefined, monochrome: boolean): CSSProperties {
  const colorHighlight = monochrome && appearance?.color && !appearance.underline
  return {
    color: monochrome ? undefined : appearance?.color,
    fontWeight: appearance?.bold || colorHighlight ? 700 : appearance?.bold === false ? 400 : undefined,
    textDecorationLine: appearance?.underline ? 'underline' : undefined,
  }
}

function PrintLineStart({ repeatCount, children }: { repeatCount: number; children: ReactNode }): ReactElement {
  return (
    <span className="print-line-start">
      <span className="print-line-repeat" aria-hidden="true">{`×${repeatCount}`}</span>
      {children}
    </span>
  )
}

function printChordText(symbol: string, repeatCount: number | undefined): ReactNode {
  if (repeatCount === undefined) return symbol

  for (const { segment, index } of graphemes.segment(symbol)) {
    if (!glyphLikeCodePoint.test(segment)) continue

    return (
      <>
        {symbol.slice(0, index)}
        <PrintLineStart repeatCount={repeatCount}>
          <span className={segment.includes('\u20DD') ? 'print-enclosing-circle' : undefined}>{segment}</span>
        </PrintLineStart>
        {symbol.slice(index + segment.length)}
      </>
    )
  }

  return (
    <>
      {symbol}
      <PrintLineStart repeatCount={repeatCount}><span /></PrintLineStart>
    </>
  )
}

function PrintMeasure({ measure, number, project, lineRepeat }: {
  measure: Measure
  number: number
  project: Project
  lineRepeat?: { repeatCount: number; lastMeasureNumber: number }
}): ReactElement {
  const { colorMode, showDurations } = project.printSettings
  const description = lineRepeat && `${lineRepeat.repeatCount} execuções no total, compassos ${number} a ${lineRepeat.lastMeasureNumber}`

  return (
    <div className="print-measure" role="group" aria-label={`Compasso ${number}`} aria-description={description}>
      {measure.events.map((event, eventIndex) => {
        const repeatCount = eventIndex === 0 ? lineRepeat?.repeatCount : undefined
        if (event.kind === 'repeat') {
          const symbol = <span role="img" aria-label="Repetição do compasso anterior">%</span>
          return (
            <span className="print-chord-symbol" key={event.id}>
              {repeatCount === undefined ? symbol : <PrintLineStart repeatCount={repeatCount}>{symbol}</PrintLineStart>}
            </span>
          )
        }
        return (
          <div className="print-chord" key={event.id}>
            <span className="print-chord-symbol" style={appearanceStyle(project.presentation.chords[event.id], colorMode === 'monochrome')}>
              {printChordText(event.symbol, repeatCount)}
            </span>
            {showDurations && event.duration && <span className="print-duration">{formatDuration(event.duration)} u</span>}
            {event.annotation && <p className="print-annotation">{event.annotation}</p>}
          </div>
        )
      })}
    </div>
  )
}

export function PrintMap({ project, showAllLines = false }: { project: Project; showAllLines?: boolean }): ReactElement {
  const idPrefix = useId()
  const mapRef = useRef<HTMLElement>(null)
  const { song, presentation, printSettings } = project
  const { paper, orientation, margins, chordFontPt, sectionFontPt, annotationFontPt, colorMode } = printSettings
  const dimensions = paperDimensions[orientation]
  const margin = pageMargins[margins]
  const sheetStyle = {
    '--print-width': dimensions.width,
    '--print-height': dimensions.height,
    '--print-margin': margin,
    '--print-chord-font': `${chordFontPt}pt`,
    '--print-section-font': `${sectionFontPt}pt`,
    '--print-annotation-font': `${annotationFontPt}pt`,
  } as CSSProperties

  useEffect(() => {
    function preparePrint() {
      const map = mapRef.current
      if (map === null) return

      // Inline measures keep each row together, but an oversized measure must be fragmentable.
      map.setAttribute('data-print-measuring', '')
      try {
        const measures = [...map.querySelectorAll<HTMLElement>('.print-measure')]
        const pageHeight = map.getBoundingClientRect().height
        const oversized = measures.map(measure => measure.getBoundingClientRect().height
          + parseFloat(getComputedStyle(measure).marginBlockStart) > pageHeight)
        measures.forEach((measure, index) => measure.toggleAttribute('data-print-oversized', oversized[index]))
      } finally {
        map.removeAttribute('data-print-measuring')
      }
    }

    window.addEventListener('beforeprint', preparePrint)
    return () => window.removeEventListener('beforeprint', preparePrint)
  }, [])

  return (
    <>
      <style media="print">{`@page { size: ${paper} ${orientation}; margin: ${margin}; }`}</style>
      <article ref={mapRef} className="print-map" aria-label="Mapa para impressão" data-color-mode={colorMode} style={sheetStyle}>
        <header className="print-song-header">
          <h2>{song.title.trim() === '' ? 'Sem título' : song.title}</h2>
          <p>{[song.artist, song.key && `Tom ${song.key}`, `${song.timeSignature.numerator}/${song.timeSignature.denominator}`].filter(Boolean).join(' · ')}</p>
        </header>
        {projectPrintLines(project, { showAllLines }).map(({ section, groups }, index) => {
          const headingId = `${idPrefix}-${index}`
          const sectionTitle = section.name.trim() === '' ? 'Seção sem nome' : section.name
          const heading = (
            <header className="print-section-start">
              <h3 id={headingId} style={appearanceStyle(presentation.sections[section.id], colorMode === 'monochrome')}>
                {sectionTitle}
              </h3>
              {section.annotation && <p className="print-annotation">{section.annotation}</p>}
            </header>
          )
          return (
            <section className="print-section" key={section.id} aria-labelledby={headingId}>
              {groups.length === 0 ? heading : (
                groups.map((group, lineIndex) => {
                  const isFirstLine = lineIndex === 0
                  return (
                    <div className={isFirstLine ? 'print-line print-line-with-heading' : 'print-line'} key={group.measures[0].id}>
                      {isFirstLine && heading}
                      {group.measures.map((measure, measureIndex) => (
                        <PrintMeasure
                          key={measure.id}
                          measure={measure}
                          number={group.firstMeasureNumber + measureIndex}
                          project={project}
                          lineRepeat={measureIndex === 0 && group.repeatCount > 1 ? group : undefined}
                        />
                      ))}
                    </div>
                  )
                })
              )}
            </section>
          )
        })}
      </article>
    </>
  )
}
