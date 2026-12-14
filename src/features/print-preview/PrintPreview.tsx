import { useState, type ReactElement } from 'react'
import type { Project } from '../../application/document/project'
import type { PrintSettings } from '../../domain/presentation/presentation'
import { PrintMap } from '../printing/PrintMap'

export type PrintPreviewProps = {
  project: Project
  onSettingsChange: (settings: PrintSettings) => void
  showAllLines: boolean
  onShowAllLinesChange: (value: boolean) => void
}

function FontSize({ label, size, onChange }: { label: string; size: number; onChange: (size: number) => void }): ReactElement {
  const [draft, setDraft] = useState<string | null>(null)
  const invalid = draft !== null && !(Number.isFinite(Number(draft)) && Number(draft) > 0)
  return (
    <label>
      {label}
      <input type="number" step="any" value={draft ?? size} aria-invalid={invalid || undefined}
        onBlur={() => setDraft(null)} onChange={event => {
          const { value, valueAsNumber } = event.currentTarget
          setDraft(value)
          if (Number.isFinite(valueAsNumber) && valueAsNumber > 0) onChange(valueAsNumber)
        }} />
    </label>
  )
}

export function PrintPreview({ project, onSettingsChange, showAllLines, onShowAllLinesChange }: PrintPreviewProps): ReactElement {
  const settings = project.printSettings

  function update<K extends keyof PrintSettings>(key: K, value: PrintSettings[K]) {
    onSettingsChange({ ...settings, [key]: value })
  }

  return (
    <>
      <section className="print-controls" aria-labelledby="print-preview-heading">
        <header>
          <h2 id="print-preview-heading">Prévia A4</h2>
          <button className="primary-button" type="button" onClick={() => window.print()}>Imprimir</button>
        </header>
        <div className="print-settings">
          <label>
            Orientação
            <select value={settings.orientation} onChange={event => update('orientation', event.target.value === 'landscape' ? 'landscape' : 'portrait')}>
              <option value="portrait">Retrato</option>
              <option value="landscape">Paisagem</option>
            </select>
          </label>
          <label>
            Margens
            <select value={settings.margins} onChange={event => update('margins', event.target.value === 'narrow' ? 'narrow' : 'normal')}>
              <option value="normal">Normais</option>
              <option value="narrow">Estreitas</option>
            </select>
          </label>
          <label>
            Modo de cor
            <select value={settings.colorMode} onChange={event => update('colorMode', event.target.value === 'monochrome' ? 'monochrome' : 'color')}>
              <option value="color">Colorido</option>
              <option value="monochrome">Monocromático</option>
            </select>
          </label>
          <FontSize label="Fonte dos acordes (pt)" size={settings.chordFontPt} onChange={size => update('chordFontPt', size)} />
          <FontSize label="Fonte das seções (pt)" size={settings.sectionFontPt} onChange={size => update('sectionFontPt', size)} />
          <FontSize label="Fonte das anotações (pt)" size={settings.annotationFontPt} onChange={size => update('annotationFontPt', size)} />
          <label className="print-durations-setting">
            <input type="checkbox" checked={settings.showDurations} onChange={event => update('showDurations', event.target.checked)} />
            Mostrar durações
          </label>
          <label className="print-durations-setting">
            <input type="checkbox" autoComplete="off" checked={showAllLines}
              onChange={event => onShowAllLinesChange(event.currentTarget.checked)} />
            Mostrar todas as linhas
          </label>
        </div>
      </section>
      <div className="print-sheet" role="region" aria-label="Folha A4" tabIndex={0}>
        <PrintMap project={project} showAllLines={showAllLines} />
      </div>
    </>
  )
}
