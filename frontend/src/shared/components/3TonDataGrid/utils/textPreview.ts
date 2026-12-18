import { getCellValue, type ResolvedColumn } from './columns'

/** Só texto disponível muda a interação da célula; vazio mantém o fluxo normal. */
export function getTextPreviewText<TRow>(row: TRow, column: ResolvedColumn<TRow>): string | null {
  if (!column.def.textPreview) return null
  const value = getCellValue(row, column)
  return typeof value === 'string' && value.trim() !== '' ? value : null
}
