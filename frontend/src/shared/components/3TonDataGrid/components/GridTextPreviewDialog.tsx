import { ThreeTonActionBar } from 'shared/components/ThreeTonActionBar';
import { ThreeTonButton } from 'shared/components/ThreeTonButton';
import { useId } from 'react'
import { Box, Dialog, DialogContent, DialogTitle, Typography } from '@mui/material'

interface GridTextPreviewDialogProps {
  title: string
  text: string
  rowLabel: string
  onClose: () => void
}

/** Consulta literal, sem editor de dados, limite de caracteres ou interpretação HTML. */
export function GridTextPreviewDialog({ title, text, rowLabel, onClose }: GridTextPreviewDialogProps) {
  const titleId = useId(), descriptionId = useId()
  return <Dialog open fullWidth maxWidth="md" aria-labelledby={titleId} aria-describedby={descriptionId}
    onClose={(_event, reason) => { if (reason !== 'escapeKeyDown') onClose() }}
    onKeyDown={(event) => {
      if (event.key === 'F1' || event.nativeEvent.isComposing) return
      if (event.key === 'F5') { event.preventDefault(); event.stopPropagation(); return }
      const escape = event.key === 'Escape' && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey
      const ctrlEnter = event.key === 'Enter' && event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey
      // Teclas do popup Memo nativo, restritas a este diálogo. Alt+F4 pertence à janela.
      const popupToggle = event.key === 'F4' && !event.altKey
        || (event.key === 'ArrowUp' || event.key === 'ArrowDown') && event.altKey
      if (!escape && !ctrlEnter && !popupToggle || event.defaultPrevented || !(event.target instanceof Node) || !event.currentTarget.contains(event.target)) return
      event.preventDefault(); event.stopPropagation()
      if (!event.repeat) onClose()
    }}>
    <DialogTitle id={titleId}>{title}</DialogTitle>
    <DialogContent>
      <Typography id={descriptionId} variant="body2" color="text.secondary" sx={{ mb: 1 }}>{rowLabel}</Typography>
      <Box component="textarea" readOnly autoFocus aria-label={`Texto completo de ${title}`}
        // Textarea usa LF na apresentação. O valor da linha e seus contratos de
        // cópia, exportação e filtro continuam intactos, inclusive CHR(13) nativo.
        value={text.replace(/\r\n?/g, '\n')}
        sx={{ display: 'block', boxSizing: 'border-box', width: '100%', minHeight: 240, height: '50vh', maxHeight: '65vh',
          resize: 'none', overflow: 'auto', border: 1, borderColor: 'divider', borderRadius: 1, p: 1.5,
          bgcolor: 'background.paper', color: 'text.primary', font: 'inherit', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', userSelect: 'text' }} />
    </DialogContent>
    <ThreeTonActionBar><ThreeTonButton action="close" onClick={onClose}>Fechar</ThreeTonButton></ThreeTonActionBar>
  </Dialog>
}
