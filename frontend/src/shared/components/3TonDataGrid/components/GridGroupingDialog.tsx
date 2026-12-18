import { ThreeTonActionBar } from 'shared/components/ThreeTonActionBar';
import { ThreeTonButton } from 'shared/components/ThreeTonButton';
import { useId, useState } from 'react'
import { Alert, Box, Checkbox, Dialog, DialogContent, DialogTitle, FormControlLabel, Stack, Typography } from '@mui/material'
import { FilterTextField } from 'shared/components/filters'
import { normalizeText } from '../utils/filtering'

export interface GridGroupingColumn { id: string; header: string }
interface GridGroupingDialogProps {
  columns: readonly GridGroupingColumn[]
  groupBy: readonly string[]
  unavailableReason: string | null
  blocked: boolean
  pending: boolean
  progress?: { loaded: number; total: number }
  errorMessage: string | null
  onToggle: (columnId: string) => void
  onClear: () => void
  onExpandAll: () => void
  onCollapseAll: () => void
  onCancelLoading: () => void
  onRetry: () => void
  onClose: () => void
}

/** Configuração compartilhada; não busca dados nem executa ações da tela. */
export function GridGroupingDialog(props: GridGroupingDialogProps) {
  const id = useId()
  const [filter, setFilter] = useState('')
  const term = normalizeText(filter.trim())
  const columns = props.columns.filter((column) => normalizeText(column.header).includes(term))
  const unavailable = props.unavailableReason !== null
  const canExpand = !unavailable && !props.blocked && !props.pending && !props.errorMessage && props.groupBy.length > 0
  return <Dialog open fullWidth maxWidth="sm" aria-labelledby={`${id}-title`} aria-describedby={`${id}-description`}
    onClose={(_event, reason) => { if (reason !== 'escapeKeyDown') props.onClose() }}
    onKeyDown={(event) => {
      if (event.key === 'F1' || event.nativeEvent.isComposing) return
      if (event.key === 'F5') { event.preventDefault(); event.stopPropagation(); return }
      if (event.key !== 'Escape' || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      event.preventDefault(); event.stopPropagation()
      if (!event.repeat) props.onClose()
    }}>
    <DialogTitle id={`${id}-title`}>Agrupar colunas</DialogTitle>
    <DialogContent dividers>
      <Stack spacing={1.5}>
        <Typography id={`${id}-description`} variant="body2" color="text.secondary">
          Marque as colunas para agrupar os registros. A última escolhida será o primeiro nível.
        </Typography>
        {props.unavailableReason && <Alert severity="info">{props.unavailableReason}</Alert>}
        {props.pending && <Alert severity="info">{props.progress
          ? `Carregando todo o resultado para agrupar: ${props.progress.loaded} de ${props.progress.total}.`
          : 'Carregando todo o resultado para agrupar…'}</Alert>}
        {props.errorMessage && <Alert severity="warning">{props.errorMessage}</Alert>}
        {props.blocked && !props.pending && !props.errorMessage && !unavailable
          && <Alert severity="info">Aguarde a consulta ou operação em andamento antes de alterar o agrupamento.</Alert>}
        <FilterTextField label="Filtrar colunas" autoFocus value={filter}
          onChange={(event) => { setFilter(event.target.value) }} />
        <Box sx={{ display: 'flex', flexDirection: 'column' }}>
          {columns.map((column) => {
            const level = props.groupBy.indexOf(column.id)
            return <FormControlLabel key={column.id}
              control={<Checkbox size="small" checked={level >= 0}
                disabled={unavailable || props.blocked || props.pending || props.errorMessage !== null && level < 0}
                slotProps={{ input: { 'aria-label': column.header } }} onChange={() => { props.onToggle(column.id) }} />}
              label={<Typography component="span" variant="body2">{column.header}
                {level >= 0 && <Typography component="span" variant="caption" color="text.secondary" sx={{ ml: 1 }}>{level + 1}º nível</Typography>}
              </Typography>} />
          })}
          {columns.length === 0 && <Typography variant="body2" color="text.secondary">Nenhuma coluna encontrada.</Typography>}
        </Box>
      </Stack>
    </DialogContent>
    <ThreeTonActionBar>
      <ThreeTonButton action="custom" disabled={props.blocked || props.groupBy.length === 0} onClick={props.onClear}>Limpar Agrupamento</ThreeTonButton>
      <ThreeTonButton action="custom" disabled={!canExpand} onClick={props.onExpandAll}>Expandir todos</ThreeTonButton>
      <ThreeTonButton action="custom" disabled={!canExpand} onClick={props.onCollapseAll}>Recolher todos</ThreeTonButton>
      {props.pending && <ThreeTonButton action="custom" onClick={props.onCancelLoading}>Cancelar carregamento</ThreeTonButton>}
      {!props.pending && props.errorMessage && !unavailable && <ThreeTonButton action="custom" disabled={props.blocked} onClick={props.onRetry}>Tentar novamente</ThreeTonButton>}
      <ThreeTonButton action="close" onClick={props.onClose}>Fechar</ThreeTonButton>
    </ThreeTonActionBar>
  </Dialog>
}
