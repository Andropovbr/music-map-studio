import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import type { Project } from '../../src/application/document/project'

const importedProject: Project = {
  schemaVersion: 1,
  song: {
    id: 'song-imported', title: 'Projeto importado', timeSignature: { numerator: 6, denominator: 8 },
    sections: [{
      id: 'section-imported', name: 'Final', measures: [{
        id: 'measure-imported', events: [{ id: 'chord-imported', kind: 'chord', symbol: 'Dm' }],
      }],
    }],
  },
  presentation: { chords: {}, sections: {} },
  printSettings: {
    paper: 'A4', orientation: 'landscape', margins: 'narrow', chordFontPt: 18,
    sectionFontPt: 16, annotationFontPt: 10, showDurations: true, colorMode: 'monochrome',
  },
}

function historyButton(page: Page, name: 'Desfazer' | 'Refazer') {
  return page.getByRole('button', { name, exact: true })
}

async function exportProject(page: Page, saveAs?: string): Promise<Project> {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Exportar JSON' }).click({ timeout: 5_000 }),
  ])
  expect(download.suggestedFilename()).toMatch(/\.json$/)
  if (saveAs) await download.saveAs(saveAs)
  return JSON.parse(await readFile(await download.path(), 'utf8'))
}

async function openProject(page: Page, text: string) {
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'Abrir JSON' }).click({ timeout: 5_000 }),
  ])
  await chooser.setFiles({ name: 'projeto.json', mimeType: 'application/json', buffer: Buffer.from(text) })
}

async function addMap(page: Page, notation: string) {
  await page.getByRole('textbox', { name: 'Notação dos acordes' }).fill(notation)
  await page.getByRole('button', { name: 'Adicionar ao mapa' }).click()
}

test('exporta_recarrega_e_reabre_projeto_personalizado', async ({ page }, testInfo) => {
  await page.goto('/')
  const title = page.getByRole('textbox', { name: 'Título' })
  await title.fill('Meu mapa')
  await title.press('Enter')
  await addMap(page, '[Intro]\nF F@1/3 |\n[Verso]\nD |')
  const intro = page.getByRole('region', { name: 'Intro' })
  await intro.getByRole('button', { name: 'F', exact: true }).last().click()
  const inspector = page.getByRole('region', { name: 'Propriedades do acorde' })
  await inspector.getByRole('textbox', { name: 'Anotação do acorde' }).fill('Tocar tema do teclado')
  await inspector.getByRole('textbox', { name: 'Cor', exact: true }).fill('#ff0000')
  await inspector.getByRole('checkbox', { name: 'Negrito' }).check()
  await inspector.getByRole('checkbox', { name: 'Sublinhado' }).check()
  await inspector.getByRole('button', { name: 'Aplicar propriedades' }).click()

  const exportedFile = testInfo.outputPath('projeto-personalizado.json')
  const original = await exportProject(page, exportedFile)
  const originalSection = original.song.sections[0]!
  const styledChord = originalSection.measures[0]!.events[1]!
  expect(styledChord).toMatchObject({ symbol: 'F', duration: { numerator: 1, denominator: 3 }, annotation: 'Tocar tema do teclado' })
  expect(original.presentation.chords[styledChord.id]).toEqual({ color: '#ff0000', bold: true, underline: true })

  await intro.getByText('Mais opções').click()
  await intro.getByRole('button', { name: 'Adiar seção' }).click()
  const moved = await exportProject(page)
  expect(moved.song.sections).toEqual([...original.song.sections].reverse())
  expect(moved.presentation).toEqual(original.presentation)
  await historyButton(page, 'Desfazer').click()
  expect(await exportProject(page)).toEqual(original)
  await page.reload()
  await expect(title).toHaveValue('Meu mapa')
  await expect(intro.getByText('1/3 u')).toBeVisible()
  await expect(intro.getByText('Tocar tema do teclado')).toBeVisible()
  expect(await exportProject(page)).toEqual(original)

  await title.fill('Primeira alteração')
  await title.press('Enter')
  await title.fill('Segunda alteração')
  await title.press('Enter')
  await historyButton(page, 'Desfazer').click()
  await expect(historyButton(page, 'Desfazer')).toBeEnabled()
  await expect(historyButton(page, 'Refazer')).toBeEnabled()
  await openProject(page, await readFile(exportedFile, 'utf8'))
  const dialog = page.getByRole('dialog', { name: 'Substituir o projeto?' })
  await expect(dialog).toContainText('alterações que ainda não foram exportadas')
  await dialog.getByRole('button', { name: 'Substituir projeto' }).click()
  await expect(historyButton(page, 'Desfazer')).toBeDisabled()
  await expect(historyButton(page, 'Refazer')).toBeDisabled()
  expect(await exportProject(page)).toEqual(original)
  await page.reload()
  expect(await exportProject(page)).toEqual(original)
})

