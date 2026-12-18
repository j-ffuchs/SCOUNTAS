import { useCallback, useLayoutEffect, useRef, useState, type Dispatch } from 'react'
import { DEFAULT_AUTO_SAVE_DELAY_MS } from '../defaults'
import { serializePreferenceKey } from '../persistence/localStorageGridPreferences'
import { type GridPreferenceKey, type GridPreferencesConfig, type GridSavedState } from '../types'
import { type ResolvedColumn } from '../utils/columns'
import { mergeSavedState, parseSavedState, type GridViewAction, type GridViewState, type MergeOptions } from '../utils/grid-state'

export type GridPreferencesStatus = 'disabled' | 'loading' | 'ready' | 'error'
export type GridSaveStatus = 'idle' | 'saving' | 'saved' | 'error'

interface UseGridPreferencesArgs<TRow> {
  config: GridPreferencesConfig | undefined
  gridId?: string
  defaults: GridViewState
  view: GridViewState
  controlledPreferenceContext?: Readonly<Record<string, string>>
  dispatch: Dispatch<GridViewAction>
  columnsById: ReadonlyMap<string, ResolvedColumn<TRow>>
  mergeOptions: MergeOptions
  serialize: (view: GridViewState) => GridSavedState
  onRestored?: (view: GridViewState) => void
}

interface Session {
  stage(view: GridViewState): void
  flush(): void
  retry(): void
  reload(discard?: boolean): void
}

const activeGridKeys = new Set<string>()

function fingerprint(state: GridSavedState) {
  return JSON.stringify({ ...state, savedAt: undefined })
}

function isConflict(error: unknown) {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'GRID_PREFERENCES_CONFLICT'
}

