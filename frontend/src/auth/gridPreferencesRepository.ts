import axios from 'axios'
import { z } from 'zod'
import { serializePreferenceKey } from 'shared/components/3TonDataGrid/persistence/localStorageGridPreferences'
import { gridSavedStateSchema } from 'shared/components/3TonDataGrid/persistence/types'
import { type GridPreferenceKey, type GridPreferencesRepository, type GridSavedState } from 'shared/components/3TonDataGrid/types'

const layoutSchema = gridSavedStateSchema.pick({ columns: true, density: true, wrapCells: true, totalsScope: true })
const querySchema = gridSavedStateSchema.pick({
  sorting: true, groupBy: true, groupsExpanded: true, filterMode: true, locateOperator: true,
  pageSize: true, filters: true, serverFilters: true, searchTags: true,
})
const documentSchema = z.strictObject({
  stateVersion: z.number().int().positive().nullable(),
  revision: z.string().min(1).max(64).nullable(),
  layout: layoutSchema.nullable(),
  query: querySchema.nullable(),
})
type Layout = z.infer<typeof layoutSchema>
type Query = z.infer<typeof querySchema>
type Document = z.infer<typeof documentSchema>
const REVALIDATE_AFTER_MS = 5000
interface Session {
  document?: Document
  draft?: GridSavedState
  queue: Promise<void>
  checkedAt?: number
}

export class GridPreferencesConflict extends Error {
  readonly code = 'GRID_PREFERENCES_CONFLICT'
}

function sections(state: GridSavedState): { layout: Layout; query: Query } {
  const { columns, density, wrapCells, totalsScope, sorting, groupBy, groupsExpanded,
    filterMode, locateOperator, pageSize, filters, serverFilters, searchTags } = state
  const omitServerField = (items: GridSavedState['filters']) =>
    items?.map(({ columnId, valueType, operator, value, valueTo }) => ({ columnId, valueType, operator, value, valueTo }))
  return {
    layout: { columns, density, wrapCells, totalsScope },
    query: {
      sorting, groupBy, groupsExpanded, filterMode, locateOperator, pageSize,
      filters: omitServerField(filters),
      serverFilters: omitServerField(serverFilters),
      searchTags,
    },
  }
}

const equals = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

function toState(document: Document | undefined, defaults: GridSavedState): GridSavedState | null {
  if (document?.stateVersion !== defaults.schemaVersion || (!document.layout && !document.query)) return null
  return gridSavedStateSchema.parse({ ...defaults, ...document.layout, ...document.query })
}

function cacheKey(key: GridPreferenceKey) {
  return serializePreferenceKey(key, '3ton:remote-grid') + ':state=' + key.stateVersion
}

function readCache(key: GridPreferenceKey): Document | undefined {
  try {
    const raw = window.localStorage.getItem(cacheKey(key))
    if (raw) {
      const document = documentSchema.parse(JSON.parse(raw))
      if (document.query) document.query = { ...document.query, filters: undefined, serverFilters: undefined, searchTags: undefined }
      return document
    }
  } catch {
    // O armazenamento local é opcional.
  }
}

function cache(key: GridPreferenceKey, document: Document) {
  try {
    // Termos livres podem conter dados pessoais, mesmo em colunas comuns.
    const query = document.query ? { ...document.query, filters: undefined, serverFilters: undefined, searchTags: undefined } : null
    window.localStorage.setItem(cacheKey(key), JSON.stringify({ ...document, query }))
  } catch {
    // A API continua disponível quando o navegador recusa a gravação.
  }
}

