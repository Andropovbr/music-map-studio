import { expect, test } from '@playwright/test'

test('cria_Always_com_entrada_rapida', async ({ page }) => {
  await page.goto('/')
  const title = page.getByRole('textbox', { name: 'Título' })
  const draft = page.getByRole('textbox', { name: 'Notação dos acordes' })
  const apply = page.getByRole('button', { name: 'Adicionar ao mapa' })
  await title.fill('Always')
  await draft.fill('[Intro]\nA | D | F | % |\n[Verso]\nA@2 D@1/2 F |\n[Refrão]\nD/F# |')
  await apply.click()

  const intro = page.getByRole('region', { name: 'Intro' })
  const verso = page.getByRole('region', { name: 'Verso' })
  await expect(title).toHaveValue('Always')
  await expect(page.getByRole('heading', { name: 'Always' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Verso' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Refrão' })).toBeVisible()
  await expect(intro.getByRole('listitem')).toHaveCount(4)
  await expect(intro.getByText('%', { exact: true })).toHaveCount(1)
  await expect(intro.getByRole('img', { name: 'Repetição do compasso anterior' })).toBeVisible()
  await expect(verso.getByText('2 u', { exact: true })).toBeVisible()
  await expect(verso.getByText('1/2 u', { exact: true })).toBeVisible()
  await expect(verso.getByText('F', { exact: true })).toBeVisible()
  await expect(verso.getByText('Duração indefinida', { exact: true })).toHaveCount(1)
  await expect(draft).toBeEmpty()

  await draft.fill('A || D |')
  await apply.click()
  const diagnostic = page.getByRole('alert')
  await expect(diagnostic).toContainText('Abra uma seção com [Nome] antes dos compassos.')
  await expect(diagnostic).toContainText('Linha 1, coluna 1')
  await expect(diagnostic).toBeFocused()
  await expect(draft).toHaveValue('A || D |')

  await draft.fill('[Ponte]\nA || D |')
  await apply.click()
  await expect(diagnostic).toContainText('Adicione um acorde ou uma repetição ao compasso.')
  await expect(diagnostic).toContainText('Linha 2, coluna 4')
  await expect(page.getByRole('heading', { name: 'Ponte' })).toHaveCount(0)
  await expect(intro.getByRole('listitem')).toHaveCount(4)
  await expect(verso.getByText('1/2 u', { exact: true })).toBeVisible()
  await expect(draft).toHaveValue('[Ponte]\nA || D |')

  await page.getByRole('button', { name: 'Cancelar' }).click()
  await expect(draft).toBeEmpty()
  await expect(diagnostic).toHaveCount(0)

  await page.setViewportSize({ width: 360, height: 800 })
  await expect(intro).toBeVisible()
  const measures = await intro.getByRole('listitem').all()
  const boxes = await Promise.all(measures.map(measure => measure.boundingBox()))
  expect(boxes.every(box => box !== null && box.x >= 0 && box.x + box.width <= 360)).toBe(true)
  expect(boxes[3]?.y).toBeGreaterThan(boxes[0]?.y ?? 0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
})

test('identifica_os_compassos_acima_da_capacidade_no_rascunho', async ({ page }) => {
  await page.goto('/')
  const draft = page.getByRole('textbox', { name: 'Notação dos acordes' })
  const apply = page.getByRole('button', { name: 'Adicionar ao mapa' })
  await draft.fill('[Intro]\nA |')
  await apply.click()

  const invalidText = '[Verso]\nA | D@5 | F@6 |'
  await draft.fill(invalidText)
  await apply.click()

  const diagnostic = page.getByRole('alert')
  const capacityErrors = diagnostic.getByRole('listitem').filter({ hasText: 'excede a capacidade do compasso' })
  await expect(capacityErrors).toHaveCount(2)
  await expect(capacityErrors.nth(0)).toContainText(/Verso.*compasso 2/)
  await expect(capacityErrors.nth(1)).toContainText(/Verso.*compasso 3/)
  await expect(draft).toHaveValue(invalidText)
  await expect(page.getByRole('heading', { name: 'Intro' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Verso' })).toHaveCount(0)
})

test('aplica_o_titulo_ao_pressionar_Enter', async ({ page }) => {
  await page.goto('/')
  const title = page.getByRole('textbox', { name: 'Título' })
  await title.fill('Always')
  await title.press('Enter')
  await expect(page.getByRole('heading', { name: 'Always' })).toBeVisible()
  await expect(title).toBeFocused()
})

test('devolve_o_foco_ao_rascunho_apos_aplicar_ou_cancelar_pelo_teclado', async ({ page }) => {
  await page.goto('/')
  const draft = page.getByRole('textbox', { name: 'Notação dos acordes' })
  await draft.fill('[Intro]\nA |')
  await page.getByRole('button', { name: 'Adicionar ao mapa' }).press('Enter')
  await expect(draft).toBeFocused()
  await expect(draft).toBeEmpty()

  await draft.fill('[Verso]\nD |')
  await page.getByRole('button', { name: 'Cancelar' }).press('Enter')
  await expect(draft).toBeFocused()
  await expect(draft).toBeEmpty()
  await expect(page.getByRole('heading', { name: 'Verso' })).toHaveCount(0)
})

test('preserva_literal_fracionario_no_reviver_do_navegador', async ({ page }) => {
  await page.goto('/')
  const result = await page.evaluate(() => {
    let fraction: string | undefined
    const input = '{"numerator":9007199254740990.1}'
    const parsed = Reflect.apply(JSON.parse, JSON, [input, (
      key: string,
      value: unknown,
      context?: { source: string },
    ) => {
      if (key === 'numerator') fraction = context?.source
      return value
    }])
    return { fraction, rounded: parsed.numerator }
  })
  expect(result).toEqual({ fraction: '9007199254740990.1', rounded: 9007199254740990 })
})

test('preserva_quebras_explicitas_no_mapa_edicao_textual_historico_e_recarregamento', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('textbox', { name: 'Notação dos acordes' }).fill('[Intro]\nC |\n% | G |')
  await page.getByRole('button', { name: 'Adicionar ao mapa' }).click()

  const intro = page.getByRole('region', { name: 'Intro' })
  const m1 = intro.getByRole('listitem', { name: 'Compasso 1' })
  const m2 = intro.getByRole('listitem', { name: 'Compasso 2' })
  const m3 = intro.getByRole('listitem', { name: 'Compasso 3' })

  async function boxes() {
    const [b1, b2, b3] = await Promise.all([m1.boundingBox(), m2.boundingBox(), m3.boundingBox()])
    expect(b1 && b2 && b3).toBeTruthy()
    return [b1!, b2!, b3!] as const
  }

  let [b1, b2, b3] = await boxes()
  expect(b2.y).toBeGreaterThan(b1.y)
  expect(Math.abs(b3.y - b2.y)).toBeLessThanOrEqual(1)
  expect(b3.x).toBeGreaterThan(b2.x)

  await intro.getByRole('button', { name: /Editar texto.*Intro/ }).click()
  const review = page.getByRole('region', { name: 'Editar texto' })
  const reviewText = review.getByRole('textbox', { name: 'Notação do trecho' })
  await expect(reviewText).toHaveValue('[Intro]\nC |\n% | G |')
  await reviewText.fill('[Intro]\nC | % |\nG |')
  await review.getByRole('button', { name: 'Aplicar texto' }).click()

  ;[b1, b2, b3] = await boxes()
  expect(Math.abs(b2.y - b1.y)).toBeLessThanOrEqual(1)
  expect(b2.x).toBeGreaterThan(b1.x)
  expect(b3.y).toBeGreaterThan(b1.y)

  await page.getByRole('button', { name: 'Desfazer', exact: true }).click()
  ;[b1, b2, b3] = await boxes()
  expect(b2.y).toBeGreaterThan(b1.y)
  expect(Math.abs(b3.y - b2.y)).toBeLessThanOrEqual(1)

  await page.getByRole('button', { name: 'Refazer', exact: true }).click()
  ;[b1, b2, b3] = await boxes()
  expect(Math.abs(b2.y - b1.y)).toBeLessThanOrEqual(1)
  expect(b3.y).toBeGreaterThan(b1.y)

  await page.reload()
  ;[b1, b2, b3] = await boxes()
  expect(Math.abs(b2.y - b1.y)).toBeLessThanOrEqual(1)
  expect(b3.y).toBeGreaterThan(b1.y)
})
