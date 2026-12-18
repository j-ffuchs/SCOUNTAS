import { type GridExportCell, type GridExportData, type GridExportProvider } from '../types'
import { getCellText, getCellValue, type ResolvedColumn } from './columns'
import { formatNumberForExport, isEmptyValue, toNumber } from './formatting'
import { isNumericType } from './filtering'
import { XLSX_EXPORT_PROVIDER } from './xlsx'

export function buildExportData<TRow>(
  title: string,
  rows: readonly TRow[],
  columns: readonly ResolvedColumn<TRow>[],
  includeHeaders: boolean,
): GridExportData {
  const exportable = columns.filter((c) => c.exportable)
  return {
    title,
    includeHeaders,
    columns: exportable.map((c) => ({ id: c.id, header: c.header, valueType: c.valueType })),
    rows: rows.map((row) =>
      exportable.map<GridExportCell>((c) => {
        const raw = getCellValue(row, c)
        return {
          raw,
          valueType: c.valueType,
          text: isEmptyValue(raw) ? '' : getCellText(row, c),
        }
      }),
    ),
  }
}

const FORMULA_PREFIX = /^[=+\-@\t\r]/

/** Evita CSV/formula injection em textos não confiáveis. */
export function neutralizeFormula(text: string): string {
  return FORMULA_PREFIX.test(text) ? `'${text}` : text
}

function csvCellText(cell: GridExportCell): string {
  if (isNumericType(cell.valueType)) {
    const n = toNumber(cell.raw)
    if (n !== null) return formatNumberForExport(n)
  }
  return neutralizeFormula(cell.text)
}

function quoteCsv(text: string, separator: string): string {
  if (text.includes(separator) || /["\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`
  }
  return text
}

/** CSV compatível com Excel pt-BR: `;`, CRLF e BOM UTF-8. */
export function toCsv(data: GridExportData, separator = ';'): string {
  const lines: string[] = []
  if (data.includeHeaders) {
    lines.push(
      data.columns.map((c) => quoteCsv(neutralizeFormula(c.header), separator)).join(separator),
    )
  }
  for (const row of data.rows) {
    lines.push(row.map((cell) => quoteCsv(csvCellText(cell), separator)).join(separator))
  }
  return `\uFEFF${lines.join('\r\n')}`
}

function flat(text: string): string {
  return text.replace(/[\t\r\n]+/g, ' ')
}

/** Texto separado por tabulação (mesmo formato da área de transferência). */
export function toTsv(data: GridExportData): string {
  const lines: string[] = []
  if (data.includeHeaders) lines.push(data.columns.map((c) => flat(c.header)).join('\t'))
  for (const row of data.rows) lines.push(row.map((cell) => flat(cell.text)).join('\t'))
  return lines.join('\r\n')
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function toHtml(data: GridExportData): string {
  const head = data.includeHeaders
    ? `<thead><tr>${data.columns.map((c) => `<th>${escapeHtml(c.header)}</th>`).join('')}</tr></thead>`
    : ''
  const body = data.rows
    .map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell.text)}</td>`).join('')}</tr>`)
    .join('\n')
  return [
    '<!DOCTYPE html>',
    '<html lang="pt-BR"><head><meta charset="utf-8">',
    `<title>${escapeHtml(data.title)}</title></head><body>`,
    `<table border="1">${head}<tbody>\n${body}\n</tbody></table>`,
    '</body></html>',
  ].join('\n')
}

function xmlColumnNames(data: GridExportData): string[] {
  const bases = data.columns.map((column, index) => {
    const name = column.header
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .replace(/[^A-Za-z0-9_]+/g, '_')
      .replace(/^_+|_+$/g, '')
    if (!name) return `campo_${index + 1}`
    return /^[A-Za-z_]/.test(name) && !/^xml/i.test(name) ? name : `campo_${name}`
  })
  // Reserva os títulos existentes para um sufixo não tomar o nome de outra coluna.
  const reserved = new Set(bases)
  const used = new Set<string>()
  const suffixes = new Map<string, number>()
  return bases.map((base) => {
    let name = base
    let suffix = suffixes.get(base) ?? 2
    if (used.has(name)) {
      do {
        name = `${base}_${suffix++}`
      } while (used.has(name) || reserved.has(name))
    }
    suffixes.set(base, suffix)
    used.add(name)
    return name
  })
}

export function toXml(data: GridExportData): string {
  const names = xmlColumnNames(data)
  const rows = data.rows
    .map(
      (row) =>
        `  <row>${row
          .map((cell, i) => {
            const name = names[i]
            return `<${name}>${escapeHtml(cell.text)}</${name}>`
          })
          .join('')}</row>`,
    )
    .join('\n')
  return `<?xml version="1.0" encoding="UTF-8"?>\n<rows title="${escapeHtml(data.title)}">\n${rows}\n</rows>`
}

export const DEFAULT_EXPORT_PROVIDERS: readonly GridExportProvider[] = [
  {
    id: 'csv',
    label: 'CSV (Excel)',
    extension: 'csv',
    mimeType: 'text/csv;charset=utf-8',
    build: (data) => toCsv(data),
  },
  {
    id: 'txt',
    label: 'Texto (TAB)',
    extension: 'txt',
    mimeType: 'text/plain;charset=utf-8',
    build: toTsv,
  },
  {
    id: 'html',
    label: 'HTML',
    extension: 'html',
    mimeType: 'text/html;charset=utf-8',
    build: toHtml,
  },
  {
    id: 'xml',
    label: 'XML',
    extension: 'xml',
    mimeType: 'application/xml;charset=utf-8',
    build: toXml,
  },
  XLSX_EXPORT_PROVIDER,
]

const pad = (n: number) => String(n).padStart(2, '0')

/** Nome de arquivo seguro: `base_AAAAMMDD_HHMMSS.ext`. */
export function buildExportFileName(base: string, extension: string, now = new Date()): string {
  const safe =
    base
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .replace(/[^A-Za-z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 80) || 'exportacao'
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  return `${safe}_${stamp}.${extension.replace(/[^A-Za-z0-9]/g, '')}`
}

export function downloadFile(content: string | Blob, fileName: string, mimeType: string) {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  anchor.rel = 'noopener'
  try {
    document.body.appendChild(anchor)
    anchor.click()
  } finally {
    anchor.remove()
    setTimeout(() => {
      URL.revokeObjectURL(url)
    }, 0)
  }
}
