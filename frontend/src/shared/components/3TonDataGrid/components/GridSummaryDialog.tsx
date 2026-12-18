import { ThreeTonActionBar } from 'shared/components/ThreeTonActionBar';
import { ThreeTonButton } from 'shared/components/ThreeTonButton';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material'
import { useId, useState } from 'react'
import { FilterTextField } from 'shared/components/filters'
import { type GridAggregate } from '../types'
import { normalizeText } from '../utils/filtering'

export interface GridSummaryColumn {
  id: string
  header: string
  aggregate: GridAggregate
  allowedAggregates: readonly GridAggregate[]
  visible: boolean
}

interface GridSummaryDialogProps {
  columns: readonly GridSummaryColumn[]
  scopeDescription: string
  onApply: (aggregates: Readonly<Record<string, GridAggregate>>) => void
  onClose: () => void
}

const LABELS: Readonly<Record<GridAggregate, string>> = {
  none: 'Nenhum',
  sum: 'Soma',
  avg: 'Média',
  min: 'Mínimo',
  max: 'Máximo',
  count: 'Valores preenchidos',
  countAll: 'Quantidade de registros',
}

/** Montado ao abrir para manter as escolhas como rascunho até Aplicar. */
export function GridSummaryDialog({ columns, scopeDescription, onApply, onClose }: GridSummaryDialogProps) {
  const id = useId()
  const [filter, setFilter] = useState('')
  const [draft, setDraft] = useState<Record<string, GridAggregate>>(
    () => Object.fromEntries(columns.map((column) => [column.id, column.aggregate])),
  )
  const term = normalizeText(filter.trim())
  const filteredColumns = columns.filter((column) => normalizeText(column.header).includes(term))

  return (
    <Dialog open onClose={onClose} aria-labelledby={`${id}-title`} aria-describedby={`${id}-description`} maxWidth="sm" fullWidth>
      <DialogTitle id={`${id}-title`}>Sumários das colunas</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={1.5}>
          <Typography id={`${id}-description`} variant="body2" color="text.secondary">
            Escolha o cálculo que deseja mostrar no rodapé de cada coluna. Use Nenhum para removê-lo.
          </Typography>
          <Typography variant="body2">{scopeDescription}</Typography>
          <FilterTextField
            label="Filtrar colunas"
            autoFocus
            value={filter}
            onChange={(event) => { setFilter(event.target.value) }}
          />
          {filteredColumns.length === 0 && (
            <Typography variant="body2" color="text.secondary" role="status">
              Nenhuma coluna encontrada.
            </Typography>
          )}
          {filteredColumns.map((column) => (
            <TextField
              key={column.id}
              select
              size="small"
              fullWidth
              label={`Sumário de ${column.header}`}
              value={draft[column.id] ?? column.aggregate}
              helperText={column.visible ? undefined : 'Coluna oculta: o sumário aparece quando ela estiver visível.'}
              onChange={(event) => {
                const aggregate = column.allowedAggregates.find((option) => option === event.target.value)
                if (aggregate !== undefined) setDraft((previous) => ({ ...previous, [column.id]: aggregate }))
              }}
            >
              {column.allowedAggregates.map((aggregate) => (
                <MenuItem key={aggregate} value={aggregate}>{LABELS[aggregate]}</MenuItem>
              ))}
            </TextField>
          ))}
        </Stack>
      </DialogContent>
      <ThreeTonActionBar>
        <ThreeTonButton action="cancel" onClick={onClose}>Cancelar</ThreeTonButton>
        <ThreeTonButton action="apply" onClick={() => {
          onApply(Object.fromEntries(columns.map((column) => [column.id, draft[column.id] ?? column.aggregate])))
        }}>
          Aplicar
        </ThreeTonButton>
      </ThreeTonActionBar>
    </Dialog>
  )
}
