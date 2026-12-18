import { PREFERENCES_FORMAT_VERSION } from '../defaults'
import { type TagFilter } from 'shared/components/TagSearchPanel'
import { gridSavedStateSchema, schemaVersionProbe } from '../persistence/types'
import {
  type GridAggregate,
  type GridDensity,
  type GridFilter,
  type GridFilterMode,
  type GridLocateOperator,
  type GridPinned,
  type GridPreferencesMigration,
  type GridSavedState,
  type GridSort,
  type GridTotalsScope,
} from '../types'
import { clampWidth, type ResolvedColumn } from './columns'
import { getAllowedAggregates } from './aggregation'

export interface GridColumnState {
  id: string
  width: number | null
  visible: boolean
  pinned: GridPinned | null
  aggregate?: GridAggregate
}

/** Estado visual do grid (o que é persistido como "visão" do usuário). */
export interface GridViewState {
  columns: GridColumnState[]
  density: GridDensity
  wrapCells: boolean
  sorting: GridSort[]
  groupBy: string[]
  groupsExpanded: boolean
  filterMode: GridFilterMode
  locateOperator: GridLocateOperator
  totalsScope: GridTotalsScope
  pageSize: number
  filters: GridFilter[]
  serverFilters?: GridFilter[]
  searchTags?: TagFilter[]
  preferenceContext?: Record<string, string>
}

export interface DefaultViewOptions {
  density: GridDensity
  wrapCells: boolean
  groupBy: readonly string[]
  groupableColumnIds?: readonly string[]
  groupsExpanded?: boolean
  filterMode: GridFilterMode
  totalsScope: GridTotalsScope
  pageSize: number
  preferenceContext?: Readonly<Record<string, string>>
  autoFitDeclaredWidths?: boolean
}

export function createDefaultViewState<TRow>(
  columns: readonly ResolvedColumn<TRow>[],
  options: DefaultViewOptions,
): GridViewState {
  return {
    columns: columns.map((c) => ({
      id: c.id,
      width: c.def.width !== undefined && (!options.autoFitDeclaredWidths || !c.resizable)
        ? clampWidth(c, c.def.width) : null,
      visible: c.def.visible ?? true,
      pinned: c.def.pinned ?? null,
    })),
    density: options.density,
    wrapCells: options.wrapCells,
    sorting: [],
    groupBy: options.groupBy.filter((id) => options.groupableColumnIds?.includes(id) ?? columns.some((c) => c.id === id && c.groupable)),
    groupsExpanded: options.groupsExpanded ?? true,
    filterMode: options.filterMode,
    locateOperator: 'contains',
    totalsScope: options.totalsScope,
    pageSize: options.pageSize,
    filters: [],
    searchTags: [],
    ...(options.preferenceContext === undefined ? {} : { preferenceContext: { ...options.preferenceContext } }),
  }
}

/**
 * Mescla colunas salvas com as do código:
 * - IDs removidos do código são ignorados (sem colunas fantasmas);
 * - colunas novas entram na posição padrão, após a vizinha anterior.
 */
export function mergeColumnStates<TRow>(
  saved: readonly GridColumnState[],
  defaults: readonly GridColumnState[],
  columnsById: ReadonlyMap<string, ResolvedColumn<TRow>>,
): GridColumnState[] {
  const seen = new Set<string>()
  const defaultsById = new Map(defaults.map((column) => [column.id, column]))
  const result: GridColumnState[] = []
  for (const s of saved) {
    const column = columnsById.get(s.id)
    if (!column || seen.has(s.id)) continue
    seen.add(s.id)
    result.push({
      id: s.id,
      width: column.resizable ? (s.width === null ? null : clampWidth(column, s.width))
        : defaultsById.get(s.id)?.width ?? null,
      visible: column.hideable ? s.visible : true,
      pinned: s.pinned,
      ...(s.aggregate !== undefined && getAllowedAggregates(column).includes(s.aggregate)
        ? { aggregate: s.aggregate } : {}),
    })
  }
  defaults.forEach((d, index) => {
    if (seen.has(d.id)) return
    let insertAt = 0
    for (let i = index - 1; i >= 0; i--) {
      const pos = result.findIndex((r) => r.id === defaults[i].id)
      if (pos >= 0) {
        insertAt = pos + 1
        break
      }
    }
    result.splice(insertAt, 0, d)
    seen.add(d.id)
  })
  return result
}

export interface MergeOptions {
  pageSizeOptions: readonly number[]
  allowedFilterModes: readonly GridFilterMode[]
  persistFilters: boolean
  multiSort?: boolean
  isServer?: boolean
  groupableColumnIds?: readonly string[]
}

