import { Children, Fragment, isValidElement, useEffect, useRef, useState, type ReactNode } from 'react';
import Box from '@mui/material/Box';
import type { SxProps, Theme } from '@mui/material/styles';
import { actionTokens } from 'theme/actionTokens';
import { actionTone, ActionBarBusyContext, ThreeTonButton } from './ThreeTonButton';

const dialogSelector = '[role="dialog"], [role="alertdialog"]';

function actionChildren(children: ReactNode): ReactNode[] {
  return Children.toArray(children).flatMap((child) => (
    isValidElement<{ children?: ReactNode }>(child) && child.type === Fragment
      ? actionChildren(child.props.children).map((item, index) => (
        <Fragment key={`${child.key}:${index}`}>{item}</Fragment>
      ))
      : [child]
  ));
}

function toneOf(child: ReactNode): ReturnType<typeof actionTone> {
  if (!isValidElement(child)) return 'secondary';
  if (child.type === Fragment) return toneOf((child.props as { children: ReactNode }).children);
  if (child.type !== ThreeTonButton) return 'secondary';
  return actionTone((child.props as React.ComponentProps<typeof ThreeTonButton>).action);
}

interface ThreeTonActionBarProps {
  children: ReactNode;
  info?: ReactNode;
  sticky?: boolean;
  sx?: SxProps<Theme>;
}

export function ThreeTonActionBar({ children, info, sticky = false, sx }: ThreeTonActionBarProps) {
  const bar = useRef<HTMLDivElement>(null);
  const lock = useRef<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const buttons = actionChildren(children);
  const exits = buttons.filter((child) => toneOf(child) === 'exit');
  const actions = buttons.filter((child) => toneOf(child) !== 'exit');

  useEffect(() => {
    function save(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || !event.ctrlKey || event.altKey || event.shiftKey || event.metaKey
        || event.key.toLowerCase() !== 's') return;
      const button = bar.current?.querySelector<HTMLButtonElement>('button[data-save-shortcut]');
      if (!button || !(event.target instanceof Element)) return;
      const activeDialog = event.target.closest(dialogSelector);
      if (button.closest(dialogSelector) !== activeDialog) return;
      if (!activeDialog && (document.querySelector(dialogSelector) || (button.form && !button.form.contains(event.target)))) return;
      event.preventDefault();
      if (!button.disabled && !event.repeat) button.click();
    }
    window.addEventListener('keydown', save);
    return () => window.removeEventListener('keydown', save);
  }, []);

  return <Box ref={bar} role="group" aria-label="Ações" sx={[
    {
      display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', flexShrink: 0,
      minWidth: 0, gap: actionTokens.gap, px: actionTokens.padding, py: actionTokens.footerPadding,
      borderTop: 1, borderColor: 'divider', bgcolor: 'background.paper',
      ...(sticky && { position: { [actionTokens.footerBreakpoint]: 'sticky' }, bottom: 0, zIndex: 1 }),
    },
    ...(Array.isArray(sx) ? sx : [sx]),
  ]}>
    {info && <Box sx={{ minWidth: 0, maxWidth: '100%', overflowWrap: 'anywhere' }}>{info}</Box>}
    <Box sx={{ ml: 'auto', minWidth: 0, maxWidth: '100%', display: 'flex', flexWrap: 'wrap',
      alignItems: 'center', justifyContent: 'flex-end', gap: actionTokens.gap }}>
      <ActionBarBusyContext.Provider value={{
        pending,
        acquire: (id) => {
          if (lock.current) return false;
          lock.current = id;
          setPending(id);
          return true;
        },
        release: (id) => {
          if (lock.current !== id) return;
          lock.current = null;
          setPending(null);
        },
      }}>
        {actions.map((child, index) => {
          const destructive = toneOf(child) === 'error';
          const separate = index > 0 && destructive !== (toneOf(actions[index - 1]) === 'error');
          return separate && isValidElement(child)
            ? <Box key={child.key} sx={{ minWidth: 0, maxWidth: '100%', ml: actionTokens.dangerGap - actionTokens.gap }}>{child}</Box>
            : child;
        })}
        {exits}
      </ActionBarBusyContext.Provider>
    </Box>
  </Box>;
}
