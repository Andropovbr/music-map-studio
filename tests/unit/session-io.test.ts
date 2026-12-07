import { describe, expect, it } from 'vitest'
import { createProject } from '../../src/application/document/project'
import { createSession, prepareCandidate, type Session } from '../../src/application/editor/revisions'
import {
  acceptImport, applyAndSave, prepareImport, restoreSession, startNewProject, travelAndSave, type Autosave,
} from '../../src/application/editor/session-io'
import type { Result } from '../../src/domain/music/diagnostics'
import { createLocalAutosave } from '../../src/infrastructure/persistence/local-autosave'
import { decodeProject, encodeProject } from '../../src/infrastructure/persistence/project-json'
import { projectWithSong } from '../fixtures/project'
import { makeSong } from '../fixtures/song'

const storageKey = 'music-map-studio.project.v1'
const codec = { decode: decodeProject, encode: encodeProject }
const fallback = createProject('new-song')
const currentProject = projectWithSong(makeSong([[['A'], ['%']]]))
const importedProject = projectWithSong(makeSong([[['F'], ['D']]]))

function value<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(JSON.stringify(result.issues))
  return result.value
}

function memoryAutosave(initialText?: string) {
  const entries = new Map<string, string>()
  if (initialText !== undefined) entries.set(storageKey, initialText)
  const writes: string[] = []
  const store = createLocalAutosave(() => ({
    getItem: key => entries.get(key) ?? null,
    setItem: (key, text) => {
      writes.push(key)
      entries.set(key, text)
    },
  }), codec)
  return { store, entries, writes }
}

function prepareTitle(session: Session, title: string) {
  const change = prepareCandidate(session, { ...session.current, song: { ...session.current.song, title } })
  if (change.kind !== 'prepared') throw new Error(JSON.stringify(change))
  return change.change
}

function denied(): never {
  throw new Error('Acesso ao armazenamento bloqueado')
}

describe('recuperação da sessão', () => {
  it('recupera a cópia local válida com histórico vazio', () => {
    const { store, writes } = memoryAutosave(encodeProject(currentProject))

    expect(restoreSession(fallback, store)).toEqual({
      session: { current: currentProject, undo: [], redo: [], revision: expect.any(Symbol) },
    })
    expect(writes).toEqual([])
  })

  it('abre um projeto novo quando a cópia inexiste', () => {
    const { store, writes } = memoryAutosave()
    const restored = restoreSession(fallback, store)

    expect(restored.session.current).toEqual(fallback)
    expect(restored.storageIssue).toBeUndefined()
    expect(writes).toEqual([])
  })

  it('abre um projeto novo com aviso se a cópia for ilegível', () => {
    const { store, entries, writes } = memoryAutosave('JSON inválido')
    const restored = restoreSession(fallback, store)

    expect(restored.session.current).toEqual(fallback)
    expect(restored.storageIssue).toMatchObject({ code: 'invalid-project-json' })
    expect(entries.get(storageKey)).toBe('JSON inválido')
    expect(writes).toEqual([])
  })

  it.each([
    ['adquirir', denied],
    ['ler', () => ({ getItem: denied, setItem: denied })],
  ] as const)('abre um projeto novo se falhar ao %s o armazenamento', (_stage, getStorage) => {
    const restored = restoreSession(fallback, createLocalAutosave(getStorage, codec))

    expect(restored.session.current).toEqual(fallback)
    expect(restored.storageIssue).toMatchObject({ code: 'autosave-read-failed' })
  })

  it('avisa se a recuperação falhar sem fornecer diagnóstico', () => {
    const store: Autosave = {
      read: () => ({ ok: false, issues: [] }),
      write: () => ({ ok: true, value: undefined }),
    }

    const restored = restoreSession(fallback, store)

    expect(restored.session.current).toEqual(fallback)
    expect(restored.storageIssue).toMatchObject({ code: 'autosave-read-failed' })
  })
})

