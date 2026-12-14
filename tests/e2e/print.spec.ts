import { inflateSync } from 'node:zlib'
import { expect, test, type Locator, type Page } from '@playwright/test'
import type { Project } from '../../src/application/document/project'
import type { Measure } from '../../src/domain/music/song'
import { extractPdfPagesText, extractPdfTextRuns } from './pdf-text'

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
  const lead = section.locator('.print-section-start')
  await expect(lead.getByRole('heading', { name: 'Introdução' })).toBeVisible()
  await expect(lead).toHaveCSS('break-inside', 'avoid')
  await expect(lead).toHaveCSS('break-after', 'avoid')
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
    const pages = extractPdfPagesText(pdf)
    expect(pages.length).toBeGreaterThan(1)
    const headingPage = pages.findIndex(text => text.includes('SECAODETRANSICAO'))
    expect(headingPage).toBeGreaterThanOrEqual(0)
    expect(pages[headingPage]).toContain('Bm00')
    const measuresByPage = pages.map(text => text.match(/(?:Bm|Em)\d{2}/g) ?? [])
    const expectedChords = Array.from({ length: 64 }, (_, index) => {
      const number = String(index).padStart(2, '0')
      return [`Bm${number}`, `Em${number}`]
    }).flat()
    expect(measuresByPage.flat(), orientation).toEqual(expectedChords)
    for (const chords of measuresByPage) {
      expect(chords.length % 2, orientation).toBe(0)
    }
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
  const pages = extractPdfPagesText(pdf)
  expect(pages[0]).toContain('INTRODUCAOLONGA')
  expect(pages[0]).toContain('LINHA000')
  const text = pages.join('')
  expect(text.match(/LINHA\d{3}/g)).toEqual(lines)
  expect(text.indexOf('PROXIMOCOMPASSO')).toBeGreaterThan(text.indexOf('LINHA179'))
})

test('preserva_quebras_explicitas_na_previa_e_no_pdf_a4_multipagina', async ({ page, browserName }, testInfo) => {
  const measures: Measure[] = [
    { id: 'm1', events: [{ id: 'c1', kind: 'chord', symbol: 'C' }] },
    { id: 'm2', events: [{ id: 'c2', kind: 'chord', symbol: 'Dm' }] },
    { id: 'm3', events: [{ id: 'c3', kind: 'repeat' }], lineBreakBefore: true },
    { id: 'm4', events: [{ id: 'c4', kind: 'chord', symbol: 'G' }] },
  ]
  const longAnnotation = Array.from({ length: 10 }, (_, line) => `Nota ${line + 1}`).join('\n')
  const longLineMeasures: Measure[] = [
    ...Array.from({ length: 80 }, (_, index) => ({
      id: `long-m-${index}`,
      events: [{ id: `long-c-${index}`, kind: 'chord' as const, symbol: `D${index}`, annotation: index % 6 === 0 ? longAnnotation : undefined }],
    })),
    { id: 'final-m', events: [{ id: 'final-c', kind: 'chord', symbol: 'Am7' }], lineBreakBefore: true },
  ]
  const lineProject: Project = {
    ...project,
    presentation: { chords: {}, sections: {} },
    song: {
      id: 'line-print-song',
      title: 'Mapa com quebras',
      timeSignature: { numerator: 4, denominator: 4 },
      sections: [
        { id: 'intro', name: 'Intro', measures },
        { id: 'refrao', name: 'Refrão', measures: longLineMeasures },
      ],
    },
  }

  await openProject(page, lineProject)
  await page.getByRole('button', { name: 'Prévia de impressão' }).click()

  const paper = page.getByRole('article', { name: 'Mapa para impressão' })
  const intro = paper.getByRole('region', { name: 'Intro' })
  const p1 = await intro.getByRole('group', { name: 'Compasso 1' }).boundingBox()
  const p2 = await intro.getByRole('group', { name: 'Compasso 2' }).boundingBox()
  const p3 = await intro.getByRole('group', { name: 'Compasso 3' }).boundingBox()
  const p4 = await intro.getByRole('group', { name: 'Compasso 4' }).boundingBox()
  expect(Math.abs(p2!.y - p1!.y)).toBeLessThanOrEqual(1)
  expect(p2!.x).toBeGreaterThan(p1!.x)
  expect(p3!.y).toBeGreaterThan(p1!.y)
  expect(Math.abs(p4!.y - p3!.y)).toBeLessThanOrEqual(1)
  expect(p4!.x).toBeGreaterThan(p3!.x)

  const refrao = paper.getByRole('region', { name: 'Refrão' })
  const lastBeforeBreak = await refrao.getByRole('group', { name: 'Compasso 80' }).boundingBox()
  const afterBreak = await refrao.getByRole('group', { name: 'Compasso 81' }).boundingBox()
  expect(afterBreak!.y).toBeGreaterThan(lastBeforeBreak!.y)

  await page.emulateMedia({ media: 'print' })
  await expect(paper).toBeVisible()
  await expect(paper.getByRole('button')).toHaveCount(0)
  for (const label of ['Editar visualmente', 'Editar texto', 'Mais opções']) {
    const matches = page.getByText(label)
    await expect(matches).toHaveCount(2)
    await expect(matches.nth(0)).toBeHidden()
    await expect(matches.nth(1)).toBeHidden()
  }
  await expect(page.getByRole('button', { name: 'Imprimir', exact: true })).toBeHidden()
  await expect(page.getByRole('button', { name: 'Voltar ao editor' })).toBeHidden()

  if (browserName === 'chromium') {
    const pdfPath = testInfo.outputPath('mapa-a4-quebras-explicitas.pdf')
    const pdf = await page.pdf({
      path: pdfPath,
      preferCSSPageSize: true,
      printBackground: true,
    })
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-')
    const pagesText = extractPdfPagesText(pdf)
    expect(pagesText.length).toBeGreaterThan(1)
    const combinedText = pagesText.join('\n')
    expect(combinedText).toContain('Mapa com quebras')
    expect(combinedText).toContain('Intro')
    expect(combinedText).toContain('Refrão')
    expect(combinedText).toContain('D0')
    expect(combinedText).toContain('D79')
    expect(combinedText).toContain('Am7')
    expect(combinedText.match(/D\d+|Am7/g)).toEqual([
      ...Array.from({ length: 80 }, (_, index) => `D${index}`), 'Am7',
    ])
    expect(combinedText).not.toContain('Editar visualmente')
    expect(combinedText).not.toContain('Editar texto')
    expect(combinedText).not.toContain('Mais opções')
    expect(combinedText).not.toContain('Imprimir')
    expect(combinedText).not.toContain('Voltar ao editor')
    expect(combinedText).not.toContain('Exportar JSON')

    const [firstPage] = extractPdfTextRuns(pdf)
    const [heading, first, second, explicitBreak, afterBreak] = ['Intro', 'C', 'Dm', '%', 'G'].map(
      label => firstPage.find(run => run.text === label),
    )
    expect(first!.y!).toBeGreaterThan(heading!.y!)
    expect(Math.abs(second!.y! - first!.y!), 'C e Dm devem compartilhar a primeira fileira no PDF').toBeLessThanOrEqual(1)
    expect(second!.x!).toBeGreaterThan(first!.x!)
    expect(explicitBreak!.y!).toBeGreaterThan(first!.y!)
    expect(Math.abs(afterBreak!.y! - explicitBreak!.y!)).toBeLessThanOrEqual(1)
    expect(afterBreak!.x!).toBeGreaterThan(explicitBreak!.x!)
  }
})

