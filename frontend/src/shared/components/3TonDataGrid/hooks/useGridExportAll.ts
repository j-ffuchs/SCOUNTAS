import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { apresentarErro } from 'shared/erro/apresentarErro'
import { type GridExportAllRowsRequest, type GridExportProgress } from '../types'

type ExportState = { key: string; progress: GridExportProgress | null; error: string | null }

/** Nunca baixa resultados parciais ou de uma consulta abandonada. */
export function useGridExportAll<TRow>(contextKey: string, enabled: boolean) {
  const controller = useRef<AbortController | null>(null)
  const key = `${enabled ? 'enabled' : 'disabled'}:${contextKey}`
  const [state, setState] = useState<ExportState>({ key, progress: null, error: null })
  if (state.key !== key) setState({ key, progress: null, error: null })
  const cancel = useCallback(() => {
    controller.current?.abort()
    controller.current = null
    setState((current) => current.progress !== null || current.error !== null ? { ...current, progress: null, error: null } : current)
  }, [])

  useLayoutEffect(() => {
    return () => {
      controller.current?.abort()
      controller.current = null
    }
  }, [key])

  const run = async (
    loader: (request: GridExportAllRowsRequest) => Promise<readonly TRow[]>,
    request: Omit<GridExportAllRowsRequest, 'signal' | 'onProgress'>,
    onComplete: (rows: readonly TRow[]) => void,
  ) => {
    if (!enabled || controller.current) return
    if (!Number.isSafeInteger(request.totalRows) || request.totalRows < 1 || request.totalRows > 100000
      || request.totalRows * request.columnIds.length > 2000000) {
      setState({ key, progress: null, error: 'A exportação no navegador aceita até 100.000 registros e 2.000.000 de células. Refine os filtros e tente novamente.' })
      return
    }
    if (request.columnIds.length === 0) {
      setState({ key, progress: null, error: 'Nenhuma coluna exportável visível.' })
      return
    }
    const job = new AbortController()
    controller.current = job
    setState({ key, progress: { loaded: 0, total: request.totalRows }, error: null })
    try {
      const rows = await loader({
        ...request, signal: job.signal,
        onProgress(progress) {
          if (job.signal.aborted || controller.current !== job) return
          if (Number.isSafeInteger(progress.loaded) && Number.isSafeInteger(progress.total)
            && progress.loaded >= 0 && progress.loaded <= progress.total) {
            setState({ key, progress, error: null })
          }
        },
      })
      if (job.signal.aborted || controller.current !== job) return
      if (rows.length !== request.totalRows) throw new Error('A quantidade recebida mudou durante a exportação. Atualize a pesquisa e tente novamente.')
      onComplete(rows)
      setState({ key, progress: null, error: null })
    } catch (error) {
      if (!job.signal.aborted && controller.current === job) {
        setState({ key, progress: null, error: apresentarErro(error, 'Não foi possível carregar os registros para exportação.').mensagem })
      }
    } finally {
      if (controller.current === job) controller.current = null
    }
  }

  const isRunning = useCallback(() => controller.current !== null, [])
  return { ...state, busy: state.progress !== null, isRunning, run, cancel }
}
