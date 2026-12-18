import { type GridSort, type GridValueType } from '../types'
import { getCellText, getCellValue, type ResolvedColumn } from './columns'
import { isEmptyValue, toDateKey, toNumber } from './formatting'
import { isDateType, isNumericType } from './filtering'

const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true })

function sortKey(value: unknown, valueType: GridValueType): string | number | null {
  if (isEmptyValue(value)) return null
  if (isNumericType(valueType)) return toNumber(value)
  if (isDateType(valueType)) return toDateKey(value, valueType === 'datetime')
  if (valueType === 'boolean') return value === true || value === 'S' || value === 1 ? 1 : 0
  return null
}

/**
 * Compara duas células. Regra de nulos: valores vazios ficam sempre no
 * final, tanto em ordem ascendente quanto descendente.
 */
export function compareCells<TRow>(
  a: TRow,
  b: TRow,
  column: ResolvedColumn<TRow>,
  direction: 'asc' | 'desc',
): number {
  const va = getCellValue(a, column)
  const vb = getCellValue(b, column)
  const aEmpty = isEmptyValue(va)
  const bEmpty = isEmptyValue(vb)
  if (aEmpty || bEmpty) return aEmpty === bEmpty ? 0 : aEmpty ? 1 : -1

  const factor = direction === 'asc' ? 1 : -1
  if (column.def.compare) return column.def.compare(va, vb) * factor

  const ka = sortKey(va, column.valueType)
  const kb = sortKey(vb, column.valueType)
  if (typeof ka === 'number' && typeof kb === 'number') return (ka - kb) * factor
  if (typeof ka === 'string' && typeof kb === 'string') return ka.localeCompare(kb) * factor
  return collator.compare(getCellText(a, column), getCellText(b, column)) * factor
}

/** Ordenação estável e multi-coluna. */
export function sortRows<TRow>(
  rows: readonly TRow[],
  sorting: readonly GridSort[],
  columnsById: ReadonlyMap<string, ResolvedColumn<TRow>>,
): readonly TRow[] {
  const active = sorting.flatMap((s) => {
    const column = columnsById.get(s.columnId)
    return column ? [{ column, direction: s.direction }] : []
  })
  if (active.length === 0) return rows
  return rows
    .map((row, index) => ({ row, index }))
    .sort((x, y) => {
      for (const { column, direction } of active) {
        const r = compareCells(x.row, y.row, column, direction)
        if (r !== 0) return r
      }
      return x.index - y.index
    })
    .map((x) => x.row)
}

/** Ciclo asc → desc → sem ordenação. `additive` = Shift+clique (multi-sort). */
export function nextSorting(
  current: readonly GridSort[],
  columnId: string,
  additive: boolean,
): GridSort[] {
  const existing = current.find((s) => s.columnId === columnId)
  const nextDirection: GridSort['direction'] | null = !existing
    ? 'asc'
    : existing.direction === 'asc'
      ? 'desc'
      : null

  if (!additive) {
    return nextDirection ? [{ columnId, direction: nextDirection }] : []
  }
  if (!existing) return [...current, { columnId, direction: 'asc' }]
  if (!nextDirection) return current.filter((s) => s.columnId !== columnId)
  return current.map((s) => (s.columnId === columnId ? { columnId, direction: nextDirection } : s))
}