function chordMeasure(id: string, symbol: string, lineBreakBefore?: true): Measure {
  return { id, events: [{ id, kind: 'chord', symbol }], lineBreakBefore }
}

function repeatMeasure(id: string, lineBreakBefore?: true): Measure {
  return { id, events: [{ id, kind: 'repeat' }], lineBreakBefore }
}

function textBounds(scope: Locator, text: string) {
  return scope.evaluate((element, text) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const offset = node.textContent!.indexOf(text)
      if (offset === -1) continue
      const range = document.createRange()
      range.setStart(node, offset)
      range.setEnd(node, offset + text.length)
      const { left, right, top, bottom, width, height } = range.getBoundingClientRect()
      return { left, right, top, bottom, width, height }
    }
    throw new Error(`Texto ausente na prévia: ${JSON.stringify(text)}`)
  }, text)
}

function pdfRunsWithPages(pdf: Buffer) {
  return extractPdfTextRuns(pdf).flatMap((runs, pageIndex) => runs.map(run => ({ ...run, pageIndex })))
}

function positionedPdfRun(runs: ReturnType<typeof pdfRunsWithPages>, label: string) {
  const matches = runs.filter(run => run.text === label)
  expect(matches, label).toHaveLength(1)
  const { x, y, pageIndex } = matches[0]!
  if (x === undefined || y === undefined) throw new Error(`Texto sem coordenadas no PDF: ${label}`)
  return { x, y, pageIndex }
}

test('compacta a prévia com contagens selecionáveis, nomes acessíveis e números originais', async ({ page }) => {
  await openProject(page, {
    ...project,
    presentation: { chords: {}, sections: {} },
    song: { ...project.song, sections: [
      { id: 'verse', name: 'Verso', measures: [
        ...Array.from({ length: 4 }, (_, index) => [
          chordMeasure(`d-${index}`, 'D', index > 0 ? true : undefined),
          chordMeasure(`a-${index}`, 'A/E'),
          chordMeasure(`g-${index}`, 'G'),
          repeatMeasure(`g-repeat-${index}`),
        ]).flat(),
        repeatMeasure('after-verse', true),
      ] },
      { id: 'chorus', name: 'Refrão', measures: [
        repeatMeasure('chorus-first'), repeatMeasure('chorus-second', true),
        chordMeasure('chorus-third', 'Em', true),
      ] },
    ] },
  })
  await page.getByRole('button', { name: 'Prévia de impressão' }).click()

  const paper = page.getByRole('article', { name: 'Mapa para impressão' })
  const verse = paper.getByRole('region', { name: 'Verso' })
  const chorus = paper.getByRole('region', { name: 'Refrão' })
  const firstVerse = verse.getByRole('group', { name: 'Compasso 1', exact: true })
  const firstChorus = chorus.getByRole('group', { name: 'Compasso 1', exact: true })
  await expect.soft(verse.getByRole('group', { name: /^Compasso \d+$/ })).toHaveCount(5)
  await expect.soft(chorus.getByRole('group', { name: /^Compasso \d+$/ })).toHaveCount(2)
  await expect.soft(firstVerse).toHaveAccessibleDescription('4 execuções no total, compassos 1 a 16')
  await expect.soft(firstChorus).toHaveAccessibleDescription('2 execuções no total, compassos 1 a 2')
  await expect(verse.getByRole('group', { name: 'Compasso 17' }).getByRole('img', { name: 'Repetição do compasso anterior' })).toHaveText('%')
  await expect(chorus.getByRole('group', { name: 'Compasso 3' }).getByText('Em', { exact: true })).toBeVisible()
  await expect(paper.getByText('×1', { exact: true })).toHaveCount(0)

  for (const [measure, markerText, anchor] of [
    [firstVerse, '×4', firstVerse.getByText('D', { exact: true })],
    [firstChorus, '×2', firstChorus.getByRole('img', { name: 'Repetição do compasso anterior' })],
  ] as const) {
    const marker = measure.getByText(markerText, { exact: true })
    await expect(paper.getByText(markerText, { exact: true })).toHaveCount(1)
    await expect(marker).toBeVisible()
    const markerBox = (await marker.boundingBox())!
    const anchorBox = (await anchor.boundingBox())!
    expect(Math.abs(markerBox.y + markerBox.height / 2 - anchorBox.y - anchorBox.height / 2)).toBeLessThan(5)
    expect(anchorBox.x - (markerBox.x + markerBox.width)).toBeGreaterThanOrEqual(0)
    expect(anchorBox.x - (markerBox.x + markerBox.width)).toBeLessThan(20)
    await page.mouse.move(markerBox.x, markerBox.y + markerBox.height / 2)
    await page.mouse.down()
    await page.mouse.move(markerBox.x + markerBox.width - 1, markerBox.y + markerBox.height / 2, { steps: 5 })
    await page.mouse.up()
    expect(await page.evaluate(() => window.getSelection()?.toString())).toBe(markerText)
  }
})

