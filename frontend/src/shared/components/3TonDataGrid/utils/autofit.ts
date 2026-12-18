import { AUTO_FIT_PADDING, AUTO_FIT_SAMPLE_SIZE } from '../defaults'
import { clampWidth, getCellText, type ResolvedColumn } from './columns'

type TextMeasurer = (text: string, bold: boolean) => number
const DEFAULT_FONT = '13px "Inter", "Roboto", "Helvetica", "Arial", sans-serif'

export interface AutoFitMeasurement {
  id: string
  floor: number
  width: number
}

let cachedMeasurer: { font: string; measure: TextMeasurer } | null = null

export function getAutoFitFont(element?: HTMLElement | null): string {
  if (!element) return DEFAULT_FONT
  const { fontSize, fontFamily } = getComputedStyle(element)
  return fontSize && fontFamily ? `${fontSize} ${fontFamily}` : DEFAULT_FONT
}

/**
 * Mede texto com OffscreenCanvas quando disponível (Chromium/Delphi e
 * navegadores modernos); caso contrário, usa estimativa por caractere.
 */
function getMeasurer(font: string): TextMeasurer {
  if (cachedMeasurer?.font === font) return cachedMeasurer.measure
  const ctx = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(1, 1).getContext('2d')
    : typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null
  const measure: TextMeasurer = ctx
    ? (text, bold) => {
        ctx.font = bold ? `600 ${font}` : font
        return ctx.measureText(text).width
      }
    : (text, bold) => text.length * (bold ? 7.6 : 7.2)
  cachedMeasurer = { font, measure }
  return measure
}

function measureHeader<TRow>(column: ResolvedColumn<TRow>, font: string) {
  const label = getMeasurer(font)(column.header, true) + 44 + AUTO_FIT_PADDING
  const customWidth = column.def.format && !column.def.textValue ? column.def.width ?? 0 : 0
  return clampWidth(column, Math.max(label, customWidth))
}

export function computeAutoFitWidth<TRow>(
  column: ResolvedColumn<TRow>,
  rows: readonly TRow[],
  font = DEFAULT_FONT,
  headerWidth = measureHeader(column, font),
): number {
  const measure = getMeasurer(font)
  let max = headerWidth
  const sampleSize = Math.min(rows.length, AUTO_FIT_SAMPLE_SIZE)
  for (let i = 0; i < sampleSize; i++) {
    const index = Math.floor(i * rows.length / sampleSize)
    const text = String(getCellText(rows[index], column) ?? '').slice(0, 1000)
    const width = measure(text, false) + AUTO_FIT_PADDING
    if (width > max) max = width
    if (max >= column.maxWidth) break
  }
  return clampWidth(column, max)
}

export function measureAutoFitColumns<TRow>(
  columns: readonly ResolvedColumn<TRow>[],
  rows: readonly TRow[],
  font = DEFAULT_FONT,
): AutoFitMeasurement[] {
  return columns.map((column) => {
    const floor = measureHeader(column, font)
    return { id: column.id, floor, width: computeAutoFitWidth(column, rows, font, floor) }
  })
}

export function fitMeasuredColumns(measured: readonly AutoFitMeasurement[], availableWidth: number): Record<string, number> {
  const minimum = measured.reduce((sum, column) => sum + column.floor, 0)
  const preferred = measured.reduce((sum, column) => sum + column.width, 0)
  const ratio = preferred <= availableWidth || preferred === minimum ? 1
    : Math.max(0, (availableWidth - minimum) / (preferred - minimum))
  return Object.fromEntries(measured.map(({ id, floor, width }) => [id, floor + Math.floor((width - floor) * ratio)]))
}

export function computeAutoFitWidths<TRow>(
  columns: readonly ResolvedColumn<TRow>[],
  rows: readonly TRow[],
  availableWidth = Infinity,
  font = DEFAULT_FONT,
): Record<string, number> {
  return fitMeasuredColumns(measureAutoFitColumns(columns, rows, font), availableWidth)
}
