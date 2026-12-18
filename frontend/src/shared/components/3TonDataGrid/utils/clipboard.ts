import { getCellText, getCellValue, type ResolvedColumn } from './columns'
import { isEmptyValue } from './formatting'

function flat(text: string): string {
  return text.replace(/[\t\r\n]+/g, ' ')
}

export function cellClipboardText<TRow>(row: TRow, column: ResolvedColumn<TRow>): string {
  return isEmptyValue(getCellValue(row, column)) ? '' : getCellText(row, column)
}

/** Linhas separadas por quebra de linha; colunas por TAB (colável no Excel). */
export function rowsClipboardText<TRow>(
  rows: readonly TRow[],
  columns: readonly ResolvedColumn<TRow>[],
  includeHeaders: boolean,
): string {
  const copyable = columns.filter((c) => c.copyable)
  const lines: string[] = []
  if (includeHeaders) lines.push(copyable.map((c) => flat(c.header)).join('\t'))
  for (const row of rows) {
    lines.push(copyable.map((c) => flat(cellClipboardText(row, c))).join('\t'))
  }
  return lines.join('\r\n')
}

export { writeClipboardText } from 'shared/utils/clipboard'
