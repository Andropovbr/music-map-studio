import { useEffect, useRef, useState, type ReactElement } from 'react'
import { createProject, type Project } from './application/document/project'
import { buildCandidate, type ProjectEdit } from './application/editor/edits'
import { applyPrepared, createSession, prepareCandidate, redo, undo, type Preparation, type PreparedChange, type ReplacementLoss } from './application/editor/revisions'
import { prepareTextEdit, sectionToEditText } from './application/editor/text-edit'
import type { Diagnostic } from './domain/music/diagnostics'
import { formatDuration } from './domain/music/duration'
import type { EffectiveChord } from './domain/music/repeats'
import type { ChordEvent, Section } from './domain/music/song'
import type { ChordAppearance } from './domain/presentation/presentation'
import { ChordInspector } from './features/chord-inspector/ChordInspector'
import { QuickEntry } from './features/song-editor/QuickEntry'
import { SectionDraft, type MeasureTransfer } from './features/song-editor/SectionDraft'
import { SongMap } from './features/song-editor/SongMap'

type Draft =
  | { kind: 'section'; section: Section; isNew: boolean; revision: symbol; instance: number }
  | { kind: 'text'; sectionId: string; revision: symbol }

type Confirmation = { change: PreparedChange; onDone?: () => void; trigger: HTMLElement | null }

function newId(): string {
  return crypto.randomUUID()
}

function sectionLocation(project: Project, sectionId?: string, measureId?: string) {
  const sectionIndex = project.song.sections.findIndex(section => section.id === sectionId)
  const section = project.song.sections[sectionIndex]
  const measureIndex = section?.measures.findIndex(measure => measure.id === measureId) ?? -1
  return { section, sectionIndex, measureIndex, measure: section?.measures[measureIndex] }
}

function issueLocation(issue: Diagnostic, project: Project): string {
  if (issue.line !== undefined) return `Linha ${issue.line}, coluna ${issue.column ?? 1} · `
  const { section, sectionIndex, measureIndex } = sectionLocation(project, issue.sectionId, issue.measureId)
  const sectionNumber = issue.sectionNumber ?? sectionIndex + 1
  if (sectionNumber === 0) return ''

  const sectionName = issue.sectionName ?? section?.name
  const name = sectionName?.trim() ? ` (${sectionName})` : ''
  const measureNumber = issue.measureNumber ?? measureIndex + 1
  const measure = measureNumber === 0 ? '' : `, compasso ${measureNumber}`
  return `Seção ${sectionNumber}${name}${measure} · `
}

function lossMessage(project: Project, loss: ReplacementLoss): string {
  const { section, measure, measureIndex } = sectionLocation(project, loss.sectionId, loss.measureId)
  const chord = measure?.events.find(event => event.kind === 'chord' && event.id === loss.eventId)
  const properties = loss.properties.map(property => property === 'annotation' ? 'anotação' : 'aparência').join(' e ')
  const annotation = chord?.kind === 'chord' && chord.annotation ? ` (${chord.annotation})` : ''
  return `Em ${section?.name}, compasso ${measureIndex + 1}, ${chord?.kind === 'chord' ? chord.symbol : 'o trecho'} perderá ${properties}${annotation}.`
}

function repeatContent(chords: readonly EffectiveChord[]): string {
  return chords.map(chord => `${chord.symbol} (${chord.duration ? `${formatDuration(chord.duration)} u` : 'duração indefinida'})`).join(', ')
}

