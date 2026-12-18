import { getCellValue, type ResolvedColumn } from './columns'
import {
  formatDatePtBR,
  isEmptyValue,
  parseDatePtBR,
  parseNumberPtBR,
  toDate,
  toNumber,
} from './formatting'
import { isDateType, isNumericType } from './filtering'

export type EditDraft = string | boolean

export type ParseEditResult = { ok: true; value: unknown } | { ok: false; error: string }

export function getEditorType<TRow>(column: ResolvedColumn<TRow>) {
  return column.def.editorType ?? column.valueType
}
export function getEditValue<TRow>(row: TRow, column: ResolvedColumn<TRow>): unknown {
  return column.def.getEditValue ? column.def.getEditValue(row) : getCellValue(row, column)
}

export function toEditDraft<TRow>(row: TRow, column: ResolvedColumn<TRow>): EditDraft {
  const value = getEditValue(row, column), type = getEditorType(column)
  if (type === 'boolean') return value === true || value === 'S' || value === 1
  if (isEmptyValue(value)) return ''
  if (isNumericType(type)) {
    // Oracle fornece decimais como strings: o editor preserva todos os dígitos.
    if (typeof value === 'string' && /^-?\d+(?:[.,]\d+)?$/.test(value.trim()))
      return value.trim().replace('.', ',')
    const n = toNumber(value)
    return n === null ? '' : String(n).replace('.', ',')
  }
  if (isDateType(type)) {
    const d = toDate(value)
    return d ? formatDatePtBR(d, type === 'datetime') : ''
  }
  return typeof value === 'string' || typeof value === 'number' ? String(value) : ''
}

function defaultParse<TRow>(draft: EditDraft, column: ResolvedColumn<TRow>): ParseEditResult {
  if (typeof draft === 'boolean') return { ok: true, value: draft }
  const text = draft.trim(), type = getEditorType(column)
  if (type === 'boolean') return { ok: true, value: text === 'true' }
  if (text === '') return { ok: true, value: null }
  if (isNumericType(type)) {
    const n = parseNumberPtBR(text)
    if (n === null) return { ok: false, error: 'Número inválido.' }
    if (type === 'integer' && !Number.isInteger(n)) {
      return { ok: false, error: 'Informe um número inteiro.' }
    }
    return { ok: true, value: n }
  }
  if (isDateType(type)) {
    const key = parseDatePtBR(text, type === 'datetime')
    return key === null ? { ok: false, error: 'Data inválida.' } : { ok: true, value: key }
  }
  if (type === 'enum') {
    const option = column.def.enumOptions?.find((o) => String(o.value) === text)
    return option ? { ok: true, value: option.value } : { ok: false, error: 'Opção inválida.' }
  }
  return { ok: true, value: draft }
}

/** Converte e valida o rascunho usando `parseEditValue`/`validateEditValue` da coluna. */
export function parseEditDraft<TRow>(
  draft: EditDraft,
  row: TRow,
  column: ResolvedColumn<TRow>,
): ParseEditResult {
  let result: ParseEditResult
  if (column.def.parseEditValue) {
    try {
      result = { ok: true, value: column.def.parseEditValue(draft, row) }
    } catch (error) {
      result = { ok: false, error: error instanceof Error ? error.message : 'Valor inválido.' }
    }
  } else {
    result = defaultParse(draft, column)
  }
  if (!result.ok) return result
  const message = column.def.validateEditValue?.(result.value, row) ?? null
  return message ? { ok: false, error: message } : result
}

export function sameValue(a: unknown, b: unknown): boolean {
  if (isEmptyValue(a) && isEmptyValue(b)) return true
  if (a instanceof Date || b instanceof Date) {
    return toDate(a)?.getTime() === toDate(b)?.getTime()
  }
  return Object.is(a, b)
}
