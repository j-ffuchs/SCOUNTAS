import {
  DEFAULT_MAX_COLUMN_WIDTH,
  DEFAULT_MIN_COLUMN_WIDTH,
} from '../defaults'
import {
  type GridAlign,
  type GridColumnDef,
  type GridValueType,
} from '../types'
import { formatValueText } from './formatting'

/** Coluna com todos os defaults resolvidos. Uso interno do grid. */
export interface ResolvedColumn<TRow> {
  def: GridColumnDef<TRow>
  id: string
  header: string
  valueType: GridValueType
  align: GridAlign
  minWidth: number
  maxWidth: number
  hideable: boolean
  reorderable: boolean
  resizable: boolean
  sortable: boolean
  filterable: boolean
  groupable: boolean
  editable: boolean
  copyable: boolean
  exportable: boolean
  serverField: string
  field: keyof TRow | null
}

export function defaultAlign(valueType: GridValueType): GridAlign {
  switch (valueType) {
    case 'integer':
    case 'decimal':
    case 'currency':
      return 'right'
    case 'boolean':
    case 'image':
      return 'center'
    default:
      return 'left'
  }
}

export function resolveColumn<TRow>(def: GridColumnDef<TRow>): ResolvedColumn<TRow> {
  const valueType = def.valueType ?? 'text'
  const field = typeof def.accessor === 'function' ? null : def.accessor
  const sensitive = def.sensitive === true
  const minWidth = def.minWidth ?? DEFAULT_MIN_COLUMN_WIDTH
  return {
    def,
    id: def.id,
    header: def.header,
    valueType,
    align: def.align ?? defaultAlign(valueType),
    minWidth,
    maxWidth: Math.max(minWidth, def.maxWidth ?? DEFAULT_MAX_COLUMN_WIDTH),
    hideable: def.hideable ?? true,
    reorderable: def.reorderable ?? true,
    resizable: def.resizable ?? true,
    sortable: def.sortable ?? valueType !== 'image',
    filterable: def.filterable ?? (valueType !== 'image' && valueType !== 'custom'),
    groupable: def.groupable ?? (valueType !== 'image' && valueType !== 'custom'),
    editable: def.editable === true && field !== null,
    copyable: def.copyable ?? !sensitive,
    exportable: def.exportable ?? !sensitive,
    serverField: def.serverField ?? def.id,
    field,
  }
}

export function resolveColumns<TRow>(
  defs: readonly GridColumnDef<TRow>[],
): ResolvedColumn<TRow>[] {
  return defs.map(resolveColumn)
}

export function getCellValue<TRow>(row: TRow, column: ResolvedColumn<TRow>): unknown {
  const accessor = column.def.accessor
  return typeof accessor === 'function' ? accessor(row) : row[accessor]
}

/** Representação textual da célula (cópia, exportação, auto-fit, localizar). */
export function getCellText<TRow>(row: TRow, column: ResolvedColumn<TRow>): string {
  const value = getCellValue(row, column)
  if (column.def.textValue) return column.def.textValue(value, row)
  return formatValueText(value, column.valueType, {
    decimals: column.def.decimals,
    enumOptions: column.def.enumOptions,
  })
}

export function clampWidth<TRow>(column: ResolvedColumn<TRow>, width: number): number {
  return Math.round(Math.min(column.maxWidth, Math.max(column.minWidth, width)))
}
