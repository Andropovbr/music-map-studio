import { expect, test } from '@playwright/test'

test('executa_o_zip_extraido_sem_rede_externa', async ({ page, context, baseURL, browserName }, testInfo) => {
  const packageURL = 'http://127.0.0.1:8765/'
  expect(baseURL).toBe(packageURL)
  const localOrigin = new URL(packageURL).origin
  const localWebSocketOrigin = localOrigin.replace(/^http/, 'ws')
  const externalRequests: string[] = []
  const failedLocalRequests: string[] = []

  await context.route('**/*', async route => {
    const url = route.request().url()
    if (new URL(url).origin === localOrigin) {
      await route.continue()
    } else {
      externalRequests.push(url)
      await route.abort('blockedbyclient')
    }
  })
  await context.routeWebSocket(url => url.origin !== localWebSocketOrigin, async socket => {
    externalRequests.push(socket.url())
    await socket.close()
  })
  context.on('requestfailed', request => {
    if (new URL(request.url()).origin === localOrigin) {
      failedLocalRequests.push(`${request.failure()?.errorText} ${request.url()}`)
    }
  })
  context.on('response', response => {
    if (new URL(response.url()).origin === localOrigin && response.status() >= 400) {
      failedLocalRequests.push(`${response.status()} ${response.url()}`)
    }
  })

  await page.goto('/')
  expect(externalRequests).toEqual([])
  expect(failedLocalRequests).toEqual([])

  const title = page.getByRole('textbox', { name: 'Título' })
  await expect(title).toBeEmpty()
  await title.fill('Always')
  await title.press('Enter')
  await page.getByRole('textbox', { name: 'Notação dos acordes' }).fill(
    '[Intro]\nA | D | F | % |\n[Verso]\nA@2 D@1/2 F |\n[Refrão]\nD/F# |',
  )
  await page.getByRole('button', { name: 'Adicionar ao mapa' }).click()

  const intro = page.getByRole('region', { name: 'Intro' })
  const verso = page.getByRole('region', { name: 'Verso' })
  const chord = intro.getByRole('button', { name: 'F', exact: true })
  await expect(intro.getByRole('listitem')).toHaveCount(4)
  await expect(intro.getByRole('img', { name: 'Repetição do compasso anterior' })).toBeVisible()
  await expect(verso.getByText('2 u', { exact: true })).toBeVisible()
  await expect(verso.getByText('1/2 u', { exact: true })).toBeVisible()
  await expect(verso.getByText('Duração indefinida', { exact: true })).toHaveCount(1)
  await expect(page.getByRole('region', { name: 'Refrão' })).toBeVisible()

  await chord.click()
  const inspector = page.getByRole('region', { name: 'Propriedades do acorde' })
  await inspector.getByRole('textbox', { name: 'Anotação do acorde' }).fill('Tocar tema do teclado')
  await inspector.getByRole('textbox', { name: 'Cor', exact: true }).fill('#ff0000')
  await inspector.getByRole('button', { name: 'Aplicar propriedades' }).click()

  const note = intro.getByText('Tocar tema do teclado')
  const undo = page.getByRole('button', { name: 'Desfazer', exact: true })
  const redo = page.getByRole('button', { name: 'Refazer', exact: true })
  const red = 'rgb(255, 0, 0)'
  await expect(chord).toHaveCSS('color', red)
  await expect(verso.getByRole('button', { name: 'F', exact: true })).not.toHaveCSS('color', red)
  await undo.click()
  await expect(note).toHaveCount(0)
  await expect(chord).not.toHaveCSS('color', red)
  await redo.click()
  await expect(note).toBeVisible()
  await expect(chord).toHaveCSS('color', red)

  await page.reload()
  await expect(page).toHaveURL(packageURL)
  await expect(title).toHaveValue('Always')
  await expect(note).toBeVisible()
  await expect(chord).toHaveCSS('color', red)

  const exportButton = page.getByRole('button', { name: 'Exportar JSON' })
  const [download] = await Promise.all([page.waitForEvent('download'), exportButton.click()])
  const exportedFile = testInfo.outputPath(download.suggestedFilename())
  expect(download.suggestedFilename()).toMatch(/\.json$/)
  await download.saveAs(exportedFile)

  await title.fill('Mapa temporário')
  await title.press('Enter')
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'Abrir JSON' }).click(),
  ])
  await chooser.setFiles(exportedFile)
  await page.getByRole('dialog', { name: 'Substituir o projeto?' })
    .getByRole('button', { name: 'Substituir projeto' }).click()
  await expect(title).toHaveValue('Always')
  await expect(note).toBeVisible()
  await expect(chord).toHaveCSS('color', red)
  await expect(undo).toBeDisabled()

  await page.getByRole('button', { name: 'Prévia de impressão' }).click()
  await page.getByLabel('Orientação').selectOption('landscape')
  await page.getByLabel('Margens').selectOption('narrow')
  await page.getByLabel('Mostrar durações').check()
  const paper = page.getByRole('article', { name: 'Mapa para impressão' })
  await expect(paper.getByRole('heading', { name: 'Always' })).toBeVisible()
  await expect(paper.getByText('1/2 u', { exact: true })).toBeVisible()
  await expect(paper.getByText('Tocar tema do teclado')).toBeVisible()

  await page.emulateMedia({ media: 'print' })
  await expect(exportButton).toBeHidden()
  await expect(paper).toBeVisible()
  await expect(paper.getByRole('region', { name: 'Intro' }).getByText('F', { exact: true })).toHaveCSS('color', red)
  if (browserName === 'chromium') {
    const pdf = await page.pdf({
      path: testInfo.outputPath('always-a4.pdf'), preferCSSPageSize: true, printBackground: true,
    })
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-')
  }

  await page.emulateMedia({ media: 'screen' })
  await page.getByRole('button', { name: 'Voltar ao editor' }).click()
  const newProject = page.getByRole('button', { name: 'Novo projeto', exact: true })
  const newProjectDialog = page.getByRole('dialog', { name: 'Criar novo projeto?' })
  await expect(newProject).toBeVisible()
  await newProject.click()
  await newProjectDialog.getByRole('button', { name: 'Cancelar' }).click()
  await expect(title).toHaveValue('Always')
  await expect(chord).toHaveCSS('color', red)

  await newProject.click()
  await newProjectDialog.getByRole('button', { name: 'Criar projeto' }).click()
  await expect(title).toBeEmpty()
  await expect(intro).toHaveCount(0)
  await expect(undo).toBeDisabled()
  await expect(redo).toBeDisabled()
  await page.reload()
  await expect(title).toBeEmpty()
  await expect(intro).toHaveCount(0)

  expect(externalRequests).toEqual([])
  expect(failedLocalRequests).toEqual([])
})
