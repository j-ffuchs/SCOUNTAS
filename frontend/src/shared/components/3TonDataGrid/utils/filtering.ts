import {
  type GridFilter,
  type GridFilterOperator,
  type GridFilterValue,
  type GridLocateOperator,
  type GridValueType,
} from '../types'
import { getCellText, getCellValue, type ResolvedColumn } from './columns'
import {
  isEmptyValue,
  parseDatePtBR,
  parseNumberPtBR,
  toDateKey,
  toNumber,
} from './formatting'

export const OPERATOR_LABELS: Readonly<Record<GridFilterOperator, string>> = {
  contains: 'Contém',
  startsWith: 'Começa com',
  equals: 'Igual a',
  notEquals: 'Diferente de',
  gt: 'Maior que',
  gte: 'Maior ou igual a',
  lt: 'Menor que',
  lte: 'Menor ou igual a',
  between: 'Entre',
  isEmpty: 'Vazio',
  isNotEmpty: 'Não vazio',
}

const TEXT_OPERATORS: readonly GridFilterOperator[] = [
  'contains',
  'startsWith',
  'equals',
  'notEquals',
  'isEmpty',
  'isNotEmpty',
]
const RANGE_OPERATORS: readonly GridFilterOperator[] = [
  'equals',
  'notEquals',
  'gt',
  'gte',
  'lt',
  'lte',
  'between',
  'isEmpty',
  'isNotEmpty',
]
const EQUALITY_OPERATORS: readonly GridFilterOperator[] = ['equals', 'notEquals']
const ALL_OPERATORS: readonly GridFilterOperator[] = [
  'contains',
  'startsWith',
  'equals',
  'notEquals',
  'gt',
  'gte',
  'lt',
  'lte',
  'between',
  'isEmpty',
  'isNotEmpty',
]

export function operatorsFor(
  valueType: GridValueType,
  allowed?: readonly GridFilterOperator[],
): readonly GridFilterOperator[] {
  let base: readonly GridFilterOperator[]
  switch (valueType) {
    case 'integer':
    case 'decimal':
    case 'currency':
    case 'date':
    case 'datetime':
      base = RANGE_OPERATORS
      break
    case 'boolean':
    case 'enum':
      base = EQUALITY_OPERATORS
      break
    default:
      base = TEXT_OPERATORS
  }
  if (allowed === undefined) return base
  const permitidos = new Set(allowed.filter((op) => ALL_OPERATORS.includes(op)))
  const fromBase = base.filter((op) => permitidos.has(op))
  const extra = ALL_OPERATORS.filter((op) => permitidos.has(op) && !fromBase.includes(op))
  const result = [...fromBase, ...extra]
  return result.length > 0 ? result : base
}

export function defaultOperatorFor(
  valueType: GridValueType,
  allowed?: readonly GridFilterOperator[],
  preferred?: GridFilterOperator,
): GridFilterOperator {
  const operators = operatorsFor(valueType, allowed)
  if (preferred !== undefined && operators.includes(preferred)
    && (allowed === undefined || allowed.includes(preferred))) return preferred
  return operators[0]
}

export function operatorNeedsValue(op: GridFilterOperator): boolean {
  return op !== 'isEmpty' && op !== 'isNotEmpty'
}

export function isNumericType(t: GridValueType): boolean {
  return t === 'integer' || t === 'decimal' || t === 'currency'
}

export function isDateType(t: GridValueType): boolean {
  return t === 'date' || t === 'datetime'
}

/** Remove acentos e caixa para comparação pt-BR. */
export function normalizeText(text: string): string {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('pt-BR')
}

export type ParseFilterResult =
  | { ok: true; filter: GridFilter }
  | { ok: false; error: string }

