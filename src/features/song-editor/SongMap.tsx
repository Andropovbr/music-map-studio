import { useId, type ReactElement, type Ref } from 'react'
import type { Project } from '../../application/document/project'
import { formatDuration } from '../../domain/music/duration'
import { measureLines } from '../../domain/music/song'
import { mapSectionLabel } from './map-section-label'

export type SongMapProps = {
  project: Project
  onSelectChord?: (chordId: string) => void
  selectedChordId?: string | null
  selectedChordButton?: Ref<HTMLButtonElement>
  onEditSection?: (sectionId: string, trigger: HTMLButtonElement) => void
  onReviewSection?: (sectionId: string, trigger: HTMLButtonElement) => void
  onMoveSection?: (sectionId: string, toIndex: number, trigger: HTMLButtonElement) => void
  onRemoveSection?: (sectionId: string, trigger: HTMLButtonElement) => void
  onDuplicateLine?: (sectionId: string, firstMeasureId: string, trigger: HTMLElement) => void
  onAddLineCopies?: (sectionId: string, firstMeasureId: string, trigger: HTMLElement) => void
  lineCopyBlockedReason?: string
}

const unitNames: Readonly<Record<number, string>> = {
  1: 'semibreve',
  2: 'mínima',
  4: 'semínima',
  8: 'colcheia',
  16: 'semicolcheia',
  32: 'fusa',
}