export function App(): ReactElement {
  const [session, setSession] = useState(() => createSession(createProject(newId())))
  const [metadata, setMetadata] = useState({ title: '', artist: '', key: '' })
  const [formula, setFormula] = useState(() => ({
    numerator: String(session.current.song.timeSignature.numerator),
    denominator: String(session.current.song.timeSignature.denominator),
  }))
  const [entryVersion, setEntryVersion] = useState(0)
  const [issues, setIssues] = useState<readonly Diagnostic[]>([])
  const [status, setStatus] = useState('')
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [reviewText, setReviewText] = useState('')
  const [selectedChordId, setSelectedChordId] = useState<string | null>(null)
  const issueMessage = useRef<HTMLDivElement>(null)
  const confirmationDialog = useRef<HTMLDialogElement>(null)
  const draftInstance = useRef(0)
  const draftTrigger = useRef<HTMLElement | null>(null)
  const selectedChordButton = useRef<HTMLButtonElement>(null)
  const current = session.current
  const selectedSection = current.song.sections.find(section => section.measures.some(measure =>
    measure.events.some(event => event.kind === 'chord' && event.id === selectedChordId),
  ))
  const selectedMeasure = selectedSection?.measures.find(measure => measure.events.some(event =>
    event.kind === 'chord' && event.id === selectedChordId,
  ))
  const selectedChord = selectedMeasure?.events.find((event): event is ChordEvent =>
    event.kind === 'chord' && event.id === selectedChordId,
  )

  useEffect(() => {
    if (issues.length > 0) issueMessage.current?.focus()
  }, [issues])

  useEffect(() => {
    if (confirmation !== null) confirmationDialog.current?.showModal()
  }, [confirmation])

  function applyChange(change: PreparedChange, confirmed: boolean): boolean {
    const result = applyPrepared(session, change, confirmed)
    if (!result.ok) {
      setIssues(result.issues)
      return false
    }
    setSession(result.value)
    return true
  }

  function processPreparation(prepared: Preparation, onDone?: () => void, trigger?: HTMLElement | null) {
    setStatus('')
    setIssues([])
    if (prepared.kind === 'invalid') {
      setIssues(prepared.issues)
    } else if (prepared.kind === 'unchanged') {
      onDone?.()
    } else if (prepared.change.losses.length > 0 || prepared.change.repeatImpacts.length > 0) {
      setConfirmation({
        change: prepared.change,
        onDone,
        trigger: trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null),
      })
    } else if (applyChange(prepared.change, false)) {
      onDone?.()
    }
  }

  function prepareEdit(edit: ProjectEdit, transfers: readonly MeasureTransfer[] = []): Preparation {
    let candidate = buildCandidate(current, edit)
    for (const { measureId, toSectionId } of transfers) {
      if (!candidate.ok) break
      const destination = candidate.value.song.sections.find(section => section.id === toSectionId)
      candidate = buildCandidate(candidate.value, {
        kind: 'moveMeasure', measureId, toSectionId, toIndex: destination?.measures.length ?? 0,
      })
    }
    return candidate.ok ? prepareCandidate(session, candidate.value) : { kind: 'invalid', issues: candidate.issues }
  }

  function editProject(edit: ProjectEdit, onDone?: () => void, trigger?: HTMLElement) {
    processPreparation(prepareEdit(edit), onDone, trigger)
  }

  function saveMetadata() {
    const { title, artist, key } = metadata
    const prepared = prepareEdit({
      kind: 'metadata',
      title,
      artist: artist.trim() === '' ? undefined : artist,
      key: key.trim() === '' ? undefined : key,
    })
    if (prepared.kind !== 'unchanged') processPreparation(prepared)
  }

  function saveFormula() {
    const numerator = /^\d+$/.test(formula.numerator) ? Number(formula.numerator) : NaN
    const denominator = Number(formula.denominator)
    editProject({ kind: 'timeSignature', timeSignature: { numerator, denominator } }, () => {
      setFormula({ numerator: String(numerator), denominator: String(denominator) })
    })
  }

  function travel(direction: 'undo' | 'redo') {
    const next = direction === 'undo' ? undo(session) : redo(session)
    if (next === session) return
    const { title, artist, key, timeSignature } = next.current.song
    setSession(next)
    setMetadata({ title, artist: artist ?? '', key: key ?? '' })
    setFormula({ numerator: String(timeSignature.numerator), denominator: String(timeSignature.denominator) })
    setDraft(null)
    setIssues([])
    setStatus(direction === 'undo' ? 'Alteração desfeita.' : 'Alteração refeita.')
  }

  function dismissDraft() {
    setDraft(null)
    setIssues([])
    if (draftTrigger.current?.isConnected) draftTrigger.current.focus()
  }

  function openSection(trigger: HTMLElement, section?: Section) {
    draftTrigger.current = trigger
    setIssues([])
    setDraft({
      kind: 'section',
      section: section ?? { id: newId(), name: '', measures: [] },
      isNew: section === undefined,
      revision: session.revision,
      instance: draftInstance.current++,
    })
  }

  function openReview(sectionId: string, trigger: HTMLElement) {
    const result = sectionToEditText(current, sectionId)
    if (!result.ok) {
      setIssues(result.issues)
      return
    }
    draftTrigger.current = trigger
    setIssues([])
    setDraft({ kind: 'text', sectionId, revision: session.revision })
    setReviewText(result.value)
  }

  function applyDraft(draftSection?: Section, transfers: readonly MeasureTransfer[] = [], trigger?: HTMLElement | null) {
    if (draft === null) return
    if (draft.revision !== session.revision) {
      setIssues([{ code: 'stale-revision', message: 'O mapa mudou. Reabra o trecho antes de aplicar.' }])
      return
    }
    if (draft.kind === 'section' && draftSection) {
      const edit: ProjectEdit = draft.isNew
        ? { kind: 'insertSection', index: current.song.sections.length, section: draftSection }
        : { kind: 'replaceSection', sectionId: draft.section.id, section: draftSection }
      processPreparation(prepareEdit(edit, transfers), dismissDraft, trigger)
    } else if (draft.kind === 'text') {
      processPreparation(prepareTextEdit(session, { kind: 'section', sectionId: draft.sectionId }, reviewText, newId), dismissDraft, trigger)
    }
  }

  function applyChord(chord: ChordEvent, appearance: ChordAppearance | null) {
    if (!selectedSection || !selectedMeasure) return
    const section = {
      ...selectedSection,
      measures: selectedSection.measures.map(measure => measure === selectedMeasure ? {
        ...measure,
        events: measure.events.map(event => event === selectedChord ? chord : event),
      } : measure),
    }
    const prepared = prepareEdit({ kind: 'replaceSection', sectionId: section.id, section, chordStyles: { [chord.id]: appearance } })
    if (prepared.kind === 'invalid') {
      processPreparation({ kind: 'invalid', issues: prepared.issues.map(issue => ({
        sectionId: section.id, measureId: selectedMeasure.id, ...issue,
      })) })
    } else {
      processPreparation(prepared, () => setStatus('Propriedades aplicadas.'))
    }
  }

  function finishEntry() {
    setEntryVersion(version => version + 1)
    setStatus('Trecho adicionado ao mapa.')
  }

  function addFromText(text: string) {
    processPreparation(prepareTextEdit(session, { kind: 'append' }, text, newId), finishEntry)
  }

  function closeConfirmation(accept: boolean) {
    confirmationDialog.current?.close()
    setConfirmation(null)
    if (accept && confirmation && applyChange(confirmation.change, true)) confirmation.onDone?.()
    else if (!accept && confirmation?.trigger?.isConnected) confirmation.trigger.focus()
  }

  return (
    <main className="studio">
      <header className="studio-header">
        <span className="studio-mark" aria-hidden="true"><span /><span /><span /></span>
        <h1>Music Map Studio</h1>
      </header>

      <form
        className="metadata"
        aria-label="Dados da música"
        onSubmit={event => {
          event.preventDefault()
          saveMetadata()
        }}
        onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) saveMetadata()
        }}
      >
        <label className="metadata-title">
          Título
          <input value={metadata.title} onChange={event => setMetadata({ ...metadata, title: event.target.value })} placeholder="Nome da música" />
        </label>
        <label>
          Artista
          <input value={metadata.artist} onChange={event => setMetadata({ ...metadata, artist: event.target.value })} placeholder="Opcional" />
        </label>
        <label>
          Tonalidade
          <input value={metadata.key} onChange={event => setMetadata({ ...metadata, key: event.target.value })} placeholder="Opcional" />
        </label>
        <button type="submit" hidden>Aplicar dados da música</button>
      </form>

      <div className="studio-toolbar">
        <div className="form-actions history-actions" role="group" aria-label="Edição do mapa">
          <button className="primary-button" type="button" onClick={event => openSection(event.currentTarget)}>Nova seção</button>
          <button className="quiet-button" type="button" disabled={session.undo.length === 0} onClick={() => travel('undo')}>Desfazer</button>
          <button className="quiet-button" type="button" disabled={session.redo.length === 0} onClick={() => travel('redo')}>Refazer</button>
        </div>
        <form className="formula-form" aria-label="Alterar fórmula de compasso" noValidate onSubmit={event => {
          event.preventDefault()
          saveFormula()
        }}>
          <span className="formula-label" aria-hidden="true">Fórmula</span>
          <input type="number" min="1" step="1" aria-label="Numerador" value={formula.numerator}
            onChange={event => setFormula({ ...formula, numerator: event.target.value })} />
          <span aria-hidden="true">/</span>
          <select aria-label="Denominador" value={formula.denominator}
            onChange={event => setFormula({ ...formula, denominator: event.target.value })}>
            {[1, 2, 4, 8, 16, 32].map(value => <option key={value}>{value}</option>)}
          </select>
          <button className="quiet-button" type="submit">Aplicar fórmula</button>
        </form>
      </div>

      <div className="editor-layout">
        <div className="editor-sidebar">
          {issues.length > 0 && (
            <div className="entry-error" role="alert" ref={issueMessage} tabIndex={-1}>
              <p>Revise o rascunho</p>
              <ul>
                {issues.map((issue, index) => (
                  <li key={`${issue.code}-${index}`}>
                    {issueLocation(issue, current)}
                    {issue.message}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {draft?.kind === 'section' && <SectionDraft key={draft.instance} section={draft.section} issues={issues}
            destinationSections={draft.isNew ? undefined : current.song.sections} onApply={applyDraft} onCancel={dismissDraft} />}
          {draft?.kind === 'text' && <section className="entry-panel active-editor" aria-labelledby="review-heading">
            <h2 id="review-heading">Revisar trecho</h2>
            <form className="quick-entry" onSubmit={event => {
              event.preventDefault()
              applyDraft(undefined, [], (event.nativeEvent as SubmitEvent).submitter)
            }}>
              <label htmlFor="review-text">Notação do trecho</label>
              <textarea id="review-text" autoFocus value={reviewText} spellCheck={false} onChange={event => setReviewText(event.target.value)} />
              <div className="form-actions">
                <button className="primary-button" type="submit">Aplicar revisão</button>
                <button className="quiet-button" type="button" onClick={dismissDraft}>Cancelar revisão</button>
              </div>
            </form>
          </section>}
          {selectedChord && <ChordInspector key={selectedChord.id} chord={selectedChord} hidden={draft !== null}
            appearance={current.presentation.chords[selectedChord.id]} onApply={applyChord}
            onInvalid={issue => setIssues([{ ...issue, sectionId: selectedSection?.id, measureId: selectedMeasure?.id }])}
            onClose={() => {
              selectedChordButton.current?.focus()
              setSelectedChordId(null)
              setIssues([])
            }} />}
          <section className="entry-panel" aria-labelledby="quick-entry-heading" hidden={draft !== null}>
            <h2 id="quick-entry-heading">Entrada rápida</h2>
            <QuickEntry
              key={entryVersion}
              initialText=""
              focusOnMount={entryVersion > 0}
              onApply={addFromText}
              onCancel={() => {
                setEntryVersion(version => version + 1)
                setIssues([])
                setStatus('')
              }}
            />
          </section>
          <p className="entry-status" role="status">{status}</p>
        </div>
        <SongMap project={current} selectedChordId={selectedChord?.id} selectedChordButton={selectedChordButton} onSelectChord={id => {
          setDraft(null)
          setIssues([])
          setSelectedChordId(id)
        }}
          onEditSection={(id, trigger) => openSection(trigger, current.song.sections.find(section => section.id === id))}
          onReviewSection={openReview}
          onMoveSection={(sectionId, toIndex, trigger) => editProject({ kind: 'moveSection', sectionId, toIndex }, undefined, trigger)}
          onRemoveSection={(sectionId, trigger) => editProject({ kind: 'removeSection', sectionId }, () => {
            if ((draft?.kind === 'section' && draft.section.id === sectionId) || (draft?.kind === 'text' && draft.sectionId === sectionId)) dismissDraft()
          }, trigger)} />
      </div>

      {confirmation !== null && (
        <dialog
          aria-labelledby="confirmation-heading"
          ref={confirmationDialog}
          onCancel={event => { event.preventDefault(); closeConfirmation(false) }}
        >
          <h2 id="confirmation-heading">Confirmar alteração do mapa</h2>
          {confirmation.change.losses.length > 0 && <>
            <p>A revisão substituirá ocorrências ambíguas e removerá suas personalizações.</p>
            <ul>{confirmation.change.losses.map((loss, index) => <li key={index}>{lossMessage(current, loss)}</li>)}</ul>
          </>}
          {confirmation.change.repeatImpacts.length > 0 && <ul>
            {confirmation.change.repeatImpacts.map(impact => {
              const { section, measureIndex } = sectionLocation(confirmation.change.candidate, impact.sectionId, impact.measureId)
              return <li key={`${impact.eventId}-${impact.possiblePreviousEventId ?? ''}`}>
                Em {section?.name}, compasso {measureIndex + 1}, % repetia {repeatContent(impact.before)} e passará a repetir {repeatContent(impact.after)}.
              </li>
            })}
          </ul>}
          <div className="form-actions">
            <button className="quiet-button" type="button" autoFocus onClick={() => closeConfirmation(false)}>Voltar ao rascunho</button>
            <button className="primary-button" type="button" onClick={() => closeConfirmation(true)}>Confirmar alteração</button>
          </div>
        </dialog>
      )}
    </main>
  )
}