const combiningCircleFixture = { id: 'circle', name: 'Círculo combinante', symbol: ' \u20DDC', repeatCount: 3 }
const unicodeAnchorFixtures = [
  { id: 'invisible', name: 'Prefixo invisível', symbol: '\u200B\nD', repeatCount: 2 },
  combiningCircleFixture,
]

async function openUnicodeAnchorPreview(page: Page, fixtures = unicodeAnchorFixtures) {
  await openProject(page, {
    ...project,
    presentation: { chords: {}, sections: {} },
    song: { ...project.song, sections: fixtures.map(({ id, name, symbol, repeatCount }) => ({
      id, name, measures: Array.from({ length: repeatCount }, (_, index) =>
        chordMeasure(`${id}-${index}`, symbol, index > 0 ? true : undefined)),
    })) },
  })
  await page.getByRole('button', { name: 'Prévia de impressão' }).click()
  return page.getByRole('article', { name: 'Mapa para impressão' })
}

test('preserva as cifras com prefixo invisível e grafema combinado ao expandir', async ({ page }) => {
  const paper = await openUnicodeAnchorPreview(page)
  await page.getByRole('checkbox', { name: 'Mostrar todas as linhas' }).check()
  for (const { name, symbol, repeatCount } of unicodeAnchorFixtures) {
    const measures = paper.getByRole('region', { name }).getByRole('group', { name: /^Compasso \d+$/ })
    expect(await measures.allTextContents()).toEqual(Array(repeatCount).fill(symbol))
  }
})

test('ancora ×N após prefixo invisível e preserva o grafema inicial da cifra', async ({ page, browserName }, testInfo) => {
  const paper = await openUnicodeAnchorPreview(page)
  const invisible = paper.getByRole('region', { name: 'Prefixo invisível' }).getByRole('group', { name: 'Compasso 1' })
  for (const { name, symbol, repeatCount } of unicodeAnchorFixtures) {
    const section = paper.getByRole('region', { name })
    const measures = section.getByRole('group', { name: /^Compasso \d+$/ })
    const marker = `×${repeatCount}`
    await expect(measures).toHaveCount(1)
    await expect(measures.getByText(marker, { exact: true })).toHaveCount(1)
    const rendered = (await measures.textContent())!
    expect.soft(rendered.replace(marker, ''), name).toBe(symbol)
    const graphemeStarts = [...new Intl.Segmenter().segment(symbol)].map(({ index }) => index)
    expect.soft(graphemeStarts, `${name}: ×N antes de um grafema inteiro`).toContain(rendered.indexOf(marker))
  }

  const marker = await textBounds(invisible, '×2')
  const chord = await textBounds(invisible, 'D')
  expect.soft(marker.bottom, '×2 e D na mesma fileira da prévia').toBeGreaterThan(chord.top)
  expect.soft(chord.bottom, 'D e ×2 na mesma fileira da prévia').toBeGreaterThan(marker.top)
  expect.soft(chord.left - marker.right, '×2 à esquerda de D na prévia').toBeGreaterThanOrEqual(-1)
  expect.soft(chord.left - marker.right, '×2 junto de D na prévia').toBeLessThan(20)

  if (browserName === 'chromium') {
    const pdf = await page.pdf({
      path: testInfo.outputPath('grupo-prefixo-invisivel.pdf'), preferCSSPageSize: true, printBackground: true,
    })
    const runs = pdfRunsWithPages(pdf)
    const printedMarker = positionedPdfRun(runs, '×2')
    const printedChord = positionedPdfRun(runs, 'D')
    expect.soft(printedMarker.pageIndex, '×2 e D na mesma página').toBe(printedChord.pageIndex)
    expect.soft(Math.abs(printedMarker.y - printedChord.y), '×2 e D na mesma linha de base do PDF').toBeLessThanOrEqual(1)
    expect.soft(printedChord.x - printedMarker.x, '×2 à esquerda de D no PDF').toBeGreaterThan(0)
    expect.soft(printedChord.x - printedMarker.x, '×2 junto de D no PDF').toBeLessThan(50)
  }
})

const brailleBlankFixture = { id: 'braille', name: 'Prefixo braille', symbol: '\u2800\nD', repeatCount: 2 }

test('preserva U+2800, LF e D ao expandir as duas linhas', async ({ page }) => {
  const paper = await openUnicodeAnchorPreview(page, [brailleBlankFixture])
  await page.getByRole('checkbox', { name: 'Mostrar todas as linhas' }).check()
  const measures = paper.getByRole('group', { name: /^Compasso \d+$/ })
  expect(await measures.allTextContents()).toEqual(['\u2800\nD', '\u2800\nD'])
})

