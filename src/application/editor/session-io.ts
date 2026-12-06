import type { Diagnostic, Result } from '../../domain/music/diagnostics'
import { createProject, type Project } from '../document/project'
import { applyPrepared, createSession, redo, undo, type PreparedChange, type Session } from './revisions'

export interface ProjectCodec {
  decode(text: string): Result<Project>
  encode(project: Project): string
}

export interface Autosave {
  read(): Result<Project | undefined>
  write(project: Project): Result<void>
}

export type SessionUpdate = Readonly<{
  session: Session
  storageIssue?: Diagnostic
}>

export type PreparedImport = Readonly<{
  project: Project
  baseRevision: symbol
  requiresConfirmation: boolean
}>

const preparedSessions = new WeakMap<PreparedImport, Session>()

export function restoreSession(fallback: Project, store: Autosave): SessionUpdate {
  const saved = store.read()
  if (!saved.ok) {
    return {
      session: createSession(fallback),
      storageIssue: saved.issues[0] ?? {
        code: 'autosave-read-failed', message: 'Não foi possível recuperar a cópia local do projeto.',
      },
    }
  }
  return { session: createSession(saved.value ?? fallback) }
}

export function requiresReplacementConfirmation({ current, undo, redo }: Session): boolean {
  if (undo.length > 0 || redo.length > 0) return true

  const { song, printSettings } = current
  const { sections, title, artist, key, timeSignature } = song
  if (sections.length > 0 || title.trim() || artist?.trim() || key?.trim()) return true

  const defaults = createProject(song.id)
  return timeSignature.numerator !== defaults.song.timeSignature.numerator
    || timeSignature.denominator !== defaults.song.timeSignature.denominator
    || Object.entries(defaults.printSettings).some(([field, value]) =>
      printSettings[field as keyof typeof printSettings] !== value,
    )
}

export function prepareImport(session: Session, text: string, codec: ProjectCodec): Result<PreparedImport> {
  const decoded = codec.decode(text)
  if (!decoded.ok) return decoded

  const imported = createSession(decoded.value)
  const prepared = Object.freeze({
    project: imported.current,
    baseRevision: session.revision,
    requiresConfirmation: requiresReplacementConfirmation(session),
  })
  preparedSessions.set(prepared, imported)
  return { ok: true, value: prepared }
}

function saveSession(session: Session, store: Autosave): SessionUpdate {
  const saved = store.write(session.current)
  if (!saved.ok) {
    return {
      session,
      storageIssue: saved.issues[0] ?? {
        code: 'autosave-write-failed', message: 'Não foi possível salvar automaticamente a cópia local do projeto.',
      },
    }
  }
  return { session }
}

export function acceptImport(
  session: Session, prepared: PreparedImport, confirmed: boolean, store: Autosave,
): Result<SessionUpdate> {
  const imported = preparedSessions.get(prepared)
  if (imported === undefined) {
    return {
      ok: false,
      issues: [{ code: 'invalid-prepared-import', message: 'Prepare a importação novamente antes de aplicá-la.' }],
    }
  }
  if (prepared.baseRevision !== session.revision) {
    return {
      ok: false,
      issues: [{ code: 'stale-revision', message: 'O projeto mudou. Revise a importação novamente antes de aplicá-la.' }],
    }
  }
  if (prepared.requiresConfirmation && !confirmed) {
    return {
      ok: false,
      issues: [{
        code: 'confirmation-required',
        message: 'Confirme a substituição do projeto. Alterações que ainda não foram exportadas podem ser perdidas.',
      }],
    }
  }
  return { ok: true, value: saveSession(imported, store) }
}

export function startNewProject(
  session: Session, baseRevision: symbol, songId: string, store: Autosave,
): Result<SessionUpdate> {
  if (baseRevision !== session.revision) {
    return {
      ok: false,
      issues: [{ code: 'stale-revision', message: 'O projeto mudou. Escolha Novo projeto novamente para continuar.' }],
    }
  }
  return { ok: true, value: saveSession(createSession(createProject(songId)), store) }
}

export function applyAndSave(
  session: Session, change: PreparedChange, confirmed: boolean, store: Autosave,
): Result<SessionUpdate> {
  const applied = applyPrepared(session, change, confirmed)
  if (!applied.ok) return applied
  return { ok: true, value: saveSession(applied.value, store) }
}

export function travelAndSave(session: Session, direction: 'undo' | 'redo', store: Autosave): SessionUpdate {
  const next = direction === 'undo' ? undo(session) : redo(session)
  return next === session ? { session } : saveSession(next, store)
}
