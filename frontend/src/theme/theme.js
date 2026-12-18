import { alpha, createTheme } from '@mui/material/styles';
import { filterControlHeight, filterControlRadius } from './filterTokens';
import { actionTokens } from './actionTokens';

/**
 * Design tokens centralizados.
 * Para ajustar a identidade visual, edite principalmente:
 * - palette.primary / palette.secondary / palette.accent
 * - typography.fontFamily
 * - shape.borderRadius
 */
const tokens = {
  light: {
    primary: '#0D9488',
    primaryDark: '#0F766E',
    secondary: '#EA580C',
    accent: '#0891B2',
    success: '#059669',
    error: '#DC2626',
    warning: '#D97706',
    info: '#0284C7',
    background: '#F1F5F4',
    paper: '#FFFFFF',
    textPrimary: '#0F172A',
    textSecondary: '#475569',
    divider: '#D7E0DD',
  },
  dark: {
    primary: '#2DD4BF',
    primaryDark: '#14B8A6',
    secondary: '#FB923C',
    accent: '#22D3EE',
    success: '#34D399',
    error: '#F87171',
    warning: '#FBBF24',
    info: '#38BDF8',
    background: '#0B1220',
    paper: '#151C2C',
    textPrimary: '#E2E8F0',
    textSecondary: '#94A3B8',
    divider: '#243044',
  },
};

