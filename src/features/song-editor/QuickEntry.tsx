import { useId, useState, type ReactElement } from 'react'

export type QuickEntryProps = {
  initialText: string
  focusOnMount?: boolean
  onDraftChange?: (text: string) => void
  onApply: (text: string) => void
  onCancel: () => void
}

export function QuickEntry({ initialText, focusOnMount, onDraftChange, onApply, onCancel }: QuickEntryProps): ReactElement {
  const fieldId = useId()
  const helpId = useId()
  const [text, setText] = useState(initialText)

  return (
    <form className="quick-entry" onSubmit={event => {
      event.preventDefault()
      onApply(text)
    }}>
      <label htmlFor={fieldId}>Notação dos acordes</label>
      <textarea
        id={fieldId}
        aria-describedby={helpId}
        autoFocus={focusOnMount}
        value={text}
        onChange={event => {
          const value = event.target.value
          setText(value)
          onDraftChange?.(value)
        }}
        placeholder={'[Intro]\nA | D | F | % |\n[Verso]\nA@2 D@1/2 F |'}
        spellCheck={false}
      />
      <p className="notation-help" id={helpId}>
        Use <code>[Nome]</code> para abrir uma seção, <code>|</code> para separar compassos e
        {' '}<code>%</code> para repetir o anterior. Uma duração é opcional, como em <code>D@1/2</code>.
      </p>
      <div className="form-actions">
        <button className="primary-button" type="submit" disabled={text.trim() === ''}>Adicionar ao mapa</button>
        <button className="quiet-button" type="button" disabled={text === initialText} onClick={onCancel}>Cancelar</button>
      </div>
    </form>
  )
}