function parseInput(
  valueType: GridValueType,
  text: string,
): { ok: true; value: GridFilterValue } | { ok: false; error: string } {
  if (isNumericType(valueType)) {
    const n = parseNumberPtBR(text)
    if (n === null) return { ok: false, error: 'Informe um número válido.' }
    if (valueType === 'integer' && !Number.isInteger(n)) {
      return { ok: false, error: 'Informe um número inteiro.' }
    }
    return { ok: true, value: n }
  }
  if (isDateType(valueType)) {
    const key = parseDatePtBR(text, valueType === 'datetime')
    if (key === null) {
      return {
        ok: false,
        error:
          valueType === 'datetime'
            ? 'Informe data/hora no formato dd/mm/aaaa hh:mm.'
            : 'Informe a data no formato dd/mm/aaaa.',
      }
    }
    return { ok: true, value: key }
  }
  if (valueType === 'boolean') {
    const n = normalizeText(text.trim())
    if (['sim', 's', 'true', '1'].includes(n)) return { ok: true, value: true }
    if (['nao', 'n', 'false', '0'].includes(n)) return { ok: true, value: false }
    return { ok: false, error: 'Selecione Sim ou Não.' }
  }
  if (text.trim() === '') return { ok: false, error: 'Informe um valor.' }
  return { ok: true, value: text }
}

/** Converte entrada do usuário em filtro estruturado validado. */
export function buildFilter<TRow>(
  column: ResolvedColumn<TRow>,
  operator: GridFilterOperator,
  text: string,
  textTo = '',
): ParseFilterResult {
  const base: GridFilter = {
    columnId: column.id,
    serverField: column.serverField,
    valueType: column.valueType,
    operator,
  }
  if (!operatorNeedsValue(operator)) return { ok: true, filter: base }
  const from = parseInput(column.valueType, text)
  if (!from.ok) return from
  if (operator !== 'between') return { ok: true, filter: { ...base, value: from.value } }
  const to = parseInput(column.valueType, textTo)
  if (!to.ok) return { ok: false, error: `Valor final: ${to.error}` }
  if (compareFilterValues(from.value, to.value) > 0) {
    return { ok: false, error: 'O valor inicial deve ser menor ou igual ao final.' }
  }
  return { ok: true, filter: { ...base, value: from.value, valueTo: to.value } }
}

function compareFilterValues(a: GridFilterValue, b: GridFilterValue): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b
  return String(a).localeCompare(String(b))
}

type Comparable = string | number

function comparableCellValue<TRow>(
  row: TRow,
  column: ResolvedColumn<TRow>,
): Comparable | null {
  const value = getCellValue(row, column)
  if (isEmptyValue(value)) return null
  if (isNumericType(column.valueType)) return toNumber(value)
  if (isDateType(column.valueType)) return toDateKey(value, column.valueType === 'datetime')
  return null
}

function compareRange(cell: Comparable, filter: GridFilter): boolean {
  const cmp = (target: GridFilterValue | undefined): number => {
    if (target === undefined) return Number.NaN
    if (typeof cell === 'number' && typeof target === 'number') return cell - target
    const a = String(cell)
    // Filtro de data sem hora aplicado a coluna datetime compara somente o dia.
    const b = String(target)
    return (b.length === 10 ? a.slice(0, 10) : a).localeCompare(b)
  }
  switch (filter.operator) {
    case 'equals':
      return cmp(filter.value) === 0
    case 'notEquals':
      return cmp(filter.value) !== 0
    case 'gt':
      return cmp(filter.value) > 0
    case 'gte':
      return cmp(filter.value) >= 0
    case 'lt':
      return cmp(filter.value) < 0
    case 'lte':
      return cmp(filter.value) <= 0
    case 'between':
      return cmp(filter.value) >= 0 && cmp(filter.valueTo) <= 0
    default:
      return true
  }
}

