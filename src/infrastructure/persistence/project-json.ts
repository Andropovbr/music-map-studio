import { validateProject, type Project } from '../../application/document/project'
import type { Diagnostic, Result } from '../../domain/music/diagnostics'
import { makeDuration, type Duration } from '../../domain/music/duration'
import type { Measure, MeasureEvent, Section, SongDocument } from '../../domain/music/song'
import {
  createAppearanceMap,
  type ChordAppearance,
  type Presentation,
  type PrintSettings,
  type SectionAppearance,
} from '../../domain/presentation/presentation'

type JsonObject = Record<string, unknown>
type FieldReader<T> = (value: unknown, path: string) => T

const maxSafeInteger = BigInt(Number.MAX_SAFE_INTEGER)
const maxSafeIntegerDigits = maxSafeInteger.toString().length

class JsonNumber {
  constructor(readonly value: number, readonly source?: string) {}
}

class ProjectJsonError extends Error {
  constructor(readonly issue: Diagnostic) {
    super(issue.message)
  }
}

function invalidField(path: string, message: string): never {
  throw new ProjectJsonError({ code: 'invalid-project-field', message, path })
}

function readObject(value: unknown, path: string): JsonObject {
  if (value === null || typeof value !== 'object' || Array.isArray(value) || value instanceof JsonNumber) {
    invalidField(path, 'Informe um objeto JSON.')
  }
  return value as JsonObject
}

function readList<T>(value: unknown, path: string, readItem: FieldReader<T>): T[] {
  if (!Array.isArray(value)) invalidField(path, 'Informe uma lista JSON.')
  return value.map((item, index) => readItem(item, `${path}[${index}]`))
}

function readString(value: unknown, path: string): string {
  if (typeof value !== 'string') invalidField(path, 'Informe um texto.')
  return value
}

function readBoolean(value: unknown, path: string): boolean {
  if (typeof value !== 'boolean') invalidField(path, 'Informe um valor booleano.')
  return value
}

function readFiniteNumber(value: unknown, path: string): number {
  if (!(value instanceof JsonNumber) || !Number.isFinite(value.value)) {
    invalidField(path, 'Informe um número finito.')
  }
  return value.value
}

function readSafeInteger(value: unknown, path: string): bigint {
  const message = 'Informe um inteiro decimal positivo na faixa segura.'
  if (!(value instanceof JsonNumber)) invalidField(path, message)
  const { source } = value
  if (source === undefined) {
    throw new ProjectJsonError({
      code: 'missing-json-number-source',
      message: 'Este ambiente não fornece os literais numéricos originais do JSON para validar sua precisão.',
      path,
    })
  }
  if (source.length > maxSafeIntegerDigits || !/^[1-9][0-9]*$/.test(source)) {
    invalidField(path, message)
  }
  const integer = BigInt(source)
  if (integer > maxSafeInteger) invalidField(path, message)
  return integer
}

function readChoice<T extends string>(value: unknown, choices: readonly T[], path: string): T {
  for (const choice of choices) {
    if (value === choice) return choice
  }
  return invalidField(path, `Escolha um dos valores permitidos (${choices.join(', ')}).`)
}

function optionalField<K extends string, T>(record: JsonObject, key: K, path: string, read: FieldReader<T>): Partial<Record<K, T>> {
  if (!Object.hasOwn(record, key)) return {}
  return { [key]: read(record[key], `${path}.${key}`) } as Record<K, T>
}

function readDuration(value: unknown, path: string): Duration {
  const duration = readObject(value, path)
  const numerator = readSafeInteger(duration.numerator, `${path}.numerator`)
  const denominator = readSafeInteger(duration.denominator, `${path}.denominator`)
  const reduced = makeDuration(numerator, denominator)
  if (reduced === undefined) invalidField(path, 'Informe uma duração positiva na faixa segura.')
  return reduced
}

function readEvent(value: unknown, path: string): MeasureEvent {
  const event = readObject(value, path)
  const id = readString(event.id, `${path}.id`)
  const kind = readChoice(event.kind, ['chord', 'repeat'], `${path}.kind`)
  if (kind === 'repeat') {
    for (const field of ['symbol', 'annotation', 'duration']) {
      if (Object.hasOwn(event, field)) invalidField(`${path}.${field}`, 'Este campo pertence a um acorde.')
    }
    return { id, kind }
  }
  return {
    id,
    kind,
    symbol: readString(event.symbol, `${path}.symbol`),
    ...optionalField(event, 'duration', path, readDuration),
    ...optionalField(event, 'annotation', path, readString),
  }
}

function readLineBreakBefore(value: unknown, path: string): true {
  if (value !== true) invalidField(path, 'Informe true ou omita a quebra de linha.')
  return true
}

function readMeasure(value: unknown, path: string): Measure {
  const measure = readObject(value, path)
  return {
    id: readString(measure.id, `${path}.id`),
    events: readList(measure.events, `${path}.events`, readEvent),
    ...optionalField(measure, 'lineBreakBefore', path, readLineBreakBefore),
  }
}

