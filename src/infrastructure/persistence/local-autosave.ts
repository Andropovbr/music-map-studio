import type { Autosave, ProjectCodec } from '../../application/editor/session-io'

const storageKey = 'music-map-studio.project.v1'

export function createLocalAutosave(
  getStorage: () => Pick<Storage, 'getItem' | 'setItem'>, codec: ProjectCodec,
): Autosave {
  return {
    read() {
      let text: string | null
      try {
        text = getStorage().getItem(storageKey)
      } catch {
        return {
          ok: false,
          issues: [{ code: 'autosave-read-failed', message: 'Não foi possível consultar a cópia local do projeto.' }],
        }
      }
      return text === null ? { ok: true, value: undefined } : codec.decode(text)
    },

    write(project) {
      try {
        getStorage().setItem(storageKey, codec.encode(project))
      } catch {
        return {
          ok: false,
          issues: [{ code: 'autosave-write-failed', message: 'Não foi possível salvar automaticamente a cópia local do projeto.' }],
        }
      }
      return { ok: true, value: undefined }
    },
  }
}
