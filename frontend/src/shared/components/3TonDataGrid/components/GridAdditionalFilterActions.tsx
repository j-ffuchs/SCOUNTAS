import { ThreeTonActionBar } from 'shared/components/ThreeTonActionBar';
import { ThreeTonButton } from 'shared/components/ThreeTonButton';
import { FilterAltOffOutlined, Tune } from '@mui/icons-material'
import { Box, Button, Dialog, DialogContent, DialogTitle, IconButton, Tooltip } from '@mui/material'
import { useId, useRef, useState } from 'react'
import { type GridAdditionalFilters } from '../types'

interface Props {
  filters: GridAdditionalFilters
  disabled: boolean
  canChange: () => boolean
  resetPage: () => void
}

export function GridAdditionalFilterActions({ filters, disabled, canChange, resetPage }: Props) {
  const [dialogOpen, setDialogOpen] = useState(false)
  const openButton = useRef<HTMLButtonElement>(null)
  const id = useId()
  const dialog = filters.dialog
  const open = dialog ? dialogOpen : filters.open
  const dialogId = dialog ? id : filters.dialogId
  const active = filters.activeCount > 0
  const controlsDisabled = disabled || filters.disabled
  const close = () => setDialogOpen(false)

  return <>
    <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
      <Button ref={openButton} size="small" startIcon={<Tune />} disabled={controlsDisabled}
        color="primary" variant={active ? 'outlined' : 'text'} aria-haspopup="dialog"
        aria-expanded={open} aria-controls={open ? dialogId : undefined}
        onClick={() => {
          if (!canChange()) return
          if (filters.onOpen) filters.onOpen()
          else setDialogOpen(true)
        }}>
        {active ? `Filtros (${filters.activeCount})` : 'Filtros'}
      </Button>
      {active && <Tooltip title="Limpar filtros">
        <Box component="span" sx={{ display: 'inline-flex' }}>
          <IconButton size="small" aria-label="Limpar filtros" disabled={controlsDisabled}
            onClick={() => {
              if (!canChange()) return
              openButton.current?.focus()
              resetPage()
              filters.onClear()
            }}>
            <FilterAltOffOutlined fontSize="small" />
          </IconButton>
        </Box>
      </Tooltip>}
    </Box>
    {dialog && dialogOpen && <Dialog open fullWidth maxWidth="sm" onClose={close} aria-labelledby={`${id}-title`}
      slotProps={{ paper: { id } }}>
      <DialogTitle id={`${id}-title`}>{dialog.title}</DialogTitle>
      <DialogContent dividers>{dialog.content}</DialogContent>
      <ThreeTonActionBar>
        <ThreeTonButton action="close" onClick={close}>Fechar</ThreeTonButton>
      </ThreeTonActionBar>
    </Dialog>}
  </>
}
