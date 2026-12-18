import { createContext, useContext, useId, useRef, useState } from 'react';
import Button, { type ButtonProps } from '@mui/material/Button';
import Tooltip from '@mui/material/Tooltip';
import Close from '@mui/icons-material/Close';
import ArrowBack from '@mui/icons-material/ArrowBack';
import CancelOutlined from '@mui/icons-material/CancelOutlined';
import SaveOutlined from '@mui/icons-material/SaveOutlined';
import CheckCircleOutline from '@mui/icons-material/CheckCircleOutlined';
import ThumbUpOutlined from '@mui/icons-material/ThumbUpOutlined';
import BlockOutlined from '@mui/icons-material/BlockOutlined';
import DeleteOutline from '@mui/icons-material/DeleteOutlined';
import PrintOutlined from '@mui/icons-material/PrintOutlined';
import DownloadOutlined from '@mui/icons-material/DownloadOutlined';
import SendOutlined from '@mui/icons-material/SendOutlined';
import AssignmentReturnOutlined from '@mui/icons-material/AssignmentReturnOutlined';
import UndoOutlined from '@mui/icons-material/UndoOutlined';
import VisibilityOutlined from '@mui/icons-material/VisibilityOutlined';
import AddOutlined from '@mui/icons-material/AddOutlined';
import EditOutlined from '@mui/icons-material/EditOutlined';
import AttachFileOutlined from '@mui/icons-material/AttachFileOutlined';
import { actionColors, actionTokens } from 'theme/actionTokens';

const actions = {
  close: { label: 'Fechar', tone: 'exit', Icon: Close },
  back: { label: 'Voltar', tone: 'exit', Icon: ArrowBack },
  cancel: { label: 'Cancelar', tone: 'exit', Icon: CancelOutlined },
  save: { label: 'Salvar', tone: 'primary', Icon: SaveOutlined, pending: 'Salvando…' },
  confirm: { label: 'Confirmar', tone: 'success', Icon: CheckCircleOutline },
  approve: { label: 'Aprovar', tone: 'success', Icon: ThumbUpOutlined, pending: 'Aprovando…' },
  authorize: { label: 'Autorizar', tone: 'success', Icon: CheckCircleOutline, pending: 'Autorizando…' },
  apply: { label: 'Aplicar', tone: 'primary', Icon: CheckCircleOutline },
  reject: { label: 'Rejeitar', tone: 'error', Icon: BlockOutlined },
  delete: { label: 'Excluir', tone: 'error', Icon: DeleteOutline, pending: 'Excluindo…' },
  cancelRecord: { label: 'Cancelar registro', tone: 'error', Icon: CancelOutlined },
  print: { label: 'Imprimir', tone: 'secondary', Icon: PrintOutlined },
  download: { label: 'Baixar', tone: 'secondary', Icon: DownloadOutlined, pending: 'Baixando…' },
  view: { label: 'Visualizar', tone: 'secondary', Icon: VisibilityOutlined },
  send: { label: 'Enviar', tone: 'primary', Icon: SendOutlined, pending: 'Enviando…' },
  returnForAdjustment: { label: 'Retornar para ajustes', tone: 'warning', Icon: AssignmentReturnOutlined },
  reverse: { label: 'Estornar', tone: 'error', Icon: UndoOutlined, pending: 'Estornando…' },
  add: { label: 'Incluir', tone: 'primary', Icon: AddOutlined },
  edit: { label: 'Alterar', tone: 'secondary', Icon: EditOutlined },
  attach: { label: 'Anexar', tone: 'primary', Icon: AttachFileOutlined, pending: 'Anexando…' },
  import: { label: 'Importar', tone: 'primary', Icon: AttachFileOutlined, pending: 'Importando…' },
  custom: { tone: 'secondary' },
} as const;

export type ButtonAction = keyof typeof actions;
type ButtonTone = typeof actions[ButtonAction]['tone'];
type Click = Parameters<NonNullable<ButtonProps['onClick']>>[0];

export function actionTone(action: ButtonAction = 'custom'): ButtonTone {
  return actions[action].tone;
}

export const ActionBarBusyContext = createContext<{
  pending: string | null;
  acquire: (id: string) => boolean;
  release: (id: string) => void;
} | null>(null);

