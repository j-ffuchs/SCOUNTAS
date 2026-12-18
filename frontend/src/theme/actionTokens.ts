import type { Palette } from '@mui/material/styles';

export const actionTokens = {
  height: 44,
  largeHeight: 48,
  radius: 10,
  icon: 20,
  gap: 2,
  dangerGap: 4,
  padding: { xs: 3, sm: 4 },
  footerPadding: 3,
  footerBreakpoint: 'sm',
} as const;

export function actionColors(palette: Palette) {
  const dark = palette.mode === 'dark';
  return {
    exit: dark
      ? { background: '#334155', hover: '#475569', text: '#F1F5F9' }
      : { background: '#E2E8F0', hover: '#CBD5E1', text: '#1E293B' },
    primary: dark ? palette.primary.main : palette.primary.dark,
    success: dark ? palette.success.main : '#047857',
    warning: dark ? palette.warning.main : '#92400E',
    error: palette.error.main,
    contrast: dark ? palette.background.default : '#FFFFFF',
    hoverMix: dark ? '#FFFFFF' : '#000000',
  };
}
