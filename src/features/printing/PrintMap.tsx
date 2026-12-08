import { useEffect, useId, useRef, type CSSProperties, type ReactElement } from 'react'
import type { Project } from '../../application/document/project'
import { formatDuration } from '../../domain/music/duration'
import { measureLines, type Measure } from '../../domain/music/song'
import type { ChordAppearance } from '../../domain/presentation/presentation'
import './print.css'

const paperDimensions = {
  portrait: { width: '210mm', height: '297mm' },
  landscape: { width: '297mm', height: '210mm' },
}

const pageMargins = { normal: '15mm', narrow: '8mm' }

function appearanceStyle(appearance: ChordAppearance | undefined, monochrome: boolean): CSSProperties {
  const colorHighlight = monochrome && appearance?.color && !appearance.underline
  return {
    color: monochrome ? undefined : appearance?.color,
    fontWeight: appearance?.bold || colorHighlight ? 700 : appearance?.bold === false ? 400 : undefined,
    textDecorationLine: appearance?.underline ? 'underline' : undefined,
  }
}

function PrintMeasure({ measure, index, project }: { measure: Measure; index: number; project: Project }): ReactElement {
  const { colorMode, showDurations } = project.printSettings
  return (
    <div className="print-measure" role="group" aria-label={`Compasso ${index + 1}`}>
      {measure.events.map(event => event.kind === 'repeat' ? (
        <span className="print-chord-symbol" key={event.id} role="img" aria-label="Repetição do compasso anterior">%</span>
      ) : (
        <div className="print-chord" key={event.id}>
          <span className="print-chord-symbol" style={appearanceStyle(project.presentation.chords[event.id], colorMode === 'monochrome')}>
            {event.symbol}
          </span>
          {showDurations && event.duration && <span className="print-duration">{formatDuration(event.duration)} u</span>}
          {event.annotation && <p className="print-annotation">{event.annotation}</p>}
        </div>
      ))}
    </div>
  )
}

export function PrintMap({ project }: { project: Project }): ReactElement {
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
        {song.sections.map((section, index) => {
          const headingId = `${idPrefix}-${index}`
          const lines = measureLines(section.measures)
          const sectionTitle = section.name.trim() === '' ? 'Seção sem nome' : section.name
          const heading = (
            <header className="print-section-start">
              <h3 id={headingId} style={appearanceStyle(presentation.sections[section.id], colorMode === 'monochrome')}>
                {sectionTitle}
              </h3>
              {section.annotation && <p className="print-annotation">{section.annotation}</p>}
            </header>
          )
          let measureCounter = 0
          return (
            <section className="print-section" key={section.id} aria-labelledby={headingId}>
              {lines.length === 0 ? heading : (
                lines.map((line, lineIndex) => {
                  const isFirstLine = lineIndex === 0
                  return (
                    <div className={isFirstLine ? 'print-line print-line-with-heading' : 'print-line'} key={line[0].id}>
                      {isFirstLine && heading}
                      {line.map(measure => (
                        <PrintMeasure key={measure.id} measure={measure} index={measureCounter++} project={project} />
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
