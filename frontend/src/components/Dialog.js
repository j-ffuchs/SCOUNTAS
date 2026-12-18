import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Box,
  Dialog as MuiDialog,
  DialogTitle,
  DialogContent,
  IconButton,
  Tooltip,
  useMediaQuery,
} from '@mui/material';
import { useTheme } from '@mui/material/styles';
import CloseIcon from '@mui/icons-material/Close';
import { ThreeTonActionBar } from 'shared/components/ThreeTonActionBar';
import { ThreeTonButton } from 'shared/components/ThreeTonButton';
import { useUnsavedChanges } from './ui/unsavedChanges';

const DialogFormContext = createContext(null);
const noop = () => {};

/**
 * Liga um formulário ao rodapé do Dialog (Cancelar + ação principal).
 * O formulário usa formId no <form>, informa o rótulo e o estado de salvamento,
 * e chama markDirty quando o usuário altera algum campo.
 */
export function useDialogForm({ submitLabel, submitAction = 'save', saving = false }) {
  const context = useContext(DialogFormContext);
  const fallbackId = useId();
  const register = context ? context.register : null;

  useEffect(() => {
    if (register) register(submitLabel ? { submitLabel, submitAction, saving: !!saving } : null);
  }, [register, submitLabel, submitAction, saving]);

  return {
    formId: context ? context.formId : fallbackId,
    markDirty: context ? context.markDirty : noop,
    markSaved: context ? context.markSaved : noop,
  };
}

function Dialog({ isOpen, onClose, title, children, maxWidth = 'sm' }) {
  const theme = useTheme();
  const fullScreen = useMediaQuery(theme.breakpoints.down('sm'));
  const formId = useId();
  const titleId = useId();
  const [form, setForm] = useState(null);
  const dirtyRef = useRef(false);
  const saving = !!(form && form.saving);

  useEffect(() => {
    if (isOpen) dirtyRef.current = false;
  }, [isOpen]);

  const register = useCallback((state) => setForm(state), []);
  const markDirty = useCallback(() => {
    dirtyRef.current = true;
  }, []);
  const markSaved = useCallback(() => { dirtyRef.current = false; }, []);

  const requestClose = useUnsavedChanges({ enabled: isOpen, dirty: () => dirtyRef.current, busy: saving, onLeave: onClose });

  const contextValue = useMemo(() => ({ formId, register, markDirty, markSaved }), [formId, register, markDirty, markSaved]);

  return (
    <MuiDialog
      open={!!isOpen}
      onClose={requestClose}
      fullScreen={fullScreen}
      fullWidth
      maxWidth={maxWidth}
      scroll="paper"
      aria-labelledby={titleId}
      slotProps={{
        paper: {
          sx: {
            width: '100%',
            maxWidth: {
              xs: '100%',
              sm: theme.breakpoints.values[maxWidth] || theme.breakpoints.values.sm,
            },
            m: { xs: 0, sm: 2 },
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column',
          },
        },
      }}
    >
      <DialogTitle
        id={titleId}
        sx={{
          position: 'relative',
          px: 4,
          py: 4,
          pr: 16,
          minWidth: 0,
          flexShrink: 0,
          overflowWrap: 'anywhere',
        }}
      >
        {title}
        <Tooltip title={saving ? '' : form ? 'Cancelar' : 'Fechar'}>
          <IconButton
            aria-label={form ? 'Cancelar formulário' : 'Fechar diálogo'}
            onClick={requestClose}
            disabled={saving}
            sx={{ position: 'absolute', top: theme.spacing(2.5), right: theme.spacing(3) }}
          >
            <CloseIcon />
          </IconButton>
        </Tooltip>
      </DialogTitle>
      <DialogContent
        dividers
        sx={{
          p: 4,
          maxWidth: '100%',
          overflowX: 'hidden',
          overflowY: 'auto',
          minHeight: 0,
          minWidth: 0,
        }}
      >
        <Box sx={{ maxWidth: '100%', minWidth: 0, width: '100%' }}>
          <DialogFormContext.Provider value={contextValue}>
            {children}
          </DialogFormContext.Provider>
        </Box>
      </DialogContent>
      <ThreeTonActionBar>
        {form && <ThreeTonButton action={form.submitAction} type="submit" form={formId} loading={saving}
          saveShortcut={form.submitAction === 'save'}>{form.submitLabel}</ThreeTonButton>}
        <ThreeTonButton action={form ? 'cancel' : 'close'} onClick={requestClose} disabled={saving} />
      </ThreeTonActionBar>
    </MuiDialog>
  );
}

export default Dialog;
