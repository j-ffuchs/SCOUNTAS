import { ArrowDownward, ArrowUpward, PushPin, PushPinOutlined } from '@mui/icons-material'
import {
  Box,
  Button,
  Checkbox,
  FormControlLabel,
  IconButton,
  List,
  ListItem,
  Popover,
  Tooltip,
  Typography,
} from '@mui/material'
import { type GridPinned } from '../types'
import { type ResolvedColumn } from '../utils/columns'
import { type GridColumnState } from '../utils/grid-state'

interface GridColumnsPanelProps<TRow> {
  anchor: HTMLElement | null
  columns: readonly GridColumnState[]
  columnsById: ReadonlyMap<string, ResolvedColumn<TRow>>
  onClose: () => void
  onToggle: (id: string, visible: boolean) => void
  onMove: (id: string, delta: number) => void
  onPin: (id: string, pinned: GridPinned | null) => void
  onShowAll: () => void
  onRestoreDefault: () => void
}

/** Painel de seleção rápida de colunas (equivalente ao ColumnsQuickCustomization). */
export function GridColumnsPanel<TRow>({
  anchor,
  columns,
  columnsById,
  onClose,
  onToggle,
  onMove,
  onPin,
  onShowAll,
  onRestoreDefault,
}: GridColumnsPanelProps<TRow>) {
  return (
    <Popover
      open={anchor !== null}
      anchorEl={anchor}
      onClose={onClose}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
      transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      slotProps={{ paper: { role: 'dialog', 'aria-label': 'Colunas', sx: { width: 340 } } }}
    >
      <Typography variant="subtitle2" component="h2" sx={{ px: 2, pt: 1.5 }}>
        Colunas
      </Typography>
      <List dense sx={{ maxHeight: 420, overflow: 'auto' }}>
        {columns.map((state, index) => {
          const column = columnsById.get(state.id)
          if (!column) return null
          return (
            <ListItem
              key={state.id}
              disablePadding
              sx={{ pl: 1, pr: 0.5 }}
              secondaryAction={
                <Box sx={{ display: 'flex' }}>
                  <Tooltip title={state.pinned ? 'Desafixar' : 'Fixar à esquerda'}>
                    <IconButton
                      size="small"
                      aria-label={`${state.pinned ? 'Desafixar' : 'Fixar'} coluna ${column.header}`}
                      aria-pressed={state.pinned !== null}
                      onClick={() => {
                        onPin(state.id, state.pinned ? null : 'left')
                      }}
                    >
                      {state.pinned ? <PushPin fontSize="small" /> : <PushPinOutlined fontSize="small" />}
                    </IconButton>
                  </Tooltip>
                  <IconButton
                    size="small"
                    aria-label={`Mover coluna ${column.header} para cima`}
                    disabled={!column.reorderable || index === 0}
                    onClick={() => {
                      onMove(state.id, -1)
                    }}
                  >
                    <ArrowUpward fontSize="small" />
                  </IconButton>
                  <IconButton
                    size="small"
                    aria-label={`Mover coluna ${column.header} para baixo`}
                    disabled={!column.reorderable || index === columns.length - 1}
                    onClick={() => {
                      onMove(state.id, 1)
                    }}
                  >
                    <ArrowDownward fontSize="small" />
                  </IconButton>
                </Box>
              }
            >
              <FormControlLabel
                sx={{ flex: 1, mr: 14, minWidth: 0 }}
                control={
                  <Checkbox
                    size="small"
                    checked={state.visible}
                    disabled={!column.hideable}
                    onChange={(_, checked) => {
                      onToggle(state.id, checked)
                    }}
                  />
                }
                label={
                  <Typography variant="body2" noWrap title={column.header}>
                    {column.header}
                  </Typography>
                }
              />
            </ListItem>
          )
        })}
      </List>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', px: 1, pb: 1 }}>
        <Button size="small" onClick={onShowAll}>
          Mostrar todas
        </Button>
        <Button size="small" color="inherit" onClick={onRestoreDefault}>
          Restaurar padrão
        </Button>
      </Box>
    </Popover>
  )
}
