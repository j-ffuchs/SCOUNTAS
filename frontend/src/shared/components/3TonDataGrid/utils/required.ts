import { type GridColumnDef, type GridFilter } from '../types'

/**
 * Colunas com `requiredFilter` sem filtro correspondente. Use na tela para
 * habilitar/desabilitar a query (`enabled`) antes de consultar o servidor.
 */
export function getMissingRequiredFilters<TRow>(
  columns: readonly GridColumnDef<TRow>[],
  filters: readonly GridFilter[],
): GridColumnDef<TRow>[] {
  return columns.filter(
    (c) => c.requiredFilter === true && !filters.some((f) => f.columnId === c.id),
  )
}
