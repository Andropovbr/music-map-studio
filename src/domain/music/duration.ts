export type Duration = Readonly<{ numerator: number; denominator: number }>

const maxSafeInteger = BigInt(Number.MAX_SAFE_INTEGER)

function greatestCommonDivisor(left: bigint, right: bigint): bigint {
  while (right !== 0n) {
    const remainder = left % right
    left = right
    right = remainder
  }
  return left
}

export function makeDuration(numerator: bigint, denominator: bigint): Duration | undefined {
  if (numerator <= 0n || denominator <= 0n) return undefined

  const divisor = greatestCommonDivisor(numerator, denominator)
  const reducedNumerator = numerator / divisor
  const reducedDenominator = denominator / divisor
  if (reducedNumerator > maxSafeInteger || reducedDenominator > maxSafeInteger) return undefined

  return { numerator: Number(reducedNumerator), denominator: Number(reducedDenominator) }
}

export function parseDuration(text: string): Duration | undefined {
  const parts = /^(\d+)(?:([./])(\d+))?$/.exec(text)
  if (!parts) return undefined

  const [, whole, separator, suffix] = parts
  if (separator === '/') return makeDuration(BigInt(whole), BigInt(suffix))
  if (separator === '.') return makeDuration(BigInt(whole + suffix), 10n ** BigInt(suffix.length))
  return makeDuration(BigInt(whole), 1n)
}

export function formatDuration(value: Duration): string {
  const { numerator, denominator } = value
  return denominator === 1 ? String(numerator) : `${numerator}/${denominator}`
}

export function sumExceedsCapacity(values: readonly Duration[], capacity: number): boolean {
  const limit = BigInt(capacity)
  let numerator = 0n
  let denominator = 1n

  for (const value of values) {
    const valueDenominator = BigInt(value.denominator)
    numerator = numerator * valueDenominator + BigInt(value.numerator) * denominator
    denominator *= valueDenominator
    if (numerator > limit * denominator) return true

    const divisor = greatestCommonDivisor(numerator, denominator)
    numerator /= divisor
    denominator /= divisor
  }

  return false
}

export function scaleDuration(
  value: Duration,
  fromDenominator: number,
  toDenominator: number,
): Duration | undefined {
  const components = [value.numerator, value.denominator, fromDenominator, toDenominator]
  if (!components.every(component => Number.isSafeInteger(component) && component > 0)) {
    return undefined
  }

  return makeDuration(
    BigInt(value.numerator) * BigInt(toDenominator),
    BigInt(value.denominator) * BigInt(fromDenominator),
  )
}
