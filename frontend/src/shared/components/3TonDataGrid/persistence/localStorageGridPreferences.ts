import { PREFERENCES_FORMAT_VERSION, PREFERENCES_NAMESPACE } from '../defaults'
import {
  type GridPreferenceKey,
  type GridPreferencesRepository,
  type GridSavedState,
} from '../types'

/** Chave namespaced e versionada: usuário + empresa + filial + tela + grid. */
export function serializePreferenceKey(
  key: GridPreferenceKey,
  namespace = PREFERENCES_NAMESPACE,
): string {
  const part = (v: string | number | undefined) =>
    v === undefined || v === '' ? '-' : encodeURIComponent(String(v))
  return [
    namespace,
    `v${PREFERENCES_FORMAT_VERSION}`,
    `tela=${part(key.screen)}`,
    `grid=${part(key.gridId)}`,
    `u=${part(key.userId)}`,
    `e=${part(key.companyId)}`,
    `f=${part(key.branchId)}`,
  ].join(':')
}

function safeStorage(storage?: Storage): Storage | null {
  if (storage) return storage
  try {
    return typeof window !== 'undefined' ? window.localStorage : null
  } catch {
    // Acesso ao localStorage pode lançar em modo privado/políticas do host.
    return null
  }
}

/**
 * Repositório local para consumidores que não usam a API da aplicação.
 * Payload validado pelo grid ao carregar.
 */
export function createLocalStorageGridPreferences(
  storage?: Storage,
  namespace = PREFERENCES_NAMESPACE,
): GridPreferencesRepository {
  return {
    load(key) {
      const target = safeStorage(storage)
      const raw = target?.getItem(serializePreferenceKey(key, namespace)) ?? null
      if (raw === null) return Promise.resolve(null)
      try {
        return Promise.resolve(JSON.parse(raw) as unknown)
      } catch (error) {
        return Promise.reject(error instanceof Error ? error : new Error(String(error)))
      }
    },
    save(key, state: GridSavedState) {
      const target = safeStorage(storage)
      if (!target) return Promise.reject(new Error('localStorage indisponível.'))
      try {
        target.setItem(serializePreferenceKey(key, namespace), JSON.stringify(state))
        return Promise.resolve()
      } catch (error) {
        return Promise.reject(error instanceof Error ? error : new Error(String(error)))
      }
    },
    remove(key) {
      safeStorage(storage)?.removeItem(serializePreferenceKey(key, namespace))
      return Promise.resolve()
    },
  }
}