export function SongMap({
  project, onSelectChord, selectedChordId, selectedChordButton, onEditSection, onReviewSection, onMoveSection, onRemoveSection,
  onDuplicateLine, onAddLineCopies, lineCopyBlockedReason,
}: SongMapProps): ReactElement {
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
        <p className="map-empty">Crie uma seção ou adicione um trecho pela entrada rápida.</p>
      )}

      {sections.map((section, sectionIndex) => {
        const headingId = `${idPrefix}-${sectionIndex}`
        const editId = `${headingId}-edit`
        const textId = `${headingId}-text`
        const moreId = `${headingId}-more`
        const sectionAppearance = project.presentation.sections[section.id]
        const sectionTitle = section.name.trim() === '' ? 'Seção sem nome' : section.name
        const sectionLabel = mapSectionLabel(section.name, sectionIndex)
        let measureCounter = 0
        return (
          <section className="map-section" key={section.id} aria-labelledby={headingId}>
            <header className="map-section-header">
              <h3 id={headingId} style={{
                color: sectionAppearance?.color,
                fontWeight: sectionAppearance?.bold === undefined ? undefined : sectionAppearance.bold ? 700 : 400,
              }}>{sectionTitle}</h3>
              <div className="map-section-actions">
                {onEditSection && <button id={editId} type="button" aria-labelledby={`${editId} ${headingId}`}
                  onClick={event => onEditSection(section.id, event.currentTarget)}>Editar visualmente</button>}
                {onReviewSection && <button id={textId} type="button" aria-labelledby={`${textId} ${headingId}`}
                  onClick={event => onReviewSection(section.id, event.currentTarget)}>Editar texto</button>}
                {(onMoveSection || onRemoveSection) && <details>
                  <summary id={moreId} aria-labelledby={`${moreId} ${headingId}`}>Mais opções</summary>
                  <div className="map-section-menu">
                    {onMoveSection && <>
                      <button type="button" disabled={sectionIndex === 0}
                        onClick={event => onMoveSection(section.id, sectionIndex - 1, event.currentTarget)}>Antecipar seção</button>
                      <button type="button" disabled={sectionIndex === sections.length - 1}
                        onClick={event => onMoveSection(section.id, sectionIndex + 1, event.currentTarget)}>Adiar seção</button>
                    </>}
                    {onRemoveSection && <button type="button" onClick={event => onRemoveSection(section.id, event.currentTarget)}>Remover seção</button>}
                  </div>
                </details>}
              </div>
            </header>
            {section.annotation && <p className="section-annotation">{section.annotation}</p>}
            <div className="map-lines">
              {measureLines(section.measures).map((line, lineIndex) => {
                const lineStart = measureCounter + 1
                const lineActionsId = `${headingId}-line-${lineIndex}-actions`
                const lineBlockedId = `${headingId}-line-${lineIndex}-blocked`
                const copyBlocked = Boolean(lineCopyBlockedReason)
                return (
                  <div className="map-line" key={line[0].id}>
                    <ol className="measures" role="list" start={lineStart}>
                      {line.map(measure => {
                        const measureIndex = measureCounter++
                        return (
                          <li className="measure" key={measure.id} aria-label={`Compasso ${measureIndex + 1}`}>
                            {measure.events.map((event, eventIndex) => {
                              if (event.kind === 'repeat') {
                                return <span className="repeat-symbol" key={event.id} role="img" aria-label="Repetição do compasso anterior">%</span>
                              }

                              const chordPrefix = `${headingId}-${measureIndex}-${eventIndex}`
                              const symbolId = `${chordPrefix}-symbol`
                              const durationId = `${chordPrefix}-duration`
                              const noteId = `${chordPrefix}-note`
                              const appearance = project.presentation.chords[event.id]
                              const style = { color: appearance?.color, fontWeight: appearance?.bold ? 700 : 500 }
                              const content = <>
                                <span className="chord-symbol" id={symbolId} style={{ textDecorationLine: appearance?.underline ? 'underline' : undefined }}>{event.symbol}</span>
                                {event.duration === undefined
                                  ? <span id={durationId} className="visually-hidden">Duração indefinida</span>
                                  : <span id={durationId} className="chord-duration">{formatDuration(event.duration)} u</span>}
                                {event.annotation && <span id={noteId} className="chord-annotation">{event.annotation}</span>}
                              </>
                              return onSelectChord
                                ? <button className="chord" key={event.id} type="button" style={style} aria-labelledby={symbolId}
                                  aria-describedby={event.annotation ? `${durationId} ${noteId}` : durationId}
                                  ref={selectedChordId === event.id ? selectedChordButton : undefined}
                                  aria-pressed={selectedChordId === event.id} onClick={() => onSelectChord(event.id)}>{content}</button>
                                : <span className="chord" key={event.id} style={style}>{content}</span>
                            })}
                          </li>
                        )
                      })}
                    </ol>
                    {(onDuplicateLine || onAddLineCopies) && <details className="map-line-actions">
                      <summary
                        id={lineActionsId}
                        aria-label={`Ações da linha ${lineIndex + 1} · ${sectionLabel}`}
                        aria-describedby={copyBlocked ? lineBlockedId : undefined}
                      >
                        Ações da linha
                      </summary>
                      <div className="map-line-menu">
                        {lineCopyBlockedReason && <p className="map-line-note" id={lineBlockedId}>{lineCopyBlockedReason}</p>}
                        {onDuplicateLine && <button
                          type="button"
                          disabled={copyBlocked}
                          aria-describedby={copyBlocked ? lineBlockedId : undefined}
                          onClick={event => {
                            const details = event.currentTarget.closest('details')
                            const summary = details?.querySelector('summary') ?? event.currentTarget
                            if (details && !copyBlocked) details.open = false
                            onDuplicateLine(section.id, line[0].id, summary)
                          }}
                        >
                          Duplicar linha
                        </button>}
                        {onAddLineCopies && <button
                          type="button"
                          disabled={copyBlocked}
                          aria-describedby={copyBlocked ? lineBlockedId : undefined}
                          onClick={event => {
                            const details = event.currentTarget.closest('details')
                            const summary = details?.querySelector('summary') ?? event.currentTarget
                            if (details && !copyBlocked) details.open = false
                            onAddLineCopies(section.id, line[0].id, summary)
                          }}
                        >
                          Adicionar N cópias
                        </button>}
                      </div>
                    </details>}
                  </div>
                )
              })}
            </div>
          </section>
        )
      })}
    </section>
  )
}
