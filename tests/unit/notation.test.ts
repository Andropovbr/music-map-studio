import { expect, test } from 'vitest'
import type { Section } from '../../src/domain/music/song'
import { formatNotation, parseNotation } from '../../src/domain/notation/notation'

test('le_cifras_duracoes_e_delimitador_final', () => {
  expect(parseNotation('[Intro]\r\nA@2 D/F#@1/3 F | % |')).toEqual({
    ok: true,
    value: [{
      name: 'Intro',
      measures: [
        { events: [
          { kind: 'chord', symbol: 'A', duration: { numerator: 2, denominator: 1 } },
          { kind: 'chord', symbol: 'D/F#', duration: { numerator: 1, denominator: 3 } },
          { kind: 'chord', symbol: 'F' },
        ] },
        { events: [{ kind: 'repeat' }] },
      ],
    }],
  })
})

test('usa_linhas_completas_em_varias_secoes', () => {
  expect(parseNotation('\n [Intro]  \nC#m\nBb@1.5 F#7|\n\n[Verso 1]\nD/F#')).toEqual({
    ok: true,
    value: [
      { name: 'Intro', measures: [
        { events: [{ kind: 'chord', symbol: 'C#m' }] },
        {
          events: [
            { kind: 'chord', symbol: 'Bb', duration: { numerator: 3, denominator: 2 } },
            { kind: 'chord', symbol: 'F#7' },
          ],
          lineBreakBefore: true,
        },
      ] },
      { name: 'Verso 1', measures: [{ events: [{ kind: 'chord', symbol: 'D/F#' }] }] },
    ],
  })
})

test.each([
  ['[Intro]\nA || D |', 2, 4],
  ['[Intro]\n  | A', 2, 3],
  ['[Intro]\nA\n| D', 3, 1],
  ['[Intro]\nA@', 2, 3],
  ['[Intro]\nA@-1', 2, 3],
  ['[Intro]\nA@0', 2, 3],
  ['[Intro]\n  F@1/0', 2, 5],
  ['[Intro]\n%@2', 2, 2],
  ['[Intro]\nA %', 2, 3],
  ['[Intro]\n% D', 2, 3],
  ['[Intro]\n% %', 2, 3],
  ['[Intro]\nA texto', 2, 3],
  ['[Intro]\nD/!@2', 2, 1],
  ['[Intro] A', 1, 1],
  ['\n  A |', 2, 3],
])('localiza_erros_no_texto %j', (input, line, column) => {
  expect(parseNotation(input)).toMatchObject({ ok: false, issues: [{ line, column }] })
})

test('aceita_fragmento_iniciado_por_repeticao', () => {
  expect(parseNotation('[Verso]\n% | A@5')).toEqual({
    ok: true,
    value: [{ name: 'Verso', measures: [
      { events: [{ kind: 'repeat' }] },
      { events: [{ kind: 'chord', symbol: 'A', duration: { numerator: 5, denominator: 1 } }] },
    ] }],
  })
})

test('aceita_secoes_em_rascunho_sem_compassos', () => {
  expect(parseNotation('[Intro]\n\r\n[Verso]')).toEqual({
    ok: true,
    value: [{ name: 'Intro', measures: [] }, { name: 'Verso', measures: [] }],
  })
  expect(parseNotation(' \r\n\n')).toEqual({ ok: true, value: [] })
})

test('preserva_estrutura_em_ida_e_volta', () => {
  const sections: readonly Section[] = [
    { id: 'intro', name: 'Intro', annotation: 'Contagem', measures: [
      { id: 'm1', events: [
        { id: 'a', kind: 'chord', symbol: 'A', duration: { numerator: 2, denominator: 1 } },
        { id: 'f', kind: 'chord', symbol: 'F', annotation: 'Teclado' },
      ] },
    ] },
    { id: 'verse', name: 'Verso [final]', measures: [
      { id: 'm2', events: [{ id: 'r', kind: 'repeat' }] },
      { id: 'm3', events: [
        { id: 'd', kind: 'chord', symbol: 'D/F#', duration: { numerator: 1, denominator: 3 } },
      ] },
    ] },
  ]

  const text = formatNotation(sections)
  expect(text).toBe('[Intro]\nA@2 F |\n\n[Verso [final]]\n% | D/F#@1/3 |')
  expect(parseNotation(text)).toEqual({
    ok: true,
    value: [
      { name: 'Intro', measures: [{ events: [
        { kind: 'chord', symbol: 'A', duration: { numerator: 2, denominator: 1 } },
        { kind: 'chord', symbol: 'F' },
      ] }] },
      { name: 'Verso [final]', measures: [
        { events: [{ kind: 'repeat' }] },
        { events: [{ kind: 'chord', symbol: 'D/F#', duration: { numerator: 1, denominator: 3 } }] },
      ] },
    ],
  })
})

