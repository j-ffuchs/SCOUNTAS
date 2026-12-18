import { Box, Button, Popover, Typography } from '@mui/material'
import { useEffect, useState, type KeyboardEvent } from 'react'
import { FilterContainer, FilterSelect, FilterTextField } from 'shared/components/filters'
import {
  type GridFilter,
  type GridFilterOperator,
  type GridLocateOperator,
} from '../types'
import { type ResolvedColumn } from '../utils/columns'
import {
  OPERATOR_LABELS,
  buildFilter,
  defaultOperatorFor,
  filterValueToInput,
  normalizeText,
  operatorNeedsValue,
  operatorsFor,
} from '../utils/filtering'

interface GridFilterEditorProps<TRow> {
  anchor: HTMLElement
  column: ResolvedColumn<TRow>
  mode: 'filter' | 'locate'
  initialText: string
  existing: GridFilter | undefined
  target: 'server' | 'local'
  locateOperator: GridLocateOperator
  applyOnBlur: boolean
  liveDebounceMs: number
  onLocateOperatorChange: (op: GridLocateOperator) => void
  onLocate: (text: string, includeCurrent: boolean) => boolean
  onApply: (filter: GridFilter) => void
  onClear: () => void
  onClose: () => void
}

const LOCATE_OPTIONS: readonly GridLocateOperator[] = ['contains', 'startsWith', 'equals']

function initialChoice<TRow>(column: ResolvedColumn<TRow>, typed: string): string {
  if (column.valueType === 'boolean') {
    const t = normalizeText(typed)
    return t.startsWith('s') ? 'Sim' : t.startsWith('n') ? 'Não' : ''
  }
  if (column.valueType === 'enum') {
    const t = normalizeText(typed)
    const match = column.def.enumOptions?.find((o) => normalizeText(o.label).startsWith(t))
    return match ? String(match.value) : ''
  }
  return typed
}

/**
 * Editor de filtro rápido/localizar aberto pelo cabeçalho ou ao digitar numa célula.
 * Enter aplica; Escape cancela sem disparar ação da linha.
 */
