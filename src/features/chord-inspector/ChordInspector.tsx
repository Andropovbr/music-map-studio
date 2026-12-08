import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactElement } from 'react'
import type { Diagnostic } from '../../domain/music/diagnostics'
import { formatDuration, parseDuration } from '../../domain/music/duration'
import type { ChordEvent } from '../../domain/music/song'
import type { ChordAppearance } from '../../domain/presentation/presentation'

export type ChordInspectorProps = {
  chord: ChordEvent
  appearance?: ChordAppearance
  hidden?: boolean
  onDirtyChange?: (dirty: boolean) => void
  onApply: (chord: ChordEvent, appearance: ChordAppearance | null) => void
  onInvalid?: (issue: Diagnostic) => void
  onClose?: () => void
}

function fieldsFor(chord: ChordEvent, appearance?: ChordAppearance) {
  return {
    symbol: chord.symbol,
    duration: chord.duration === undefined ? '' : formatDuration(chord.duration),
    annotation: chord.annotation ?? '',
    color: appearance?.color ?? '',
    bold: appearance?.bold ?? false,
    underline: appearance?.underline ?? false,
  }
}

export function ChordInspector({
  chord, appearance, hidden, onDirtyChange, onApply, onInvalid, onClose,
}: ChordInspectorProps): ReactElement {
  const headingId = useId()
  const colorId = useId()
  const hexInputRef = useRef<HTMLInputElement>(null)
  const colorPickerRef = useRef<HTMLInputElement>(null)
  const confirmedFields = fieldsFor(chord, appearance)
  const confirmedKey = JSON.stringify([chord.id, confirmedFields])
  const [form, setForm] = useState(() => ({ confirmedKey, fields: confirmedFields }))
  const [invalidDuration, setInvalidDuration] = useState(false)

  if (form.confirmedKey !== confirmedKey) {
    setForm({ confirmedKey, fields: confirmedFields })
    setInvalidDuration(false)
  }
  const { fields } = form
  const trimmedColor = fields.color.trim()
  const usesFallbackColor = !/^#[0-9a-f]{6}$/i.test(trimmedColor)
  const pickerColor = usesFallbackColor ? '#000000' : trimmedColor.toLowerCase()
  const dirty = fields.symbol !== confirmedFields.symbol
    || fields.duration !== confirmedFields.duration
    || fields.annotation !== confirmedFields.annotation
    || fields.color !== confirmedFields.color
    || fields.bold !== confirmedFields.bold
    || fields.underline !== confirmedFields.underline

  useEffect(() => {
    onDirtyChange?.(dirty)
  }, [dirty, onDirtyChange])

  function setFields(next: typeof fields) {
    setForm({ confirmedKey, fields: next })
  }

  // WebKit skips <input type="color"> during sequential Tab navigation even with tabIndex={0},
  // so route Tab from the hex input and Shift+Tab from the following control to the picker.
  function focusColorPickerOnTab(event: KeyboardEvent<HTMLElement>, expectedShiftKey: boolean) {
    if (
      event.defaultPrevented
      || event.key !== 'Tab'
      || event.shiftKey !== expectedShiftKey
      || event.altKey
      || event.ctrlKey
      || event.metaKey
    ) {
      return
    }
    const picker = colorPickerRef.current
    if (!picker || picker.disabled) return
    event.preventDefault()
    picker.focus()
  }

  function submit() {
    const text = fields.duration.trim()
    const duration = text === '' ? undefined : parseDuration(text)
    const invalid = text !== '' && duration === undefined
    setInvalidDuration(invalid)
    if (invalid) {
      onInvalid?.({
        code: 'invalid-duration',
        message: 'Informe uma duração positiva como 2, 0.5 ou 1/3.',
        eventId: chord.id,
      })
      return
    }

    const color = fields.color.trim()
    const bold = fields.bold === confirmedFields.bold ? appearance?.bold : fields.bold || undefined
    const underline = fields.underline === confirmedFields.underline ? appearance?.underline : fields.underline || undefined
    const nextAppearance = {
      ...(color === '' ? {} : { color }),
      ...(bold === undefined ? {} : { bold }),
      ...(underline === undefined ? {} : { underline }),
    }
    const annotation = fields.annotation === confirmedFields.annotation ? chord.annotation : fields.annotation || undefined
    const keptAppearance = color === confirmedFields.color && fields.bold === confirmedFields.bold && fields.underline === confirmedFields.underline
    onApply({
      id: chord.id,
      kind: 'chord',
      symbol: fields.symbol,
      ...(duration === undefined ? {} : { duration }),
      ...(annotation === undefined ? {} : { annotation }),
    }, keptAppearance ? appearance ?? null : Object.keys(nextAppearance).length === 0 ? null : nextAppearance)
  }

  return (
    <section className="entry-panel active-editor" aria-labelledby={headingId} hidden={hidden}>
      <h2 id={headingId}>Propriedades do acorde</h2>
      <form className="editor-fields" onSubmit={event => { event.preventDefault(); submit() }}>
        <div className="field-pair">
          <label>
            Símbolo
            <textarea rows={1} autoFocus={!hidden} value={fields.symbol} onChange={event => setFields({ ...fields, symbol: event.target.value })} />
          </label>
          <label>
            Duração
            <input value={fields.duration} placeholder="Ex. 1/3" aria-invalid={invalidDuration || undefined} onChange={event => {
              setFields({ ...fields, duration: event.target.value })
              setInvalidDuration(false)
            }} />
          </label>
        </div>
        {invalidDuration && !onInvalid && <p role="alert" className="draft-error">Informe uma duração positiva como 2, 0.5 ou 1/3.</p>}
        <label>
          Anotação do acorde
          <textarea rows={2} value={fields.annotation} onChange={event => setFields({ ...fields, annotation: event.target.value })} />
        </label>
        <div className="color-field">
          <label htmlFor={colorId}>Cor</label>
          <div className="color-controls">
            <input
              id={colorId}
              ref={hexInputRef}
              placeholder="#RRGGBB"
              value={fields.color}
              spellCheck={false}
              onChange={event => setFields({ ...fields, color: event.target.value })}
              onKeyDown={event => focusColorPickerOnTab(event, false)}
            />
            <input
              ref={colorPickerRef}
              type="color"
              aria-label="Seletor de cor"
              value={pickerColor}
              onChange={event => setFields({ ...fields, color: event.target.value })}
            />
          </div>
          {usesFallbackColor && <div className="form-actions">
            <button type="button" className="quiet-button"
              onKeyDown={event => focusColorPickerOnTab(event, true)}
              onClick={() => {
                setFields({ ...fields, color: pickerColor })
                hexInputRef.current?.focus()
              }}>Usar o preto exibido</button>
          </div>}
        </div>
        <div className="form-actions check-actions">
          <label>
            <input
              type="checkbox"
              checked={fields.bold}
              onChange={event => setFields({ ...fields, bold: event.target.checked })}
              onKeyDown={usesFallbackColor ? undefined : event => focusColorPickerOnTab(event, true)}
            />{' '}
            Negrito
          </label>
          <label><input type="checkbox" checked={fields.underline} onChange={event => setFields({ ...fields, underline: event.target.checked })} /> Sublinhado</label>
        </div>
        <div className="form-actions">
          <button className="primary-button" type="submit">Aplicar propriedades</button>
          {onClose && <button className="quiet-button" type="button" onClick={onClose}>Fechar propriedades</button>}
        </div>
      </form>
    </section>
  )
}
