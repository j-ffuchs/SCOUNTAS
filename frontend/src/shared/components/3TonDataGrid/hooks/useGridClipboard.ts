import { useCallback } from 'react'
import { type ResolvedColumn } from '../utils/columns'
import { cellClipboardText, rowsClipboardText, writeClipboardText } from '../utils/clipboard'

interface UseGridClipboardArgs {
  enabled: boolean
  notify: (message: string, severity: 'success' | 'error' | 'warning') => void
}

/** Cópia de célula/linhas usando somente colunas visíveis e copiáveis. */
export function useGridClipboard<TRow>({ enabled, notify }: UseGridClipboardArgs) {
  const copy = useCallback(
    async (text: string, successMessage: string) => {
      if (!enabled) {
        notify('Cópia não permitida nesta tela.', 'warning')
        return
      }
      try {
        await writeClipboardText(text)
        notify(successMessage, 'success')
      } catch (error) {
        notify(error instanceof Error ? error.message : 'Falha ao copiar.', 'error')
      }
    },
    [enabled, notify],
  )

  const copyCell = useCallback(
    (row: TRow, column: ResolvedColumn<TRow>) => {
      if (!column.copyable) {
        notify('Esta coluna não permite cópia.', 'warning')
        return Promise.resolve()
      }
      return copy(cellClipboardText(row, column), 'Célula copiada.')
    },
    [copy, notify],
  )

  const copyRows = useCallback(
    (
      rows: readonly TRow[],
      columns: readonly ResolvedColumn<TRow>[],
      includeHeaders: boolean,
      label: string,
    ) => {
      if (rows.length === 0) {
        notify('Nenhuma linha para copiar.', 'warning')
        return Promise.resolve()
      }
      return copy(rowsClipboardText(rows, columns, includeHeaders), label)
    },
    [copy, notify],
  )

  return { copyCell, copyRows }
}