export function useGridPreferences<TRow>(args: UseGridPreferencesArgs<TRow>) {
  const { config, gridId, view } = args
  const [status, setStatus] = useState<GridPreferencesStatus>(config ? 'loading' : 'disabled')
  const [cached, setCached] = useState(false)
  const [saveStatus, setSaveStatus] = useState<GridSaveStatus>('idle')
  const [error, setError] = useState<unknown>(null)
  const latest = useRef(args)
  const session = useRef<Session | null>(null)
  useLayoutEffect(() => { latest.current = args })

  const repository = config?.repository
  const reloadToken = config?.reloadToken
  const autoSave = config?.autoSave ?? true
  const delay = config?.autoSaveDelayMs ?? DEFAULT_AUTO_SAVE_DELAY_MS
  useLayoutEffect(() => {
    const cfg = latest.current.config
    if (!cfg || !gridId) return
    const { repository } = cfg
    const key: GridPreferenceKey = { ...cfg.key, gridId, stateVersion: cfg.schemaVersion }
    const identity = serializePreferenceKey(key)
    if (activeGridKeys.has(identity)) {
      console.warn('[3TonDataGrid] gridId duplicado:', gridId)
      setStatus('disabled')
      return
    }
    activeGridKeys.add(identity)
    let active = true
    let ready = false
    let saving = false
    let conflict = false
    let baseline: string | undefined
    let draft: GridSavedState | undefined
    let dueAt = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    let savedTimer: ReturnType<typeof setTimeout> | undefined

    const seed = () => latest.current.serialize(latest.current.defaults)
    const parse = (raw: unknown) => {
      if (raw == null) return null
      const current = latest.current
      const result = parseSavedState(raw, cfg.schemaVersion, cfg.migrations)
      if (!result.ok) throw new Error('Preferências da grade inválidas. ' + result.reason)
      return mergeSavedState(result.state, current.defaults, current.columnsById, current.mergeOptions)
    }
    const apply = (state: GridViewState, restored: boolean) => {
      const current = latest.current
      baseline = fingerprint(current.serialize(state))
      current.dispatch({ type: 'restore', state })
      if (restored) current.onRestored?.(state)
    }
    const report = (failure: unknown) => {
      if (!active) return
      setError(failure)
      cfg.onError?.(failure)
    }
    const flush = () => {
      clearTimeout(timer)
      if (!ready || !draft || saving || conflict) return
      const payload = draft
      const attempted = fingerprint(payload)
      saving = true
      clearTimeout(savedTimer)
      if (active) setSaveStatus('saving')
      void Promise.resolve().then(() => repository.save(key, payload, seed())).then(() => {
        baseline = attempted
        if (draft && fingerprint(draft) === attempted) draft = undefined
        if (active) {
          setSaveStatus('saved')
          savedTimer = setTimeout(() => setSaveStatus('idle'), 1800)
          setError(null)
          setStatus('ready')
        }
        saving = false
        if (draft && (autoSave || !active)) {
          clearTimeout(timer)
          timer = setTimeout(flush, active ? Math.max(0, dueAt - Date.now()) : 0)
        }
      }).catch((failure: unknown) => {
        saving = false
        conflict = isConflict(failure)
        if (active) {
          setSaveStatus('error')
          setStatus('error')
        }
        report(failure)
      })
    }

    async function load(discard = false, initial = false) {
      if (saving) return
      clearTimeout(timer)
      clearTimeout(savedTimer)
      ready = false
      setStatus('loading')
      setError(null)
      const defaults = latest.current.defaults
      const fallback = latest.current.controlledPreferenceContext === undefined ? defaults
        : { ...defaults, preferenceContext: { ...latest.current.controlledPreferenceContext } }
      let initialCache: GridViewState | null = null
      if (initial) {
        try {
          initialCache = parse(repository.readCache?.(key, seed()))
          if (initialCache) {
            latest.current.dispatch({ type: 'restore', state: initialCache })
            setCached(true)
          }
        } catch {
          // A resposta do servidor ainda pode ser usada.
        }
      }
      try {
        const raw = await (discard && repository.discardDraft
          ? repository.discardDraft(key, seed())
          : repository.load(key, seed()))
        if (!active) return
        let restored: GridViewState | null
        try {
          restored = parse(raw)
        } catch (failure) {
          if (repository.preserveInvalid) throw failure
          await repository.remove?.(key)
          if (!active) return
          restored = null
        }
        conflict = false
        draft = repository.hasDraft?.(key) && restored ? latest.current.serialize(restored) : undefined
        apply(restored ?? (initial ? fallback : latest.current.defaults), restored !== null || !initial)
        ready = true
        setCached(true)
        setStatus('ready')
        setSaveStatus('idle')
        if (autoSave && draft) timer = setTimeout(flush, delay)
      } catch (failure) {
        if (!active) return
        conflict = isConflict(failure)
        if (initial) {
          apply(initialCache ?? fallback, initialCache !== null)
          if (initialCache && repository.hasDraft?.(key)) draft = latest.current.serialize(initialCache)
        }
        ready = true
        setCached(true)
        setStatus('error')
        report(failure)
      }
    }

    const current: Session = {
      stage(state) {
        if (!ready) return
        const payload = latest.current.serialize(state)
        const snapshot = fingerprint(payload)
        if ((!draft && snapshot === baseline) || (draft && snapshot === fingerprint(draft))) return
        draft = payload
        repository.stage?.(key, payload)
        if (autoSave) {
          dueAt = Date.now() + delay
          clearTimeout(timer)
          if (!conflict) timer = setTimeout(flush, delay)
        }
      },
      flush,
      retry() {
        if (draft) flush()
        else void load()
      },
      reload(discard) { void load(discard) },
    }
    session.current = current
    void load(false, true)
    return () => {
      active = false
      activeGridKeys.delete(identity)
      clearTimeout(timer)
      clearTimeout(savedTimer)
      if (autoSave) flush()
      if (session.current === current) session.current = null
    }
  }, [gridId, repository, reloadToken, autoSave, delay])

  useLayoutEffect(() => {
    if (autoSave) session.current?.stage(view)
  }, [view, status, autoSave])

  const saveNow = useCallback(() => {
    const current = session.current
    current?.stage(latest.current.view)
    current?.flush()
  }, [])
  const retry = useCallback(() => session.current?.retry(), [])
  const reloadSaved = useCallback(() => session.current?.reload(true), [])
  return { status: config ? status : 'disabled', cached, saveStatus, autoSave, error, conflict: isConflict(error), saveNow, retry, reloadSaved }
}
