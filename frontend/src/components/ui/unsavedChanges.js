import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useBlocker } from 'react-router-dom';
import { useConfirm } from './ConfirmProvider';

const DraftContext = createContext(null);
const confirmation = {
  title: 'Existem alterações não salvas',
  message: 'Você realizou alterações que ainda não foram salvas. Deseja sair sem salvar?',
  confirmAction: 'reject',
  confirmLabel: 'Descartar alterações',
  cancelLabel: 'Continuar editando',
};

export function UnsavedChangesProvider({ children }) {
  const confirm = useConfirm();
  const [registry] = useState(() => new Set());
  const bypass = useRef(false);
  const asking = useRef(false);
  const active = useCallback(() => [...registry].map((read) => read()).filter(Boolean), [registry]);
  const blocker = useBlocker(useCallback(({ currentLocation, nextLocation, historyAction }) => {
    if (bypass.current) return false;
    if (historyAction !== 'POP' && currentLocation.pathname === nextLocation.pathname
      && currentLocation.search === nextLocation.search && currentLocation.hash === nextLocation.hash
      && currentLocation.state === nextLocation.state) return false;
    return active().some(({ dirty, busy }) => dirty || busy);
  }, [active]));
  const latestBlocker = useRef(blocker);
  useLayoutEffect(() => { latestBlocker.current = blocker; }, [blocker]);
  const blocked = blocker.state === 'blocked';

  const ask = useCallback(async () => {
    if (asking.current) return false;
    asking.current = true;
    try { return await confirm(confirmation); }
    finally { asking.current = false; }
  }, [confirm]);

  useEffect(() => {
    if (!blocked) return;
    if (asking.current || active().some(({ busy }) => busy)) { latestBlocker.current.reset(); return; }
    void ask().then((discard) => {
      const transition = latestBlocker.current;
      if (transition.state !== 'blocked') return;
      if (!discard || active().some(({ busy }) => busy)) { transition.reset(); return; }
      bypass.current = true;
      try {
        active().filter(({ dirty }) => dirty).forEach(({ onNavigate }) => onNavigate?.());
        transition.proceed();
      } finally { bypass.current = false; }
    });
  }, [blocked, active, ask]);

  useEffect(() => {
    function beforeUnload(event) {
      if (bypass.current || !active().some(({ dirty, busy }) => dirty || busy)) return;
      event.preventDefault();
      event.returnValue = '';
    }
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, [active]);

  const [context] = useState(() => ({
    register(read) {
      registry.add(read);
      return () => registry.delete(read);
    },
    ask,
    async requestNavigation(navigate) {
      if (bypass.current || asking.current || active().some(({ busy }) => busy)) return;
      if (active().some(({ dirty }) => dirty) && !await ask()) return;
      if (active().some(({ busy }) => busy)) return;
      bypass.current = true;
      try { await navigate(); }
      finally { bypass.current = false; }
    },
  }));

  return <DraftContext.Provider value={context}>{children}</DraftContext.Provider>;
}

export function useGuardedNavigation() {
  return useContext(DraftContext)?.requestNavigation;
}

export function useUnsavedChanges({ dirty, busy = false, enabled = true, onLeave, onNavigate } = {}) {
  const context = useContext(DraftContext);
  const confirm = useConfirm({ optional: true });
  const bypass = useRef(false);
  const asking = useRef(false);
  const read = useCallback(() => {
    if (!enabled || bypass.current) return null;
    return { dirty: typeof dirty === 'function' ? dirty() : dirty,
      busy: typeof busy === 'function' ? busy() : busy, onNavigate };
  }, [dirty, busy, enabled, onNavigate]);
  useLayoutEffect(() => context?.register(read), [context, read]);

  return useCallback(async (next = onLeave) => {
    if (typeof next !== 'function') next = onLeave;
    const current = read();
    if (!next || current?.busy || asking.current) return false;
    if (current?.dirty) {
      asking.current = true;
      try {
        const discard = context ? await context.ask() : confirm ? await confirm(confirmation)
          : window.confirm(confirmation.message);
        if (!discard || read()?.busy) return false;
      } finally { asking.current = false; }
    }
    bypass.current = true;
    try { next(); }
    finally { bypass.current = false; }
    return true;
  }, [context, confirm, read, onLeave]);
}

// Para rascunhos locais com valores serializáveis. Arquivos e edições na grade podem contribuir via dirty.
export function useDraftChanges(values) {
  const signature = JSON.stringify(values);
  const [saved, setSaved] = useState(signature);
  return { dirty: saved !== signature, markSaved: (next = values) => setSaved(JSON.stringify(next)) };
}

export function useExclusiveSubmit(submit) {
  const submitting = useRef(false);
  return async (event, ...args) => {
    event.preventDefault();
    event.stopPropagation();
    if (submitting.current) return;
    submitting.current = true;
    try { await submit(event, ...args); }
    finally { submitting.current = false; }
  };
}
