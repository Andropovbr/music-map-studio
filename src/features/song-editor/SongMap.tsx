import { useId, type ReactElement } from 'react'
import type { Project } from '../../application/document/project'
import { formatDuration } from '../../domain/music/duration'

export type SongMapProps = {
  project: Project
  onSelectChord?: (chordId: string) => void
}

const unitNames: Readonly<Record<number, string>> = {
  1: 'semibreve',
  2: 'mínima',
  4: 'semínima',
  8: 'colcheia',
  16: 'semicolcheia',
  32: 'fusa',
}

export function SongMap({ project, onSelectChord }: SongMapProps): ReactElement {
  const idPrefix = useId()
  const { artist, key, sections, timeSignature, title } = project.song
  const { numerator, denominator } = timeSignature

  return (
    <section className="song-map" aria-label="Mapa de acordes">
      <header className="map-header">
        <div>
          <p className="map-label">Mapa de acordes</p>
          <h2>{title.trim() === '' ? 'Sem título' : title}</h2>
          {(artist || key) && <p className="map-details">
            {artist}
            {artist && key && <span aria-hidden="true"> · </span>}
            {key && <span>Tom {key}</span>}
          </p>}
        </div>
        <div className="map-meter">
          <span className="visually-hidden">Fórmula de compasso </span>
          <strong>{numerator}/{denominator}</strong>
          <small>1 u = {unitNames[denominator]}</small>
        </div>
      </header>

      {sections.length === 0 && (
        <p className="map-empty">Adicione uma seção pela entrada rápida para montar o mapa.</p>
      )}

      {sections.map((section, sectionIndex) => {
        const headingId = `${idPrefix}-${sectionIndex}`
        return (
          <section className="map-section" key={section.id} aria-labelledby={headingId}>
            <h3 id={headingId}>{section.name}</h3>
            {section.annotation && <p className="section-annotation">{section.annotation}</p>}
            <ol className="measures" role="list">
              {section.measures.map((measure, measureIndex) => (
                <li className="measure" key={measure.id} aria-label={`Compasso ${measureIndex + 1}`}>
                  {measure.events.map(event => {
                    if (event.kind === 'repeat') {
                      return <span className="repeat-symbol" key={event.id} role="img" aria-label="Repetição do compasso anterior">%</span>
                    }

                    const content = <>
                      <span className="chord-symbol">{event.symbol}</span>
                      {event.duration === undefined
                        ? <span className="visually-hidden">Duração indefinida</span>
                        : <span className="chord-duration">{formatDuration(event.duration)} u</span>}
                    </>
                    return onSelectChord
                      ? <button className="chord" key={event.id} type="button" onClick={() => onSelectChord(event.id)}>{content}</button>
                      : <span className="chord" key={event.id}>{content}</span>
                  })}
                </li>
              ))}
            </ol>
          </section>
        )
      })}
    </section>
  )
}