export function createAppTheme(mode = 'light') {
  const paletteTokens = tokens[mode] || tokens.light;
  const isDark = mode === 'dark';

  return createTheme({
    palette: {
      mode,
      primary: {
        main: paletteTokens.primary,
        dark: paletteTokens.primaryDark,
        contrastText: isDark ? '#042F2E' : '#FFFFFF',
      },
      secondary: {
        main: paletteTokens.secondary,
        contrastText: '#FFFFFF',
      },
      accent: {
        main: paletteTokens.accent,
        contrastText: isDark ? '#083344' : '#FFFFFF',
      },
      success: { main: paletteTokens.success },
      error: { main: paletteTokens.error },
      warning: { main: paletteTokens.warning },
      info: { main: paletteTokens.info },
      background: {
        default: paletteTokens.background,
        paper: paletteTokens.paper,
      },
      text: {
        primary: paletteTokens.textPrimary,
        secondary: paletteTokens.textSecondary,
      },
      divider: paletteTokens.divider,
    },
    typography: {
      fontFamily: '"Manrope", "Segoe UI", sans-serif',
      h1: { fontSize: '1.875rem', fontWeight: 700, lineHeight: 1.25 },
      h2: { fontSize: '1.5rem', fontWeight: 700, lineHeight: 1.3 },
      h3: { fontSize: '1.25rem', fontWeight: 650, lineHeight: 1.35 },
      h4: { fontSize: '1.125rem', fontWeight: 650, lineHeight: 1.4 },
      h5: { fontSize: '1rem', fontWeight: 600, lineHeight: 1.4 },
      h6: { fontSize: '0.95rem', fontWeight: 600, lineHeight: 1.4 },
      body1: { fontSize: '0.95rem', lineHeight: 1.6 },
      body2: { fontSize: '0.875rem', lineHeight: 1.55 },
      button: { textTransform: 'none', fontWeight: 650, letterSpacing: 0.2 },
    },
    spacing: 4, // 4px base → 4,8,12,16,24,32,48 via theme.spacing(1..12)
    shape: {
      borderRadius: 12,
    },
    shadows: [
      'none',
      '0 1px 2px rgba(15, 23, 42, 0.06)',
      '0 2px 8px rgba(15, 23, 42, 0.08)',
      '0 6px 16px rgba(15, 23, 42, 0.10)',
      '0 10px 28px rgba(15, 23, 42, 0.14)',
      '0 10px 28px rgba(15, 23, 42, 0.14)',
      '0 10px 28px rgba(15, 23, 42, 0.14)',
      '0 10px 28px rgba(15, 23, 42, 0.14)',
      '0 10px 28px rgba(15, 23, 42, 0.14)',
      '0 10px 28px rgba(15, 23, 42, 0.14)',
      '0 10px 28px rgba(15, 23, 42, 0.14)',
      '0 10px 28px rgba(15, 23, 42, 0.14)',
      '0 10px 28px rgba(15, 23, 42, 0.14)',
      '0 10px 28px rgba(15, 23, 42, 0.14)',
      '0 10px 28px rgba(15, 23, 42, 0.14)',
      '0 10px 28px rgba(15, 23, 42, 0.14)',
      '0 10px 28px rgba(15, 23, 42, 0.14)',
      '0 10px 28px rgba(15, 23, 42, 0.14)',
      '0 10px 28px rgba(15, 23, 42, 0.14)',
      '0 10px 28px rgba(15, 23, 42, 0.14)',
      '0 10px 28px rgba(15, 23, 42, 0.14)',
      '0 10px 28px rgba(15, 23, 42, 0.14)',
      '0 10px 28px rgba(15, 23, 42, 0.14)',
      '0 10px 28px rgba(15, 23, 42, 0.14)',
      '0 10px 28px rgba(15, 23, 42, 0.14)',
    ],
    components: {
      MuiCssBaseline: {
        styleOverrides: {
          body: {
            transition: 'background-color 0.35s ease, color 0.35s ease',
          },
          '*, *::before, *::after': {
            boxSizing: 'border-box',
          },
          '@media (prefers-reduced-motion: reduce)': {
            '*, *::before, *::after': {
              animationDuration: '0.01ms !important',
              animationIterationCount: '1 !important',
              transitionDuration: '0.01ms !important',
              scrollBehavior: 'auto !important',
            },
          },
        },
      },
      MuiButton: {
        defaultProps: {
          disableElevation: true,
        },
        styleOverrides: {
          root: {
            minHeight: actionTokens.height,
            borderRadius: actionTokens.radius,
            paddingLeft: 16,
            paddingRight: 16,
            transition: 'transform 0.18s ease, box-shadow 0.18s ease, background-color 0.2s ease',
            '&:hover': {
              transform: 'translateY(-1px)',
            },
            '&:active': {
              transform: 'translateY(0)',
            },
            '&.Mui-disabled': {
              transform: 'none',
            },
          },
          sizeSmall: {
            minHeight: filterControlHeight,
          },
          sizeLarge: {
            minHeight: actionTokens.largeHeight,
          },
        },
      },
      MuiIconButton: {
        styleOverrides: {
          root: {
            minWidth: 44,
            minHeight: 44,
          },
          sizeSmall: {
            minWidth: filterControlHeight,
            minHeight: filterControlHeight,
          },
        },
      },
      MuiTextField: {
        defaultProps: {
          fullWidth: true,
          size: 'medium',
          variant: 'outlined',
        },
      },
      MuiOutlinedInput: {
        styleOverrides: {
          root: {
            borderRadius: filterControlRadius,
            backgroundColor: alpha(paletteTokens.paper, isDark ? 0.4 : 1),
          },
          sizeSmall: {
            minHeight: filterControlHeight,
          },
        },
      },
      MuiCard: {
        styleOverrides: {
          root: {
            borderRadius: 16,
            border: `1px solid ${paletteTokens.divider}`,
            boxShadow: isDark
              ? '0 8px 24px rgba(0,0,0,0.35)'
              : '0 4px 16px rgba(15, 23, 42, 0.06)',
            transition: 'transform 0.2s ease, box-shadow 0.2s ease, background-color 0.35s ease, border-color 0.35s ease',
            '&:hover': {
              transform: 'translateY(-2px)',
              boxShadow: isDark
                ? '0 12px 28px rgba(0,0,0,0.45)'
                : '0 10px 24px rgba(15, 23, 42, 0.10)',
            },
          },
        },
      },
      MuiPaper: {
        styleOverrides: {
          root: {
            backgroundImage: 'none',
            transition: 'background-color 0.35s ease, color 0.35s ease, border-color 0.35s ease',
          },
        },
      },
      MuiAppBar: {
        styleOverrides: {
          root: {
            backgroundImage: 'none',
            borderBottom: `1px solid ${paletteTokens.divider}`,
            boxShadow: 'none',
          },
        },
      },
      MuiDrawer: {
        styleOverrides: {
          paper: {
            borderRight: `1px solid ${paletteTokens.divider}`,
            backgroundImage: 'none',
          },
        },
      },
      MuiTableRow: {
        styleOverrides: {
          root: {
            transition: 'background-color 0.18s ease',
            '&:hover': {
              backgroundColor: alpha(paletteTokens.primary, isDark ? 0.12 : 0.06),
            },
          },
        },
      },
      MuiTableCell: {
        styleOverrides: {
          root: {
            borderColor: paletteTokens.divider,
          },
          head: {
            fontWeight: 700,
            backgroundColor: isDark ? alpha('#FFFFFF', 0.03) : alpha(paletteTokens.primary, 0.06),
          },
        },
      },
      MuiDialog: {
        styleOverrides: {
          paper: {
            borderRadius: 16,
            overflowX: 'hidden',
            maxWidth: '100%',
            '& > form': { display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' },
          },
        },
      },
      MuiDialogContent: {
        styleOverrides: {
          root: ({ theme }) => ({
            maxWidth: '100%',
            overflowX: 'hidden',
            padding: theme.spacing(4),
          }),
        },
      },
      MuiDialogTitle: {
        styleOverrides: {
          root: ({ theme }) => ({
            maxWidth: '100%',
            minWidth: 0,
            padding: theme.spacing(3, 4),
            overflowWrap: 'anywhere',
          }),
        },
      },
      MuiChip: {
        styleOverrides: {
          root: {
            fontWeight: 600,
          },
        },
      },
      MuiListItemButton: {
        styleOverrides: {
          root: {
            minHeight: 48,
            borderRadius: 10,
            marginInline: 8,
            '&.Mui-selected': {
              backgroundColor: alpha(paletteTokens.primary, isDark ? 0.22 : 0.14),
              color: paletteTokens.primary,
              '&:hover': {
                backgroundColor: alpha(paletteTokens.primary, isDark ? 0.28 : 0.18),
              },
            },
          },
        },
      },
    },
  });
}

export { tokens };
