import { CheckBox, CheckBoxOutlineBlank } from '@mui/icons-material'
import { Box } from '@mui/material'
import { type ReactNode } from 'react'
import { NULL_DISPLAY } from '../defaults'
import { getCellText, type ResolvedColumn } from '../utils/columns'
import { formatValueText, isEmptyValue } from '../utils/formatting'

const SAFE_IMAGE_URL = /^(https?:|blob:|data:image\/|\/)/i

/**
 * Conteúdo padrão por tipo. Nunca renderiza HTML: células com HTML exigem
 * sanitização explícita na tela, via `format`.
 */
export function renderCellContent<TRow>(
  value: unknown,
  row: TRow,
  column: ResolvedColumn<TRow>,
): ReactNode {
  if (column.def.format) return column.def.format(value, row)
  if (isEmptyValue(value)) {
    return (
      <Box component="span" sx={{ color: 'text.disabled' }}>
        {NULL_DISPLAY}
      </Box>
    )
  }
  if (column.valueType === 'boolean') {
    const checked = value === true || value === 'S' || value === 1
    const Icon = checked ? CheckBox : CheckBoxOutlineBlank
    return (
      <Box
        component="span"
        role="img"
        aria-label={checked ? 'Sim' : 'Não'}
        sx={{ display: 'inline-flex', color: checked ? 'primary.main' : 'text.disabled' }}
      >
        <Icon sx={{ fontSize: 18 }} />
      </Box>
    )
  }
  if (column.valueType === 'image') {
    const src = typeof value === 'string' ? value : ''
    const alt = column.def.textValue ? column.def.textValue(value, row) : column.header
    if (!SAFE_IMAGE_URL.test(src)) return alt
    return (
      <Box
        component="img"
        src={src}
        alt={alt}
        loading="lazy"
        sx={{ maxHeight: 24, maxWidth: '100%', objectFit: 'contain' }}
      />
    )
  }
  if (column.def.textValue) return getCellText(row, column)
  return formatValueText(value, column.valueType, {
    decimals: column.def.decimals,
    enumOptions: column.def.enumOptions,
  })
}