interface ThreeTonButtonProps extends Omit<ButtonProps, 'action' | 'onClick'> {
  action?: ButtonAction;
  onClick?: (event: Click) => void | PromiseLike<unknown>;
  tooltip?: string;
  disabledReason?: string;
  loadingLabel?: string;
  saveShortcut?: boolean;
  component?: React.ElementType;
  to?: string;
}

export function ThreeTonButton({
  action = 'custom', children, disabled, loading, onClick, tooltip, disabledReason,
  loadingLabel, saveShortcut, startIcon, variant, color, sx, ...props
}: ThreeTonButtonProps) {
  const id = useId();
  const group = useContext(ActionBarBusyContext);
  const running = useRef(false);
  const [pending, setPending] = useState(false);
  const definition = actions[action];
  const tone = definition.tone;
  const Icon = 'Icon' in definition ? definition.Icon : null;
  const label = children ?? ('label' in definition ? definition.label : undefined);
  const isLoading = Boolean(loading || (pending && tone !== 'exit'));
  const unavailable = Boolean(disabled || loading || pending || (group?.pending && group.pending !== id));
  const appearance = variant ?? (tone === 'secondary' ? 'outlined' : 'contained');

  function handleClick(event: Click) {
    if (unavailable || running.current || (group && !group.acquire(id))) {
      event.preventDefault();
      return;
    }
    running.current = true;
    const release = () => {
      running.current = false;
      group?.release(id);
    };
    try {
      const result = onClick?.(event);
      if (result && typeof result.then === 'function') {
        setPending(true);
        return Promise.resolve(result).finally(() => { release(); setPending(false); });
      }
    } catch (error) {
      release();
      throw error;
    }
    release();
  }

  const button = (
    <Button
      {...props}
      variant={appearance}
      color={color ?? 'inherit'}
      loading={isLoading}
      loadingPosition="start"
      aria-busy={isLoading || undefined}
      disabled={unavailable}
      onClick={onClick ? handleClick : undefined}
      startIcon={startIcon ?? (Icon && <Icon />)}
      aria-keyshortcuts={saveShortcut ? 'Control+S' : undefined}
      data-save-shortcut={saveShortcut || undefined}
      sx={[
        (theme) => {
          const colors = actionColors(theme.palette);
          const base = {
            maxWidth: '100%', minWidth: 0, whiteSpace: 'normal', overflowWrap: 'anywhere',
            textAlign: 'center',
            '& .MuiButton-startIcon': { flexShrink: 0 },
            '& .MuiButton-startIcon > *:nth-of-type(1)': { fontSize: actionTokens.icon },
            '&.Mui-focusVisible': { outline: `2px solid ${colors.primary}`, outlineOffset: 2 },
          } as const;
          if (color) return base;
          if (tone === 'exit') return { ...base,
            '&:not(.Mui-disabled)': { bgcolor: colors.exit.background, color: colors.exit.text },
            '&:hover:not(.Mui-disabled)': { bgcolor: colors.exit.hover },
          };
          if (tone === 'secondary') return { ...base, '&:not(.Mui-disabled)': { color: 'text.primary' } };
          const filled = appearance === 'contained';
          return { ...base,
            '&:not(.Mui-disabled)': {
              color: filled ? colors.contrast : colors[tone],
              ...(filled ? { bgcolor: colors[tone] } : { borderColor: colors[tone] }),
            },
            '&:hover:not(.Mui-disabled)': {
              bgcolor: filled ? `color-mix(in srgb, ${colors[tone]} 88%, ${colors.hoverMix})` : 'action.hover',
            },
          };
        },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    >
      {isLoading ? loadingLabel ?? ('pending' in definition ? definition.pending : label) : label}
    </Button>
  );

  const reason = unavailable && !isLoading ? disabledReason : undefined;
  const hint = reason || tooltip;
  if (!hint) return button;
  if (!unavailable) return <Tooltip title={hint} describeChild>{button}</Tooltip>;
  return <Tooltip title={hint} describeChild>
    <span tabIndex={reason ? 0 : undefined} style={{ display: 'inline-flex', maxWidth: '100%', minWidth: 0 }}>
      {button}
    </span>
  </Tooltip>;
}
