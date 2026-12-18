import { type TagFilter } from 'shared/components/TagSearchPanel'
import { type GridColumnDef } from '../types'
import { getCellText, getCellValue, resolveColumns, type ResolvedColumn } from './columns'
import { parseDatePtBR, parseNumberPtBR, toDateKey, toNumber } from './formatting'

function searchableText(value: string): string {
  return value
    .replace(/[\u00a0\u202f]/g, ' ')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

function sameNumber(a: number, b: number): boolean {
  return Math.abs(a - b) < 0.0005
}

function displayedTexts<TRow>(row: TRow, columns: readonly ResolvedColumn<TRow>[]): string[] {
  return columns.map((column) => searchableText(getCellText(row, column)))
}

function matchesDate<TRow>(row: TRow, columns: readonly ResolvedColumn<TRow>[], valor: string): boolean {
  const key = parseDatePtBR(valor, false)
  if (!key) return false
  return columns.some((column) => {
    if (column.valueType !== 'date' && column.valueType !== 'datetime') return false
    return toDateKey(getCellValue(row, column), false) === key
  })
}

function matchesMonthOrYear<TRow>(row: TRow, columns: readonly ResolvedColumn<TRow>[], tag: TagFilter): boolean {
  const month = tag.tipo === 'M' ? /^(\d{1,2})\/(\d{4})$/.exec(tag.valor.trim()) : null
  const year = tag.tipo === 'A' ? tag.valor.trim() : month?.[2]
  if (!year) return false
  const monthKey = month ? `${month[2]}-${month[1].padStart(2, '0')}` : null
  return columns.some((column) => {
    if (column.valueType !== 'date' && column.valueType !== 'datetime') return false
    const key = toDateKey(getCellValue(row, column), false)
    if (!key) return false
    return monthKey ? key.slice(0, 7) === monthKey : key.slice(0, 4) === year
  })
}

function numericColumns<TRow>(columns: readonly ResolvedColumn<TRow>[]): ResolvedColumn<TRow>[] {
  return columns.filter(
    (column) =>
      column.valueType === 'integer' || column.valueType === 'decimal' || column.valueType === 'currency',
  )
}

/** Colunas de valor (moeda e decimal). Sem elas, a comparação usa qualquer coluna numérica. */
function comparisonColumns<TRow>(columns: readonly ResolvedColumn<TRow>[]): ResolvedColumn<TRow>[] {
  const values = columns.filter((column) => column.valueType === 'currency' || column.valueType === 'decimal')
  return values.length > 0 ? values : numericColumns(columns)
}

function columnNumbers<TRow>(row: TRow, columns: readonly ResolvedColumn<TRow>[]): number[] {
  const values: number[] = []
  for (const column of columns) {
    const n = toNumber(getCellValue(row, column))
    if (n !== null) values.push(n)
  }
  return values
}

function compareNumber(value: number, operator: TagFilter['operador'], target: number): boolean {
  switch (operator) {
    case '>':
      return value > target
    case '<':
      return value < target
    case '>=':
      return value >= target
    case '<=':
      return value <= target
    case '=':
      return sameNumber(value, target)
    case '<>':
      return !sameNumber(value, target)
  }
}

function rowMatchesTag<TRow>(row: TRow, columns: readonly ResolvedColumn<TRow>[], tag: TagFilter): boolean {
  if (tag.tipo === '*') return true
  if (tag.columnId) {
    const scoped = columns.filter((column) => column.id === tag.columnId)
    if (scoped.length === 0) return false
    return rowMatchesTag(row, scoped, { ...tag, columnId: undefined })
  }

  if ((tag.tipo === 'I' || tag.tipo === 'F') && tag.operador !== '=' && tag.operador !== '<>') {
    const target = parseNumberPtBR(tag.valor)
    if (target === null) return true
    return columnNumbers(row, comparisonColumns(columns)).some((value) => compareNumber(value, tag.operador, target))
  }

  const search = searchableText(tag.valor)
  const textHit = search !== '' && displayedTexts(row, columns).some((text) => text.includes(search))
  const valueHit =
    tag.tipo === 'D'
      ? matchesDate(row, columns, tag.valor)
      : tag.tipo === 'M' || tag.tipo === 'A'
        ? matchesMonthOrYear(row, columns, tag)
        : tag.tipo === 'I' || tag.tipo === 'F'
          ? columnNumbers(row, numericColumns(columns)).some((value) => {
              const target = parseNumberPtBR(tag.valor)
              return target !== null && sameNumber(value, target)
            })
          : false
  const found = textHit || valueHit
  return tag.operador === '<>' ? !found : found
}

/**
 * Filtra linhas pelo texto exibido em qualquer coluna (data dd/mm/aaaa, moeda, enum, Sim/Não).
 * Data e número também casam pelo valor. Comparações `>` `<` `>=` `<=` usam colunas de valor.
 */
export function filterRowsBySearch<TRow extends object>(
  rows: readonly TRow[],
  columns: readonly GridColumnDef<TRow>[],
  tags: readonly TagFilter[],
): readonly TRow[] {
  if (tags.length === 0) return rows
  const resolved = resolveColumns(columns.filter((column) => column.searchable !== false))
  return rows.filter((row) => tags.every((tag) => rowMatchesTag(row, resolved, tag)))
}
