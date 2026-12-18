import { ErrorOutlined } from '@mui/icons-material'
import { Box, Button, Typography } from '@mui/material'

interface AppErrorProps {
  title?: string
  message?: string
  error?: unknown
  onRetry?: () => void
}

export function AppError({
  title = 'Algo deu errado',
  message = 'Ocorreu um erro inesperado. Tente novamente.',
  onRetry,
}: AppErrorProps) {
  return (
    <Box
      sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2, py: 6 }}
      role="alert"
    >
      <ErrorOutlined sx={{ fontSize: 48, color: 'error.main' }} />
      <Typography variant="h6" component="p">{title}</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ textAlign: 'center' }}>{message}</Typography>
      {onRetry && <Button variant="outlined" onClick={onRetry}>Tentar de novo</Button>}
    </Box>
  )
}