describe('importação de projeto', () => {
  it('instala o projeto aceito e grava a cópia só depois da confirmação', () => {
    const { store, entries, writes } = memoryAutosave(encodeProject(currentProject))
    const initial = restoreSession(fallback, store).session
    const edited = value(applyAndSave(initial, prepareTitle(initial, 'Primeira versão'), false, store)).session
    const latest = value(applyAndSave(edited, prepareTitle(edited, 'Segunda versão'), false, store)).session
    const session = travelAndSave(latest, 'undo', store).session
    expect(session.undo).toEqual([currentProject])
    expect(session.redo).toEqual([latest.current])
    const writesBeforeImport = writes.length

    const prepared = value(prepareImport(session, encodeProject(importedProject), codec))
    expect(prepared).toMatchObject({ project: importedProject, baseRevision: session.revision, requiresConfirmation: true })
    expect(acceptImport(session, prepared, false, store)).toMatchObject({
      ok: false, issues: [{ code: 'confirmation-required' }],
    })
    expect(writes).toHaveLength(writesBeforeImport)
    expect(value(decodeProject(entries.get(storageKey)!))).toEqual(session.current)
    expect(session).toMatchObject({ current: edited.current, undo: [currentProject], redo: [latest.current] })

    const imported = value(acceptImport(session, prepared, true, store))
    expect(imported.session).toMatchObject({ current: importedProject, undo: [], redo: [] })
    expect(imported.session.revision).not.toBe(session.revision)
    expect(imported.storageIssue).toBeUndefined()
    expect(writes.slice(writesBeforeImport)).toEqual([storageKey])
    expect(value(decodeProject(entries.get(storageKey)!))).toEqual(importedProject)
  })

  it('instala uma importação válida no projeto inicial sem pedir confirmação', () => {
    const { store, entries } = memoryAutosave()
    const session = createSession(fallback)
    const prepared = value(prepareImport(session, encodeProject(importedProject), codec))

    expect(prepared.requiresConfirmation).toBe(false)
    expect(value(acceptImport(session, prepared, false, store)).session.current).toEqual(importedProject)
    expect(value(decodeProject(entries.get(storageKey)!))).toEqual(importedProject)
  })

  it('pede confirmação com título preenchido mesmo sem seções', () => {
    const session = createSession({ ...fallback, song: { ...fallback.song, title: 'Projeto sem seções' } })

    expect(value(prepareImport(session, encodeProject(importedProject), codec)).requiresConfirmation).toBe(true)
  })

  it.each([
    ['fórmula de compasso', { ...fallback, song: { ...fallback.song, timeSignature: { numerator: 6, denominator: 8 } } }],
    ['impressão', { ...fallback, printSettings: { ...fallback.printSettings, orientation: 'landscape' } }],
  ] as const)('protege os ajustes de %s mesmo sem seções ou metadados', (_setting, project) => {
    const { store, entries, writes } = memoryAutosave(encodeProject(project))
    const session = createSession(project)
    const prepared = value(prepareImport(session, encodeProject(importedProject), codec))

    expect(prepared.requiresConfirmation).toBe(true)
    expect(acceptImport(session, prepared, false, store)).toMatchObject({
      ok: false, issues: [{ code: 'confirmation-required' }],
    })
    expect(entries.get(storageKey)).toBe(encodeProject(project))
    expect(writes).toEqual([])
  })

  it.each([
    'JSON inválido',
    encodeProject(projectWithSong(makeSong([[['%']]]))),
  ])('rejeita a importação inválida sem tocar na sessão ou na cópia local', text => {
    const { store, entries, writes } = memoryAutosave(encodeProject(currentProject))
    const session = restoreSession(fallback, store).session

    expect(prepareImport(session, text, codec)).toMatchObject({ ok: false, issues: [expect.anything()] })
    expect(session.current).toEqual(currentProject)
    expect(entries.get(storageKey)).toBe(encodeProject(currentProject))
    expect(writes).toEqual([])
  })

  it('rejeita confirmação antiga mesmo depois de Desfazer restaurar o conteúdo', () => {
    const { store, writes } = memoryAutosave(encodeProject(currentProject))
    const initial = createSession(currentProject)
    const prepared = value(prepareImport(initial, encodeProject(importedProject), codec))
    const edited = value(applyAndSave(initial, prepareTitle(initial, 'Título'), false, store)).session
    const changed = travelAndSave(edited, 'undo', store).session
    expect(changed.current).toEqual(initial.current)
    const writesBeforeImport = writes.length

    expect(acceptImport(changed, prepared, true, store)).toMatchObject({
      ok: false, issues: [{ code: 'stale-revision' }],
    })
    expect(writes).toHaveLength(writesBeforeImport)
  })
})

