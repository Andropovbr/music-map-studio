export type Diagnostic = Readonly<{
  code: string
  message: string
  sectionId?: string
  sectionName?: string
  sectionNumber?: number
  measureId?: string
  measureNumber?: number
  eventId?: string
  path?: string
  line?: number
  column?: number
}>

export type Result<T> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{ ok: false; issues: readonly Diagnostic[] }>
