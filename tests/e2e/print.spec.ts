import { expect, test, type Page } from '@playwright/test'
import type { Project } from '../../src/application/document/project'
import type { Measure } from '../../src/domain/music/song'

const project: Project = {
  schemaVersion: 1,
  song: {
    id: 'print-song', title: 'Mapa de ensaio', artist: 'Banda', key: 'Dm',
    timeSignature: { numerator: 4, denominator: 4 },
    sections: [{
      id: 'intro', name: 'Introdução', annotation: 'Entrar após a contagem',
      measures: [
        { id: 'intro-first', events: [
          { id: 'intro-dm', kind: 'chord', symbol: 'Dm', duration: { numerator: 1, denominator: 3 }, annotation: 'Com levada suave' },
          { id: 'intro-f', kind: 'chord', symbol: 'F' },
        ] },
        { id: 'intro-repeat', events: [{ id: 'intro-percent', kind: 'repeat' }] },
      ],
    }],
  },
  presentation: {
    chords: { 'intro-dm': { color: '#aa2200', bold: true, underline: true }, 'intro-f': { color: '#224488' } },
    sections: { intro: { color: '#006644', bold: false } },
  },
  printSettings: {
    paper: 'A4', orientation: 'portrait', margins: 'normal', chordFontPt: 14,
    sectionFontPt: 16, annotationFontPt: 10, showDurations: false, colorMode: 'color',
  },
}

async function openProject(page: Page, fixture: Project) {
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles({
    name: 'mapa.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(fixture)),
  })
  await expect(page.getByRole('textbox', { name: 'Título' })).toHaveValue(fixture.song.title)
}

test('aplica_ajustes_A4_e_oculta_controles', async ({ page }) => {
  await page.addInitScript(() => {
    window.print = () => { document.body.dataset.printRequested = 'true' }
  })
  await openProject(page, project)
  const showPreview = page.getByRole('button', { name: 'Prévia de impressão' })
  await showPreview.click()

  const paper = page.getByRole('article', { name: 'Mapa para impressão' })
  const section = paper.getByRole('region', { name: 'Introdução' })
  const sectionHeading = section.getByRole('heading', { name: 'Introdução' })
  const first = section.getByRole('group', { name: 'Compasso 1' })
  const second = section.getByRole('group', { name: 'Compasso 2' })
  const chord = first.getByText('Dm', { exact: true })
  const colorOnlyChord = first.getByText('F', { exact: true })
  const note = first.getByText('Com levada suave')
  await expect(paper.getByRole('heading', { name: 'Mapa de ensaio' })).toBeVisible()
  await expect(first.getByText('1/3 u')).toHaveCount(0)
  await expect(second.getByRole('img', { name: 'Repetição do compasso anterior' })).toHaveText('%')
  await expect(chord).toHaveCSS('color', 'rgb(170, 34, 0)')
  await expect(sectionHeading).toHaveCSS('color', 'rgb(0, 102, 68)')
  await expect(sectionHeading).toHaveCSS('font-weight', '400')
  const before = await paper.boundingBox()
  const normalMargin = await paper.evaluate(element => parseFloat(getComputedStyle(element).paddingLeft))

  await page.getByLabel('Orientação').selectOption('landscape')
  await page.getByLabel('Margens').selectOption('narrow')
  await page.getByLabel('Fonte dos acordes (pt)').fill('18')
  await page.getByLabel('Fonte das seções (pt)').fill('21')
  await page.getByLabel('Fonte das anotações (pt)').fill('12')
  await page.getByLabel('Mostrar durações').check()
  await page.getByLabel('Modo de cor').selectOption('monochrome')

  expect((await paper.boundingBox())!.width).toBeGreaterThan(before!.width)
  expect(await paper.evaluate(element => parseFloat(getComputedStyle(element).paddingLeft))).toBeLessThan(normalMargin)
  await expect(chord).toHaveCSS('font-size', '24px')
  await expect(sectionHeading).toHaveCSS('font-size', '28px')
  await expect(note).toHaveCSS('font-size', '16px')
  await expect(section.getByText('Entrar após a contagem')).toHaveCSS('font-size', '16px')
  await expect(first.getByText('1/3 u')).toBeVisible()
  await expect(first.getByText('Duração indefinida')).toHaveCount(0)
  await expect(chord).toHaveCSS('color', 'rgb(0, 0, 0)')
  await expect(chord).toHaveCSS('font-weight', '700')
  await expect(chord).toHaveCSS('text-decoration-line', 'underline')
  await expect(colorOnlyChord).toHaveCSS('font-weight', '700')
  await expect(sectionHeading).toHaveCSS('color', 'rgb(0, 0, 0)')

  await page.getByRole('button', { name: 'Imprimir', exact: true }).click()
  await expect(page.locator('body')).toHaveAttribute('data-print-requested', 'true')
  await page.getByRole('button', { name: 'Voltar ao editor' }).click()
  await expect(paper).toBeHidden()
  await page.emulateMedia({ media: 'print' })

  await expect(page.getByRole('button', { name: 'Exportar JSON' })).toBeHidden()
  await expect(page.getByRole('button', { name: 'Imprimir', exact: true })).toBeHidden()
  await expect(page.getByRole('textbox', { name: 'Notação dos acordes' })).toBeHidden()
  await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  await expect(paper).toBeVisible()
  await expect(paper.getByRole('button')).toHaveCount(0)
  await expect(first.getByText('1/3 u')).toBeVisible()
  await expect(second.getByRole('img', { name: 'Repetição do compasso anterior' })).toBeVisible()
  await expect(first).toHaveCSS('break-inside', 'avoid')
  await expect(first).toHaveCSS('border-left-color', 'rgb(133, 133, 133)')
  const lead = first.locator('..')
  await expect(lead.getByRole('heading', { name: 'Introdução' })).toBeVisible()
  await expect(lead).toHaveCSS('break-inside', 'avoid')
  await expect(chord).toHaveCSS('color', 'rgb(0, 0, 0)')
  await expect(paper).toHaveCSS('padding-left', '0px')

  await page.emulateMedia({ media: 'screen' })
  await page.getByRole('button', { name: 'Desfazer' }).click()
  await showPreview.click()
  await expect(chord).toHaveCSS('color', 'rgb(170, 34, 0)')
  await expect(sectionHeading).toHaveCSS('color', 'rgb(0, 102, 68)')
  await expect(page.getByLabel('Orientação')).toHaveValue('landscape')
})