test('mantém ×2 junto de D após U+2800 e LF na prévia e no PDF', async ({ page, browserName }, testInfo) => {
  const paper = await openUnicodeAnchorPreview(page, [brailleBlankFixture])
  const measure = paper.getByRole('group', { name: /^Compasso \d+$/ })
  await expect(measure).toHaveCount(1)
  await expect(measure.getByText('×2', { exact: true })).toHaveCount(1)
  expect.soft(await measure.textContent(), 'U+2800 e LF inteiros antes do marcador e de D').toBe('\u2800\n×2D')

  const marker = await textBounds(measure, '×2')
  const chord = await textBounds(measure, 'D')
  expect.soft(marker.bottom, '×2 e D na mesma fileira da prévia').toBeGreaterThan(chord.top)
  expect.soft(chord.bottom, 'D e ×2 na mesma fileira da prévia').toBeGreaterThan(marker.top)
  expect.soft(chord.left - marker.right, 'D à direita de ×2 na prévia').toBeGreaterThanOrEqual(-1)
  expect.soft(chord.left - marker.right, 'D junto de ×2 na prévia').toBeLessThan(20)

  if (browserName === 'chromium') {
    const pdf = await page.pdf({
      path: testInfo.outputPath('grupo-prefixo-braille.pdf'), preferCSSPageSize: true, printBackground: true,
    })
    const runs = pdfRunsWithPages(pdf)
    const printedBlank = positionedPdfRun(runs, '\u2800')
    const printedMarker = positionedPdfRun(runs, '×2')
    const printedChord = positionedPdfRun(runs, 'D')
    expect.soft(printedBlank.pageIndex, 'U+2800 e D na mesma página').toBe(printedChord.pageIndex)
    expect.soft(printedBlank.y, 'LF preservado entre U+2800 e D no PDF').toBeLessThan(printedChord.y)
    expect.soft(printedMarker.pageIndex, '×2 e D na mesma página').toBe(printedChord.pageIndex)
    expect.soft(Math.abs(printedMarker.y - printedChord.y), '×2 e D na mesma linha de base do PDF').toBeLessThanOrEqual(1)
    expect.soft(printedChord.x - printedMarker.x, 'D à direita de ×2 no PDF').toBeGreaterThan(0)
    expect.soft(printedChord.x - printedMarker.x, 'D junto de ×2 no PDF').toBeLessThan(50)
  }
})

function readSkiaPdfStream(object: string) {
  const stream = object.match(/\bstream\r?\n([\s\S]*?)\r?\nendstream\b/)
  if (!stream) return ''
  const data = stream[1]!
  return /\/Filter\s*\/FlateDecode\b/.test(object.slice(0, stream.index))
    ? inflateSync(Buffer.from(data, 'latin1')).toString('latin1')
    : data
}

function readSkiaToUnicode(stream: string) {
  const unicode = new Map<number, string>()
  for (const [, entries] of stream.matchAll(/\bbeginbfchar\b([\s\S]*?)\bendbfchar\b/g)) {
    for (const [, code, value] of entries!.matchAll(/<([\da-f]+)>\s*<([\da-f]+)>/gi)) {
      unicode.set(Number.parseInt(code!, 16), value!.toUpperCase())
    }
  }
  for (const [, entries] of stream.matchAll(/\bbeginbfrange\b([\s\S]*?)\bendbfrange\b/g)) {
    for (const [, first, last, value] of entries!.matchAll(/<([\da-f]+)>\s*<([\da-f]+)>\s*<([\da-f]{4})>/gi)) {
      const start = Number.parseInt(first!, 16)
      const end = Number.parseInt(last!, 16)
      const base = Number.parseInt(value!, 16)
      for (let code = start; code <= end; code++) {
        unicode.set(code, (base + code - start).toString(16).padStart(4, '0').toUpperCase())
      }
    }
  }
  return unicode
}

// TrueType stores each glyph's outline bounds in its glyf header.
function getTrueTypeGlyphBounds(font: Buffer, glyphId: number, fontSize: number, x: number) {
  const tables = new Map<string, number>()
  for (let index = 0; index < font.readUInt16BE(4); index++) {
    const entry = 12 + index * 16
    tables.set(font.toString('ascii', entry, entry + 4), font.readUInt32BE(entry + 8))
  }
  const head = tables.get('head')!
  const loca = tables.get('loca')!
  const glyphOffset = font.readInt16BE(head + 50) === 0
    ? (id: number) => 2 * font.readUInt16BE(loca + 2 * id)
    : (id: number) => font.readUInt32BE(loca + 4 * id)
  const offset = glyphOffset(glyphId)
  if (offset === glyphOffset(glyphId + 1)) return undefined

  const glyph = tables.get('glyf')! + offset
  const scale = fontSize / font.readUInt16BE(head + 18)
  return { left: x + font.readInt16BE(glyph + 2) * scale, right: x + font.readInt16BE(glyph + 6) * scale }
}