export function createGridPreferencesRepository(): GridPreferencesRepository {
  const sessions = new Map<string, Session>()
  function session(key: GridPreferenceKey) {
    const id = cacheKey(key)
    let current = sessions.get(id)
    if (!current) {
      current = { queue: Promise.resolve() }
      sessions.set(id, current)
    }
    return current
  }
  const url = (key: GridPreferenceKey) => '/api/grid-preferences/' + encodeURIComponent(key.gridId)
  const options = (key: GridPreferenceKey) => ({
    timeout: 4000,
    headers: { 'X-Grid-User': String(key.userId) },
  })
  async function fetchDocument(key: GridPreferenceKey) {
    const { data } = await axios.get<unknown>(url(key), options(key))
    return documentSchema.parse(data)
  }
  function refresh(key: GridPreferenceKey, defaults: GridSavedState, discard: boolean) {
    const current = session(key)
    const read = current.queue.then(async () => {
      const recentlyChecked = current.checkedAt !== undefined && Date.now() - current.checkedAt < REVALIDATE_AFTER_MS
      const document = !discard && current.document && recentlyChecked && !current.draft
        ? current.document : await fetchDocument(key)
      const state = toState(document, defaults)
      if ((document.stateVersion ?? 0) > defaults.schemaVersion) {
        throw new GridPreferencesConflict('As preferências pertencem a uma versão mais recente da grade.')
      }
      if (current.draft && !discard) return current.draft
      if (document !== current.document || discard) current.checkedAt = Date.now()
      current.document = document
      current.draft = undefined
      cache(key, document)
      return state
    })
    current.queue = read.then(() => {}, () => {})
    return read
  }
  function saveDocument(key: GridPreferenceKey, state: GridSavedState, defaults: GridSavedState) {
    const current = session(key)
    const next = sections(state)
    const seed = sections(defaults)
    const layout = equals(next.layout, seed.layout) ? null : next.layout
    const query = equals(next.query, seed.query) ? null : next.query
    const write = current.queue.then(async () => {
      let base = current.document
      if (!base) {
        // Uma edição offline iniciada sem revisão conhecida só pode criar um registro.
        const remote = await fetchDocument(key)
        if (remote.revision !== null) {
          throw new GridPreferencesConflict('Há preferências no servidor. Carregue a versão salva para continuar.')
        }
        base = remote
      }
      const body = { stateVersion: state.schemaVersion, revision: base.revision, layout, query }
      const committed = toState(base, defaults)
      const normalized = committed && sections(committed)
      const sameLayout = base.layout === null ? layout === null : equals(normalized?.layout, layout)
      const sameQuery = base.query === null ? query === null : equals(normalized?.query, query)
      if (sameLayout && sameQuery && (base.stateVersion === body.stateVersion || base.revision === null)) {
        current.document = base
        if (current.draft && equals(sections(current.draft), next)) current.draft = undefined
        if (!current.draft) cache(key, base)
        return
      }
      try {
        const { data } = await axios.put<unknown>(url(key), body, options(key))
        const revision = documentSchema.shape.revision.unwrap().parse(
          typeof data === 'object' && data !== null && 'revision' in data ? data.revision : undefined,
        )
        current.document = { ...body, revision }
        current.checkedAt = Date.now()
        if (current.draft && equals(sections(current.draft), next)) current.draft = undefined
        if (!current.draft) cache(key, current.document)
      } catch (error) {
        if (axios.isAxiosError(error) && error.response?.status === 409) {
          throw new GridPreferencesConflict('As preferências mudaram em outra aba. Carregue a versão salva para continuar.')
        }
        throw error
      }
    })
    current.queue = write.catch(() => {})
    return write
  }

  return {
    preserveInvalid: true,
    readCache(key, defaults) {
      const current = session(key)
      if (current.draft) return current.draft
      try {
        const cached = readCache(key)
        const initial = toState(cached, defaults)
        return initial
      } catch {
        return null
      }
    },
    stage(key, state) {
      const current = session(key)
      current.draft = state
      cache(key, { ...sections(state), stateVersion: state.schemaVersion, revision: current.document?.revision ?? null })
    },
    hasDraft: (key) => session(key).draft !== undefined,
    load: (key, defaults) => defaults ? refresh(key, defaults, false) : Promise.resolve(null),
    discardDraft: (key, defaults) => refresh(key, defaults, true),
    save: (key, state, defaults) => defaults ? saveDocument(key, state, defaults) : Promise.reject(new Error('Padrão da grade ausente.')),
  }
}
