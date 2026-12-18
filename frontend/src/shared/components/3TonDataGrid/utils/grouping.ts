import { type GridRowId, type GridSort } from '../types'
import { getCellText, getCellValue, type ResolvedColumn } from './columns'
import { compareCells } from './sorting'
import { isNumericType } from './filtering'
import { compararDecimaisExatos, decimalCanonico, parseDecimalExato } from 'shared/utils/decimal'

export type GridDisplayItem<TRow> =
  | { kind: 'row'; key: string; row: TRow; rowId: GridRowId; depth: number }
  | {
      kind: 'group'
      key: string
      depth: number
      columnId: string
      text: string
      count: number
      expanded: boolean
      rows: readonly TRow[]
    }
  | { kind: 'detail'; key: string; row: TRow; rowId: GridRowId; depth: number }

export function rowKey(id: GridRowId): string {
  return `r:${typeof id}:${String(id)}`
}

function groupIdentity<TRow>(row: TRow, column: ResolvedColumn<TRow>): string {
  const value = getCellValue(row, column)
  const identity = value == null ? ['null'] : isNumericType(column.valueType)
    ? ['decimal', decimalCanonico(parseDecimalExato(value))]
    : value instanceof Date ? ['date', value.toISOString()] : [typeof value, typeof value === 'bigint' ? value.toString() : value]
  return JSON.stringify(identity)
}
export function groupPathForRow<TRow>(row: TRow, groupBy: readonly string[], columnsById: ReadonlyMap<string, ResolvedColumn<TRow>>): string[] {
  const path: string[] = []
  let parent = 'g:'
  for (const id of groupBy) {
    const column = columnsById.get(id)
    if (!column) continue
    parent += '/' + encodeURIComponent(id) + '=' + encodeURIComponent(groupIdentity(row, column))
    path.push(parent)
  }
  return path
}

export interface BuildDisplayOptions<TRow> {
  groupBy: readonly string[]
  sorting: readonly GridSort[]
  columnsById: ReadonlyMap<string, ResolvedColumn<TRow>>
  getRowId(row: TRow): GridRowId
  isGroupExpanded(key: string): boolean
  isDetailExpanded(id: GridRowId): boolean
  hasDetail: boolean
}

function pushRows<TRow>(
  out: GridDisplayItem<TRow>[],
  rows: readonly TRow[],
  depth: number,
  options: BuildDisplayOptions<TRow>,
) {
  for (const row of rows) {
    const rowId = options.getRowId(row)
    const key = rowKey(rowId)
    out.push({ kind: 'row', key, row, rowId, depth })
    if (options.hasDetail && options.isDetailExpanded(rowId)) {
      out.push({ kind: 'detail', key: `d:${key}`, row, rowId, depth })
    }
  }
}

function pushGroups<TRow>(
  out: GridDisplayItem<TRow>[],
  rows: readonly TRow[],
  level: number,
  parentKey: string,
  columns: readonly ResolvedColumn<TRow>[],
  options: BuildDisplayOptions<TRow>,
) {
  if (level >= columns.length) {
    pushRows(out, rows, level, options)
    return
  }
  const column = columns[level]
  const buckets = new Map<string, TRow[]>()
  for (const row of rows) {
    // A máscara é só o rótulo: 1,1 e 1,2 não podem virar o mesmo grupo "1".
    const key = groupIdentity(row, column)
    const bucket = buckets.get(key)
    if (bucket) bucket.push(row)
    else buckets.set(key, [row])
  }
  const direction =
    options.sorting.find((s) => s.columnId === column.id)?.direction ?? 'asc'
  const ordered = [...buckets.entries()].sort(([, a], [, b]) => {
    const left = getCellValue(a[0], column), right = getCellValue(b[0], column)
    return isNumericType(column.valueType) && left != null && right != null
      ? compararDecimaisExatos(parseDecimalExato(left), parseDecimalExato(right)) * (direction === 'asc' ? 1 : -1)
      : compareCells(a[0], b[0], column, direction)
  })
  for (const [identity, bucket] of ordered) {
    const text = getCellText(bucket[0], column)
    const key = `${parentKey}/${encodeURIComponent(column.id)}=${encodeURIComponent(identity)}`
    const expanded = options.isGroupExpanded(key)
    out.push({
      kind: 'group',
      key,
      depth: level,
      columnId: column.id,
      text,
      count: bucket.length,
      expanded,
      rows: bucket,
    })
    if (expanded) pushGroups(out, bucket, level + 1, key, columns, options)
  }
}

/** Lista plana exibida pelo corpo: linhas, cabeçalhos de grupo e detalhes. */
export function buildDisplayItems<TRow>(
  rows: readonly TRow[],
  options: BuildDisplayOptions<TRow>,
): GridDisplayItem<TRow>[] {
  const out: GridDisplayItem<TRow>[] = []
  const groupColumns = options.groupBy.flatMap((id) => {
    const c = options.columnsById.get(id)
    return c ? [c] : []
  })
  if (groupColumns.length === 0) pushRows(out, rows, 0, options)
  else pushGroups(out, rows, 0, 'g:', groupColumns, options)
  return out
}
