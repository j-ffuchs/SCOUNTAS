import React, { createContext, useCallback, useContext, useRef, useState } from 'react';
import { ConfirmDialog } from 'shared/components/ConfirmDialog';

const ConfirmContext = createContext(null);

const CLOSED = { open: false, title: 'Confirmar exclusão', message: '', confirmLabel: 'Excluir', confirmAction: 'delete' };

/**
 * confirm({ title, message, confirmLabel, cancelLabel, onConfirm }) resolve true ao confirmar e false ao cancelar.
 * Com onConfirm, o botão fica em loading até a promessa terminar; se ela falhar, confirm rejeita com o mesmo erro.
 */
export function ConfirmProvider({ children }) {
  const [state, setState] = useState(CLOSED);
  const [loading, setLoading] = useState(false);
  const pendingRef = useRef(null);
  const busyRef = useRef(false);

  const close = useCallback(() => {
    setState((prev) => ({ ...prev, open: false }));
    setLoading(false);
    busyRef.current = false;
  }, []);

  const confirm = useCallback((options = {}) => {
    if (busyRef.current) return Promise.resolve(false);
    if (pendingRef.current) {
      pendingRef.current.resolve(false);
    }
    return new Promise((resolve, reject) => {
      pendingRef.current = { resolve, reject, onConfirm: options.onConfirm };
      busyRef.current = false;
      setLoading(false);
      setState({
        open: true,
        title: options.title ?? CLOSED.title,
        message: options.message,
        confirmLabel: options.confirmLabel ?? 'Excluir',
        confirmAction: options.confirmAction ?? (!options.confirmLabel || /^excluir/i.test(options.confirmLabel) ? 'delete' : 'confirm'),
        cancelLabel: options.cancelLabel,
      });
    });
  }, []);

  const handleCancel = useCallback(() => {
    if (busyRef.current) return;
    const pending = pendingRef.current;
    pendingRef.current = null;
    close();
    if (pending) pending.resolve(false);
  }, [close]);

  const handleConfirm = useCallback(async () => {
    if (busyRef.current) return;
    const pending = pendingRef.current;
    if (!pending) return;
    busyRef.current = true;

    if (!pending.onConfirm) {
      pendingRef.current = null;
      close();
      pending.resolve(true);
      return;
    }

    setLoading(true);
    try {
      await pending.onConfirm();
      pendingRef.current = null;
      close();
      pending.resolve(true);
    } catch (error) {
      pendingRef.current = null;
      close();
      pending.reject(error);
    }
  }, [close]);

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <ConfirmDialog
        open={state.open}
        title={state.title}
        description={state.message}
        confirmLabel={state.confirmLabel}
        confirmAction={state.confirmAction}
        cancelLabel={state.cancelLabel}
        loading={loading}
        onConfirm={handleConfirm}
        onCancel={handleCancel}
      />
    </ConfirmContext.Provider>
  );
}

export function useConfirm({ optional = false } = {}) {
  const confirm = useContext(ConfirmContext);
  if (!confirm && !optional) {
    throw new Error('useConfirm deve ser usado dentro de ConfirmProvider');
  }
  return confirm;
}
