import { Dialog, DialogContent, DialogContentText, DialogTitle } from '@mui/material'
import { useId, type ReactNode } from 'react'
import { ThreeTonActionBar } from '../ThreeTonActionBar'
import { ThreeTonButton, type ButtonAction } from '../ThreeTonButton'

interface ConfirmDialogProps {
  open: boolean
  title: string
  description?: ReactNode
  confirmLabel?: string
  cancelLabel?: string
  confirmAction?: ButtonAction
  loading?: boolean
  onConfirm: () => void
  onCancel: () => void
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  confirmAction = 'confirm',
  loading = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const titleId = useId()
  const descriptionId = useId()
  return (
    <Dialog open={open} onClose={loading ? undefined : onCancel} maxWidth="xs" fullWidth
      aria-labelledby={titleId} aria-describedby={description ? descriptionId : undefined}
      slotProps={{ paper: { role: 'alertdialog' } }}>
      <DialogTitle id={titleId}>{title}</DialogTitle>
      {description && (
        <DialogContent>
          <DialogContentText component="div" id={descriptionId} sx={{ overflowWrap: 'anywhere' }}>{description}</DialogContentText>
        </DialogContent>
      )}
      <ThreeTonActionBar>
        <ThreeTonButton action={confirmAction} onClick={onConfirm} loading={loading}>{confirmLabel}</ThreeTonButton>
        <ThreeTonButton action="cancel" onClick={onCancel} disabled={loading} autoFocus>{cancelLabel}</ThreeTonButton>
      </ThreeTonActionBar>
    </Dialog>
  )
}