// Read the page's text-show operators with their selected fonts. ToUnicode and
// ActualText describe text extraction separately from the glyph IDs Skia draws.
function readSkiaCirclePdfGlyphs(pdf: Buffer) {
  const objects = new Map(Array.from(pdf.toString('latin1').matchAll(/(\d+)\s+0\s+obj\b([\s\S]*?)endobj/g),
    ([, id, body]) => [id!, body!] as const))
  const pages = [...objects.values()].filter(body => /\/Type\s*\/Page\b/.test(body))
  expect(pages, 'página única da cifra com círculo combinante').toHaveLength(1)
  const [page] = pages
  const fontResources = page!.match(/\/Font\s*<<([\s\S]*?)>>/)?.[1] ?? ''
  const fonts = new Map(Array.from(fontResources.matchAll(/\/(\S+)\s+(\d+)\s+0\s+R/g), ([, name, id]) => {
    const font = objects.get(id!) ?? ''
    const cmap = font.match(/\/ToUnicode\s+(\d+)\s+0\s+R/)?.[1]
    const descendantRef = font.match(/\/DescendantFonts\s*\[\s*(\d+)\s+0\s+R/)?.[1]
    const descendant = objects.get(descendantRef ?? '') ?? ''
    const descriptorRef = descendant.match(/\/FontDescriptor\s+(\d+)\s+0\s+R/)?.[1]
    const fileRef = objects.get(descriptorRef ?? '')?.match(/\/FontFile2\s+(\d+)\s+0\s+R/)?.[1]
    const embedded = readSkiaPdfStream(objects.get(fileRef ?? '') ?? '')
    return [name!, {
      unicode: readSkiaToUnicode(readSkiaPdfStream(objects.get(cmap ?? '') ?? '')),
      identityGlyphIds: /\/Encoding\s*\/Identity-H\b/.test(font)
        && /\/CIDToGIDMap\s*\/Identity\b/.test(descendant),
      outlineFont: embedded ? Buffer.from(embedded, 'latin1') : undefined,
    }] as const
  }))
  const contentRef = page!.match(/\/Contents\s+(\d+)\s+0\s+R/)?.[1]
  const content = readSkiaPdfStream(objects.get(contentRef ?? '') ?? '')
  const operators = /\/(?<font>\S+)\s+(?<size>[\d.]+)\s+Tf\b|1 0 0 -1 (?<x>[-\d.]+) (?<y>[-\d.]+) Tm\b|(?<dx>[-\d.]+) (?<dy>[-\d.]+) Td\b|\/ActualText\s*<(?<actual>[\da-f\s]+)>\s*>>\s*BDC\b|(?<end>\bEMC\b)|(?<text><[\da-f\s]+>)\s*Tj\b|(?<array>\[[^\]]*\])\s*TJ\b/gi
  const glyphs: { id?: number; font: string; unicode?: string; inCircleCluster: boolean
    y: number; bounds?: { left: number; right: number }
  }[] = []
  let fontName = ''
  let fontSize = 0
  let x = 0
  let y = 0
  let inCircleCluster = false
  for (const { groups } of content.matchAll(operators)) {
    const { font, size, dx, dy, actual, end, text, array } = groups!
    if (font) {
      fontName = font
      fontSize = Number(size)
    }
    if (groups!.x !== undefined) {
      x = Number(groups!.x)
      y = Number(groups!.y)
    }
    if (dx !== undefined) {
      x += Number(dx)
      y -= Number(dy)
    }
    if (actual) inCircleCluster = actual.replace(/\s/g, '').toUpperCase() === 'FEFF002020DD'
    if (end) inCircleCluster = false
    const selectedFont = fonts.get(fontName)
    for (const [, hex] of (text ?? array ?? '').matchAll(/<([\da-f\s]+)>/gi)) {
      for (const code of hex!.replace(/\s/g, '').match(/[\da-f]{4}/gi) ?? []) {
        const cid = Number.parseInt(code, 16)
        glyphs.push({
          id: selectedFont?.identityGlyphIds ? cid : undefined,
          font: fontName,
          unicode: selectedFont?.unicode.get(cid),
          inCircleCluster,
          y,
          // Skia positions the fixture's individual glyphs with Tm and Td.
          bounds: text?.length === 6 && selectedFont?.identityGlyphIds && selectedFont.outlineFont
            ? getTrueTypeGlyphBounds(selectedFont.outlineFont, cid, fontSize, x)
            : undefined,
        })
      }
    }
  }
  return glyphs
}

test('desenha U+20DD com um glifo válido no PDF', async ({ page, browserName }, testInfo) => {
  test.skip(browserName !== 'chromium', 'A exportação PDF do Playwright é exclusiva do Chromium.')
  await openUnicodeAnchorPreview(page, [combiningCircleFixture])
  const pdf = await page.pdf({
    path: testInfo.outputPath('cifra-circulo-combinante.pdf'), preferCSSPageSize: true, printBackground: true,
  })
  const glyphs = readSkiaCirclePdfGlyphs(pdf)
  const cluster = glyphs.filter(glyph => glyph.inCircleCluster)
  expect(cluster.filter(glyph => !glyph.id), 'o grafema de espaço + U+20DD deve ser desenhado sem .notdef').toEqual([])

  const mappedCircle = glyphs.filter(({ unicode }) => unicode === '20DD' || unicode === '002020DD')
  const mappedInCluster = mappedCircle.filter(glyph => glyph.inCircleCluster)
  let circle
  if (mappedCircle.length > 0) {
    const drawnCircle = mappedInCluster.length > 0 ? mappedInCluster : mappedCircle
    expect(drawnCircle, 'uma única instrução de glifo desenha U+20DD').toHaveLength(1)
    circle = drawnCircle[0]!
    expect(circle.id, 'U+20DD usa um glifo diferente de .notdef').toBeGreaterThan(0)
  } else {
    // Without a mapping for the circle, require two distinct nonzero draws
    // inside the exact ActualText cluster, in space-then-circle order.
    expect(cluster, 'dois glifos desenhados para o grafema de espaço + U+20DD').toHaveLength(2)
    const [space] = cluster
    circle = cluster[1]!
    expect([undefined, '0020'], 'mapeamento do glifo inicial').toContain(space!.unicode)
    expect(circle.unicode, 'mapeamento do segundo glifo quando disponível').toBeUndefined()
    expect(circle).not.toMatchObject({ font: space!.font, id: space!.id })
  }

  const [digit] = glyphs.filter(glyph => glyph.unicode === '0033' && glyph.y === circle.y)
  const [chord] = glyphs.filter(glyph => glyph.unicode === '0043' && glyph.y === circle.y)
  expect(digit?.bounds, 'contorno do 3 na linha do círculo').toBeDefined()
  expect(circle.bounds, 'contorno do círculo').toBeDefined()
  expect(chord?.bounds, 'contorno do C na linha do círculo').toBeDefined()
  const markerGap = circle.bounds!.left - digit!.bounds!.right
  const chordGap = chord!.bounds!.left - circle.bounds!.right
  testInfo.annotations.push({ type: 'folga horizontal (px)', description: `3 → círculo: ${markerGap.toFixed(3)}; círculo → C: ${chordGap.toFixed(3)}` })
  expect.soft(markerGap, 'folga horizontal entre 3 e o círculo').toBeGreaterThan(0)
  expect.soft(chordGap, 'folga horizontal entre o círculo e C').toBeGreaterThan(0)
})

