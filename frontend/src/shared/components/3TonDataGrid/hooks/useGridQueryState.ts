import { useCallback, useState } from 'react'
import { type GridQueryState } from '../types'

interface UseGridQueryStateArgs {
  queryState: GridQueryState | undefined
  onQueryStateChange: ((state: GridQueryState) => void) | undefined
  defaultPageSize: number
}

/**
 * Estado de consulta server-side (1-based). Controlado quando a tela
 * informa `queryState`; caso contrário, mantido internamente.
 * Mudanças de filtro, ordenação ou pageSize voltam à página 1.
 */
export function useGridQueryState({
  queryState,
  onQueryStateChange,
  defaultPageSize,
}: UseGridQueryStateArgs) {
  const [internal, setInternal] = useState<GridQueryState>({
    page: 1,
    pageSize: defaultPageSize,
    sorting: [],
    filters: [],
  })
  const current = queryState ?? internal

  const update = useCallback(
    (patch: Partial<GridQueryState>) => {
      const resetsPage =
        patch.filters !== undefined || patch.sorting !== undefined || patch.pageSize !== undefined
      const next: GridQueryState = {
        page: patch.page ?? (resetsPage ? 1 : current.page),
        pageSize: patch.pageSize ?? current.pageSize,
        sorting: patch.sorting ?? current.sorting,
        filters: patch.filters ?? current.filters,
      }
      if (!queryState) setInternal(next)
      onQueryStateChange?.(next)
    },
    [current, queryState, onQueryStateChange],
  )

  return { query: current, updateQuery: update }
}
