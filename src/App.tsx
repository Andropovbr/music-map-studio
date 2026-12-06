import { useEffect, useRef, useState, type ReactElement } from 'react'
import { createProject } from './application/document/project'
import { buildCandidate } from './application/editor/edits'
import { applyPrepared, createSession, prepareCandidate, type Preparation, type PreparedChange } from './application/editor/revisions'
import { prepareTextEdit } from './application/editor/text-edit'
import type { Diagnostic } from './domain/music/diagnostics'
import { QuickEntry } from './features/song-editor/QuickEntry'
import { SongMap } from './features/song-editor/SongMap'

function newId(): string {
  return crypto.randomUUID()
}

function issueLocation(issue: Diagnostic): string {
  if (issue.line !== undefined) return `Linha ${issue.line}, coluna ${issue.column ?? 1} · `
  if (issue.sectionNumber === undefined) return ''

  const name = issue.sectionName?.trim() ? ` (${issue.sectionName})` : ''
  const measure = issue.measureNumber === undefined ? '' : `, compasso ${issue.measureNumber}`
  return `Seção ${issue.sectionNumber}${name}${measure} · `
}

export function App(): ReactElement {
  const [session, setSession] = useState(() => createSession(createProject(newId())))
  const [metadata, setMetadata] = useState({ title: '', artist: '', key: '' })
  const [entryVersion, setEntryVersion] = useState(0)
  const [issues, setIssues] = useState<readonly Diagnostic[]>([])
  const [status, setStatus] = useState('')
  const [confirmation, setConfirmation] = useState<PreparedChange | null>(null)
  const issueMessage = useRef<HTMLDivElement>(null)
  const confirmationDialog = useRef<HTMLDialogElement>(null)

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

  function saveMetadata() {
    const { title, artist, key } = metadata
    const candidate = buildCandidate(session.current, {
      kind: 'metadata',
      title,
      artist: artist.trim() === '' ? undefined : artist,
      key: key.trim() === '' ? undefined : key,
    })
    const prepared: Preparation = candidate.ok
      ? prepareCandidate(session, candidate.value)
      : { kind: 'invalid', issues: candidate.issues }
    if (prepared.kind === 'invalid') setIssues(prepared.issues)
    if (prepared.kind === 'prepared') applyChange(prepared.change, false)
  }

  function finishEntry() {
    setEntryVersion(version => version + 1)
    setStatus('Trecho adicionado ao mapa.')
  }

  function addFromText(text: string) {
    setStatus('')
    setIssues([])
    const prepared = prepareTextEdit(session, { kind: 'append' }, text, newId)
    if (prepared.kind === 'invalid') {
      setIssues(prepared.issues)
    } else if (prepared.kind === 'prepared') {
      const { change } = prepared
      if (change.losses.length > 0 || change.repeatImpacts.length > 0) {
        setConfirmation(change)
      } else if (applyChange(change, false)) {
        finishEntry()
      }
    }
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

      <div className="editor-layout">
        <section className="entry-panel" aria-labelledby="quick-entry-heading">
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
          {issues.length > 0 && (
            <div className="entry-error" role="alert" ref={issueMessage} tabIndex={-1}>
              <p>Revise o rascunho</p>
              <ul>
                {issues.map((issue, index) => (
                  <li key={`${issue.code}-${index}`}>
                    {issueLocation(issue)}
                    {issue.message}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="entry-status" role="status">{status}</p>
        </section>
        <SongMap project={session.current} />
      </div>

      {confirmation !== null && (
        <dialog
          aria-labelledby="confirmation-heading"
          ref={confirmationDialog}
          onCancel={() => setConfirmation(null)}
        >
          <h2 id="confirmation-heading">Confirmar alteração do mapa</h2>
          {confirmation.losses.length > 0 && <p>O trecho será substituído e perderá personalizações.</p>}
          {confirmation.repeatImpacts.length > 0 && <p>Um ou mais compassos de repetição terão conteúdo diferente.</p>}
          <div className="form-actions">
            <button className="quiet-button" type="button" autoFocus onClick={() => setConfirmation(null)}>Voltar ao rascunho</button>
            <button className="primary-button" type="button" onClick={() => {
              setConfirmation(null)
              if (applyChange(confirmation, true)) finishEntry()
            }}>Confirmar alteração</button>
          </div>
        </dialog>
      )}
    </main>
  )
}
