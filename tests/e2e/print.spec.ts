import { inflateSync } from 'node:zlib'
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
    const pages = extractPdfPagesText(pdf)
    expect(pages.length).toBeGreaterThan(1)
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
})

function readPdfObjects(pdf: Buffer) {
  const raw = pdf.toString('latin1')
  const objects = new Map<string, string>()
  for (const match of raw.matchAll(/(\d+)\s+0\s+obj\b([\s\S]*?)endobj/g)) {
    objects.set(match[1]!, match[2]!)
  }
  return objects
}

function readStream(body: string): string {
  const match = body.match(/stream\r?\n([\s\S]*?)\r?\nendstream/)
  if (!match) return ''
  const bytes = Buffer.from(match[1]!, 'latin1')
  try {
    return inflateSync(bytes).toString('latin1')
  } catch {
    return match[1]!
  }
}

function parseToUnicodeMap(cmap: string): Map<number, string> {
  const map = new Map<number, string>()
  for (const block of cmap.matchAll(/beginbfchar\s*([\s\S]*?)\s*endbfchar/g)) {
    for (const entry of block[1]!.matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) {
      const code = Number.parseInt(entry[1]!, 16)
      const chars = entry[2]!.match(/.{4}/g)?.map(hex => String.fromCharCode(Number.parseInt(hex, 16))).join('') ?? ''
      map.set(code, chars)
    }
  }
  for (const block of cmap.matchAll(/beginbfrange\s*([\s\S]*?)\s*endbfrange/g)) {
    for (const entry of block[1]!.matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) {
      const start = Number.parseInt(entry[1]!, 16)
      const end = Number.parseInt(entry[2]!, 16)
      let target = Number.parseInt(entry[3]!, 16)
      for (let code = start; code <= end; code++, target++) {
        map.set(code, String.fromCharCode(target))
      }
    }
  }
  return map
}

function extractPdfPagesText(pdf: Buffer): string[] {
  const objects = readPdfObjects(pdf)
  const cmaps = new Map<string, Map<number, string>>()
  for (const [id, body] of objects) {
    const ref = body.match(/\/ToUnicode\s+(\d+)\s+0\s+R/)
    if (ref) cmaps.set(id, parseToUnicodeMap(readStream(objects.get(ref[1]!) ?? '')))
  }

  const pages: string[] = []
  for (const body of objects.values()) {
    if (!/\/Type\s*\/Page\b/.test(body)) continue
    const fontSection = body.match(/\/Font\s*<<([\s\S]*?)>>/)?.[1] ?? ''
    const pageFonts = new Map<string, Map<number, string>>()
    for (const fontRef of fontSection.matchAll(/\/(\S+)\s+(\d+)\s+0\s+R/g)) {
      const map = cmaps.get(fontRef[2]!)
      if (map) pageFonts.set(fontRef[1]!, map)
    }
    const contentRef = body.match(/\/Contents\s+(\d+)\s+0\s+R/)?.[1]
    const content = contentRef ? readStream(objects.get(contentRef) ?? '') : ''
    let activeMap = new Map<number, string>()
    let text = ''
    for (const token of content.matchAll(/\/(\S+)\s+[\d.]+\s+Tf|\[([\s\S]*?)\]\s*TJ|<([0-9A-Fa-f]+)>\s*Tj/g)) {
      if (token[1]) {
        activeMap = pageFonts.get(token[1]) ?? activeMap
      } else {
        const hexSource = token[2] ?? `<${token[3]}>`
        for (const hex of hexSource.matchAll(/<([0-9A-Fa-f]+)>/g)) {
          for (const glyph of hex[1]!.match(/.{4}/g) ?? []) {
            text += activeMap.get(Number.parseInt(glyph, 16)) ?? ''
          }
        }
      }
    }
    pages.push(text)
  }
  return pages
}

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
  }
})