export function GridFilterEditor<TRow>(props: GridFilterEditorProps<TRow>) {
  const { anchor, column, mode, initialText, existing, target, onClose } = props
  const operators = operatorsFor(column.valueType, column.def.filterOperators)
  const [operator, setOperator] = useState<GridFilterOperator>(
    existing?.operator
      ?? defaultOperatorFor(column.valueType, column.def.filterOperators, column.def.defaultFilterOperator),
  )
  const [text, setText] = useState(() =>
    initialText !== ''
      ? initialChoice(column, initialText)
      : existing
        ? column.valueType === 'enum'
          ? String(existing.value ?? '')
          : filterValueToInput(existing.value, column.valueType)
        : '',
  )
  const [textTo, setTextTo] = useState(() =>
    existing?.valueTo !== undefined ? filterValueToInput(existing.valueTo, column.valueType) : '',
  )
  const [error, setError] = useState<string | null>(null)
  const [notFound, setNotFound] = useState(false)
  const isChoice = column.valueType === 'boolean' || column.valueType === 'enum'

  const { onLocate, onApply, liveDebounceMs } = props

  useEffect(() => {
    if (mode !== 'filter' || liveDebounceMs <= 0 || column.valueType !== 'text' || text === '') return
    const timer = setTimeout(() => {
      const result = buildFilter(column, operator, text)
      if (result.ok) onApply(result.filter)
    }, liveDebounceMs)
    return () => {
      clearTimeout(timer)
    }
  }, [mode, liveDebounceMs, column, operator, text, onApply])

  const apply = () => {
    const result = buildFilter(column, operator, text, textTo)
    if (!result.ok) {
      setError(result.error)
      return
    }
    onApply(result.filter)
    onClose()
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      e.stopPropagation()
      if (mode === 'locate') setNotFound(!onLocate(text, false))
      else apply()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      onClose()
    }
  }

  const title =
    mode === 'locate'
      ? `Localizar em ${column.header}`
      : `Filtrar ${column.header}${target === 'server' ? ' (servidor)' : ''}`

  const needsValue = operatorNeedsValue(operator)
  const placeholder =
    column.valueType === 'date'
      ? 'dd/mm/aaaa'
      : column.valueType === 'datetime'
        ? 'dd/mm/aaaa hh:mm'
        : undefined

  const choiceOptions =
    column.valueType === 'boolean'
      ? [
          { value: 'Sim', label: 'Sim' },
          { value: 'Não', label: 'Não' },
        ]
      : (column.def.enumOptions ?? []).map((o) => ({ value: String(o.value), label: o.label }))

  return (
    <Popover
      open
      anchorEl={anchor}
      onClose={(_, reason) => {
        if (reason === 'backdropClick' && props.applyOnBlur && mode === 'filter') apply()
        else onClose()
      }}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
      slotProps={{
        paper: {
          role: 'dialog',
          'aria-label': title,
          onKeyDown,
          sx: { p: 2, width: 300 },
        },
      }}
    >
      <FilterContainer sx={{ flexDirection: 'column', flexWrap: 'nowrap', alignItems: 'stretch' }}>
        <Typography variant="subtitle2" component="h2">
          {title}
        </Typography>
        {mode === 'locate' ? (
          <>
            <FilterSelect
              label="Critério"
              value={props.locateOperator}
              onChange={(e) => {
                const op = LOCATE_OPTIONS.find((o) => o === e.target.value)
                if (op) props.onLocateOperatorChange(op)
              }}
              slotProps={{ select: { native: true } }}
            >
              {LOCATE_OPTIONS.map((op) => (
                <option key={op} value={op}>
                  {OPERATOR_LABELS[op]}
                </option>
              ))}
            </FilterSelect>
            <FilterTextField
              label="Texto"
              autoFocus
              value={text}
              error={notFound}
              helperText={notFound ? 'Nenhuma ocorrência encontrada.' : 'Enter: próxima ocorrência · Esc: fechar'}
              onChange={(e) => {
                setText(e.target.value)
                setNotFound(e.target.value !== '' && !onLocate(e.target.value, true))
              }}
            />
          </>
        ) : (
          <>
            <FilterSelect
              label="Operador"
              value={operator}
              onChange={(e) => {
                const op = operators.find((o) => o === e.target.value)
                if (op) setOperator(op)
                setError(null)
              }}
              slotProps={{ select: { native: true } }}
            >
              {operators.map((op) => (
                <option key={op} value={op}>
                  {OPERATOR_LABELS[op]}
                </option>
              ))}
            </FilterSelect>
            {needsValue &&
              (isChoice ? (
                <FilterSelect
                  label="Valor"
                  autoFocus
                  value={text}
                  onChange={(e) => {
                    setText(e.target.value)
                    setError(null)
                  }}
                  slotProps={{ select: { native: true } }}
                >
                  <option value="">Selecione…</option>
                  {choiceOptions.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </FilterSelect>
              ) : (
                <FilterTextField
                  label={operator === 'between' ? 'De' : 'Valor'}
                  autoFocus
                  value={text}
                  placeholder={placeholder}
                  onChange={(e) => {
                    setText(e.target.value)
                    setError(null)
                  }}
                />
              ))}
            {needsValue && operator === 'between' && (
              <FilterTextField
                label="Até"
                value={textTo}
                placeholder={placeholder}
                onChange={(e) => {
                  setTextTo(e.target.value)
                  setError(null)
                }}
              />
            )}
            {error && (
              <Typography role="alert" variant="caption" color="error">
                {error}
              </Typography>
            )}
            {column.def.requiredFilter && target === 'server' && (
              <Typography variant="caption" color="text.secondary">
                Filtro obrigatório para esta consulta.
              </Typography>
            )}
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, justifyContent: 'flex-end' }}>
              {existing && (
                <Button
                  size="small"
                  color="inherit"
                  disabled={column.def.requiredFilter === true && target === 'server'}
                  onClick={() => {
                    props.onClear()
                    onClose()
                  }}
                >
                  Limpar
                </Button>
              )}
              <Button size="small" color="inherit" onClick={onClose}>
                Cancelar
              </Button>
              <Button size="small" variant="contained" onClick={apply}>
                Aplicar
              </Button>
            </Box>
          </>
        )}
      </FilterContainer>
    </Popover>
  )
}
