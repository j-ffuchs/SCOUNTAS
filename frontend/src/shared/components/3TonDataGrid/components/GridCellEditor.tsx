import { Box, Checkbox, InputBase, NativeSelect, Tooltip } from '@mui/material'
import { type KeyboardEvent } from 'react'
import { type ResolvedColumn } from '../utils/columns'
import { getEditorType, type EditDraft } from '../utils/editing'
import { visuallyHidden } from './styles'

interface GridCellEditorProps<TRow> {
  column: ResolvedColumn<TRow>
  value: EditDraft
  error: string | undefined
  autoFocus: boolean
  selectOnFocus?: boolean
  disabled: boolean
  onChange: (value: EditDraft) => void
  onKeyDown: (e: KeyboardEvent<HTMLElement>) => void
  onFocus: () => void
  onBlur: () => void
}

/** Editor inline escolhido pelo `valueType` da coluna. */
export function GridCellEditor<TRow>({
  column,
  value,
  error,
  autoFocus,
  selectOnFocus = true,
  disabled,
  onChange,
  onKeyDown,
  onFocus,
  onBlur,
}: GridCellEditorProps<TRow>) {
  const inputAttrs = { 'aria-label': `Editar ${column.header}`, 'aria-invalid': Boolean(error) }

  let editor
  const editorType = getEditorType(column)
  if (editorType === 'boolean') {
    editor = (
      <Checkbox
        size="small"
        checked={value === true}
        disabled={disabled}
        autoFocus={autoFocus}
        onChange={(_, checked) => {
          onChange(checked)
        }}
        onKeyDown={onKeyDown}
        onFocus={onFocus}
        slotProps={{ input: inputAttrs }}
        sx={{ p: 0.25, mx: 'auto' }}
      />
    )
  } else if (editorType === 'enum') {
    editor = (
      <NativeSelect
        value={typeof value === 'string' ? value : ''}
        disabled={disabled}
        autoFocus={autoFocus}
        onChange={(e) => {
          onChange(e.target.value)
        }}
        onKeyDown={onKeyDown}
        onFocus={onFocus}
        slotProps={{ input: inputAttrs }}
        sx={{ width: '100%', fontSize: 'inherit' }}
      >
        <option value="">—</option>
        {(column.def.enumOptions ?? []).map((o) => (
          <option key={String(o.value)} value={String(o.value)}>
            {o.label}
          </option>
        ))}
      </NativeSelect>
    )
  } else {
    editor = (
      <InputBase
        value={typeof value === 'string' ? value : ''}
        disabled={disabled}
        autoFocus={autoFocus}
        onChange={(e) => {
          onChange(e.target.value)
        }}
        onKeyDown={onKeyDown}
        onFocus={(e) => {
          if (selectOnFocus) e.target.select()
          else e.target.setSelectionRange(e.target.value.length, e.target.value.length)
          onFocus()
        }}
        placeholder={editorType === 'date' ? 'dd/mm/aaaa' : undefined}
        slotProps={{ input: { ...inputAttrs, inputMode: editorType === 'currency' ? 'decimal' : undefined } }}
        sx={(theme) => ({
          width: '100%',
          fontSize: 'inherit',
          px: 0.5,
          border: `1px solid ${error ? theme.palette.error.main : theme.palette.primary.main}`,
          borderRadius: 0.5,
          bgcolor: 'background.paper',
          '& input': { textAlign: column.align, py: 0.25 },
        })}
      />
    )
  }

  return (
    <Tooltip title={error ?? ''} open={Boolean(error)} placement="bottom-start" arrow>
      <Box data-grid-cell-editor sx={{ display: 'flex', width: '100%' }} onBlur={(event) => {
        if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return
        onBlur()
      }}>
        {editor}
        {error && (
          <Box component="span" role="alert" sx={visuallyHidden}>
            {`${column.header}: ${error}`}
          </Box>
        )}
      </Box>
    </Tooltip>
  )
}
