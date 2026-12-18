import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { type GridColumnDef, type GridPreferencesConfig, type GridPreferencesRepository } from '../types'

export interface GridPreferencesEnvironment {
  screen: string
  userId: string
  createRepository: (columns: ReadonlyMap<string, string>) => GridPreferencesRepository
}

const Context = createContext<GridPreferencesEnvironment | null>(null)

/** Injeção pela aplicação: shared não conhece HTTP nem autenticação. */
export function GridPreferencesEnvironmentProvider({ value, children }: { value: GridPreferencesEnvironment | null; children: ReactNode }) {
  return <Context.Provider value={value}>{children}</Context.Provider>
}

export function useResolvedGridPreferences<TRow extends object>(args: {
  gridId?: string
  stateVersion?: number
  columns: readonly GridColumnDef<TRow>[]
  groupingColumns?: readonly GridColumnDef<TRow>[]
  preferences?: GridPreferencesConfig
  persistPreferences?: boolean
}) {
  const environment = useContext(Context)
  const validId = args.gridId !== undefined && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(args.gridId)
  const stateVersion = args.stateVersion ?? 1
  const validVersion = Number.isInteger(stateVersion) && stateVersion >= 1 && stateVersion <= 2147483647
  // Inline arrays de colunas não devem provocar novos loads em cada render.
  const columnKeys = JSON.stringify([...args.columns, ...(args.groupingColumns ?? [])].map((c) => [c.id, c.preferenceKey ?? c.id]))
  const automatic = useMemo<GridPreferencesConfig | undefined>(() => {
    if (!environment || args.preferences || args.persistPreferences === false || !validId || !validVersion) return undefined
    const entries: unknown = JSON.parse(columnKeys)
    const keys = new Map<string, string>()
    if (Array.isArray(entries)) for (const entry of entries) {
      if (Array.isArray(entry) && typeof entry[0] === 'string' && typeof entry[1] === 'string') keys.set(entry[0], entry[1])
    }
    return {
      key: { screen: environment.screen, userId: environment.userId },
      repository: environment.createRepository(keys),
      schemaVersion: stateVersion, autoSave: true, persistFilters: true,
    }
  }, [environment, args.preferences, args.persistPreferences, columnKeys, validId, validVersion, stateVersion])
  return !validId || args.persistPreferences === false ? undefined : args.preferences ?? automatic
}

/** ID opaco e estável para componentes/metadados dinâmicos; não depende de posição. */
export function stablePreferenceId(value: string): string {
  let a = 2166136261
  let b = 2246822507
  for (let i = 0; i < value.length; i++) {
    a = Math.imul(a ^ value.charCodeAt(i), 16777619)
    b = Math.imul(b ^ value.charCodeAt(i), 3266489909)
  }
  return `p_${(a >>> 0).toString(16).padStart(8, '0')}${(b >>> 0).toString(16).padStart(8, '0')}`
}
