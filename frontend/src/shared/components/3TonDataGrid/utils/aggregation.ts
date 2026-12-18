import { adaptarMascaraNumero, formatarNumeroMascarado } from 'shared/utils/mascaraNumero'
import { decimalCanonico as canonical, parseDecimalExato, type DecimalExato } from 'shared/utils/decimal'
import { type GridAggregate } from '../types'
import { getCellValue, type ResolvedColumn } from './columns'
import { formatValueText, isEmptyValue, toDateKey } from './formatting'
import { isDateType } from './filtering'

export const AGGREGATE_LABELS: Readonly<Record<GridAggregate, string>> = {
  sum: 'Soma',
  count: 'Preenchidos',
  countAll: 'Registros',
  min: 'Mín.',
  max: 'Máx.',
  avg: 'Média',
  none: '',
}

const NUMERIC_AGGREGATES: readonly GridAggregate[] = [
  'none',
  'sum',
  'avg',
  'min',
  'max',
  'count',
  'countAll',
]
const DATE_AGGREGATES: readonly GridAggregate[] = ['none', 'min', 'max', 'count', 'countAll']
const OTHER_AGGREGATES: readonly GridAggregate[] = ['none', 'count', 'countAll']

export function getAllowedAggregates<TRow>(column: ResolvedColumn<TRow>): readonly GridAggregate[] {
  if (['integer', 'decimal', 'currency'].includes(column.valueType)) return NUMERIC_AGGREGATES
  return isDateType(column.valueType) ? DATE_AGGREGATES : OTHER_AGGREGATES
}

type Decimal = DecimalExato

// Far above Oracle NUMBER, but bounded before allocation/BigInt conversion.
// These limits are for summaries, not the locale-aware form input parser.
const MAX_INPUT_LENGTH = 4096
const MAX_DIGITS = 1000
const MAX_EXPONENT = 1000
const MAX_DISPLAY_DECIMALS = 100
const INVALID_NUMBER =
  'Não foi possível calcular o sumário desta coluna: valor numérico inválido ou fora dos limites permitidos.'

function invalidNumber(): never {
  throw new Error(INVALID_NUMBER)
}

/** Adaptador do sumário: limites e mensagem permanecem próprios da grid. */
function decimal(value: unknown, maxDigits = MAX_DIGITS, maxScale = MAX_EXPONENT): Decimal {
  return parseDecimalExato(value, { maxInputLength: MAX_INPUT_LENGTH, maxDigits, maxScale,
    maxExponent: MAX_EXPONENT, errorMessage: INVALID_NUMBER })
}

function powerOfTen(exponent: number): bigint {
  return 10n ** BigInt(exponent)
}

function displayDecimals<TRow>(column: ResolvedColumn<TRow>, aggregate: GridAggregate): number {
  if (column.def.aggregateMask !== undefined) {
    if (column.def.aggregateMask.length > MAX_INPUT_LENGTH) invalidNumber()
    const mask = adaptarMascaraNumero(column.def.aggregateMask)
    if (mask === null) invalidNumber()
    const decimals = Math.max(...mask.secoes.map((section) => section?.casas ?? 0))
    if (!Number.isInteger(decimals) || decimals < 0 || decimals > MAX_DISPLAY_DECIMALS)
      invalidNumber()
    return decimals
  }
  if (column.valueType === 'integer' && aggregate !== 'avg') return 0
  const decimals = column.def.decimals ?? 2
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > MAX_DISPLAY_DECIMALS)
    invalidNumber()
  return decimals
}

/**
 * Numeric results remain canonical strings. Repeating averages retain significant
 * guard digits even for scientific masks; only formatAggregate performs final rounding.
 */
export function computeAggregate<TRow>(
  rows: readonly TRow[],
  column: ResolvedColumn<TRow>,
  aggregate: GridAggregate,
): unknown {
  if (aggregate === 'none') return null
  if (aggregate === 'countAll') return rows.length
  if (aggregate === 'count') {
    return rows.reduce((n, row) => (isEmptyValue(getCellValue(row, column)) ? n : n + 1), 0)
  }
  if (!getAllowedAggregates(column).includes(aggregate)) return null
  if (isDateType(column.valueType)) {
    let result: string | null = null
    for (const row of rows) {
      const value = getCellValue(row, column)
      if (isEmptyValue(value)) continue
      const key = toDateKey(value, column.valueType === 'datetime')
      if (key === null)
        throw new Error('Não foi possível calcular o sumário desta coluna: data inválida.')
      if (result === null || (aggregate === 'min' ? key < result : key > result)) result = key
    }
    return result
  }
  let result: Decimal | null = null
  let count = 0
  for (const row of rows) {
    const raw = getCellValue(row, column)
    if (isEmptyValue(raw)) continue
    const value = decimal(raw)
    count += 1
    if (result === null) {
      result = value
      continue
    }
    const scale: number = Math.max(result.scale, value.scale)
    const left: bigint = result.coefficient * powerOfTen(scale - result.scale)
    const right: bigint = value.coefficient * powerOfTen(scale - value.scale)
    result = {
      scale,
      coefficient:
        aggregate === 'min'
          ? left < right
            ? left
            : right
          : aggregate === 'max'
            ? left > right
              ? left
              : right
            : left + right,
    }
  }
  if (result === null) return null
  if (aggregate === 'avg') {
    // A divisor with d digits can shift the first significant digit at most d
    // places. Retain source scale + d + requested precision + a guard digit;
    // this also preserves tiny scientific means (fixed decimal places do not).
    const scale = result.scale + String(count).length + displayDecimals(column, aggregate) + 1
    const extra = scale - result.scale
    // Integer division truncates the guard digit, without rounding the inputs.
    const numerator = result.coefficient * powerOfTen(Math.max(0, extra))
    const denominator = BigInt(count) * powerOfTen(Math.max(0, -extra))
    return canonical({ coefficient: numerator / denominator, scale })
  }
  return canonical(result)
}

export function formatAggregate<TRow>(
  value: unknown,
  column: ResolvedColumn<TRow>,
  aggregate: GridAggregate,
): string {
  if (aggregate === 'count' || aggregate === 'countAll') return formatValueText(value, 'integer')
  if (isEmptyValue(value) || isDateType(column.valueType))
    return formatValueText(value, column.valueType)
  const decimals = displayDecimals(column, aggregate)
  const mask = adaptarMascaraNumero(
    column.def.aggregateMask ?? `#,##0${decimals > 0 ? `.${'0'.repeat(decimals)}` : ''}`,
  )
  if (mask === null) invalidNumber()
  // An aligned sum may gain digits; keep the larger bounded result intact.
  const raw = canonical(decimal(value, MAX_INPUT_LENGTH, MAX_INPUT_LENGTH))
  const result = formatarNumeroMascarado(raw, mask, column.valueType === 'currency')
  if (result === null) invalidNumber()
  return result
}