export function mergeSavedState<TRow>(
  saved: GridSavedState,
  defaults: GridViewState,
  columnsById: ReadonlyMap<string, ResolvedColumn<TRow>>,
  options: MergeOptions,
): GridViewState {
  const exists = (id: string) => columnsById.has(id)
  const compatibleFilters = (filters: GridFilter[] | undefined, fallback: GridFilter[] = []) =>
    (filters ?? fallback).flatMap((filter) => {
      const column = columnsById.get(filter.columnId)
      if (!column?.filterable || column.def.sensitive || column.valueType !== filter.valueType) return []
      return [{ ...filter, serverField: column.serverField }]
    })
  return {
    columns: mergeColumnStates(
      saved.columns.map((c) => ({
        id: c.id,
        width: c.width ?? null,
        visible: c.visible,
        pinned: c.pinned ?? null,
        ...(c.aggregate === undefined ? {} : { aggregate: c.aggregate }),
      })),
      defaults.columns,
      columnsById,
    ),
    density: saved.density,
    wrapCells: saved.wrapCells,
    sorting: saved.sorting.filter(
      (s) => exists(s.columnId) && columnsById.get(s.columnId)?.sortable === true,
    ).slice(0, options.multiSort === false ? 1 : undefined),
    groupBy: saved.groupBy.filter((id) => options.groupableColumnIds?.includes(id) ?? columnsById.get(id)?.groupable === true),
    groupsExpanded: defaults.groupsExpanded,
    filterMode: options.allowedFilterModes.includes(saved.filterMode)
      ? saved.filterMode
      : defaults.filterMode,
    locateOperator: saved.locateOperator,
    totalsScope: saved.totalsScope,
    pageSize:
      saved.pageSize !== undefined && options.pageSizeOptions.includes(saved.pageSize)
        ? saved.pageSize
        : defaults.pageSize,
    filters: options.persistFilters
      ? compatibleFilters(options.isServer && saved.serverFilters === undefined ? undefined : saved.filters, defaults.filters)
      : defaults.filters,
    ...(options.isServer ? {
      serverFilters: options.persistFilters
        ? compatibleFilters(saved.serverFilters ?? saved.filters, defaults.serverFilters) : defaults.serverFilters,
    } : {}),
    searchTags: options.persistFilters
      ? (saved.searchTags ?? []).filter((tag) => tag.columnId === undefined ||
        (exists(tag.columnId) && columnsById.get(tag.columnId)?.def.searchable !== false &&
          columnsById.get(tag.columnId)?.def.sensitive !== true))
      : defaults.searchTags,
    ...((saved.preferenceContext ?? defaults.preferenceContext) === undefined ? {} : {
      preferenceContext: { ...(saved.preferenceContext ?? defaults.preferenceContext) },
    }),
  }
}

export function toSavedState(
  view: GridViewState,
  schemaVersion: number,
  persistFilters: boolean,
  now: Date = new Date(),
): GridSavedState {
  return {
    formatVersion: PREFERENCES_FORMAT_VERSION,
    schemaVersion,
    columns: view.columns.map((c) => ({
      id: c.id,
      width: c.width,
      visible: c.visible,
      pinned: c.pinned,
      ...(c.aggregate === undefined ? {} : { aggregate: c.aggregate }),
    })),
    density: view.density,
    wrapCells: view.wrapCells,
    sorting: view.sorting,
    groupBy: view.groupBy,
    groupsExpanded: view.groupsExpanded,
    filterMode: view.filterMode,
    locateOperator: view.locateOperator,
    totalsScope: view.totalsScope,
    pageSize: view.pageSize,
    ...(persistFilters ? { filters: view.filters, serverFilters: view.serverFilters, searchTags: view.searchTags ?? [] } : {}),
    ...(view.preferenceContext === undefined ? {} : { preferenceContext: { ...view.preferenceContext } }),
    savedAt: now.toISOString(),
  }
}

export type ParseSavedResult =
  | { ok: true; state: GridSavedState }
  | { ok: false; reason: string }

/** Aplica migrações puras e valida com Zod. Nunca lança. */
export function parseSavedState(
  raw: unknown,
  currentVersion: number,
  migrations: Readonly<Partial<Record<number, GridPreferencesMigration>>> = {},
): ParseSavedResult {
  const probe = schemaVersionProbe.safeParse(raw)
  if (!probe.success) return { ok: false, reason: 'Payload sem schemaVersion.' }
  let version = probe.data.schemaVersion
  if (version > currentVersion) {
    return { ok: false, reason: `schemaVersion ${version} é mais nova que ${currentVersion}.` }
  }
  let value: unknown = raw
  try {
    while (version < currentVersion) {
      const migrate = migrations[version]
      if (!migrate) return { ok: false, reason: `Sem migração a partir da versão ${version}.` }
      value = migrate(value)
      version++
    }
  } catch (error) {
    return { ok: false, reason: `Falha na migração: ${String(error)}` }
  }
  const candidate =
    typeof value === 'object' && value !== null ? { ...value, schemaVersion: currentVersion } : value
  const parsed = gridSavedStateSchema.safeParse(candidate)
  if (!parsed.success) return { ok: false, reason: parsed.error.message }
  return { ok: true, state: parsed.data }
}

