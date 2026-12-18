import { Box, CircularProgress, Typography } from '@mui/material'

interface AppLoadingProps {
  compact?: boolean
  message?: string
  fullPage?: boolean
}

export function AppLoading({
  message = 'Carregando...',
  fullPage = false,
  compact = false,
}: AppLoadingProps) {
  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: compact ? 'row' : 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: compact ? 1 : 2,
        py: fullPage ? 8 : compact ? 0.75 : 4,
        minHeight: fullPage ? '60vh' : undefined,
      }}
      role="status"
      aria-label={message}
    >
      <CircularProgress size={compact ? 16 : 28} thickness={3.5} />
      <Typography variant={compact ? 'caption' : 'body2'} color="text.secondary">
        {message}
      </Typography>
    </Box>
  )
}