describe('salvamento de alterações', () => {
  it('mantém a edição e avisa se a gravação falhar sem fornecer diagnóstico', () => {
    const store: Autosave = {
      read: () => ({ ok: true, value: undefined }),
      write: () => ({ ok: false, issues: [] }),
    }
    const session = createSession(currentProject)

    const updated = value(applyAndSave(session, prepareTitle(session, 'Mantido em memória'), false, store))

    expect(updated.session.current.song.title).toBe('Mantido em memória')
    expect(updated.storageIssue).toMatchObject({ code: 'autosave-write-failed' })
  })

  it('atualiza a cópia local após uma edição, Desfazer e Refazer', () => {
    const { store, writes } = memoryAutosave(encodeProject(currentProject))
    const before = createSession(currentProject)
    const edited = value(applyAndSave(before, prepareTitle(before, 'Editado'), false, store)).session
    expect(value(store.read())?.song.title).toBe('Editado')

    const undone = travelAndSave(edited, 'undo', store).session
    expect(value(store.read())).toEqual(currentProject)

    travelAndSave(undone, 'redo', store)
    expect(value(store.read())).toEqual(edited.current)
    expect(writes).toEqual([storageKey, storageKey, storageKey])
  })

  it('não grava depois de travessias sem efeito ou de uma edição rejeitada', () => {
    const { store, writes } = memoryAutosave()
    const session = createSession(currentProject)
    const foreign = createSession(currentProject)

    expect(travelAndSave(session, 'undo', store).session).toBe(session)
    expect(travelAndSave(session, 'redo', store).session).toBe(session)
    expect(applyAndSave(session, prepareTitle(foreign, 'Outra sessão'), false, store)).toMatchObject({
      ok: false, issues: [{ code: 'stale-revision' }],
    })
    expect(writes).toEqual([])
  })

  it.each([
    ['adquirir', denied],
    ['gravar', () => ({ getItem: () => null, setItem: denied })],
  ] as const)('mantém edição, histórico, importação e exportação se falhar ao %s o armazenamento', (_stage, getStorage) => {
    const store = createLocalAutosave(getStorage, codec)
    const before = createSession(currentProject)

    const edited = value(applyAndSave(before, prepareTitle(before, 'Em memória'), false, store))
    expect(edited.session.current.song.title).toBe('Em memória')
    expect(edited.session.undo).toEqual([currentProject])
    expect(edited.storageIssue).toMatchObject({ code: 'autosave-write-failed' })

    const undone = travelAndSave(edited.session, 'undo', store)
    expect(undone.session.current).toEqual(currentProject)
    expect(undone.storageIssue).toBeDefined()
    const redone = travelAndSave(undone.session, 'redo', store)
    expect(redone.session.current).toEqual(edited.session.current)
    expect(redone.storageIssue).toBeDefined()
    expect(value(decodeProject(encodeProject(redone.session.current))).song.title).toBe('Em memória')

    const prepared = value(prepareImport(redone.session, encodeProject(importedProject), codec))
    const imported = value(acceptImport(redone.session, prepared, true, store))
    expect(imported.session).toMatchObject({ current: importedProject, undo: [], redo: [] })
    expect(imported.storageIssue).toMatchObject({ code: 'autosave-write-failed' })
    expect(value(decodeProject(encodeProject(imported.session.current)))).toEqual(importedProject)
  })
})

describe('novo projeto', () => {
  it('rejeita uma confirmação preparada em revisão anterior sem tocar na cópia local', () => {
    const { store, entries, writes } = memoryAutosave(encodeProject(currentProject))
    const before = createSession(currentProject)
    const edited = value(applyAndSave(before, prepareTitle(before, 'Editado'), false, store)).session
    const changed = travelAndSave(edited, 'undo', store).session
    const writesBeforeNewProject = writes.length

    expect(startNewProject(changed, before.revision, 'nova-musica', store)).toMatchObject({
      ok: false, issues: [{ code: 'stale-revision' }],
    })
    expect(writes).toHaveLength(writesBeforeNewProject)
    expect(value(decodeProject(entries.get(storageKey)!))).toEqual(currentProject)
  })
})

describe('persistência local de quebras explícitas', () => {
  it('recupera quebras explícitas válidas e rejeita marca no primeiro compasso', () => {
    const song = makeSong([[['C'], ['%'], ['G']]])
    const [section] = song.sections
    const [m1, m2, m3] = section.measures
    const withBreak = projectWithSong({
      ...song,
      sections: [{ ...section, measures: [m1, { ...m2, lineBreakBefore: true }, m3] }],
    })
    const { store } = memoryAutosave(encodeProject(withBreak))
    expect(restoreSession(fallback, store).session.current).toEqual(withBreak)

    const invalidBreak = projectWithSong({
      ...song,
      sections: [{ ...section, measures: [{ ...m1, lineBreakBefore: true }, m2, m3] }],
    })
    const invalidStore = memoryAutosave(encodeProject(invalidBreak)).store
    const restored = restoreSession(fallback, invalidStore)
    expect(restored.session.current).toEqual(fallback)
    expect(restored.storageIssue).toMatchObject({ path: 'song.sections[0].measures[0].lineBreakBefore' })
  })
})