test('preto_explicito_persiste_no_json_e_respeita_desfazer_e_refazer', async ({ page }) => {
  await page.goto('/')
  await addMap(page, '[Intro]\nC | G |')
  const map = page.getByRole('region', { name: 'Mapa de acordes' })
  const chord = map.getByRole('button', { name: 'C', exact: true })
  await chord.click()
  const inspector = page.getByRole('region', { name: 'Propriedades do acorde' })
  const hex = inspector.getByRole('textbox', { name: 'Cor', exact: true })
  const apply = inspector.getByRole('button', { name: 'Aplicar propriedades' })

  const before = await exportProject(page)
  const chordId = before.song.sections[0].measures[0].events[0].id
  expect(before.presentation.chords[chordId]).toBeUndefined()
  const useBlack = inspector.getByRole('button', { name: 'Usar o preto exibido' })
  await expect(useBlack).toBeVisible()
  await useBlack.click()
  await expect(hex).toHaveValue('#000000')
  expect(await exportProject(page)).toEqual(before)
  await apply.click()
  await expect(chord).toHaveCSS('color', 'rgb(0, 0, 0)')
  const after = await exportProject(page)
  expect(after.presentation.chords[chordId]).toEqual({ color: '#000000' })

  await historyButton(page, 'Desfazer').click()
  await expect(hex).toHaveValue('')
  expect(await exportProject(page)).toEqual(before)
  await historyButton(page, 'Refazer').click()
  await expect(hex).toHaveValue('#000000')
  expect(await exportProject(page)).toEqual(after)
  await page.reload()
  await expect(chord).toHaveCSS('color', 'rgb(0, 0, 0)')
  await chord.click()
  await expect(hex).toHaveValue('#000000')
  await hex.fill('#2266cc')
  await apply.click()
  await expect(chord).toHaveCSS('color', 'rgb(34, 102, 204)')

  await openProject(page, JSON.stringify(after))
  await page.getByRole('dialog', { name: 'Substituir o projeto?' }).getByRole('button', { name: 'Substituir projeto' }).click()
  await expect(chord).toHaveCSS('color', 'rgb(0, 0, 0)')
  await chord.click()
  await expect(hex).toHaveValue('#000000')
  expect(await exportProject(page)).toEqual(after)
})

test('importacao_invalida_ou_cancelada_preserva_versao', async ({ page, context }) => {
  await page.goto('/')
  await addMap(page, '[Intro]\nA |')
  await addMap(page, '[Verso]\nD |')
  await historyButton(page, 'Desfazer').click()
  const before = await exportProject(page)
  const { origins } = await context.storageState()
  const draft = page.getByRole('textbox', { name: 'Notação dos acordes' })
  await draft.fill('[Rascunho]\nF')

  await openProject(page, JSON.stringify({ ...importedProject, schemaVersion: 2 }))
  await expect(page.getByRole('alert')).toContainText('versão 2 do projeto não é compatível')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(draft).toHaveValue('[Rascunho]\nF')
  expect(await exportProject(page)).toEqual(before)
  await expect(historyButton(page, 'Desfazer')).toBeEnabled()
  await expect(historyButton(page, 'Refazer')).toBeEnabled()
  expect((await context.storageState()).origins).toEqual(origins)

  await openProject(page, JSON.stringify(importedProject))
  const dialog = page.getByRole('dialog', { name: 'Substituir o projeto?' })
  await dialog.getByRole('button', { name: 'Cancelar' }).click()
  await expect(page.getByRole('button', { name: 'Abrir JSON' })).toBeFocused()
  await expect(draft).toHaveValue('[Rascunho]\nF')
  expect(await exportProject(page)).toEqual(before)
  await expect(historyButton(page, 'Desfazer')).toBeEnabled()
  await expect(historyButton(page, 'Refazer')).toBeEnabled()
  expect((await context.storageState()).origins).toEqual(origins)

  await historyButton(page, 'Refazer').click()
  await page.reload()
  await expect(page.getByRole('region', { name: 'Verso' })).toBeVisible()
})