for (const { orientation, repeatCount } of [
  { orientation: 'portrait', repeatCount: 4 },
  { orientation: 'landscape', repeatCount: 4 },
  { orientation: 'portrait', repeatCount: 12 },
] as const) {
  test(`mantém acordes adjacentes sem sobreposição a 72 pt ${orientation}/×${repeatCount}`, async ({ page, browserName }, testInfo) => {
    await openProject(page, {
      ...project,
      presentation: { chords: {}, sections: {} },
      song: { ...project.song, sections: [{
        id: 'large', name: 'Intro', measures: Array.from({ length: repeatCount }, (_, index) => ({
          id: `large-${index}`,
          lineBreakBefore: index > 0 ? true : undefined,
          events: ['D', 'A'].map(symbol => ({ id: `${symbol}-${index}`, kind: 'chord', symbol })),
        })),
      }] },
      printSettings: { ...project.printSettings, orientation, chordFontPt: 72 },
    })
    await page.getByRole('button', { name: 'Prévia de impressão' }).click()
    const paper = page.getByRole('article', { name: 'Mapa para impressão' })
    const measure = paper.getByRole('group', { name: /^Compasso \d+$/ })
    const markerText = `×${repeatCount}`
    await expect(measure).toHaveCount(1)
    await expect(measure.getByText(markerText, { exact: true })).toHaveCount(1)
    await expect(measure.getByText('A', { exact: true })).toHaveCSS('font-size', '96px')
    const marker = await textBounds(measure, markerText)
    const d = await textBounds(measure, 'D')
    const a = await textBounds(measure, 'A')
    expect.soft(marker.bottom, '×N e D na mesma fileira da prévia').toBeGreaterThan(d.top)
    expect.soft(d.bottom, 'D e ×N na mesma fileira da prévia').toBeGreaterThan(marker.top)
    expect.soft(d.left, 'D após ×N na prévia').toBeGreaterThanOrEqual(marker.right - 1)
    if (a.top < d.bottom - 1) {
      expect.soft(a.top, 'A na mesma fileira de D na prévia').toBeCloseTo(d.top, 0)
      expect.soft(a.left - d.right, 'espaço horizontal entre D e A na prévia').toBeGreaterThanOrEqual(-1)
    }

    if (browserName === 'chromium') {
      await page.emulateMedia({ media: 'print' })
      await expect(paper).toBeVisible()
      const printD = await textBounds(measure, 'D')
      const pdf = await page.pdf({
        path: testInfo.outputPath(`acordes-72pt-${orientation}-x${repeatCount}.pdf`),
        preferCSSPageSize: true, printBackground: true,
      })
      const runs = pdfRunsWithPages(pdf)
      const printedMarker = positionedPdfRun(runs, markerText)
      const printedD = positionedPdfRun(runs, 'D')
      const printedA = positionedPdfRun(runs, 'A')
      expect.soft(printedMarker.pageIndex, '×N e D na mesma página').toBe(printedD.pageIndex)
      expect.soft(Math.abs(printedMarker.y - printedD.y), '×N e D na mesma linha de base do PDF').toBeLessThanOrEqual(1)
      expect.soft(printedD.x, 'D após ×N no PDF').toBeGreaterThan(printedMarker.x)
      expect.soft(printedA.pageIndex, 'A na página de D ou na seguinte').toBeGreaterThanOrEqual(printedD.pageIndex)
      expect.soft(printedA.pageIndex, 'A na página de D ou na seguinte').toBeLessThanOrEqual(printedD.pageIndex + 1)
      if (printedA.pageIndex === printedD.pageIndex) {
        if (Math.abs(printedA.y - printedD.y) <= 1) {
          // Skia's text matrices and the print-media text range both use CSS px.
          expect.soft(printedA.x - printedD.x - printD.width, 'espaço horizontal entre D e A no PDF').toBeGreaterThanOrEqual(-1)
        } else {
          expect.soft(printedA.y - printedD.y, 'A na fileira seguinte sem sobrepor D no PDF').toBeGreaterThanOrEqual(printD.height - 1)
        }
      }
    }
  })
}

const pdfLayouts = [
  { orientation: 'portrait', margins: 'normal', fillerLines: 40, startFits: true },
  { orientation: 'portrait', margins: 'narrow', fillerLines: 46, startFits: false },
  { orientation: 'landscape', margins: 'normal', fillerLines: 24, startFits: false },
  { orientation: 'landscape', margins: 'narrow', fillerLines: 24, startFits: true },
] as const

