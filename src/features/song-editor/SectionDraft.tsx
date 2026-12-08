import { useEffect, useId, useState, type ReactElement } from 'react'
import type { Diagnostic } from '../../domain/music/diagnostics'
import type { Duration } from '../../domain/music/duration'
import {
  moveMeasurePreservingLines,
  type Measure,
  type MeasureEvent,
  type Section,
} from '../../domain/music/song'
import { removeDraftMeasure } from './section-draft-state'

export type SectionDraftProps = {
  section: Section
  issues: readonly Diagnostic[]
  destinationSections?: readonly Section[]
  onDirtyChange?: (dirty: boolean) => void
  onApply: (draft: Section, transfers: readonly MeasureTransfer[], trigger: HTMLElement | null) => void
  onCancel: () => void
}

export type MeasureTransfer = { measureId: string; toSectionId: string }

const keepMeasureHere = '-1'
const unavailableDestination = '-2'

function sameDuration(left: Duration | undefined, right: Duration | undefined): boolean {
  return left?.numerator === right?.numerator && left?.denominator === right?.denominator
}

function sameEvent(left: MeasureEvent, right: MeasureEvent): boolean {
  if (left.id !== right.id || left.kind !== right.kind) return false
  if (left.kind === 'repeat' || right.kind === 'repeat') return left.kind === right.kind
  return left.symbol === right.symbol
    && left.annotation === right.annotation
    && sameDuration(left.duration, right.duration)
}

function sameSectionContent(left: Section, right: Section): boolean {
  return left.id === right.id
    && left.name === right.name
    && left.annotation === right.annotation
    && left.measures.length === right.measures.length
    && left.measures.every((measure, index) => {
      const other = right.measures[index]
      return measure.id === other.id
        && measure.lineBreakBefore === other.lineBreakBefore
        && measure.events.length === other.events.length
        && measure.events.every((event, eventIndex) => sameEvent(event, other.events[eventIndex]))
    })
}

function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  const reordered = items.slice()
  const [item] = reordered.splice(from, 1)
  reordered.splice(to, 0, item)
  return reordered
}