for (const mode of ['access', 'read', 'write'] as const) {
  test(`edita_e_exporta_com_storage_indisponivel_${mode}`, async ({ page }) => {
    await page.addInitScript(failure => {
      const unavailable = () => { throw new DOMException('Storage indisponível', 'SecurityError') }
      if (failure === 'access') Object.defineProperty(window, 'localStorage', { get: unavailable })
      if (failure === 'read') Object.defineProperty(Storage.prototype, 'getItem', { value: unavailable })
      if (failure !== 'read') Object.defineProperty(Storage.prototype, 'setItem', { value: unavailable })
    }, mode)
    await page.goto('/')
    const warning = page.getByRole('status').filter({ hasText: 'Salvamento automático' })
    if (mode !== 'write') await expect(warning).toBeVisible()
    await addMap(page, '[Intro]\nF@1/3 |')
    const intro = page.getByRole('region', { name: 'Intro' })
    await expect(intro).toBeVisible()
    if (mode !== 'read') await expect(warning).toBeVisible()
    await historyButton(page, 'Desfazer').click()
    await expect(intro).toHaveCount(0)
    await historyButton(page, 'Refazer').click()
    await expect(intro.getByText('1/3 u')).toBeVisible()
    expect((await exportProject(page)).song.sections[0]?.name).toBe('Intro')

    await openProject(page, JSON.stringify(importedProject))
    await page.getByRole('dialog').getByRole('button', { name: 'Substituir projeto' }).click()
    await expect(page.getByRole('textbox', { name: 'Título' })).toHaveValue('Projeto importado')
    await expect(historyButton(page, 'Desfazer')).toBeDisabled()
    await expect(historyButton(page, 'Refazer')).toBeDisabled()
    expect(await exportProject(page)).toEqual(importedProject)
    if (mode !== 'read') await expect(warning).toBeVisible()
  })
}

test('importa_sem_confirmacao_quando_o_projeto_atual_esta_vazio', async ({ page }) => {
  await page.goto('/')
  await openProject(page, JSON.stringify(importedProject))
  await expect(page.getByRole('textbox', { name: 'Título' })).toHaveValue('Projeto importado')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('spinbutton', { name: 'Numerador' })).toHaveValue('6')
  await expect(page.getByRole('combobox', { name: 'Denominador' })).toHaveValue('8')
  await expect(historyButton(page, 'Desfazer')).toBeDisabled()
  expect(await exportProject(page)).toEqual(importedProject)
  await page.reload()
  await expect(page.getByRole('textbox', { name: 'Título' })).toHaveValue('Projeto importado')
})

test('preserva_campos_opcionais_ao_editar_o_titulo_importado', async ({ page }) => {
  const song = { ...importedProject.song, artist: '', key: ' ' }
  await page.goto('/')
  await openProject(page, JSON.stringify({ ...importedProject, song }))
  const title = page.getByRole('textbox', { name: 'Título' })
  await expect(title).toHaveValue('Projeto importado')
  await title.fill('Título revisado')
  await title.press('Enter')
  expect((await exportProject(page)).song).toEqual({ ...song, title: 'Título revisado' })
})

test('confirma_importacao_antes_de_descartar_entrada_rapida_pendente', async ({ page }) => {
  await page.goto('/')
  const draft = page.getByRole('textbox', { name: 'Notação dos acordes' })
  await draft.fill('[Rascunho]\nF@1/3')
  const dialog = page.getByRole('dialog', { name: 'Substituir o projeto?' })

  await openProject(page, JSON.stringify(importedProject))
  await dialog.getByRole('button', { name: 'Cancelar' }).click({ timeout: 5_000 })
  await expect(draft).toHaveValue('[Rascunho]\nF@1/3')
  await expect(page.getByRole('region', { name: 'Final' })).toHaveCount(0)

  await openProject(page, JSON.stringify(importedProject))
  await dialog.getByRole('button', { name: 'Substituir projeto' }).click()
  await expect(draft).toBeEmpty()
  await expect(page.getByRole('region', { name: 'Final' })).toBeVisible()
})

test('preserva_formula_pendente_ao_cancelar_importacao', async ({ page }) => {
  await page.goto('/')
  const numerator = page.getByRole('spinbutton', { name: 'Numerador' })
  await numerator.fill('7')

  await openProject(page, JSON.stringify(importedProject))
  const dialog = page.getByRole('dialog', { name: 'Substituir o projeto?' })
  await dialog.getByRole('button', { name: 'Cancelar' }).click({ timeout: 5_000 })
  await expect(numerator).toHaveValue('7')
})