test('preserva_simbolos_e_nomes_personalizados_em_ida_e_volta', () => {
  const name = 'Ponte "final"\\\r\nB'
  const symbol = ' pedal | "A"@B\\fim\r\n '
  const duration = { numerator: 1, denominator: 3 }
  const sections: readonly Section[] = [
    { id: 'ponte', name, measures: [
      { id: 'm1', events: [
        { id: 'acorde', kind: 'chord', symbol: 'Cm(maj7)' },
        { id: 'personalizado', kind: 'chord', symbol, duration },
      ] },
    ] },
    { id: 'refrao', name: '"Refrão"', measures: [
      { id: 'm2', events: [{ id: 'outro', kind: 'chord', symbol: 'A B' }] },
    ] },
  ]
  const text = [
    String.raw`["Ponte \"final\"\\\r\nB"]`,
    String.raw`Cm(maj7) " pedal | \"A\"@B\\fim\r\n "@1/3 |`,
    '',
    String.raw`["\"Refrão\""]`,
    '"A B" |',
  ].join('\n')

  expect(formatNotation(sections)).toBe(text)
  expect(parseNotation(text)).toEqual({
    ok: true,
    value: [
      { name, measures: [{ events: [
        { kind: 'chord', symbol: 'Cm(maj7)' },
        { kind: 'chord', symbol, duration },
      ] }] },
      { name: '"Refrão"', measures: [{ events: [{ kind: 'chord', symbol: 'A B' }] }] },
    ],
  })
})

test('decodifica_escapes_json_antes_de_interpretar_o_acorde', () => {
  const text = String.raw`["\u0049ntro"]` + '\n' + String.raw`"\u0041\u007c\u0040\/"@1.5|%|`
  expect(parseNotation(text)).toEqual({
    ok: true,
    value: [{ name: 'Intro', measures: [
      { events: [{ kind: 'chord', symbol: 'A|@/', duration: { numerator: 3, denominator: 2 } }] },
      { events: [{ kind: 'repeat' }] },
    ] }],
  })
})

test.each([
  ['\\u007f', '\u007f'],
  ['\\u0080', '\u0080'],
  ['\\u0085', '\u0085'],
  ['\\u009f', '\u009f'],
  ['\\u2028', '\u2028'],
  ['\\u2029', '\u2029'],
])('escapa %s em nomes de seção e símbolos de acorde', (escape, character) => {
  const name = `Ponte${character}Final`
  const symbol = `A${character}B`
  const sections: readonly Section[] = [{
    id: 'ponte',
    name,
    measures: [{ id: 'm1', events: [{ id: 'a', kind: 'chord', symbol }] }],
  }]

  const text = formatNotation(sections)
  expect(text).toBe(`["Ponte${escape}Final"]\n"A${escape}B" |`)
  expect(parseNotation(text)).toEqual({
    ok: true,
    value: [{ name, measures: [{ events: [{ kind: 'chord', symbol }] }] }],
  })
})

test.each([
  ['[Intro]\n  "bad\\q | text"@2 |', 2, 3],
  ['[Intro]\n  "A | B', 2, 3],
  ['[Intro]\n"A"B', 2, 1],
  ['[Intro]\n"A"@', 2, 5],
  ['[Intro]\n  "A @ B"@0', 2, 11],
  ['[Intro]\n""', 2, 1],
  ['[Intro]\n" \\t "', 2, 1],
  ['[Intro]\n"%"', 2, 1],
  ['[Intro]\n" % "@2', 2, 1],
  ['[Intro]\n"\\u0025"', 2, 1],
  ['  ["A\\q"]\nA', 1, 4],
  ['["Ponte]\nA', 1, 2],
])('localiza_erros_em_notacao_com_aspas %j', (input, line, column) => {
  expect(parseNotation(input)).toMatchObject({ ok: false, issues: [{ line, column }] })
})

test('preserva quebras explícitas entre linhas e emite texto canônico com LF', () => {
  const parsed = parseNotation('[Intro]\nC |\n% | G |')
  expect(parsed).toEqual({
    ok: true,
    value: [{
      name: 'Intro',
      measures: [
        { events: [{ kind: 'chord', symbol: 'C' }] },
        { events: [{ kind: 'repeat' }], lineBreakBefore: true },
        { events: [{ kind: 'chord', symbol: 'G' }] },
      ],
    }],
  })
  expect(parsed.ok && parsed.value[0].measures[0]).not.toHaveProperty('lineBreakBefore')

  const mixedSeparators = parseNotation('[Intro]\r\n\r\nC |\r% | G\r\n  \nA |')
  expect(mixedSeparators).toEqual({
    ok: true,
    value: [{
      name: 'Intro',
      measures: [
        { events: [{ kind: 'chord', symbol: 'C' }] },
        { events: [{ kind: 'repeat' }], lineBreakBefore: true },
        { events: [{ kind: 'chord', symbol: 'G' }] },
        { events: [{ kind: 'chord', symbol: 'A' }], lineBreakBefore: true },
      ],
    }],
  })

  const section: Section = {
    id: 'intro',
    name: 'Intro',
    measures: [
      { id: 'm1', events: [{ id: 'e1', kind: 'chord', symbol: 'C' }] },
      { id: 'm2', events: [{ id: 'e2', kind: 'repeat' }], lineBreakBefore: true },
      { id: 'm3', events: [{ id: 'e3', kind: 'chord', symbol: 'G' }] },
      { id: 'm4', events: [{ id: 'e4', kind: 'chord', symbol: 'A' }], lineBreakBefore: true },
    ],
  }
  expect(formatNotation([section])).toBe('[Intro]\nC |\n% | G |\nA |')
})

test.each([
  ['[Intro]\r\nC |\r\n  | G |', 3, 3],
  ['[Intro]\rC |\r\n\r\nA % |', 4, 3],
])('preserva diagnósticos de posição com CRLF, CR e linhas vazias %j', (input, line, column) => {
  expect(parseNotation(input)).toMatchObject({ ok: false, issues: [{ line, column }] })
})