export function rowMatchesFilter<TRow>(
  row: TRow,
  column: ResolvedColumn<TRow>,
  filter: GridFilter,
): boolean {
  const raw = getCellValue(row, column)
  if (filter.operator === 'isEmpty') return isEmptyValue(raw)
  if (filter.operator === 'isNotEmpty') return !isEmptyValue(raw)

  if (isNumericType(column.valueType) || isDateType(column.valueType)) {
    const cell = comparableCellValue(row, column)
    if (cell === null) return filter.operator === 'notEquals'
    return compareRange(cell, filter)
  }
  if (column.valueType === 'boolean') {
    const cell = raw === true || raw === 'S' || raw === 1
    return filter.operator === 'equals' ? cell === filter.value : cell !== filter.value
  }
  if (column.valueType === 'enum') {
    const same = String(raw) === String(filter.value)
    return filter.operator === 'equals' ? same : !same
  }
  const cellText = normalizeText(getCellText(row, column))
  const target = normalizeText(String(filter.value ?? ''))
  switch (filter.operator) {
    case 'contains':
      return cellText.includes(target)
    case 'startsWith':
      return cellText.startsWith(target)
    case 'equals':
      return cellText === target
    case 'notEquals':
      return cellText !== target
    default:
      return true
  }
}

export function applyFilters<TRow>(
  rows: readonly TRow[],
  filters: readonly GridFilter[],
  columnsById: ReadonlyMap<string, ResolvedColumn<TRow>>,
): readonly TRow[] {
  const active = filters.flatMap((f) => {
    const column = columnsById.get(f.columnId)
    return column ? [{ filter: f, column }] : []
  })
  if (active.length === 0) return rows
  return rows.filter((row) =>
    active.every(({ filter, column }) => rowMatchesFilter(row, column, filter)),
  )
}

export function textMatches(
  cellText: string,
  search: string,
  operator: GridLocateOperator,
): boolean {
  const a = normalizeText(cellText)
  const b = normalizeText(search)
  if (b === '') return false
  if (operator === 'startsWith') return a.startsWith(b)
  if (operator === 'equals') return a === b
  return a.includes(b)
}

/**
 * Modo `locate` (Delphi): procura a próxima ocorrência a partir da linha
 * atual e volta ao início quando necessário. `includeCurrent` permite a
 * busca incremental enquanto o usuário digita.
 */
export function findLocateIndex(
  texts: readonly string[],
  currentIndex: number,
  search: string,
  operator: GridLocateOperator,
  includeCurrent: boolean,
): number {
  const n = texts.length
  if (n === 0) return -1
  const start = Math.max(0, currentIndex)
  for (let step = includeCurrent ? 0 : 1; step <= n; step++) {
    const index = (start + step) % n
    if (textMatches(texts[index], search, operator)) return index
  }
  return -1
}

/** Texto curto para chips/aria: "Preço ≥ 10". */
export function describeFilter<TRow>(
  filter: GridFilter,
  column: ResolvedColumn<TRow> | undefined,
): string {
  const label = column?.header ?? filter.columnId
  const op = OPERATOR_LABELS[filter.operator].toLowerCase()
  if (!operatorNeedsValue(filter.operator)) return `${label}: ${op}`
  const show = (v: GridFilterValue | undefined): string => {
    if (v === undefined) return ''
    if (typeof v === 'boolean') return v ? 'Sim' : 'Não'
    if (column?.valueType === 'enum') {
      return column.def.enumOptions?.find((o) => String(o.value) === String(v))?.label ?? String(v)
    }
    if (typeof v === 'string' && isDateType(filter.valueType)) {
      const [d, t] = v.split('T')
      const [y, m, day] = d.split('-')
      return `${day}/${m}/${y}${t ? ` ${t}` : ''}`
    }
    return String(v)
  }
  if (filter.operator === 'between') {
    return `${label}: entre ${show(filter.value)} e ${show(filter.valueTo)}`
  }
  return `${label} ${op} ${show(filter.value)}`
}

/** Valor do filtro como texto editável (reabrir o editor). */
export function filterValueToInput(
  value: GridFilterValue | undefined,
  valueType: GridValueType,
): string {
  if (value === undefined) return ''
  if (typeof value === 'boolean') return value ? 'Sim' : 'Não'
  if (typeof value === 'number') return String(value).replace('.', ',')
  if (isDateType(valueType)) {
    const [d, t] = value.split('T')
    const [y, m, day] = d.split('-')
    return `${day}/${m}/${y}${t ? ` ${t}` : ''}`
  }
  return value
}
