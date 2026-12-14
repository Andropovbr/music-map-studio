import { useEffect, useEffectEvent, useId, useRef, useState, type ReactElement } from 'react'
import { createProject, type Project } from './application/document/project'
import { buildCandidate, type ProjectEdit } from './application/editor/edits'
import { copyCountErrorMessage, maximumCopyCount, parseCopyCount, prepareLineCopies } from './application/editor/line-copy'
import { prepareCandidate, type Preparation, type PreparedChange, type ReplacementLoss, type Session } from './application/editor/revisions'
import {
  acceptImport, applyAndSave, prepareImport, requiresReplacementConfirmation, restoreSession, startNewProject, travelAndSave,
  type PreparedImport, type SessionUpdate,
} from './application/editor/session-io'
import { prepareTextEdit, sectionToEditText } from './application/editor/text-edit'
import type { Diagnostic } from './domain/music/diagnostics'
import { formatDuration } from './domain/music/duration'
import type { EffectiveChord } from './domain/music/repeats'
import { measureLines, type ChordEvent, type Section } from './domain/music/song'
import type { ChordAppearance, PrintSettings } from './domain/presentation/presentation'
import { ChordInspector } from './features/chord-inspector/ChordInspector'
import { PrintPreview } from './features/print-preview/PrintPreview'
import { QuickEntry } from './features/song-editor/QuickEntry'
import { SectionDraft, type MeasureTransfer } from './features/song-editor/SectionDraft'
import { SongMap } from './features/song-editor/SongMap'
import { duplicateLineStatus } from './features/song-editor/line-copy-status'
import { mapSectionLabel } from './features/song-editor/map-section-label'
import { createLocalAutosave } from './infrastructure/persistence/local-autosave'
import { decodeProject, encodeProject } from './infrastructure/persistence/project-json'

type Draft =
  | { kind: 'section'; section: Section; isNew: boolean; revision: symbol; instance: number }
  | { kind: 'text'; sectionId: string; initialText: string; revision: symbol }

type Confirmation = { trigger: HTMLElement | null } & (
  | { kind: 'edit'; change: PreparedChange; onDone?: (next: Session) => void }
  | { kind: 'import'; prepared: PreparedImport }
  | { kind: 'new-project'; baseRevision: symbol }
)

type ImportRead = { kind: 'reading' } | { kind: 'ready'; text: string } | { kind: 'failed' }

type CopyDialog = {
  sectionId: string
  firstMeasureId: string
  lineNumber: number
  sectionLabel: string
  baseRevision: symbol
  trigger: HTMLElement
  error?: string
}

const projectCodec = { decode: decodeProject, encode: encodeProject }
const autosave = createLocalAutosave(() => window.localStorage, projectCodec)

function newId(): string {
  return crypto.randomUUID()
}

function metadataFields({ title, artist, key }: Project['song']) {
  return { title, artist: artist ?? '', key: key ?? '' }
}

function editedOptionalMetadata(value: string, confirmed: string | undefined): string | undefined {
  return value === confirmed || value.trim() !== '' ? value : undefined
}

function formulaFields({ timeSignature }: Project['song']) {
  return { numerator: String(timeSignature.numerator), denominator: String(timeSignature.denominator) }
}

function sectionLocation(project: Project, sectionId?: string, measureId?: string) {
  const sectionIndex = project.song.sections.findIndex(section => section.id === sectionId)
  const section = project.song.sections[sectionIndex]
  const measureIndex = section?.measures.findIndex(measure => measure.id === measureId) ?? -1
  return { section, sectionIndex, measureIndex, measure: section?.measures[measureIndex] }
}