function readSection(value: unknown, path: string): Section {
  const section = readObject(value, path)
  return {
    id: readString(section.id, `${path}.id`),
    name: readString(section.name, `${path}.name`),
    ...optionalField(section, 'annotation', path, readString),
    measures: readList(section.measures, `${path}.measures`, readMeasure),
  }
}

function readSong(value: unknown, path: string): SongDocument {
  const song = readObject(value, path)
  const signaturePath = `${path}.timeSignature`
  const signature = readObject(song.timeSignature, signaturePath)
  return {
    id: readString(song.id, `${path}.id`),
    title: readString(song.title, `${path}.title`),
    ...optionalField(song, 'artist', path, readString),
    ...optionalField(song, 'key', path, readString),
    timeSignature: {
      numerator: Number(readSafeInteger(signature.numerator, `${signaturePath}.numerator`)),
      denominator: Number(readSafeInteger(signature.denominator, `${signaturePath}.denominator`)),
    },
    sections: readList(song.sections, `${path}.sections`, readSection),
  }
}

function readSectionAppearance(value: unknown, path: string): SectionAppearance {
  const appearance = readObject(value, path)
  return {
    ...optionalField(appearance, 'color', path, readString),
    ...optionalField(appearance, 'bold', path, readBoolean),
  }
}

function readChordAppearance(value: unknown, path: string): ChordAppearance {
  const appearance = readObject(value, path)
  return {
    ...readSectionAppearance(appearance, path),
    ...optionalField(appearance, 'underline', path, readBoolean),
  }
}

function readAppearanceMap<T>(value: unknown, path: string, readAppearance: FieldReader<T>) {
  const map = createAppearanceMap<T>()
  for (const [id, appearance] of Object.entries(readObject(value, path))) {
    map[id] = readAppearance(appearance, `${path}[${JSON.stringify(id)}]`)
  }
  return map
}

function readPresentation(value: unknown, path: string): Presentation {
  const presentation = readObject(value, path)
  return {
    chords: readAppearanceMap(presentation.chords, `${path}.chords`, readChordAppearance),
    sections: readAppearanceMap(presentation.sections, `${path}.sections`, readSectionAppearance),
  }
}

function readPrintSettings(value: unknown, path: string): PrintSettings {
  const settings = readObject(value, path)
  return {
    paper: readChoice(settings.paper, ['A4'], `${path}.paper`),
    orientation: readChoice(settings.orientation, ['portrait', 'landscape'], `${path}.orientation`),
    margins: readChoice(settings.margins, ['normal', 'narrow'], `${path}.margins`),
    chordFontPt: readFiniteNumber(settings.chordFontPt, `${path}.chordFontPt`),
    sectionFontPt: readFiniteNumber(settings.sectionFontPt, `${path}.sectionFontPt`),
    annotationFontPt: readFiniteNumber(settings.annotationFontPt, `${path}.annotationFontPt`),
    showDurations: readBoolean(settings.showDurations, `${path}.showDurations`),
    colorMode: readChoice(settings.colorMode, ['color', 'monochrome'], `${path}.colorMode`),
  }
}

function readProjectV1(project: JsonObject): Project {
  return {
    schemaVersion: 1,
    song: readSong(project.song, 'song'),
    presentation: readPresentation(project.presentation, 'presentation'),
    printSettings: readPrintSettings(project.printSettings, 'printSettings'),
  }
}

function readProject(value: unknown): Project {
  const project = readObject(value, '$')
  const version = readSafeInteger(project.schemaVersion, 'schemaVersion')
  switch (version) {
    case 1n: return readProjectV1(project)
    default:
      throw new ProjectJsonError({
        code: 'unsupported-schema-version',
        message: `A versão ${version} do projeto não é compatível. Use a versão 1.`,
        path: 'schemaVersion',
      })
  }
}

export function decodeProject(text: string): Result<Project> {
  let parsed: unknown
  try {
    // O valor convertido pelo parser só é usado nos campos de fonte, que aceitam decimais.
    parsed = JSON.parse(text, (_key: string, value: unknown, context?: { source?: string }) =>
      typeof value === 'number' ? new JsonNumber(value, context?.source) : value,
    )
  } catch {
    return { ok: false, issues: [{ code: 'invalid-project-json', message: 'Não foi possível ler o JSON do projeto.', path: '$' }] }
  }

  try {
    const project = readProject(parsed)
    const issues = validateProject(project)
    return issues.length === 0 ? { ok: true, value: project } : { ok: false, issues }
  } catch (error) {
    if (error instanceof ProjectJsonError) return { ok: false, issues: [error.issue] }
    throw error
  }
}

export function encodeProject({ schemaVersion, song, presentation, printSettings }: Project): string {
  return JSON.stringify({ schemaVersion, song, presentation, printSettings }, null, 2)
}
