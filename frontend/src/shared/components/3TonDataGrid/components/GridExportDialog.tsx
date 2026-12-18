import { ThreeTonActionBar } from 'shared/components/ThreeTonActionBar';
import { ThreeTonButton } from 'shared/components/ThreeTonButton';
import {
  Alert,
  Checkbox,
  Dialog,
  DialogContent,
  DialogTitle,
  FormControl,
  FormControlLabel,
  FormLabel,
  LinearProgress,
  Radio,
  RadioGroup,
  Stack,
  Typography,
} from '@mui/material'
import { useState } from 'react'
import { type ExportScope } from '../hooks/useGridController'
import { type GridExportProvider, type GridExportProgress } from '../types'

export interface ExportScopeOption {
  scope: ExportScope
  label: string
  disabled?: boolean
}

interface GridExportDialogProps {
  open: boolean
  providers: readonly GridExportProvider[]
  scopes: readonly ExportScopeOption[]
  defaultScope: ExportScope
  onCancel: () => void
  onExport: (providerId: string, scope: ExportScope, includeHeaders: boolean) => void
  progress?: GridExportProgress | null
  error?: string | null
}

export function GridExportDialog({
  open,
  providers,
  scopes,
  defaultScope,
  onCancel,
  onExport,
  progress,
  error,
}: GridExportDialogProps) {
  const [providerId, setProviderId] = useState(providers[0]?.id ?? '')
  const [scope, setScope] = useState<ExportScope>(defaultScope)
  const [includeHeaders, setIncludeHeaders] = useState(true)
  const busy = progress != null

  return (
    <Dialog open={open} onClose={onCancel} aria-labelledby="tdg-export-title" maxWidth="xs" fullWidth>
      <DialogTitle id="tdg-export-title">Exportar dados</DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          <FormControl disabled={busy}>
            <FormLabel id="tdg-export-format">Formato</FormLabel>
            <RadioGroup
              aria-labelledby="tdg-export-format"
              value={providerId}
              onChange={(e) => {
                setProviderId(e.target.value)
              }}
            >
              {providers.map((p) => (
                <FormControlLabel key={p.id} value={p.id} disabled={busy} control={<Radio size="small" />} label={p.label} />
              ))}
            </RadioGroup>
          </FormControl>
          <FormControl disabled={busy}>
            <FormLabel id="tdg-export-scope">Linhas</FormLabel>
            <RadioGroup
              aria-labelledby="tdg-export-scope"
              value={scope}
              onChange={(e) => {
                const option = scopes.find((s) => s.scope === e.target.value)
                if (option) setScope(option.scope)
              }}
            >
              {scopes.map((s) => (
                <FormControlLabel
                  key={s.scope}
                  value={s.scope}
                  disabled={busy || s.disabled}
                  control={<Radio size="small" />}
                  label={s.label}
                />
              ))}
            </RadioGroup>
          </FormControl>
          <FormControlLabel
            control={
              <Checkbox
                size="small"
                disabled={busy}
                checked={includeHeaders}
                onChange={(_, checked) => {
                  setIncludeHeaders(checked)
                }}
              />
            }
            label="Incluir cabeçalhos"
          />
          <Typography variant="caption" color="text.secondary">
            Somente colunas visíveis e exportáveis, na ordem atual.
          </Typography>
          {scope === 'server-all' && <Typography variant="caption" color="text.secondary">
            Todas as páginas do resultado filtrado, sem alterar a página da tela. Até 100.000 registros
            e 2.000.000 de células no navegador. Nenhum arquivo parcial é gerado se a coleta falhar.
          </Typography>}
          {progress && <Stack spacing={1} role="status">
            <Typography variant="body2">Carregando registros para exportação: {progress.loaded} de {progress.total}</Typography>
            <LinearProgress aria-label="Progresso da exportação" variant="determinate"
              value={progress.total > 0 ? Math.min(100, progress.loaded / progress.total * 100) : 0} />
          </Stack>}
          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </DialogContent>
      <ThreeTonActionBar>
        <ThreeTonButton action="cancel" onClick={onCancel}>{busy ? 'Cancelar exportação' : 'Cancelar'}</ThreeTonButton>
        <ThreeTonButton action="download"
         
          disabled={busy || !providerId || !scopes.some((option) => option.scope === scope && !option.disabled)}
          onClick={() => {
            onExport(providerId, scope, includeHeaders)
          }}
        >
          Exportar
        </ThreeTonButton>
      </ThreeTonActionBar>
    </Dialog>
  )
}