export function SectionDraft({
  section, issues, destinationSections = [], onDirtyChange, onApply, onCancel,
}: SectionDraftProps): ReactElement {
  const [confirmedSection, setConfirmedSection] = useState(section)
  const [draft, setDraft] = useState(section)
  const [destinations, setDestinations] = useState<ReadonlyMap<string, string>>(() => new Map())
  const titleId = useId()
  const errorId = useId()
  const availableSections = destinationSections.filter(item => item.id !== section.id)

  if (confirmedSection !== section) {
    setConfirmedSection(section)
    setDraft(section)
    setDestinations(new Map())
  }

  const dirty = destinations.size > 0 || !sameSectionContent(draft, section)
  useEffect(() => {
    onDirtyChange?.(dirty)
  }, [dirty, onDirtyChange])

  function changeMeasure(id: string, events: readonly MeasureEvent[]) {
    setDraft(previous => ({
      ...previous,
      measures: previous.measures.map(measure => measure.id === id ? { ...measure, events } : measure),
    }))
  }

  function changeMeasures(measures: readonly Measure[]) {
    setDraft(previous => ({ ...previous, measures }))
  }

  function changeDestination(measureId: string, sectionId?: string) {
    setDestinations(previous => {
      const next = new Map(previous)
      if (sectionId === undefined) next.delete(measureId)
      else next.set(measureId, sectionId)
      return next
    })
  }

  function moveMeasure(trigger: HTMLButtonElement, fromIndex: number, toIndex: number) {
    const summary = trigger.closest('details')?.querySelector('summary')
    changeMeasures(moveMeasurePreservingLines(draft.measures, fromIndex, toIndex))
    // Keep focus inside the measure controls when moving to an edge disables the clicked button.
    if (toIndex === 0 || toIndex === draft.measures.length - 1) summary?.focus()
  }

  return (
    <section className="entry-panel active-editor" aria-labelledby={titleId}>
      <h2 id={titleId}>Editar visualmente</h2>
      <form className="editor-fields" onSubmit={event => {
        event.preventDefault()
        const transfers = draft.measures.flatMap(measure => {
          const toSectionId = destinations.get(measure.id)
          return toSectionId === undefined ? [] : [{ measureId: measure.id, toSectionId }]
        })
        onApply(draft, transfers, (event.nativeEvent as SubmitEvent).submitter)
      }}>
        <div className="field-pair draft-section-fields">
          <label>
            Nome da seção
            <textarea rows={1} autoFocus value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} />
          </label>
          <label>
            Anotação da seção
            <textarea rows={1} value={draft.annotation ?? ''} onChange={event => {
              setDraft({ ...draft, annotation: event.target.value || undefined })
            }} />
          </label>
        </div>
        {draft.measures.map((measure, measureIndex) => {
          const { events } = measure
          const isRepeat = events[0]?.kind === 'repeat'
          const measureIssues = issues.filter(issue => issue.measureId === measure.id)
          const measureErrorId = `${errorId}-${measureIndex}`
          const destinationId = destinations.get(measure.id)
          const destinationIndex = availableSections.findIndex(item => item.id === destinationId)
          const destinationMissing = destinationId !== undefined && destinationIndex === -1
          const destinationErrorId = `${measureErrorId}-destination`
          return (
            <fieldset className="draft-measure" key={measure.id} aria-describedby={measureIssues.length === 0 ? undefined : measureErrorId}>
              <legend>Compasso {measureIndex + 1}</legend>
              {isRepeat && <p className="draft-repeat">% Repetição do compasso anterior</p>}
              {events.some(event => event.kind === 'chord') && <div className="draft-chords">
                {events.map((event, index) => event.kind === 'chord' && (
                  <div className="draft-chord" key={event.id}>
                    <label>
                      Cifra do acorde {index + 1}
                      <textarea rows={1} value={event.symbol} aria-invalid={measureIssues.some(issue => issue.eventId === event.id) || undefined} onChange={change => {
                        const symbol = change.target.value
                        changeMeasure(measure.id, events.map(item => item === event ? { ...event, symbol } : item))
                      }} />
                    </label>
                    <div className="form-actions compact-actions">
                      <button className="quiet-button" type="button" aria-label={`Antecipar acorde ${index + 1}`} disabled={index === 0}
                        onClick={() => changeMeasure(measure.id, moveItem(events, index, index - 1))}>←</button>
                      <button className="quiet-button" type="button" aria-label={`Adiar acorde ${index + 1}`} disabled={index === events.length - 1}
                        onClick={() => changeMeasure(measure.id, moveItem(events, index, index + 1))}>→</button>
                      <button className="quiet-button" type="button" aria-label={`Remover acorde ${index + 1}`}
                        onClick={() => changeMeasure(measure.id, events.filter(item => item !== event))}>Remover</button>
                    </div>
                  </div>
                ))}
              </div>}
              {measureIssues.length > 0 && <ul className="draft-error" id={measureErrorId}>
                {measureIssues.map((issue, index) => <li key={`${issue.code}-${index}`}>{issue.message}</li>)}
              </ul>}
              {destinationMissing && <div>
                <p className="draft-error" id={destinationErrorId} role="alert">A seção de destino foi removida do mapa.</p>
                <button className="quiet-button" type="button" aria-describedby={destinationErrorId} onClick={event => {
                  event.currentTarget.closest('fieldset')?.querySelector('summary')?.focus()
                  changeDestination(measure.id)
                }}>Descartar transferência</button>
              </div>}
              <div className="draft-measure-footer">
                <div className="form-actions compact-actions">
                  {isRepeat
                    ? <button className="quiet-button" type="button" onClick={() => changeMeasure(measure.id, [])}>Remover repetição</button>
                    : <button className="quiet-button" type="button" onClick={() => {
                      changeMeasure(measure.id, [...events, { kind: 'chord', id: crypto.randomUUID(), symbol: '' }])
                    }}>Adicionar acorde</button>}
                  {events.length === 0 && <button className="quiet-button" type="button" onClick={() => {
                    changeMeasure(measure.id, [{ kind: 'repeat', id: crypto.randomUUID() }])
                  }}>Repetir compasso anterior</button>}
                </div>
                <details className="measure-secondary-actions" onKeyDown={event => {
                  if (event.key === 'Escape' && event.currentTarget.open) {
                    event.preventDefault()
                    event.stopPropagation()
                    event.currentTarget.open = false
                    event.currentTarget.querySelector('summary')?.focus()
                  }
                }}>
                  <summary aria-label={`Ações do compasso ${measureIndex + 1}`}>Ações do compasso</summary>
                  <div className="measure-secondary-panel">
                    <div className="form-actions compact-actions measure-actions">
                      <button className="quiet-button" type="button" disabled={measureIndex === 0}
                        onClick={event => moveMeasure(event.currentTarget, measureIndex, measureIndex - 1)}>Antecipar compasso</button>
                      <button className="quiet-button" type="button" disabled={measureIndex === draft.measures.length - 1}
                        onClick={event => moveMeasure(event.currentTarget, measureIndex, measureIndex + 1)}>Adiar compasso</button>
                      <button className="quiet-button" type="button" onClick={event => {
                        const form = event.currentTarget.form
                        const { measures: nextMeasures, destinations: nextDestinations } =
                          removeDraftMeasure(draft.measures, destinations, measureIndex)
                        changeMeasures(nextMeasures)
                        setDestinations(nextDestinations)
                        requestAnimationFrame(() => {
                          if (!form?.isConnected) return
                          const targetIndex = Math.min(measureIndex, nextMeasures.length - 1)
                          const summaries = form.querySelectorAll<HTMLElement>('.measure-secondary-actions > summary')
                          const target = targetIndex >= 0 ? summaries[targetIndex] : form.querySelector<HTMLElement>('.draft-add-measure')
                          target?.focus()
                        })
                      }}>Remover compasso</button>
                    </div>
                    {availableSections.length > 0 && <label className="measure-destination">
                      Mover para o fim da seção
                      <select value={destinationMissing ? unavailableDestination : destinationIndex}
                        aria-invalid={destinationMissing || undefined}
                        aria-describedby={destinationMissing ? destinationErrorId : undefined}
                        onChange={event => {
                          const value = event.currentTarget.value
                          if (value === keepMeasureHere) {
                            changeDestination(measure.id)
                          } else {
                            const destination = availableSections[Number(value)]
                            if (destination !== undefined) changeDestination(measure.id, destination.id)
                          }
                        }}>
                        <option value={keepMeasureHere}>Manter nesta seção</option>
                        {destinationMissing && <option value={unavailableDestination} disabled>Destino indisponível</option>}
                        {availableSections.map((item, index) => {
                          const name = item.name.trim() || 'Seção sem nome'
                          const occurrence = destinationSections.filter(section => section.name.trim() === item.name.trim()).length
                          return <option key={item.id} value={index}>
                            {occurrence > 1 ? `${name} · seção ${destinationSections.indexOf(item) + 1}` : name}
                          </option>
                        })}
                      </select>
                    </label>}
                  </div>
                </details>
              </div>
            </fieldset>
          )
        })}
        <div className="form-actions">
          <button className="quiet-button draft-add-measure" type="button" onClick={() => {
            changeMeasures([...draft.measures, { id: crypto.randomUUID(), events: [] }])
          }}>Adicionar compasso</button>
          <button className="primary-button" type="submit">Aplicar seção</button>
          <button className="quiet-button" type="button" onClick={onCancel}>Cancelar edição</button>
        </div>
      </form>
    </section>
  )
}