for (const { orientation, margins, fillerLines, startFits } of pdfLayouts) {
  test(`mantém o início do grupo junto de ×N no PDF ${orientation}/${margins}`, async ({ page, browserName }, testInfo) => {
    test.skip(browserName !== 'chromium', 'A exportação PDF do Playwright é exclusiva do Chromium.')
    const chordLines = Array.from({ length: 92 }, (_, index) => `CIFRA${String(index).padStart(3, '0')}`)
    const noteLines = Array.from({ length: 106 }, (_, index) => `NOTA${String(index).padStart(3, '0')}`)
    const rowChords = Array.from({ length: 32 }, (_, index) => `G${String(index).padStart(2, '0')}`)
    const longMeasures: Measure[] = Array.from({ length: 2 }, (_, index) => [
      { id: `tall-${index}`, lineBreakBefore: index > 0 ? true as const : undefined, events: [
        { id: `tall-${index}`, kind: 'chord' as const, symbol: ['B', ...chordLines].join('\n'), annotation: noteLines.join('\n') },
        { id: `end-${index}`, kind: 'chord' as const, symbol: 'Eb7' },
      ] },
      ...rowChords.map((symbol, position) => chordMeasure(`row-${index}-${position}`, symbol)),
    ]).flat()
    await openProject(page, {
      ...project,
      presentation: { chords: {}, sections: {} },
      song: { ...project.song, sections: [
        { id: 'base', name: 'BASE', annotation: [...Array(fillerLines).fill('Contagem de entrada'), 'FIMBASE'].join('\n'),
          measures: [chordMeasure('base-chord', 'F7')] },
        { id: 'tall', name: 'GRUPOALTO', measures: longMeasures },
        { id: 'repeat', name: 'GRUPOPERCENTUAL', measures: [
          repeatMeasure('percent-1'), repeatMeasure('percent-2', true), repeatMeasure('percent-3', true),
          chordMeasure('outro', 'Ab7', true),
        ] },
      ] },
      printSettings: { ...project.printSettings, orientation, margins },
    })

    const pdf = await page.pdf({
      path: testInfo.outputPath(`grupos-${orientation}-${margins}.pdf`), preferCSSPageSize: true, printBackground: true,
    })
    const runs = pdfRunsWithPages(pdf)
    const find = (label: string) => positionedPdfRun(runs, label)
    const first = find('B')
    const baseAnnotationEnd = find('FIMBASE')
    const previousMeasure = find('F7')
    const baseHeading = find('BASE')
    const marginMm = margins === 'normal' ? 15 : 8
    const paperHeightMm = orientation === 'portrait' ? 297 : 210
    const printableHeight = (paperHeightMm - 2 * marginMm) * 96 / 25.4
    // Skia reports cumulative y. On page one, y is already relative to the printable area.
    const previousMeasureRoom = printableHeight - previousMeasure.y
    expect.soft(baseAnnotationEnd.pageIndex, 'validade da anotação de base').toBe(0)
    expect.soft(previousMeasure.pageIndex, 'validade do compasso F7 na primeira página').toBe(0)
    expect.soft(previousMeasure.y, 'F7 após a anotação de base').toBeGreaterThan(baseAnnotationEnd.y)
    expect.soft(previousMeasure.x - baseHeading.x, 'F7 recuado na primeira coluna').toBeGreaterThan(0)
    expect.soft(previousMeasure.x - baseHeading.x, 'F7 na primeira coluna').toBeLessThan(25)
    expect.soft(previousMeasureRoom, 'espaço restante após F7').toBeGreaterThan(startFits ? 108 : 50)
    expect.soft(previousMeasureRoom, 'espaço restante após F7').toBeLessThan(startFits ? 145 : 86)
    expect.soft(first.pageIndex, 'página inicial do grupo alto após F7').toBe(previousMeasure.pageIndex + (startFits ? 0 : 1))
    expect.soft(first.y, 'início de GRUPOALTO após F7').toBeGreaterThan(previousMeasure.y)
    if (startFits) {
      expect.soft(printableHeight - first.y, 'B dentro do trecho final da primeira página').toBeGreaterThan(0)
      expect.soft(printableHeight - first.y, 'B perto do limite da primeira página').toBeLessThan(65)
    } else {
      expect.soft(first.y - printableHeight, 'B no começo da próxima página').toBeGreaterThan(0)
      expect.soft(first.y - printableHeight, 'B no começo da próxima página').toBeLessThan(100)
    }
    expect.soft(find('CIFRA091').pageIndex).toBeGreaterThan(first.pageIndex)
    expect.soft(find('NOTA105').pageIndex).toBeGreaterThan(find('NOTA000').pageIndex)
    expect.soft(find('G31').y > find('G00').y || find('G31').pageIndex > find('G00').pageIndex).toBe(true)
    expect.soft(runs.map(run => run.text).filter(label => /^(?:B|CIFRA\d{3}|NOTA\d{3}|Eb7|G\d{2}|%|Ab7)$/.test(label)))
      .toEqual(['B', ...chordLines, ...noteLines, 'Eb7', ...rowChords, '%', 'Ab7'])
    for (const [markerText, anchor, title] of [
      ['×2', first, 'GRUPOALTO'], ['×3', find('%'), 'GRUPOPERCENTUAL'],
    ] as const) {
      const heading = find(title)
      expect.soft(heading.pageIndex, title).toBe(anchor.pageIndex)
      expect.soft(anchor.y - heading.y, title).toBeGreaterThan(0)
      expect.soft(anchor.y - heading.y, title).toBeLessThan(75)
      const markers = runs.filter(run => run.text === markerText)
      expect.soft(markers, markerText).toHaveLength(1)
      for (const marker of markers) {
        expect.soft(marker.pageIndex, markerText).toBe(anchor.pageIndex)
        expect.soft(Math.abs(anchor.y - marker.y!), markerText).toBeLessThanOrEqual(1)
        expect.soft(anchor.x - marker.x!, markerText).toBeGreaterThan(0)
        expect.soft(anchor.x - marker.x!, markerText).toBeLessThan(50)
      }
    }
  })
}

