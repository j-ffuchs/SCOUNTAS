import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { type GridGroupingRowsRequest, type GridQueryState, type GridRowId } from '../types'
import { type TagFilter } from 'shared/components/TagSearchPanel'

interface State<TRow> {
  key: string
  source: readonly TRow[] | null
  rows: readonly TRow[] | null
  error: unknown
  loaded: number
  cancelled?: boolean
}
interface Args<TRow> {
  active: boolean
  enabled: boolean
  blocked: boolean
  context: string
  source: readonly TRow[]
  trackSource: boolean
  query: GridQueryState
  tags: readonly TagFilter[]
  total: number
  getRowId: (row: TRow) => GridRowId
  load?: (request: GridGroupingRowsRequest) => Promise<readonly TRow[]>
}

/** Coleta cancelável: nunca publica uma página parcial nem a resposta de outro recorte. */
export function useGridGroupingRows<TRow extends object>(args: Args<TRow>) {
  const [attempt, setAttempt] = useState(0)
  const key = args.context + ':' + String(attempt)
  const source = args.trackSource ? args.source : null
  const [state, setState] = useState<State<TRow> | null>(null)
  const stateRef = useRef(state)
  const job = useRef<AbortController | null>(null)
  const cancelled = useRef<{ key: string; source: readonly TRow[] | null } | null>(null)
  const latest = useRef(args)
  useLayoutEffect(() => { latest.current = args; stateRef.current = state })
  useLayoutEffect(() => () => { job.current?.abort(); job.current = null }, [key, args.enabled, source])
  useEffect(() => {
    if (!args.enabled) return
    const current = latest.current
    const source = current.trackSource ? current.source : null
    if (cancelled.current?.key === key && cancelled.current.source === source) return
    const controller = new AbortController()
    job.current = controller
    setState({ key, source, rows: null, error: null, loaded: 0 })
    const isCurrent = () => !controller.signal.aborted && job.current === controller
    void (async () => {
      try {
        if (!Number.isSafeInteger(current.total) || current.total < 0 || current.total > 100_000)
          throw new Error('O agrupamento aceita até 100.000 registros. Refine os filtros antes de agrupar.')
        if (!current.load) throw new Error('Esta lista não possui carregamento integral para agrupamento.')
        if (!isCurrent()) return
        const rows = await current.load({
          queryState: { ...current.query, filters: current.query.filters.map((filter) => ({ ...filter })),
            sorting: current.query.sorting.map((sort) => ({ ...sort })) },
          searchTags: current.tags.map((tag) => ({ ...tag })), totalRows: current.total, signal: controller.signal,
          onProgress: (progress) => {
            if (!isCurrent() || !Number.isSafeInteger(progress.loaded) || progress.loaded < 0
              || progress.total !== current.total || progress.loaded > current.total) return
            setState((previous) => previous?.key === key && previous.source === source ? { ...previous, loaded: progress.loaded } : previous)
          },
        })
        if (!isCurrent()) return
        // Array.isArray faz o TypeScript estreitar readonly TRow[] para any[].
        // Conservar o contrato tipado separado da verificação de contêiner.
        const loadedRows: readonly TRow[] = rows
        if (!Array.isArray(rows) || rows.length !== current.total)
          throw new Error('A quantidade de registros mudou durante o agrupamento. Atualize a lista e tente novamente.')
        const ids = new Set<GridRowId>()
        for (const row of loadedRows) {
          const id = current.getRowId(row)
          if (typeof id !== 'string' && typeof id !== 'number' || ids.has(id) || typeof id === 'number' && !Number.isFinite(id))
            throw new Error('O resultado do agrupamento possui identidades inválidas ou repetidas. Atualize a lista.')
          ids.add(id)
        }
        setState({ key, source, rows: [...loadedRows], error: null, loaded: loadedRows.length })
      } catch (error) {
        if (isCurrent()) setState({ key, source, rows: null,
          error: error ?? new Error('Não foi possível carregar o resultado integral para agrupar.'), loaded: 0 })
      } finally {
        if (job.current === controller) job.current = null
      }
    })()
    return () => { controller.abort(); if (job.current === controller) job.current = null }
  }, [key, args.enabled, source])
  const current = (args.enabled || state?.cancelled === true)
    && state?.key === key && state.source === source ? state : null
  const ready = current?.rows !== null && current?.rows !== undefined
  const cancel = useCallback(() => {
    const currentArgs = latest.current
    job.current?.abort(); job.current = null
    cancelled.current = { key, source: currentArgs.trackSource ? currentArgs.source : null }
    setState({ key, source: currentArgs.trackSource ? currentArgs.source : null, rows: null,
      error: new Error('Carregamento para agrupamento cancelado. Tente novamente para obter o resultado completo.'), loaded: 0, cancelled: true })
  }, [key])
  const retry = useCallback(() => { setAttempt((value) => value + 1) }, [])
  const replaceRow = useCallback((rowId: GridRowId, row: TRow): boolean => {
    const currentArgs = latest.current
    const previous = stateRef.current
    if (!currentArgs.active || !currentArgs.enabled || previous?.key !== key || previous.source !== (currentArgs.trackSource ? currentArgs.source : null)
      || previous.rows === null || previous.error !== null || currentArgs.getRowId(row) !== rowId) return false
    if (!previous.rows.some((item) => currentArgs.getRowId(item) === rowId)) return false
    const next = { ...previous, rows: previous.rows.map((item) => currentArgs.getRowId(item) === rowId ? row : item) }
    stateRef.current = next
    setState(next)
    return true
  }, [key])
  return { rows: current?.rows ?? null, ready, error: current?.error ?? null,
    pending: args.active && !args.blocked && !ready && current?.error == null, loaded: current?.loaded ?? 0, cancel, retry, replaceRow }
}
