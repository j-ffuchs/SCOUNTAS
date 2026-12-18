import { useCallback } from 'react'
import { type GridExportProvider } from '../types'
import { type ResolvedColumn } from '../utils/columns'
import { buildExportData, buildExportFileName, downloadFile } from '../utils/export'

interface UseGridExportArgs {
  providers: readonly GridExportProvider[]
  fileName: string
  title: string
  notify: (message: string, severity: 'success' | 'error' | 'warning') => void
}

/** Exportação local das linhas informadas, respeitando ordem e visibilidade das colunas. */
export function useGridExport<TRow>({ providers, fileName, title, notify }: UseGridExportArgs) {
  return useCallback(
    (
      providerId: string,
      rows: readonly TRow[],
      columns: readonly ResolvedColumn<TRow>[],
      includeHeaders: boolean,
    ) => {
      const provider = providers.find((p) => p.id === providerId)
      if (!provider) {
        notify('Formato de exportação indisponível.', 'error')
        return false
      }
      if (rows.length === 0) {
        notify('Nenhuma linha para exportar.', 'warning')
        return false
      }
      try {
        const data = buildExportData(title, rows, columns, includeHeaders)
        if (data.columns.length === 0) {
          notify('Nenhuma coluna exportável visível.', 'warning')
          return false
        }
        downloadFile(
          provider.build(data),
          buildExportFileName(fileName, provider.extension),
          provider.mimeType,
        )
        notify(`${rows.length} linha(s) exportada(s).`, 'success')
        return true
      } catch (error) {
        notify(error instanceof Error ? error.message : 'Falha ao exportar.', 'error')
        return false
      }
    },
    [providers, fileName, title, notify],
  )
}