test('aguarda_leitura_do_JSON_antes_de_abrir_previa', async ({ page }) => {
  await page.addInitScript(() => {
    const readText = File.prototype.text
    File.prototype.text = async function () {
      await new Promise<void>(resolve => window.addEventListener('continue-print-import', () => resolve(), { once: true }))
      return readText.call(this)
    }
  })
  await page.goto('/')
  const title = page.getByRole('textbox', { name: 'Título' })
  await title.fill('Música atual')
  await title.press('Enter')
  await page.locator('input[type=file]').setInputFiles({
    name: 'mapa.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)),
  })
  const showPreview = page.getByRole('button', { name: 'Prévia de impressão' })
  await expect(showPreview).toBeDisabled()

  await page.evaluate(() => window.dispatchEvent(new Event('continue-print-import')))
  const dialog = page.getByRole('dialog', { name: 'Substituir o projeto?' })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Substituir projeto' }).click()
  await expect(title).toHaveValue(project.song.title)
  await showPreview.click()
  await expect(page.getByRole('article', { name: 'Mapa para impressão' }).getByRole('heading', { name: project.song.title })).toBeVisible()
})

test('avisa_falha_de_salvamento_na_previa_sem_imprimir_aviso', async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => { throw new DOMException('Storage indisponível', 'SecurityError') }
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Prévia de impressão' }).click()
  const warning = page.getByRole('status').filter({ hasText: 'Salvamento automático' })
  await expect(warning).toBeHidden()
  await page.getByLabel('Orientação').selectOption('landscape')
  await expect(warning).toBeVisible()
  await expect(page.getByLabel('Orientação')).toHaveValue('landscape')
  await page.emulateMedia({ media: 'print' })
  await expect(warning).toBeHidden()
  await expect(page.getByRole('article', { name: 'Mapa para impressão' })).toBeVisible()
})