const repeatedLine = ['D', 'A/E', 'G', '%']
const expandedMeasures = [...Array.from({ length: 4 }, () => repeatedLine).flat(), 'Em']
const compactMeasures = ['×4D', 'A/E', 'G', '%', 'Em']
const repeatedLinesProject: Project = {
  ...project,
  presentation: { chords: {}, sections: {} },
  song: { ...project.song, sections: [{
    id: 'verse', name: 'Verso', measures: [
      ...Array.from({ length: 4 }, (_, index) => [
        chordMeasure(`d-${index}`, 'D', index > 0 ? true : undefined),
        chordMeasure(`a-${index}`, 'A/E'),
        chordMeasure(`g-${index}`, 'G'),
        repeatMeasure(`repeat-${index}`),
      ]).flat(),
      chordMeasure('ending', 'Em', true),
    ],
  }] },
}

test('alterna por teclado e mantém o modo na prévia e nos dois caminhos de impressão', async ({ page }) => {
  await page.addInitScript(() => {
    window.print = () => {
      const measures = document.querySelectorAll('[aria-label="Mapa para impressão"] [role="group"]')
      document.body.dataset.printedMeasures = Array.from(measures, measure => measure.textContent).join('|')
    }
  })
  await openProject(page, repeatedLinesProject)
  const preview = page.getByRole('button', { name: 'Prévia de impressão' })
  const paper = page.getByRole('article', { name: 'Mapa para impressão' })
  const measures = paper.getByRole('group', { name: /^Compasso \d+$/ })
  const marker = paper.getByText(/^×\d+$/)
  const showAll = page.getByRole('checkbox', { name: 'Mostrar todas as linhas', exact: true })
  const print = page.getByRole('button', { name: 'Imprimir', exact: true })
  const body = page.locator('body')

  await page.emulateMedia({ media: 'print' })
  await expect(paper).toBeVisible()
  await expect(measures).toHaveText(compactMeasures)
  await page.emulateMedia({ media: 'screen' })
  await preview.click()
  await expect(showAll).toBeChecked({ checked: false })
  await expect(showAll).toHaveJSProperty('type', 'checkbox')
  await expect(showAll).toHaveJSProperty('tabIndex', 0)
  await expect(measures).toHaveText(compactMeasures)
  await print.click()
  await expect(body).toHaveAttribute('data-printed-measures', compactMeasures.join('|'))

  await showAll.focus()
  await page.keyboard.press('Space')
  await expect(showAll).toBeFocused()
  await expect(page.getByRole('checkbox', { name: 'Mostrar todas as linhas', checked: true })).toBeVisible()
  await expect(measures).toHaveText(expandedMeasures)
  expect(await measures.evaluateAll(items => items.map(item => item.getAttribute('aria-label'))))
    .toEqual(expandedMeasures.map((_, index) => `Compasso ${index + 1}`))
  await expect(marker).toHaveCount(0)
  await print.click()
  await expect(body).toHaveAttribute('data-printed-measures', expandedMeasures.join('|'))

  await page.emulateMedia({ media: 'print' })
  await expect(paper).toBeVisible()
  await expect(measures).toHaveText(expandedMeasures)
  await expect(page.getByText('Mostrar todas as linhas', { exact: true })).toBeHidden()
  await expect(page.getByText('Imprimir', { exact: true })).toBeHidden()

  await page.emulateMedia({ media: 'screen' })
  await page.getByRole('button', { name: 'Voltar ao editor' }).click()
  await expect(paper).toBeHidden()
  await page.emulateMedia({ media: 'print' })
  await expect(paper).toBeVisible()
  await expect(measures).toHaveText(expandedMeasures)
  await expect(marker).toHaveCount(0)
})

test('gera PDF compacto na prévia e expandido a partir do editor', async ({ page, browserName }, testInfo) => {
  test.skip(browserName !== 'chromium', 'A exportação PDF do Playwright é exclusiva do Chromium.')
  await openProject(page, repeatedLinesProject)
  await page.getByRole('button', { name: 'Prévia de impressão' }).click()

  async function expectPdf(mode: 'compacto' | 'expandido', chords: readonly string[], markers: readonly string[]) {
    const pdf = await page.pdf({
      path: testInfo.outputPath(`mapa-${mode}.pdf`), preferCSSPageSize: true, printBackground: true,
    })
    const textRuns = extractPdfTextRuns(pdf).flat().map(run => run.text)
    expect(textRuns.filter(text => /^(?:D|A\/E|G|%|Em)$/.test(text))).toEqual(chords)
    expect(textRuns.filter(text => /^×\d+$/.test(text))).toEqual(markers)
    expect(textRuns.join('')).not.toContain('Mostrar todas as linhas')
  }

  await expectPdf('compacto', [...repeatedLine, 'Em'], ['×4'])
  const showAll = page.getByRole('checkbox', { name: 'Mostrar todas as linhas', exact: true })
  await expect(showAll).toBeVisible()
  await showAll.check()
  await page.getByRole('button', { name: 'Voltar ao editor' }).click()
  await expectPdf('expandido', expandedMeasures, [])
})
