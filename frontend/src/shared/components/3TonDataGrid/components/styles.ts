import { alpha, emphasize, type Theme } from '@mui/material/styles'

export const CELL_CLASS = 'tdg-cell'
export const FOCUSED_CELL_CLASS = 'tdg-cell-focused'
export const ROW_CLASS = 'tdg-row'

export function headerBg(theme: Theme): string {
  return theme.palette.mode === 'dark' ? emphasize(theme.palette.background.paper, 0.045) : theme.palette.background.default
}

export function groupRowBg(theme: Theme): string {
  return theme.palette.background.default
}

/** Fundo da faixa ímpar do zebrado. Sólido: células sticky precisam cobrir o conteúdo rolado. */
export function zebraRowBg(theme: Theme): string {
  return emphasize(theme.palette.background.paper, 0.022)
}

/** Camadas sólidas: células fixadas (sticky) precisam cobrir o conteúdo rolado. */
export function overlay(color: string): string {
  return `linear-gradient(${color}, ${color})`
}

export function selectedOverlay(theme: Theme): string {
  return overlay(alpha(theme.palette.primary.main, theme.palette.action.selectedOpacity + 0.04))
}

export const containerSx = (theme: Theme) => ({
  position: 'relative' as const,
  overflow: 'auto',
  outline: 'none',
  minWidth: 0,
  maxWidth: '100%',
  bgcolor: 'background.paper',
  [`& .${FOCUSED_CELL_CLASS}`]: {
    outline: `1px dashed ${theme.palette.text.secondary}`,
    outlineOffset: -2,
  },
  [`&:focus .${FOCUSED_CELL_CLASS}`]: {
    outline: `2px solid ${theme.palette.primary.main}`,
    outlineOffset: -2,
  },
  '&:focus-visible': {
    boxShadow: `inset 0 0 0 2px ${alpha(theme.palette.primary.main, 0.5)}`,
  },
})

export const rowSx = (theme: Theme) => ({
  display: 'flex',
  borderBottom: `1px solid ${theme.palette.divider}`,
  [`& > .${CELL_CLASS}`]: { backgroundColor: theme.palette.background.paper },
  [`&[data-stripe="odd"] > .${CELL_CLASS}`]: { backgroundColor: zebraRowBg(theme) },
  [`&:hover > .${CELL_CLASS}`]: { backgroundImage: overlay(theme.palette.action.hover) },
  '&[aria-selected="true"] > .tdg-cell': { backgroundImage: selectedOverlay(theme) },
  '&[aria-selected="true"] > .tdg-cell:first-of-type': {
    boxShadow: `inset 3px 0 0 ${theme.palette.primary.main}`,
  },
})

export const visuallyHidden = {
  border: 0,
  clip: 'rect(0 0 0 0)',
  height: '1px',
  margin: '-1px',
  overflow: 'hidden',
  padding: 0,
  position: 'absolute' as const,
  whiteSpace: 'nowrap' as const,
  width: '1px',
}

export const cellSx = {
  display: 'flex',
  alignItems: 'center',
  px: 1,
  minWidth: 0,
  overflow: 'hidden',
  flexShrink: 0,
  boxSizing: 'border-box' as const,
  fontSize: '0.8125rem',
  fontVariantNumeric: 'tabular-nums',
  borderRight: 1,
  borderColor: 'divider',
}