for (const mode of [
  { name: 'visual', open: 'Editar visualmente', field: 'Nome da seção', apply: 'Aplicar seção' },
  { name: 'textual', open: 'Editar texto', field: 'Notação do trecho', apply: 'Aplicar texto' },
]) {
  test(`mantem_rascunho_${mode.name}_ao_ajustar_impressao`, async ({ page }) => {
    await openProject(page, project)
    const showPreview = page.getByRole('button', { name: 'Prévia de impressão' })
    const back = page.getByRole('button', { name: 'Voltar ao editor' })
    const apply = page.getByRole('button', { name: mode.apply })
    const field = page.getByRole('textbox', { name: mode.field })
    const sectionName = 'Introdução revisada'
    const draftValue = (name: string) => mode.name === 'visual' ? name : `[${name}]\nDm@1/3 F | % |`

    await page.getByRole('button', { name: mode.open }).click()
    await field.fill(draftValue(sectionName))
    await showPreview.click()
    await expect(page.getByRole('article', { name: 'Mapa para impressão' }).getByRole('heading', { name: 'Introdução', exact: true })).toBeVisible()
    await page.getByLabel('Margens').selectOption('narrow')
    await back.click()
    await expect(field).toHaveValue(draftValue(sectionName))
    await apply.click()
    await expect(page.getByRole('region', { name: sectionName, exact: true })).toBeVisible()

    await page.getByRole('button', { name: mode.open }).click()
    await field.fill(draftValue('Revisão obsoleta'))
    const title = page.getByRole('textbox', { name: 'Título' })
    await title.fill('Música alterada após abrir o rascunho')
    await title.press('Enter')
    await showPreview.click()
    await expect(page.getByLabel('Margens')).toHaveValue('narrow')
    await page.getByLabel('Orientação').selectOption('landscape')
    await back.click()
    await apply.click()
    await expect(page.getByRole('alert')).toContainText('O mapa mudou. Reabra o trecho antes de aplicar.')
    await expect(page.getByRole('region', { name: sectionName, exact: true })).toBeVisible()
    await expect(page.getByRole('region', { name: 'Revisão obsoleta', exact: true })).toHaveCount(0)
  })
}

function paginatedProject(orientation: 'portrait' | 'landscape'): Project {
  const fillerLineCount = orientation === 'portrait' ? 43 : 27
  const longNote = [
    'NOTAINICIO', ...Array.from({ length: 13 }, () => 'Sustentar a entrada.'), 'NOTAFIM',
  ].join('\n')
  const measures: Measure[] = Array.from({ length: 64 }, (_, index) => {
    const suffix = String(index).padStart(2, '0')
    return { id: `long-${suffix}`, events: [
      { id: `start-${suffix}`, kind: 'chord', symbol: `Bm${suffix}`, annotation: index % 9 === 0 ? longNote : undefined },
      { id: `end-${suffix}`, kind: 'chord', symbol: `Em${suffix}` },
    ] }
  })
  return {
    ...project,
    song: { ...project.song, sections: [
      { ...project.song.sections[0]!, annotation: Array(fillerLineCount).fill('Base antes da transição.').join('\n') },
      { id: 'boundary', name: 'SECAODETRANSICAO', measures },
    ] },
    printSettings: {
      ...project.printSettings, orientation, showDurations: true,
      ...(orientation === 'landscape' && { margins: 'narrow', colorMode: 'monochrome' }),
    },
  }
}

test('gera_pdf_multipagina_com_compassos_inteiros', async ({ page, browserName }, testInfo) => {
  test.skip(browserName !== 'chromium', 'A exportação PDF do Playwright é exclusiva do Chromium.')

  for (const orientation of ['portrait', 'landscape'] as const) {
    await page.goto('/')
    await page.evaluate(() => localStorage.clear())
    await openProject(page, paginatedProject(orientation))
    await page.emulateMedia({ media: 'print' })
    await expect(page.getByRole('article', { name: 'Mapa para impressão' })).toBeVisible()
    const pdf = await page.pdf({
      path: testInfo.outputPath(`mapa-a4-${orientation}.pdf`), preferCSSPageSize: true, printBackground: true,
    })
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-')
    expect(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length).toBeGreaterThan(1)
    await page.emulateMedia({ media: 'screen' })
  }
})

test('pagina_anotacao_maior_que_a_folha_sem_isolar_o_titulo', async ({ page, browserName }, testInfo) => {
  test.skip(browserName !== 'chromium', 'A exportação PDF do Playwright é exclusiva do Chromium.')
  const lines = Array.from({ length: 180 }, (_, index) => `LINHA${String(index).padStart(3, '0')}`)
  await openProject(page, {
    ...project,
    song: { ...project.song, sections: [{
      id: 'intro', name: 'INTRODUCAOLONGA',
      measures: [
        { id: 'intro-first', events: [{ id: 'intro-dm', kind: 'chord', symbol: 'Dm', annotation: lines.join('\n') }] },
        { id: 'intro-next', events: [{ id: 'intro-f', kind: 'chord', symbol: 'F', annotation: 'PROXIMOCOMPASSO' }] },
      ],
    }] },
  })

  const pdf = await page.pdf({
    path: testInfo.outputPath('mapa-a4-anotacao-longa.pdf'), preferCSSPageSize: true, printBackground: true,
  })
  expect(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)).toHaveLength(4)
})