/** Colunas fixadas primeiro, preservando a ordem relativa. */
export function orderForRender(columns: readonly GridColumnState[]): GridColumnState[] {
  return [...columns.filter((c) => c.pinned), ...columns.filter((c) => !c.pinned)]
}

export function moveColumnState(
  columns: readonly GridColumnState[],
  id: string,
  toIndex: number,
): GridColumnState[] {
  const from = columns.findIndex((c) => c.id === id)
  if (from < 0) return [...columns]
  const target = Math.max(0, Math.min(columns.length - 1, toIndex))
  const next = [...columns]
  const [moved] = next.splice(from, 1)
  next.splice(target, 0, moved)
  return next
}

// ---------------------------------------------------------------------------
// Reducer
// ---------------------------------------------------------------------------

export type GridViewAction =
  | { type: 'restore'; state: GridViewState }
  | { type: 'reset-layout'; defaults: GridViewState }
  | { type: 'reset-query'; defaults: GridViewState }
  | { type: 'set-columns'; columns: GridColumnState[] }
  | { type: 'set-width'; id: string; width: number }
  | { type: 'set-widths'; widths: Readonly<Partial<Record<string, number>>> }
  | { type: 'toggle-visible'; id: string; visible?: boolean }
  | { type: 'move'; id: string; toIndex: number }
  | { type: 'pin'; id: string; pinned: GridPinned | null }
  | { type: 'density'; density: GridDensity }
  | { type: 'wrap'; wrapCells: boolean }
  | { type: 'sorting'; sorting: GridSort[] }
  | { type: 'group-by'; groupBy: string[] }
  | { type: 'groups-expanded'; expanded: boolean }
  | { type: 'filter-mode'; filterMode: GridFilterMode }
  | { type: 'locate-operator'; operator: GridLocateOperator }
  | { type: 'totals-scope'; scope: GridTotalsScope }
  | { type: 'page-size'; pageSize: number }
  | { type: 'filters'; filters: GridFilter[] }

export function gridViewReducer(state: GridViewState, action: GridViewAction): GridViewState {
  switch (action.type) {
    case 'restore':
      return action.state
    case 'reset-layout':
      return {
        ...state,
        columns: action.defaults.columns,
        density: action.defaults.density,
        wrapCells: action.defaults.wrapCells,
        totalsScope: action.defaults.totalsScope,
      }
    case 'reset-query':
      return {
        ...state,
        sorting: action.defaults.sorting,
        groupBy: action.defaults.groupBy,
        groupsExpanded: action.defaults.groupsExpanded,
        filterMode: action.defaults.filterMode,
        locateOperator: action.defaults.locateOperator,
        pageSize: action.defaults.pageSize,
        filters: action.defaults.filters,
        serverFilters: action.defaults.serverFilters,
        searchTags: action.defaults.searchTags,
      }
    case 'set-columns':
      return { ...state, columns: action.columns }
    case 'set-width':
      return {
        ...state,
        columns: state.columns.map((c) => (c.id === action.id ? { ...c, width: action.width } : c)),
      }
    case 'set-widths':
      return {
        ...state,
        columns: state.columns.map((c) => ({ ...c, width: action.widths[c.id] ?? c.width })),
      }
    case 'toggle-visible':
      return {
        ...state,
        columns: state.columns.map((c) =>
          c.id === action.id ? { ...c, visible: action.visible ?? !c.visible } : c,
        ),
      }
    case 'move':
      return { ...state, columns: moveColumnState(state.columns, action.id, action.toIndex) }
    case 'pin':
      return {
        ...state,
        columns: state.columns.map((c) => (c.id === action.id ? { ...c, pinned: action.pinned } : c)),
      }
    case 'density':
      return { ...state, density: action.density }
    case 'wrap':
      return { ...state, wrapCells: action.wrapCells }
    case 'sorting':
      return { ...state, sorting: action.sorting }
    case 'group-by':
      return { ...state, groupBy: action.groupBy }
    case 'groups-expanded':
      return { ...state, groupsExpanded: action.expanded }
    case 'filter-mode':
      return { ...state, filterMode: action.filterMode }
    case 'locate-operator':
      return { ...state, locateOperator: action.operator }
    case 'totals-scope':
      return { ...state, totalsScope: action.scope }
    case 'page-size':
      return { ...state, pageSize: action.pageSize }
    case 'filters':
      return { ...state, filters: action.filters }
  }
}