test('localiza_campos_e_compassos_invalidos_no_arquivo_importado', async ({ page }) => {
  await page.goto('/')
  const alert = page.getByRole('alert')
  const song = importedProject.song
  await openProject(page, JSON.stringify({
    ...importedProject, song: { ...song, timeSignature: { ...song.timeSignature, numerator: 6.5 } },
  }))
  await expect.soft(alert).toContainText('song.timeSignature.numerator')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  const section = song.sections[0]!
  const measure = section.measures[0]!
  await openProject(page, JSON.stringify({
    ...importedProject, song: { ...song, sections: [{ ...section, measures: [{
      ...measure, events: [{ ...measure.events[0], duration: { numerator: 7, denominator: 1 } }],
    }] }] },
  }))
  await expect(alert).toContainText(/Seção 1 \(Final\), compasso 1.*excede a capacidade/)
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

async function delayProjectRead(page: Page) {
  await page.addInitScript(() => {
    const readText = File.prototype.text
    File.prototype.text = async function () {
      await new Promise<void>(resolve => window.addEventListener('finish-project-read', () => resolve(), { once: true }))
      try {
        return await readText.call(this)
      } finally {
        window.dispatchEvent(new Event('project-read-finished'))
      }
    }
  })
  return () => page.evaluate(() => new Promise<void>(resolve => {
    window.addEventListener('project-read-finished', () => resolve(), { once: true })
    window.dispatchEvent(new Event('finish-project-read'))
  }))
}

test('cancela novo projeto sem perder a sessão recuperada e cria nova música ao confirmar', async ({ page, context }) => {
  await page.goto('/')
  await openProject(page, JSON.stringify(importedProject))
  const title = page.getByRole('textbox', { name: 'Título' })
  await expect(title).toHaveValue(importedProject.song.title)
  await page.reload()
  await expect(title).toHaveValue(importedProject.song.title)
  await addMap(page, '[Intro]\nA |')
  await addMap(page, '[Verso]\nD |')
  await historyButton(page, 'Desfazer').click()
  const before = await exportProject(page)
  const { origins } = await context.storageState()
  const draft = page.getByRole('textbox', { name: 'Notação dos acordes' })
  await draft.fill('[Rascunho]\nF@1/3')
  await page.getByRole('button', { name: 'Dm', exact: true }).click()
  const annotation = page.getByRole('textbox', { name: 'Anotação do acorde' })
  await annotation.fill('Entrada do teclado')
  const newProject = page.getByRole('button', { name: 'Novo projeto', exact: true })
  const dialog = page.getByRole('dialog', { name: 'Criar novo projeto?' })

  await newProject.click({ timeout: 5_000 })
  await expect(dialog).toContainText('alterações que ainda não foram exportadas')
  await dialog.getByRole('button', { name: 'Cancelar' }).click()
  await expect(newProject).toBeFocused()
  await expect(draft).toHaveValue('[Rascunho]\nF@1/3')
  await expect(annotation).toHaveValue('Entrada do teclado')
  await expect(historyButton(page, 'Desfazer')).toBeEnabled()
  await expect(historyButton(page, 'Refazer')).toBeEnabled()
  expect(await exportProject(page)).toEqual(before)
  expect((await context.storageState()).origins).toEqual(origins)

  await newProject.click()
  await dialog.getByRole('button', { name: 'Criar projeto' }).click()
  await expect(draft).toBeEmpty()
  await expect(annotation).toHaveCount(0)
  await expect(historyButton(page, 'Desfazer')).toBeDisabled()
  await expect(historyButton(page, 'Refazer')).toBeDisabled()
  const created = await exportProject(page)
  expect(created.song.id).not.toBe(before.song.id)
  expect(created.song).toMatchObject({ title: '', sections: [], timeSignature: { numerator: 4, denominator: 4 } })
  expect(created.printSettings.orientation).toBe('portrait')
  await page.reload()
  expect(await exportProject(page)).toEqual(created)
})

test('preserva dados da música e fórmula ainda não aplicados ao cancelar novo projeto', async ({ page, context }) => {
  await page.goto('/')
  const { origins } = await context.storageState()
  const title = page.getByRole('textbox', { name: 'Título' })
  const numerator = page.getByRole('spinbutton', { name: 'Numerador' })
  await numerator.fill('7')
  await title.fill('Título pendente')
  await page.getByRole('button', { name: 'Novo projeto', exact: true }).click({ timeout: 5_000 })
  const dialog = page.getByRole('dialog', { name: 'Criar novo projeto?' })
  await dialog.getByRole('button', { name: 'Cancelar' }).click()

  await expect(title).toHaveValue('Título pendente')
  await expect(numerator).toHaveValue('7')
  await expect(historyButton(page, 'Desfazer')).toBeDisabled()
  expect((await exportProject(page)).song.title).toBe('')
  expect((await context.storageState()).origins).toEqual(origins)
})

test('descarta uma leitura de importação pendente ao confirmar novo projeto', async ({ page }) => {
  const finishRead = await delayProjectRead(page)
  await page.goto('/')
  await addMap(page, '[Intro]\nA |')
  await openProject(page, JSON.stringify(importedProject))
  await page.getByRole('button', { name: 'Novo projeto', exact: true }).click({ timeout: 5_000 })
  const dialog = page.getByRole('dialog', { name: 'Criar novo projeto?' })
  await dialog.getByRole('button', { name: 'Criar projeto' }).click()
  await expect(page.getByRole('button', { name: 'Abrir JSON' })).toBeEnabled()
  await finishRead()

  expect((await exportProject(page)).song).toMatchObject({ title: '', sections: [] })
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('pede confirmação da importação pendente se só há histórico de Refazer', async ({ page, context }) => {
  const finishRead = await delayProjectRead(page)
  await page.goto('/')
  await addMap(page, '[Intro]\nA |')
  await historyButton(page, 'Desfazer').click()
  await expect(historyButton(page, 'Desfazer')).toBeDisabled()
  await expect(historyButton(page, 'Refazer')).toBeEnabled()
  const { origins } = await context.storageState()

  await openProject(page, JSON.stringify(importedProject))
  await page.getByRole('button', { name: 'Novo projeto', exact: true }).click()
  const newProjectDialog = page.getByRole('dialog', { name: 'Criar novo projeto?' })
  await expect(newProjectDialog).toBeVisible()
  await finishRead()
  await newProjectDialog.getByRole('button', { name: 'Cancelar' }).click()

  const importDialog = page.getByRole('dialog', { name: 'Substituir o projeto?' })
  await importDialog.getByRole('button', { name: 'Cancelar' }).click({ timeout: 5_000 })
  expect((await context.storageState()).origins).toEqual(origins)
  await historyButton(page, 'Refazer').click()
  await expect(page.getByRole('region', { name: 'Intro' })).toBeVisible()
})

test('pede confirmação antes de substituir a cópia local que falhou ao recuperar', async ({ page, context }) => {
  await page.goto('/')
  await openProject(page, JSON.stringify(importedProject))
  await expect(page.getByRole('textbox', { name: 'Título' })).toHaveValue(importedProject.song.title)
  const { origins } = await context.storageState()
  await page.addInitScript(() => {
    Object.defineProperty(Storage.prototype, 'getItem', {
      value: () => { throw new DOMException('Cópia local indisponível para leitura', 'SecurityError') },
    })
  })
  await page.reload()
  await expect(page.getByRole('status').filter({ hasText: 'Salvamento automático' })).toBeVisible()
  const newProject = page.getByRole('button', { name: 'Novo projeto', exact: true })
  const dialog = page.getByRole('dialog', { name: 'Criar novo projeto?' })

  await newProject.click()
  await expect(dialog).toContainText('cópia local', { timeout: 5_000 })
  await dialog.getByRole('button', { name: 'Cancelar' }).click()
  expect((await context.storageState()).origins).toEqual(origins)

  await newProject.click()
  await dialog.getByRole('button', { name: 'Criar projeto' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Salvamento automático' })).toHaveCount(0)
  expect((await context.storageState()).origins).not.toEqual(origins)
})

test('avisa sobre a cópia local incompatível ao cancelar Novo projeto durante uma importação', async ({ page, context }) => {
  const finishRead = await delayProjectRead(page)
  await page.addInitScript(text => window.localStorage.setItem('music-map-studio.project.v1', text),
    JSON.stringify({ ...importedProject, schemaVersion: 2 }))
  await page.goto('/')
  const warning = page.getByRole('status').filter({ hasText: 'Salvamento automático' })
  await expect(warning).toContainText('versão 2 do projeto não é compatível')
  const { origins } = await context.storageState()

  await openProject(page, JSON.stringify(importedProject))
  await page.getByRole('button', { name: 'Novo projeto', exact: true }).click()
  const newProjectDialog = page.getByRole('dialog', { name: 'Criar novo projeto?' })
  await expect(newProjectDialog).toBeVisible()
  await finishRead()
  await newProjectDialog.getByRole('button', { name: 'Cancelar' }).click()

  const importDialog = page.getByRole('dialog', { name: 'Substituir o projeto?' })
  await expect(importDialog).toContainText('cópia local', { timeout: 5_000 })
  await importDialog.getByRole('button', { name: 'Cancelar' }).click()
  expect((await context.storageState()).origins).toEqual(origins)
  await expect(warning).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Título' })).toBeEmpty()
})

test('cria projeto vazio e exportável se o salvamento automático falhar', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(Storage.prototype, 'setItem', {
      value: () => { throw new DOMException('Storage indisponível', 'SecurityError') },
    })
  })
  await page.goto('/')
  const before = await exportProject(page)
  await page.getByRole('button', { name: 'Novo projeto', exact: true }).click({ timeout: 5_000 })

  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('status').filter({ hasText: 'Salvamento automático' })).toBeVisible()
  const created = await exportProject(page)
  expect(created.song.id).not.toBe(before.song.id)
  expect(created.song).toMatchObject({ title: '', sections: [], timeSignature: { numerator: 4, denominator: 4 } })
})

test('preserva_titulo_pendente_e_aceita_importacao_apos_leitura_atrasada', async ({ page }) => {
  const finishRead = await delayProjectRead(page)
  await page.goto('/')
  await addMap(page, '[Intro]\nA |')
  const title = page.getByRole('textbox', { name: 'Título' })
  const dialog = page.getByRole('dialog', { name: 'Substituir o projeto?' })

  await openProject(page, JSON.stringify(importedProject))
  await title.fill('Título pendente durante a leitura')
  await finishRead()
  await dialog.getByRole('button', { name: 'Cancelar' }).click()
  await expect(title).toHaveValue('Título pendente durante a leitura')
  expect.soft((await exportProject(page)).song.title).toBe('')

  await openProject(page, JSON.stringify(importedProject))
  await title.fill('Outra edição durante a leitura')
  await finishRead()
  await dialog.getByRole('button', { name: 'Substituir projeto' }).click()
  await expect(title).toHaveValue('Projeto importado')
  await expect(historyButton(page, 'Desfazer')).toBeDisabled()
})

test('arquivo_invalido_nao_interrompe_edicao_durante_leitura_atrasada', async ({ page }) => {
  const finishRead = await delayProjectRead(page)
  await page.goto('/')
  await openProject(page, '{')
  const title = page.getByRole('textbox', { name: 'Título' })
  await title.fill('Título pendente durante a leitura')
  await finishRead()

  await expect(page.getByRole('alert')).toContainText('Não foi possível ler o JSON')
  await expect.soft(historyButton(page, 'Desfazer')).toBeDisabled()
  await expect(title).toBeFocused()
  await expect(title).toHaveValue('Título pendente durante a leitura')
})

test('exporta_reimporta_e_preserva_quebras_explicitas_e_compatibilidade_v1', async ({ page }, testInfo) => {
  await page.goto('/')
  await addMap(page, '[Intro]\nC |\n% | G |')
  const exportedFile = testInfo.outputPath('mapa-com-quebra.json')
  const exported = await exportProject(page, exportedFile)

  expect(exported.schemaVersion).toBe(1)
  expect(exported.song.sections[0]?.measures[0]).not.toHaveProperty('lineBreakBefore')
  expect(exported.song.sections[0]?.measures[1]?.lineBreakBefore).toBe(true)
  expect(exported.song.sections[0]?.measures[2]).not.toHaveProperty('lineBreakBefore')

  await openProject(page, JSON.stringify(importedProject))
  await page.getByRole('dialog', { name: 'Substituir o projeto?' }).getByRole('button', { name: 'Substituir projeto' }).click()
  await expect(page.getByRole('textbox', { name: 'Título' })).toHaveValue('Projeto importado')

  await openProject(page, await readFile(exportedFile, 'utf8'))
  await page.getByRole('dialog', { name: 'Substituir o projeto?' }).getByRole('button', { name: 'Substituir projeto' }).click()
  const intro = page.getByRole('region', { name: 'Intro' })
  const [b1, b2, b3] = await Promise.all([
    intro.getByRole('listitem', { name: 'Compasso 1' }).boundingBox(),
    intro.getByRole('listitem', { name: 'Compasso 2' }).boundingBox(),
    intro.getByRole('listitem', { name: 'Compasso 3' }).boundingBox(),
  ])
  expect(b2!.y).toBeGreaterThan(b1!.y)
  expect(Math.abs(b3!.y - b2!.y)).toBeLessThanOrEqual(1)

  const invalidText = (await readFile(exportedFile, 'utf8')).replace('"lineBreakBefore": true', '"lineBreakBefore": false')
  await openProject(page, invalidText)
  await expect(page.getByRole('alert')).toContainText('song.sections[0].measures[1].lineBreakBefore')
})

test('mantém a escolha ao voltar ao editor e compacta de novo ao recarregar', async ({ page }) => {
  await page.goto('/')
  await addMap(page, '[Intro]\nD |\nD |')
  const preview = page.getByRole('button', { name: 'Prévia de impressão' })
  const back = page.getByRole('button', { name: 'Voltar ao editor' })
  const showAll = page.getByRole('checkbox', { name: 'Mostrar todas as linhas', exact: true })
  const paper = page.getByRole('article', { name: 'Mapa para impressão' })
  const marker = paper.getByText('×2', { exact: true })

  await preview.click()
  await expect(showAll).toBeVisible()
  await showAll.check()
  await back.click()
  await expect(preview).toBeFocused()
  await preview.click()
  await expect(showAll).toBeChecked()
  await expect(paper.getByRole('group', { name: 'Compasso 2', exact: true })).toHaveText('D')
  await expect(marker).toHaveCount(0)

  await page.reload()
  await preview.click()
  await expect(showAll).toBeChecked({ checked: false })
  await expect(marker).toBeVisible()
})

async function setProjectFile(page: Page, text: string) {
  await page.locator('input[type=file]').setInputFiles({
    name: 'projeto.json', mimeType: 'application/json', buffer: Buffer.from(text),
  })
}

test('preserva a escolha em importações canceladas ou inválidas e reinicia ao instalar projetos', async ({ page }) => {
  await page.goto('/')
  await addMap(page, '[Intro]\nD |\nD |')
  const original = await exportProject(page)
  const file = JSON.stringify(original)
  const preview = page.getByRole('button', { name: 'Prévia de impressão' })
  const back = page.getByRole('button', { name: 'Voltar ao editor' })
  const showAll = page.getByRole('checkbox', { name: 'Mostrar todas as linhas', exact: true })
  const importDialog = page.getByRole('dialog', { name: 'Substituir o projeto?' })

  await preview.click()
  await expect(showAll).toBeVisible()
  await showAll.check()
  await back.click()

  await setProjectFile(page, file)
  await importDialog.getByRole('button', { name: 'Cancelar' }).click()
  await preview.click()
  await expect(showAll).toBeChecked()
  await back.click()

  await setProjectFile(page, '{')
  await expect(page.getByRole('alert')).toContainText('Não foi possível ler o JSON')
  await expect(importDialog).toHaveCount(0)
  await preview.click()
  await expect(showAll).toBeChecked()
  await back.click()

  await expect(historyButton(page, 'Desfazer')).toBeEnabled()
  await setProjectFile(page, file)
  await importDialog.getByRole('button', { name: 'Substituir projeto' }).click()
  await expect(historyButton(page, 'Desfazer')).toBeDisabled()
  expect(await exportProject(page)).toEqual(original)
  await preview.click()
  await expect(showAll).toBeChecked({ checked: false })
  await expect(page.getByRole('article', { name: 'Mapa para impressão' }).getByText('×2', { exact: true })).toBeVisible()

  await showAll.check()
  await back.click()
  await page.getByRole('button', { name: 'Novo projeto', exact: true }).click()
  const newProjectDialog = page.getByRole('dialog', { name: 'Criar novo projeto?' })
  await newProjectDialog.getByRole('button', { name: 'Criar projeto' }).click()
  const created = await exportProject(page)
  expect(created.song.id).not.toBe(original.song.id)
  expect(created.song.sections).toEqual([])
  await preview.click()
  await expect(showAll).toBeChecked({ checked: false })
})

test('edita só a segunda de quatro linhas e mantém JSON, autosave e histórico ao alternar', async ({ page }) => {
  await page.goto('/')
  const line = 'D | A/E | G | % |'
  const notation = ['[Intro]', line, line, line, line].join('\n')
  await addMap(page, notation)
  const original = await exportProject(page)
  const readAutosave = () => page.evaluate(() => localStorage.getItem('music-map-studio.project.v1'))
  const saved = await readAutosave()
  expect(JSON.parse(saved!)).toEqual(original)

  const map = page.getByRole('region', { name: 'Mapa de acordes' }).getByRole('region', { name: 'Intro' })
  const preview = page.getByRole('button', { name: 'Prévia de impressão' })
  const back = page.getByRole('button', { name: 'Voltar ao editor' })
  const showAll = page.getByRole('checkbox', { name: 'Mostrar todas as linhas', exact: true })
  const paper = page.getByRole('article', { name: 'Mapa para impressão' })
  const printMeasures = paper.getByRole('group', { name: /^Compasso \d+$/ })
  const markers = paper.getByText(/^×\d+$/)
  const undo = historyButton(page, 'Desfazer')
  const redo = historyButton(page, 'Refazer')

  await map.getByRole('button', { name: /Editar visualmente.*Intro/ }).click()
  const visual = page.getByRole('region', { name: 'Editar visualmente' })
  await visual.getByRole('group', { name: 'Compasso 5', exact: true })
    .getByRole('textbox', { name: 'Cifra do acorde 1' }).fill('F#m')
  await preview.click()
  await expect(markers).toHaveText(['×4'])
  await expect(showAll).toBeVisible()
  await showAll.check()
  await back.click()
  expect(await exportProject(page)).toEqual(original)
  expect(await readAutosave()).toBe(saved)
  await expect(undo).toBeEnabled()
  await expect(redo).toBeDisabled()

  await visual.getByRole('button', { name: 'Aplicar seção' }).click()
  await expect(map.getByRole('listitem', { name: /^Compasso \d+$/ })).toHaveCount(16)
  await expect(map.getByRole('button', { name: 'D', exact: true })).toHaveCount(3)
  await expect(map.getByRole('listitem', { name: 'Compasso 5', exact: true })
    .getByRole('button', { name: 'F#m', exact: true })).toBeVisible()
  await map.getByRole('button', { name: /Editar texto.*Intro/ }).click()
  const textEditor = page.getByRole('region', { name: 'Editar texto' })
  await expect(textEditor.getByRole('textbox', { name: 'Notação do trecho' }))
    .toHaveValue(['[Intro]', line, 'F#m | A/E | G | % |', line, line].join('\n'))
  await textEditor.getByRole('button', { name: 'Cancelar edição' }).click()

  const edited = await exportProject(page)
  const originalMeasures = original.song.sections[0].measures
  expect(edited.song.sections[0].measures).toEqual(originalMeasures.map((measure, index) => index === 4
    ? { ...measure, events: [{ ...measure.events[0], symbol: 'F#m' }] }
    : measure))
  const editedSave = await readAutosave()
  expect(JSON.parse(editedSave!)).toEqual(edited)

  async function expectSplit() {
    await expect(printMeasures).toHaveCount(12)
    await expect(markers).toHaveText(['×2'])
    await expect(paper.getByRole('group', { name: 'Compasso 5', exact: true })).toHaveText('F#m')
    await expect(paper.getByRole('group', { name: 'Compasso 9', exact: true }))
      .toHaveAccessibleDescription('2 execuções no total, compassos 9 a 16')
  }

  await preview.click()
  await expect(showAll).toBeChecked()
  await expect(printMeasures).toHaveCount(16)
  await showAll.uncheck()
  await expectSplit()
  await back.click()
  expect(await exportProject(page)).toEqual(edited)
  expect(await readAutosave()).toBe(editedSave)

  await undo.click()
  await preview.click()
  await expect(markers).toHaveText(['×4'])
  await expect(printMeasures).toHaveCount(4)
  await showAll.check()
  await showAll.uncheck()
  await back.click()
  expect(await exportProject(page)).toEqual(original)
  expect(await readAutosave()).toBe(saved)
  await expect(undo).toBeEnabled()
  await expect(redo).toBeEnabled()

  await redo.click()
  expect(await exportProject(page)).toEqual(edited)
  expect(await readAutosave()).toBe(editedSave)
  await expect(redo).toBeDisabled()
  await preview.click()
  await expectSplit()
})