function issueLocation(issue: Diagnostic, project?: Project): string {
  if (issue.line !== undefined) return `Linha ${issue.line}, coluna ${issue.column ?? 1} · `
  const { section, sectionIndex = -1, measureIndex = -1 } = project
    ? sectionLocation(project, issue.sectionId, issue.measureId)
    : {}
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
  const [{ session, storageIssue }, setSessionUpdate] = useState(() => restoreSession(createProject(newId()), autosave))
  const [metadata, setMetadata] = useState(() => metadataFields(session.current.song))
  const [formula, setFormula] = useState(() => formulaFields(session.current.song))
  const [entryVersion, setEntryVersion] = useState(0)
  const [hasQuickDraft, setHasQuickDraft] = useState(false)
  const [issues, setIssues] = useState<readonly Diagnostic[]>([])
  const [status, setStatus] = useState('')
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null)
  const [copyDialog, setCopyDialog] = useState<CopyDialog | null>(null)
  const [importRead, setImportRead] = useState<ImportRead | null>(null)
  const [importIssues, setImportIssues] = useState<readonly Diagnostic[]>([])
  const [draft, setDraft] = useState<Draft | null>(null)
  const [hasSectionChanges, setHasSectionChanges] = useState(false)
  const [hasChordChanges, setHasChordChanges] = useState(false)
  const [reviewText, setReviewText] = useState('')
  const [selectedChordId, setSelectedChordId] = useState<string | null>(null)
  const [showPrintPreview, setShowPrintPreview] = useState(false)
  const [showAllLines, setShowAllLines] = useState(false)
  const issueMessage = useRef<HTMLDivElement>(null)
  const importIssueMessage = useRef<HTMLDivElement>(null)
  const newProjectButton = useRef<HTMLButtonElement>(null)
  const openProjectButton = useRef<HTMLButtonElement>(null)
  const projectFile = useRef<HTMLInputElement>(null)
  const confirmationDialog = useRef<HTMLDialogElement>(null)
  const copyCountDialog = useRef<HTMLDialogElement>(null)
  const copyCountInput = useRef<HTMLInputElement>(null)
  const copyCountInputId = useId()
  const copyCountErrorId = useId()
  const copyCountContextId = useId()
  const draftInstance = useRef(0)
  const draftTrigger = useRef<HTMLElement | null>(null)
  const selectedChordButton = useRef<HTMLButtonElement>(null)
  const printPreviewButton = useRef<HTMLButtonElement>(null)
  const returnFromPrintPreview = useRef(false)
  const current = session.current
  const savedMetadata = metadataFields(current.song)
  const savedFormula = formulaFields(current.song)
  const hasPendingFormula = formula.numerator !== savedFormula.numerator || formula.denominator !== savedFormula.denominator
  const hasPendingDraft = draft !== null || hasQuickDraft
    || metadata.title !== savedMetadata.title || metadata.artist !== savedMetadata.artist || metadata.key !== savedMetadata.key
    || hasPendingFormula
  const selectedSection = current.song.sections.find(section => section.measures.some(measure =>
    measure.events.some(event => event.kind === 'chord' && event.id === selectedChordId),
  ))
  const selectedMeasure = selectedSection?.measures.find(measure => measure.events.some(event =>
    event.kind === 'chord' && event.id === selectedChordId,
  ))
  const selectedChord = selectedMeasure?.events.find((event): event is ChordEvent =>
    event.kind === 'chord' && event.id === selectedChordId,
  )
  const hasPendingCopyBlocker = hasQuickDraft || hasPendingFormula
    || (draft?.kind === 'text' && reviewText !== draft.initialText)
    || (draft?.kind === 'section' && hasSectionChanges)
    || (selectedChord !== undefined && hasChordChanges)
  const lineCopyBlockedReason = hasPendingCopyBlocker
    ? 'Aplique ou descarte o rascunho antes de copiar esta linha.'
    : undefined

  useEffect(() => {
    if (issues.length > 0) issueMessage.current?.focus()
  }, [issues])

  useEffect(() => {
    const active = document.activeElement
    if (importIssues.length > 0 && (active === document.body || active === openProjectButton.current)) {
      importIssueMessage.current?.focus()
    }
  }, [importIssues])

  useEffect(() => {
    if (confirmation !== null) confirmationDialog.current?.showModal()
  }, [confirmation])

  const isCopyDialogOpen = copyDialog !== null
  useEffect(() => {
    if (isCopyDialogOpen && copyCountDialog.current && !copyCountDialog.current.open) {
      copyCountDialog.current.showModal()
      copyCountInput.current?.focus()
    }
  }, [isCopyDialogOpen])

  useEffect(() => {
    if (!showPrintPreview && returnFromPrintPreview.current) {
      returnFromPrintPreview.current = false
      printPreviewButton.current?.focus()
    }
  }, [showPrintPreview])

  const finishImportRead = useEffectEvent((text: string) => {
    setImportRead(null)
    const result = prepareImport(session, text, projectCodec)
    if (!result.ok) {
      setImportIssues(result.issues)
      return
    }

    if (result.value.requiresConfirmation || hasPendingDraft || storageIssue !== undefined) {
      setConfirmation({ kind: 'import', prepared: result.value, trigger: openProjectButton.current })
    } else {
      installImport(result.value, false)
    }
  })

  useEffect(() => {
    if (confirmation !== null || copyDialog !== null) return
    if (importRead?.kind === 'ready') finishImportRead(importRead.text)
    if (importRead?.kind === 'failed') {
      setImportRead(null)
      setImportIssues([{ code: 'project-file-read-failed', message: 'Não foi possível ler o arquivo selecionado.' }])
    }
  }, [importRead, confirmation, copyDialog])

  async function readImport(file: File) {
    const request = { kind: 'reading' } as const
    setImportIssues([])
    setImportRead(request)
    try {
      const text = await file.text()
      setImportRead(active => active === request ? { kind: 'ready', text } : active)
    } catch {
      setImportRead(active => active === request ? { kind: 'failed' } : active)
    }
  }

  function installImport(prepared: PreparedImport, confirmed: boolean) {
    const result = acceptImport(session, prepared, confirmed, autosave)
    if (!result.ok) {
      setImportIssues(result.issues)
      return
    }
    installSession(result.value, 'Projeto aberto.')
  }

  function requestNewProject(trigger: HTMLElement) {
    if (hasPendingDraft || requiresReplacementConfirmation(session) || storageIssue !== undefined) {
      setConfirmation({ kind: 'new-project', baseRevision: session.revision, trigger })
    } else {
      installNewProject(session.revision)
    }
  }

  function installNewProject(baseRevision: symbol) {
    const result = startNewProject(session, baseRevision, newId(), autosave)
    if (!result.ok) {
      setIssues(result.issues)
      return
    }
    setImportRead(null)
    installSession(result.value, 'Projeto criado.')
  }

  function installSession(update: SessionUpdate, message: string) {
    const { song } = update.session.current
    copyCountDialog.current?.close()
    setCopyDialog(null)
    setSessionUpdate(update)
    setShowAllLines(false)
    setMetadata(metadataFields(song))
    setFormula(formulaFields(song))
    draftTrigger.current = null
    setDraft(null)
    setHasSectionChanges(false)
    setHasChordChanges(false)
    setReviewText('')
    setSelectedChordId(null)
    resetQuickEntry()
    setIssues([])
    setImportIssues([])
    setStatus(message)
  }

  function exportCurrentProject() {
    const url = URL.createObjectURL(new Blob([encodeProject(current)], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'music-map-studio.json'
    document.body.append(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 0)
  }

  function applyChange(change: PreparedChange, confirmed: boolean) {
    const result = applyAndSave(session, change, confirmed, autosave)
    if (!result.ok) {
      setIssues(result.issues)
      return null
    }
    setSessionUpdate(result.value)
    return result.value.session
  }

  function processPreparation(prepared: Preparation, onDone?: (next: Session) => void, trigger?: HTMLElement | null) {
    setStatus('')
    setIssues([])
    if (prepared.kind === 'invalid') {
      setIssues(prepared.issues)
    } else if (prepared.kind === 'unchanged') {
      onDone?.(session)
    } else if (prepared.change.losses.length > 0 || prepared.change.repeatImpacts.length > 0) {
      setConfirmation({
        kind: 'edit',
        change: prepared.change,
        onDone,
        trigger: trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null),
      })
    } else {
      const next = applyChange(prepared.change, false)
      if (next) onDone?.(next)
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

  function savePrintSettings(settings: PrintSettings) {
    const prepared = prepareEdit({ kind: 'print', settings })
    if (prepared.kind === 'invalid') setIssues(prepared.issues)
    if (prepared.kind !== 'prepared') return

    const next = applyChange(prepared.change, false)
    if (next) {
      // O ajuste mantém a música e só pode avançar a revisão de um rascunho ainda atual.
      setDraft(openDraft => openDraft?.revision === prepared.change.baseRevision
        ? { ...openDraft, revision: next.revision }
        : openDraft)
    }
  }

  function saveMetadata() {
    const { title, artist, key } = metadata
    const prepared = prepareEdit({
      kind: 'metadata',
      title,
      artist: editedOptionalMetadata(artist, current.song.artist),
      key: editedOptionalMetadata(key, current.song.key),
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
    const update = travelAndSave(session, direction, autosave)
    if (update.session === session) return
    const { song } = update.session.current
    copyCountDialog.current?.close()
    setCopyDialog(null)
    setSessionUpdate(update)
    setMetadata(metadataFields(song))
    setFormula(formulaFields(song))
    setDraft(null)
    setHasSectionChanges(false)
    setIssues([])
    setStatus(direction === 'undo' ? 'Alteração desfeita.' : 'Alteração refeita.')
  }

  function dismissDraft() {
    setDraft(null)
    setHasSectionChanges(false)
    setIssues([])
    if (draftTrigger.current?.isConnected) draftTrigger.current.focus()
  }

  function openSection(trigger: HTMLElement, section?: Section) {
    draftTrigger.current = trigger
    setIssues([])
    setHasSectionChanges(false)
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
    setHasSectionChanges(false)
    setDraft({ kind: 'text', sectionId, initialText: result.value, revision: session.revision })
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

  function applyLineCopies(
    sectionId: string,
    firstMeasureId: string,
    copies: number,
    trigger: HTMLElement,
    successStatus: (project: Project) => string,
  ) {
    if (hasPendingCopyBlocker) {
      setIssues([{
        code: 'pending-draft',
        message: 'Aplique ou descarte o rascunho antes de copiar esta linha.',
        sectionId,
        measureId: firstMeasureId,
      }])
      return
    }
    const prepared = prepareLineCopies(session, sectionId, firstMeasureId, copies, newId)
    processPreparation(prepared, next => {
      if (prepared.kind === 'prepared') {
        if (draft?.kind === 'text' && draft.revision === prepared.change.baseRevision && draft.sectionId === sectionId && reviewText === draft.initialText) {
          const refreshed = sectionToEditText(next.current, sectionId)
          if (refreshed.ok) {
            setReviewText(refreshed.value)
            setDraft({ ...draft, initialText: refreshed.value, revision: next.revision })
          } else {
            setDraft({ ...draft, revision: next.revision })
          }
        } else {
          setDraft(openDraft => {
            if (openDraft?.revision !== prepared.change.baseRevision) return openDraft
            if (openDraft.kind === 'section' && !openDraft.isNew && openDraft.section.id === sectionId) {
              const updatedSection = next.current.song.sections.find(item => item.id === openDraft.section.id)
              if (updatedSection !== undefined) {
                return { ...openDraft, section: updatedSection, revision: next.revision }
              }
            }
            return { ...openDraft, revision: next.revision }
          })
        }
      }
      setStatus(successStatus(next.current))
      if (trigger.isConnected) trigger.focus()
    }, trigger)
  }

  function duplicateLine(sectionId: string, firstMeasureId: string, trigger: HTMLElement) {
    applyLineCopies(sectionId, firstMeasureId, 1, trigger, project => duplicateLineStatus(project.song, sectionId))
  }

  function openLineCopyDialog(sectionId: string, firstMeasureId: string, trigger: HTMLElement) {
    if (hasPendingCopyBlocker) {
      setIssues([{
        code: 'pending-draft',
        message: 'Aplique ou descarte o rascunho antes de copiar esta linha.',
        sectionId,
        measureId: firstMeasureId,
      }])
      return
    }
    const sectionIndex = current.song.sections.findIndex(item => item.id === sectionId)
    const section = current.song.sections[sectionIndex]
    const lineIndex = section ? measureLines(section.measures).findIndex(line => line[0].id === firstMeasureId) : -1
    setIssues([])
    setStatus('')
    setCopyDialog({
      sectionId,
      firstMeasureId,
      lineNumber: lineIndex >= 0 ? lineIndex + 1 : 1,
      sectionLabel: section ? mapSectionLabel(section.name, sectionIndex) : 'Seção sem nome',
      baseRevision: session.revision,
      trigger,
    })
  }

  function closeCopyDialog() {
    copyCountDialog.current?.close()
    const trigger = copyDialog?.trigger
    setCopyDialog(null)
    if (trigger?.isConnected) trigger.focus()
  }

  function submitCopyDialog() {
    if (copyDialog === null) return
    const { sectionId, firstMeasureId, baseRevision, trigger } = copyDialog
    if (hasPendingCopyBlocker) {
      copyCountDialog.current?.close()
      setCopyDialog(null)
      setIssues([{
        code: 'pending-draft',
        message: 'Aplique ou descarte o rascunho antes de copiar esta linha.',
        sectionId,
        measureId: firstMeasureId,
      }])
      return
    }
    if (baseRevision !== session.revision) {
      copyCountDialog.current?.close()
      setCopyDialog(null)
      setIssues([{
        code: 'stale-revision',
        message: 'O mapa mudou. Reabra as ações da linha antes de copiar.',
        sectionId,
        measureId: firstMeasureId,
      }])
      return
    }
    const rawValue = copyCountInput.current?.value ?? ''
    const copies = copyCountInput.current?.validity.badInput ? undefined : parseCopyCount(rawValue)
    if (copies === undefined) {
      setCopyDialog(open => open === null ? null : { ...open, error: copyCountErrorMessage })
      copyCountInput.current?.focus()
      return
    }
    copyCountDialog.current?.close()
    setCopyDialog(null)
    applyLineCopies(
      sectionId,
      firstMeasureId,
      copies,
      trigger,
      () => copies === 1 ? '1 cópia da linha adicionada.' : `${copies} cópias da linha adicionadas.`,
    )
  }

  function resetQuickEntry() {
    setEntryVersion(version => version + 1)
    setHasQuickDraft(false)
  }

  function finishEntry() {
    resetQuickEntry()
    setStatus('Trecho adicionado ao mapa.')
  }

  function addFromText(text: string) {
    processPreparation(prepareTextEdit(session, { kind: 'append' }, text, newId), finishEntry)
  }

  function closeConfirmation(accept: boolean) {
    confirmationDialog.current?.close()
    setConfirmation(null)
    if (!confirmation) return
    if (!accept) {
      if (confirmation.trigger?.isConnected) confirmation.trigger.focus()
    } else if (confirmation.kind === 'import') {
      installImport(confirmation.prepared, true)
    } else if (confirmation.kind === 'new-project') {
      installNewProject(confirmation.baseRevision)
    } else {
      const next = applyChange(confirmation.change, true)
      if (next) confirmation.onDone?.(next)
    }
  }

  const storageFeedback = (
    <div className="studio-storage-feedback" role="status">
      {storageIssue && <p className="storage-warning">
        <strong>Salvamento automático.</strong> {storageIssue.message} Exporte o JSON para guardar o projeto atual.
      </p>}
    </div>
  )

  const editor = (
    <main className="studio studio-editor" hidden={showPrintPreview}>
      <header className="studio-header">
        <span className="studio-mark" aria-hidden="true"><span /><span /><span /></span>
        <h1>Music Map Studio</h1>
        <div className="form-actions project-actions" role="group" aria-label="Arquivos do projeto">
          <button className="quiet-button" type="button" ref={newProjectButton}
            onMouseDown={event => event.preventDefault()}
            onClick={event => requestNewProject(event.currentTarget)}>Novo projeto</button>
          <button className="quiet-button" type="button" ref={openProjectButton} disabled={importRead !== null}
            onClick={() => projectFile.current?.click()}>Abrir JSON</button>
          <button className="quiet-button" type="button" onClick={exportCurrentProject}>Exportar JSON</button>
          <button className="quiet-button" type="button" ref={printPreviewButton} disabled={importRead !== null || confirmation !== null || copyDialog !== null}
            onClick={() => setShowPrintPreview(true)}>
            Prévia de impressão
          </button>
          <input type="file" accept=".json,application/json" hidden ref={projectFile} onChange={event => {
            const file = event.currentTarget.files?.[0]
            event.currentTarget.value = ''
            if (file) void readImport(file)
          }} />
        </div>
      </header>

      {!showPrintPreview && storageFeedback}
      {importIssues.length > 0 && <div className="entry-error project-feedback" role="alert" ref={importIssueMessage} tabIndex={-1}>
        <p>Não foi possível abrir o projeto</p>
        <ul>{importIssues.map((issue, index) => <li key={`${issue.code}-${index}`}>
          {issueLocation(issue) || (issue.path ? `${issue.path} · ` : '')}{issue.message}
        </li>)}</ul>
      </div>}

      <form
        className="metadata"
        aria-label="Dados da música"
        onSubmit={event => {
          event.preventDefault()
          saveMetadata()
        }}
        onBlur={event => {
          // A troca de projeto pode receber o foco enquanto há dados por aplicar.
          if ((confirmation === null || confirmation.kind === 'edit') && event.relatedTarget !== newProjectButton.current
            && !event.currentTarget.contains(event.relatedTarget)) saveMetadata()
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
            destinationSections={draft.isNew ? undefined : current.song.sections} onDirtyChange={setHasSectionChanges}
            onApply={applyDraft} onCancel={dismissDraft} />}
          {draft?.kind === 'text' && <section className="entry-panel active-editor" aria-labelledby="review-heading">
            <h2 id="review-heading">Editar texto</h2>
            <form className="quick-entry" onSubmit={event => {
              event.preventDefault()
              applyDraft(undefined, [], (event.nativeEvent as SubmitEvent).submitter)
            }}>
              <label htmlFor="review-text">Notação do trecho</label>
              <textarea id="review-text" autoFocus value={reviewText} spellCheck={false} onChange={event => setReviewText(event.target.value)} />
              <div className="form-actions">
                <button className="primary-button" type="submit">Aplicar texto</button>
                <button className="quiet-button" type="button" onClick={dismissDraft}>Cancelar edição</button>
              </div>
            </form>
          </section>}
          {selectedChord && <ChordInspector key={selectedChord.id} chord={selectedChord} hidden={draft !== null}
            appearance={current.presentation.chords[selectedChord.id]} onDirtyChange={setHasChordChanges} onApply={applyChord}
            onInvalid={issue => setIssues([{ ...issue, sectionId: selectedSection?.id, measureId: selectedMeasure?.id }])}
            onClose={() => {
              selectedChordButton.current?.focus()
              setSelectedChordId(null)
              setHasChordChanges(false)
              setIssues([])
            }} />}
          <section className="entry-panel" aria-labelledby="quick-entry-heading" hidden={draft !== null}>
            <h2 id="quick-entry-heading">Entrada rápida</h2>
            <QuickEntry
              key={entryVersion}
              initialText=""
              focusOnMount={entryVersion > 0}
              onDraftChange={text => setHasQuickDraft(text !== '')}
              onApply={addFromText}
              onCancel={() => {
                resetQuickEntry()
                setIssues([])
                setStatus('')
              }}
            />
          </section>
          <p className="entry-status" role="status">{status}</p>
        </div>
        <SongMap project={current} selectedChordId={selectedChord?.id} selectedChordButton={selectedChordButton} onSelectChord={id => {
          setDraft(null)
          setHasSectionChanges(false)
          if (id !== selectedChordId) setHasChordChanges(false)
          setIssues([])
          setSelectedChordId(id)
        }}
          onEditSection={(id, trigger) => openSection(trigger, current.song.sections.find(section => section.id === id))}
          onReviewSection={openReview}
          onMoveSection={(sectionId, toIndex, trigger) => editProject({ kind: 'moveSection', sectionId, toIndex }, undefined, trigger)}
          onRemoveSection={(sectionId, trigger) => editProject({ kind: 'removeSection', sectionId }, () => {
            if ((draft?.kind === 'section' && draft.section.id === sectionId) || (draft?.kind === 'text' && draft.sectionId === sectionId)) dismissDraft()
          }, trigger)}
          onDuplicateLine={duplicateLine}
          onAddLineCopies={openLineCopyDialog}
          lineCopyBlockedReason={lineCopyBlockedReason} />
      </div>

      {copyDialog !== null && (
        <dialog
          aria-labelledby="copy-count-heading"
          aria-describedby={copyCountContextId}
          ref={copyCountDialog}
          onCancel={event => { event.preventDefault(); closeCopyDialog() }}
        >
          <h2 id="copy-count-heading">Adicionar cópias da linha</h2>
          <p id={copyCountContextId} className="dialog-context">Linha {copyDialog.lineNumber} · {copyDialog.sectionLabel}</p>
          <form
            className="editor-fields"
            noValidate
            onSubmit={event => {
              event.preventDefault()
              submitCopyDialog()
            }}
          >
            <label htmlFor={copyCountInputId}>Quantidade de cópias adicionais</label>
            <input
              id={copyCountInputId}
              ref={copyCountInput}
              type="number"
              min={1}
              max={maximumCopyCount}
              step={1}
              defaultValue=""
              placeholder={`1 a ${maximumCopyCount}`}
              autoFocus
              aria-invalid={copyDialog.error !== undefined || undefined}
              aria-describedby={copyDialog.error !== undefined ? copyCountErrorId : undefined}
              onChange={() => {
                if (copyDialog.error !== undefined) {
                  setCopyDialog(open => open === null ? null : { ...open, error: undefined })
                }
              }}
            />
            {copyDialog.error && (
              <p id={copyCountErrorId} className="draft-error" role="alert">
                {copyDialog.error}
              </p>
            )}
            <div className="form-actions">
              <button className="quiet-button" type="button" onClick={closeCopyDialog}>Cancelar</button>
              <button className="primary-button" type="submit">Adicionar cópias</button>
            </div>
          </form>
        </dialog>
      )}

      {confirmation !== null && (
        <dialog
          aria-labelledby="confirmation-heading"
          ref={confirmationDialog}
          onCancel={event => { event.preventDefault(); closeConfirmation(false) }}
        >
          {confirmation.kind !== 'edit' ? <>
            <h2 id="confirmation-heading">{confirmation.kind === 'import' ? 'Substituir o projeto?' : 'Criar novo projeto?'}</h2>
            <p>{confirmation.kind === 'import' ? 'Substituir o projeto atual' : 'Criar um projeto novo'} pode apagar alterações que ainda não foram exportadas.</p>
            <p>O histórico e os rascunhos desta sessão serão descartados.</p>
            {storageIssue && <p>O salvamento automático pode substituir a cópia local existente.</p>}
          </> : <>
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
          </>}
          <div className="form-actions">
            <button className="quiet-button" type="button" autoFocus onClick={() => closeConfirmation(false)}>
              {confirmation.kind === 'edit' ? 'Voltar ao rascunho' : 'Cancelar'}
            </button>
            <button className="primary-button" type="button" onClick={() => closeConfirmation(true)}>
              {confirmation.kind === 'edit' ? 'Confirmar alteração' : confirmation.kind === 'import' ? 'Substituir projeto' : 'Criar projeto'}
            </button>
          </div>
        </dialog>
      )}
    </main>
  )

  return (
    <>
      {editor}
      <div className="studio print-view" data-open={showPrintPreview}>
        {showPrintPreview && <>
          <nav className="print-navigation" aria-label="Editor">
            <button className="quiet-button" type="button" autoFocus onClick={() => {
              returnFromPrintPreview.current = true
              setShowPrintPreview(false)
            }}>Voltar ao editor</button>
          </nav>
          {storageFeedback}
        </>}
        <PrintPreview project={current} onSettingsChange={savePrintSettings}
          showAllLines={showAllLines} onShowAllLinesChange={setShowAllLines} />
      </div>
    </>
  )
}
