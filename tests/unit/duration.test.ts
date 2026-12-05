import { expect, test } from 'vitest'
import {
  formatDuration,
  makeDuration,
  parseDuration,
  scaleDuration,
  sumExceedsCapacity,
} from '../../src/domain/music/duration'

const one = { numerator: 1, denominator: 1 }
const third = { numerator: 1, denominator: 3 }
const maxSafe = Number.MAX_SAFE_INTEGER

test('normaliza_decimais_e_fracoes', () => {
  const half = { numerator: 1, denominator: 2 }
  for (const text of ['0.5', '1/2', '2/4']) {
    expect(parseDuration(text)).toEqual(half)
  }
  expect(parseDuration('2')).toEqual({ numerator: 2, denominator: 1 })
  expect(parseDuration('1.250')).toEqual({ numerator: 5, denominator: 4 })
  expect(makeDuration(18014398509481982n, 2n)).toEqual({ numerator: maxSafe, denominator: 1 })
  expect(parseDuration('18014398509481982/2')).toEqual({ numerator: maxSafe, denominator: 1 })
})

test('formata_inteiros_e_fracoes_reduzidas', () => {
  expect(formatDuration(one)).toBe('1')
  expect(formatDuration(third)).toBe('1/3')
})

test('soma_exatamente_no_limite', () => {
  expect(sumExceedsCapacity([third, third, third], 1)).toBe(false)
  const tenths = ['0.1', '0.2', '7/10'].map(text => parseDuration(text)!)
  expect(sumExceedsCapacity(tenths, 1)).toBe(false)
  expect(sumExceedsCapacity([third], 1)).toBe(false)
  expect(sumExceedsCapacity([], 1)).toBe(false)
})

test('rejeita_excesso_minimo', () => {
  expect(sumExceedsCapacity([one, { numerator: 1, denominator: maxSafe }], 1)).toBe(true)
  const tenths = ['0.1', '0.2', '7/10', '1/9007199254740991'].map(text => parseDuration(text)!)
  expect(sumExceedsCapacity(tenths, 1)).toBe(true)
})

test('converte_duracao_entre_denominadores', () => {
  const doubled = scaleDuration(third, 4, 8)
  expect(doubled).toEqual({ numerator: 2, denominator: 3 })
  expect(scaleDuration(doubled!, 8, 4)).toEqual(third)
  expect(scaleDuration({ numerator: maxSafe, denominator: 1 }, 32, 32))
    .toEqual({ numerator: maxSafe, denominator: 1 })
})

test('rejeita_valores_invalidos_ou_fora_da_faixa', () => {
  for (const text of ['', '0', '-1', '1/0', '1e2', '1,5', '1/2/3', '9007199254740992', '1/9007199254740992']) {
    expect(parseDuration(text)).toBeUndefined()
  }
  expect(makeDuration(1n, -1n)).toBeUndefined()
  expect(makeDuration(0n, 1n)).toBeUndefined()
  expect(makeDuration(9007199254740992n, 1n)).toBeUndefined()
  expect(scaleDuration(third, 0, 4)).toBeUndefined()
  expect(scaleDuration(third, 4, 1.5)).toBeUndefined()
  expect(scaleDuration({ numerator: maxSafe, denominator: 1 }, 4, 8)).toBeUndefined()
  expect(scaleDuration({ numerator: 1, denominator: maxSafe }, 8, 4)).toBeUndefined()
})
