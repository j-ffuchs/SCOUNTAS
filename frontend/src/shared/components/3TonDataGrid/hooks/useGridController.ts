import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type RefObject,
} from 'react'
import { apresentarErro } from 'shared/erro/apresentarErro'
import { useExibirErro } from 'shared/erro/ErroDialogProvider'
import {
  COLUMN_FILTER_ENABLED,
  DEFAULT_COLUMN_WIDTH,
  DEFAULT_PAGE_SIZE,
  DEFAULT_PAGE_SIZE_OPTIONS,
  DETAIL_COLUMN_WIDTH,
  SELECTION_COLUMN_WIDTH,
} from '../defaults'
import {
  type GridAggregate,
  type GridFilter,
  type GridFilterMode,
  type GridLocateOperator,
  type GridPinned,
  type GridRowAction,
  type GridRowId,
  type GridSort,
  type ThreeTonDataGridProps,
} from '../types'
import {
  computeAutoFitWidth,
  computeAutoFitWidths,
  fitMeasuredColumns,
  getAutoFitFont,
  measureAutoFitColumns,
  type AutoFitMeasurement,
} from '../utils/autofit'
import { getAllowedAggregates } from '../utils/aggregation'
import {
  clampWidth,
  getCellText,
  resolveColumns,
  type ResolvedColumn,
} from '../utils/columns'
import { applyFilters, findLocateIndex } from '../utils/filtering'
import { filterRowsBySearch } from '../utils/grid-search'
import {
  createDefaultViewState,
  gridViewReducer,
  mergeColumnStates,
  moveColumnState,
  orderForRender,
  toSavedState,
  type GridColumnState,
  type GridViewState,
  type GridViewAction,
} from '../utils/grid-state'
import { buildDisplayItems, groupPathForRow, rowKey, type GridDisplayItem } from '../utils/grouping'
import { matchesShortcut } from '../utils/keyboard'
import { sortRows, nextSorting } from '../utils/sorting'
import { useGridEditing } from './useGridEditing'
import { useGridPreferences } from './useGridPreferences'
import { useGridQueryState } from './useGridQueryState'
import { useGridGroupingRows } from './useGridGroupingRows'

export interface VisibleColumn<TRow> {
  column: ResolvedColumn<TRow>
  state: GridColumnState
  width: number
  /** Deslocamento `left` quando a coluna está fixada; `null` caso contrário. */
  stickyLeft: number | null
  index: number
}

export type GridToastSeverity = 'success' | 'error' | 'warning' | 'info'
export interface GridToast {
  id: number
  message: string
  severity: GridToastSeverity
}

export type ExportScope = 'selected' | 'filtered' | 'page' | 'server-all'

export interface FilterEditorState {
  columnId: string
  anchor: HTMLElement
  initialText: string
  mode: 'filter' | 'locate'
}

export interface ContextMenuState {
  top: number
  left: number
}

interface FocusState {
  key: string | null
  columnId: string | null
  index: number
}

const CLIENT_FILTER_MODES: readonly GridFilterMode[] = ['disabled', 'locate', 'filter-loaded']
const SERVER_FILTER_MODES: readonly GridFilterMode[] = [
  'disabled',
  'locate',
  'filter-loaded',
  'server',
]

const NO_LOCAL_FILTERS: readonly GridFilter[] = []
const NO_SEARCH_TAGS: readonly [] = []
const NO_ROWS: readonly never[] = []
const GROUPING_VALUE_ERROR = new Error('Não foi possível agrupar uma coluna com dados inválidos. Confira os valores de origem.')

function isActionEnabled<TRow>(action: GridRowAction<TRow>, row: TRow): boolean {
  return !(action.disabled?.(row) ?? false)
}

export interface GridRefs {
  containerRef: RefObject<HTMLDivElement | null>
  headerElements: RefObject<Map<string, HTMLElement>>
}

export function useGridController<TRow extends object>(
  props: ThreeTonDataGridProps<TRow>,
  { containerRef, headerElements }: GridRefs,
) {
  const { rows, getRowId, gridId, onFilteredRowsChange } = props
  const isServer = props.dataMode === 'server'
  const columnFiltersEnabled = props.enableColumnFilters ?? COLUMN_FILTER_ENABLED
  const editMode = props.editMode ?? 'readonly'
  const selectionMode = props.selectionMode ?? 'none'
  const selectOnRowClick = props.selectOnRowClick ?? true
  const pageSizeOptions = props.pageSizeOptions ?? DEFAULT_PAGE_SIZE_OPTIONS
  const defaultPageSize = props.defaultPageSize ?? DEFAULT_PAGE_SIZE
  const multiSort = props.multiSort ?? true
  const groupingEnabled = (props.enableGrouping ?? true) && (!isServer || props.loadAllRowsForGrouping !== undefined)
  const allowedFilterModes = isServer ? SERVER_FILTER_MODES : CLIENT_FILTER_MODES
  const requestedMode = props.filterMode ?? (isServer ? 'server' : 'filter-loaded')
  const initialFilterMode = allowedFilterModes.includes(requestedMode) ? requestedMode : 'filter-loaded'
  const perms = useMemo(
    () => ({
      canAdd: true,
      canEdit: true,
      canDelete: true,
      canCopy: true,
      canExport: true,
      canEditCells: true,
      ...props.permissions,
    }),
    [props.permissions],
  )
  // Declarar o ref aqui permite que o React Compiler reconheça sua identidade
  // estável e preserve os callbacks memoizados que leem as props nos eventos.
  const latestProps = useRef(props)
  useEffect(() => { latestProps.current = props })
  const domId = useId()

  // ---- Colunas e visão -----------------------------------------------------
  const resolved = useMemo(() => resolveColumns(props.columns), [props.columns])
  const columnsById = useMemo(() => new Map(resolved.map((c) => [c.id, c])), [resolved])
  const groupingColumns = useMemo(() => props.groupingColumns === undefined ? resolved : resolveColumns(props.groupingColumns), [resolved, props.groupingColumns])
  const groupableColumnIds = useMemo(() => groupingEnabled
    ? groupingColumns.filter((column) => column.groupable).map((column) => column.id) : [], [groupingColumns, groupingEnabled])
  const groupingColumnsById = useMemo(() => new Map([...resolved, ...groupingColumns].map((column) => [column.id, column])), [resolved, groupingColumns])
  const groupKey = (props.defaultGroupBy ?? []).join('\u0001')
  const [initialQuery] = useState(() => props.queryState)
  const defaults = useMemo(
    () => ({
      ...createDefaultViewState(resolved, {
        density: props.density ?? 'compact',
        wrapCells: props.wrapCells ?? false,
        groupBy: groupKey ? groupKey.split('\u0001') : [],
        groupableColumnIds,
        groupsExpanded: props.defaultGroupsExpanded,
        filterMode: initialFilterMode,
        totalsScope: props.defaultTotalsScope ?? 'filtered',
        pageSize: initialQuery?.pageSize ?? defaultPageSize,
        preferenceContext: props.defaultPreferenceContext,
        autoFitDeclaredWidths: Boolean(gridId),
      }),
      sorting: initialQuery?.sorting ?? [],
      ...(isServer ? { serverFilters: initialQuery?.filters ?? [] } : {}),
    }),
    [resolved, groupableColumnIds, props.defaultGroupsExpanded, props.density, props.wrapCells, groupKey, initialFilterMode, props.defaultTotalsScope, defaultPageSize, props.defaultPreferenceContext, gridId, initialQuery, isServer],
  )
  const [view, dispatch] = useReducer(gridViewReducer, defaults)
  const [columnMeasurements, setColumnMeasurements] = useState<ReadonlyMap<string, AutoFitMeasurement>>(() => new Map())
  const [viewportWidth, setViewportWidth] = useState(0)
  const fittedRows = useRef(false)

  const [toast, setToast] = useState<GridToast | null>(null)
  const exibirErro = useExibirErro()
  const notify = useCallback((message: string, severity: GridToastSeverity = 'success') => {
    setToast({ id: Date.now(), message, severity })
  }, [])

  const { query, updateQuery } = useGridQueryState({
    queryState: props.queryState,
    onQueryStateChange: props.onQueryStateChange,
    defaultPageSize,
  })

  const columnStates = useMemo(
    () => mergeColumnStates(view.columns, defaults.columns, columnsById),
    [view.columns, defaults.columns, columnsById],
  )

  const getAggregate = useCallback((column: ResolvedColumn<TRow>): GridAggregate =>
    columnStates.find((state) => state.id === column.id)?.aggregate ?? column.def.aggregate ?? 'none',
  [columnStates])

  const persistFilters = props.preferences?.persistFilters ?? false
  const persistSearchTags = props.searchTagsMode !== 'server'
  const preferenceView = useMemo(() => ({
    ...view,
    ...(isServer ? { serverFilters: query.filters, sorting: query.sorting, pageSize: query.pageSize } : {}),
    searchTags: [...(props.searchTags ?? view.searchTags ?? NO_SEARCH_TAGS)],
    ...(props.preferenceContext === undefined ? {} : { preferenceContext: { ...props.preferenceContext } }),
  }), [view, isServer, query.filters, query.sorting, query.pageSize, props.searchTags, props.preferenceContext])
  const serialize = useCallback(
    (v: GridViewState) => {
      const eligibleFilters = (filters: GridFilter[]) => filters.filter((filter) => {
        const def = columnsById.get(filter.columnId)?.def
        return def && !def.sensitive && !def.requiredFilter
      })
      const saved = toSavedState(
        {
          ...v,
          groupBy: v.groupBy.filter((id) => groupableColumnIds.includes(id)),
          // Mantém o formato salvo e aplica o recolhimento manual só à grade aberta.
          groupsExpanded: defaults.groupsExpanded,
          columns: mergeColumnStates(v.columns, defaults.columns, columnsById),
          filters: eligibleFilters(v.filters),
          serverFilters: v.serverFilters && eligibleFilters(v.serverFilters),
          searchTags: persistSearchTags
            ? v.searchTags?.filter((tag) => !tag.columnId || columnsById.get(tag.columnId)?.def.sensitive !== true)
            : [],
        },
        props.preferences?.schemaVersion ?? 1,
        persistFilters,
      )
      // O contrato remoto valida groupBy contra columns. IDs apenas de grupo
      // seguem como metadados ocultos; mergeColumnStates não os põe no layout.
      return { ...saved, columns: [...saved.columns, ...groupingColumns.filter((column) => !columnsById.has(column.id))
        .map((column) => ({ id: column.id, visible: false }))] }
    },
    [defaults.columns, defaults.groupsExpanded, columnsById, groupingColumns, groupableColumnIds, props.preferences?.schemaVersion, persistFilters, persistSearchTags],
  )

  const restoreQuery = (restored: GridViewState, restoreFilters: boolean, resetPage = false) => {
    if (restoreFilters && persistSearchTags) latestProps.current.onSearchTagsRestore?.(restored.searchTags ?? [])
    if (!isServer) return
    const required = query.filters.filter((filter) => columnsById.get(filter.columnId)?.def.requiredFilter === true)
    const filters = restoreFilters
      ? [...required, ...(restored.serverFilters ?? []).filter((filter) => columnsById.get(filter.columnId)?.def.requiredFilter !== true)]
      : query.filters
    if ((resetPage && query.page !== 1) ||
      JSON.stringify([restored.sorting, restored.pageSize, filters]) !== JSON.stringify([query.sorting, query.pageSize, query.filters])) {
      updateQuery({ sorting: restored.sorting, pageSize: restored.pageSize, filters })
    }
  }
  const prefs = useGridPreferences({
    config: props.preferences,
    gridId,
    defaults,
    view: preferenceView,
    controlledPreferenceContext: props.preferenceContext,
    dispatch,
    columnsById,
    mergeOptions: { pageSizeOptions, allowedFilterModes, persistFilters, groupableColumnIds, multiSort, isServer },
    serialize,
    onRestored: (restored) => {
      latestProps.current.onPreferenceContextRestore?.(restored.preferenceContext)
      restoreQuery(restored, persistFilters)
    },
  })

  useEffect(() => {
    latestProps.current.onPreferencesStatusChange?.(prefs.status)
  }, [prefs.status, latestProps])

  const leadingWidth =
    (selectionMode === 'multiple' ? SELECTION_COLUMN_WIDTH : 0) +
    (props.renderDetail ? DETAIL_COLUMN_WIDTH : 0)

  const orderedStates = useMemo(() => orderForRender(columnStates), [columnStates])

  const displayedColumns = useMemo(() => orderedStates.flatMap((state) => {
    const column = columnsById.get(state.id)
    return column && state.visible ? [{ column, state }] : []
  }), [orderedStates, columnsById])

  useLayoutEffect(() => {
    const container = containerRef.current
    if (!container) return
    const updateWidth = () => setViewportWidth(container.clientWidth)
    updateWidth()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(updateWidth)
    observer.observe(container)
    return () => observer.disconnect()
  }, [containerRef])

  useLayoutEffect(() => {
    if (viewportWidth <= 0 || prefs.status === 'loading' || props.loading) return
    const firstRows = rows.length > 0 && !fittedRows.current
    const pending = displayedColumns.filter(({ column, state }) => column.resizable && state.width === null
      && (firstRows || !columnMeasurements.has(column.id))).map(({ column }) => column)
    if (pending.length === 0) return
    const measured = measureAutoFitColumns(pending, rows, getAutoFitFont(headerElements.current.get(pending[0].id)))
    if (rows.length > 0) fittedRows.current = true
    setColumnMeasurements((previous) => new Map([...previous, ...measured.map((entry) => [entry.id, entry] as const)]))
  }, [columnMeasurements, displayedColumns, headerElements, prefs.status, props.loading, rows, viewportWidth])

  const visibleColumns = useMemo(() => {
    const measured: AutoFitMeasurement[] = []
    let fixedWidth = leadingWidth
    const baseWidths = displayedColumns.map(({ column, state }) => {
      const width = clampWidth(column, state.width ?? column.def.width ?? DEFAULT_COLUMN_WIDTH)
      const measurement = column.resizable && state.width === null ? columnMeasurements.get(column.id) : undefined
      if (measurement) measured.push(measurement)
      else fixedWidth += width
      return width
    })
    const widths = fitMeasuredColumns(measured, viewportWidth - fixedWidth)
    let left = leadingWidth
    return displayedColumns.map(({ column, state }, index): VisibleColumn<TRow> => {
      const width = Object.hasOwn(widths, column.id) ? clampWidth(column, widths[column.id]) : baseWidths[index]
      const stickyLeft = state.pinned ? left : null
      if (state.pinned) left += width
      return { column, state, width, stickyLeft, index }
    })
  }, [columnMeasurements, displayedColumns, leadingWidth, viewportWidth])

  const visibleResolved = useMemo(() => visibleColumns.map((v) => v.column), [visibleColumns])
  const totalWidth = visibleColumns.reduce((sum, v) => sum + v.width, leadingWidth)

  // ---- Pipeline de dados ---------------------------------------------------
  const grouping = groupingEnabled && view.groupBy.some((id) => groupableColumnIds.includes(id))
  const groupingContext = JSON.stringify([gridId, props.preferences?.key, query.filters, query.sorting, query.pageSize,
    props.searchTags ?? view.searchTags, props.groupingRefreshKey, props.totalRows])
  const serverGrouping = useGridGroupingRows({ active: isServer && grouping,
    blocked: Boolean(props.error),
    enabled: isServer && grouping && !props.loading && !props.error && prefs.status !== 'loading',
    context: groupingContext, source: rows, trackSource: props.groupingRefreshKey === undefined,
    query, tags: props.searchTags ?? view.searchTags ?? NO_SEARCH_TAGS,
    total: props.totalRows ?? -1, getRowId, load: props.loadAllRowsForGrouping })
  const allRowsLoaded = !isServer || grouping && serverGrouping.ready
  const dataRows = isServer && grouping ? serverGrouping.rows ?? NO_ROWS : rows
  const latestRows = useRef(dataRows)
  useEffect(() => { latestRows.current = dataRows })
  const sorting = isServer ? query.sorting : view.sorting
  const serverFilters = useMemo(() => (isServer ? query.filters : []), [isServer, query.filters])
  const localFilters = columnFiltersEnabled && (!isServer || view.filterMode === 'filter-loaded') ? view.filters : NO_LOCAL_FILTERS
  const filterTarget: 'server' | 'local' =
    isServer && view.filterMode !== 'filter-loaded' ? 'server' : 'local'

  const searchTags = props.searchTagsMode === 'server' ? NO_SEARCH_TAGS : props.searchTags ?? view.searchTags ?? NO_SEARCH_TAGS
  const searchKey = searchTags.map((tag) => `${tag.tipo}|${tag.operador}|${tag.valor}`).join('\n')
  const searchedRows = useMemo(
    () => isServer && grouping ? dataRows : filterRowsBySearch(dataRows, props.columns, searchTags),
    [isServer, grouping, dataRows, props.columns, searchTags],
  )
  const filteredRows = useMemo(
    () => applyFilters(searchedRows, localFilters, columnsById),
    [searchedRows, localFilters, columnsById],
  )
  const sortedRows = useMemo(
    () => (isServer ? filteredRows : sortRows(filteredRows, sorting, columnsById)),
    [isServer, filteredRows, sorting, columnsById],
  )
  useEffect(() => { onFilteredRowsChange?.(sortedRows) }, [onFilteredRowsChange, sortedRows])
  const paginationActive = !grouping && (isServer || (props.pagination ?? true))
  const pageSize = isServer ? query.pageSize : view.pageSize
  const [clientPage, setClientPage] = useState(1)
  const [appliedSearchKey, setAppliedSearchKey] = useState(searchKey)
  const additionalCriteriaKey = props.additionalFilters?.clientPageResetKey
  const [appliedCriteriaKey, setAppliedCriteriaKey] = useState(additionalCriteriaKey)
  if (searchKey !== appliedSearchKey || additionalCriteriaKey !== appliedCriteriaKey) {
    setAppliedSearchKey(searchKey)
    setAppliedCriteriaKey(additionalCriteriaKey)
    setClientPage(1)
  }
  const clientPageCount = Math.max(1, Math.ceil(sortedRows.length / pageSize))
  const page = isServer ? query.page : Math.min(clientPage, clientPageCount)
  const totalCount = isServer ? (props.totalRows ?? rows.length) : sortedRows.length

  const pageRows = useMemo(
    () =>
      !isServer && paginationActive
        ? sortedRows.slice((page - 1) * pageSize, page * pageSize)
        : sortedRows,
    [isServer, paginationActive, sortedRows, page, pageSize],
  )

  const [groupOverrides, setGroupOverrides] = useState<ReadonlyMap<string, boolean>>(
    () => new Map(),
  )
  const [expandedDetails, setExpandedDetails] = useState<ReadonlySet<GridRowId>>(() => new Set())
  const hasDetail = props.renderDetail !== undefined

  const display = useMemo<{ items: GridDisplayItem<TRow>[]; error: Error | null }>(() => {
    try { return { items: buildDisplayItems(pageRows, {
        groupBy: grouping ? view.groupBy : [],
        sorting,
        columnsById: groupingColumnsById,
        getRowId,
        isGroupExpanded: (key) => groupOverrides.get(key) ?? view.groupsExpanded,
        isDetailExpanded: (id) => expandedDetails.has(id),
        hasDetail,
      }), error: null } }
    catch (error) {
      if (!grouping) throw error
      return { items: [], error: GROUPING_VALUE_ERROR }
    }
  }, [pageRows, grouping, view.groupBy, view.groupsExpanded, sorting, groupingColumnsById, getRowId, groupOverrides, expandedDetails, hasDetail])
  const displayItems = display.items
  const groupingError = display.error ?? serverGrouping.error
  const groupingUnavailable = isServer && grouping && !serverGrouping.ready || display.error !== null
  useEffect(() => {
    latestProps.current.onGroupingStateChange?.({ active: grouping, pending: isServer && grouping && serverGrouping.pending,
      error: grouping ? props.error ?? groupingError : null })
  }, [grouping, isServer, props.error, serverGrouping.pending, groupingError, latestProps])
  useEffect(() => () => {
    latestProps.current.onGroupingStateChange?.({ active: false, pending: false, error: null })
  }, [latestProps])
  const indexByKey = useMemo(
    () => new Map(displayItems.map((item, index) => [item.key, index])),
    [displayItems],
  )

  // ---- Foco ----------------------------------------------------------------
  const [focus, setFocusState] = useState<FocusState>({ key: null, columnId: null, index: 0 })
  let focusIndex = -1
  if (displayItems.length > 0) {
    focusIndex = focus.key !== null ? (indexByKey.get(focus.key) ?? -1) : -1
    if (focusIndex < 0) focusIndex = Math.min(focus.index, displayItems.length - 1)
    if (displayItems[focusIndex].kind === 'detail') focusIndex = Math.max(0, focusIndex - 1)
  }
  const focusedItem: GridDisplayItem<TRow> | null =
    focusIndex >= 0 && focusIndex < displayItems.length ? displayItems[focusIndex] : null
  const focusedColumn: VisibleColumn<TRow> | null =
    visibleColumns.find((v) => v.column.id === focus.columnId) ??
    (visibleColumns.length > 0 ? visibleColumns[0] : null)
  const focusedRow = focusedItem?.kind === 'row' ? focusedItem.row : null
  const focusedRowId = focusedItem?.kind === 'row' ? focusedItem.rowId : null

  const setFocus = useCallback(
    (index: number, columnId?: string | null) => {
      const item = displayItems[index] as GridDisplayItem<TRow> | undefined
      if (!item) return
      setFocusState((f) => ({
        key: item.key,
        columnId: columnId === undefined ? f.columnId : columnId,
        index,
      }))
    },
    [displayItems],
  )

  const focusGrid = useCallback(() => {
    containerRef.current?.focus({ preventScroll: true })
  }, [containerRef])

  const lastNotifiedFocus = useRef<GridRowId | null | undefined>(undefined)
  useEffect(() => {
    if (lastNotifiedFocus.current === focusedRowId) return
    lastNotifiedFocus.current = focusedRowId
    latestProps.current.onFocusedRowChange?.(focusedRow)
  }, [focusedRowId, focusedRow, latestProps])

  // ---- Seleção -------------------------------------------------------------
  const [internalSelection, setInternalSelection] = useState<ReadonlySet<GridRowId>>(
    () => new Set(props.defaultSelectedRowIds ?? []),
  )
  const selectedIds = props.selectedRowIds ?? internalSelection
  const [selectionAnchor, setSelectionAnchor] = useState<GridRowId | null>(null)

  const commitSelection = useCallback(
    (next: ReadonlySet<GridRowId>) => {
      const p = latestProps.current
      if (!p.selectedRowIds) setInternalSelection(next)
      p.onSelectionChange?.(
        next,
        latestRows.current.filter((r) => next.has(p.getRowId(r))),
      )
    },
    [latestProps],
  )

  const pageRowIds = useMemo(() => pageRows.map(getRowId), [pageRows, getRowId])
  const selectedOnPage = pageRowIds.filter((id) => selectedIds.has(id)).length

  const toggleRowSelection = useCallback(
    (id: GridRowId) => {
      if (selectionMode === 'none') return
      if (selectionMode === 'single') {
        commitSelection(selectedIds.has(id) ? new Set() : new Set([id]))
      } else {
        const next = new Set(selectedIds)
        if (next.has(id)) next.delete(id)
        else next.add(id)
        commitSelection(next)
      }
      setSelectionAnchor(id)
    },
    [selectionMode, selectedIds, commitSelection],
  )

  const selectByClick = useCallback(
    (id: GridRowId, event: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }) => {
      if (selectionMode === 'none') return
      if (
        selectionMode === 'multiple' &&
        !selectOnRowClick &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.shiftKey
      ) {
        return
      }
      if (selectionMode === 'single') {
        commitSelection(new Set([id]))
      } else if (event.shiftKey && selectionAnchor !== null) {
        const a = pageRowIds.indexOf(selectionAnchor)
        const b = pageRowIds.indexOf(id)
        if (a >= 0 && b >= 0) {
          const [from, to] = a < b ? [a, b] : [b, a]
          commitSelection(new Set([...selectedIds, ...pageRowIds.slice(from, to + 1)]))
          return
        }
        commitSelection(new Set([id]))
      } else if (event.ctrlKey || event.metaKey) {
        toggleRowSelection(id)
        return
      } else {
        commitSelection(new Set([id]))
      }
      setSelectionAnchor(id)
    },
    [
      selectionMode,
      selectOnRowClick,
      selectionAnchor,
      pageRowIds,
      selectedIds,
      commitSelection,
      toggleRowSelection,
    ],
  )

  const togglePageSelection = useCallback(() => {
    const allSelected = pageRowIds.length > 0 && pageRowIds.every((id) => selectedIds.has(id))
    const next = new Set(selectedIds)
    for (const id of pageRowIds) {
      if (allSelected) next.delete(id)
      else next.add(id)
    }
    commitSelection(next)
  }, [pageRowIds, selectedIds, commitSelection])

  const selectedRows = useMemo(
    () => sortedRows.filter((r) => selectedIds.has(getRowId(r))),
    [sortedRows, selectedIds, getRowId],
  )

  // ---- Ações ---------------------------------------------------------------
  const [busy, setBusy] = useState(false)
  const activeAction = useRef<'screen' | 'grid' | null>(null)
  const runAction = useCallback(
    async (fn: () => void | Promise<void>, category: 'screen' | 'grid' = 'grid') => {
      if (activeAction.current !== null || groupingUnavailable) return
      activeAction.current = category
      setBusy(true)
      try {
        await Promise.resolve(fn())
      } catch (error) {
        const apresentado = apresentarErro(error, 'Falha ao executar a ação.')
        if (exibirErro) exibirErro(apresentado)
        else notify(apresentado.mensagem, 'error')
      } finally {
        activeAction.current = null
        setBusy(false)
      }
    },
    [notify, exibirErro, groupingUnavailable],
  )

  const visibleActions = useCallback(
    (row: TRow): GridRowAction<TRow>[] =>
      (props.rowActions ?? []).filter((a) => a.visible?.(row) ?? true),
    [props.rowActions],
  )

  const primaryAction = useCallback(
    (row: TRow, trigger: 'enter' | 'dblclick' | 'space'): (() => void | Promise<void>) | null => {
      const p = latestProps.current
      const enabled = visibleActions(row).filter((a) => isActionEnabled(a, row))
      const keyLike = (key: string, ctrlKey = false) => ({
        key,
        ctrlKey,
        metaKey: false,
        shiftKey: false,
        altKey: false,
      })
      if (trigger === 'space') {
        const action = enabled.find(
          (a) =>
            a.shortcut !== undefined &&
            (matchesShortcut(keyLike(' '), a.shortcut) ||
              matchesShortcut(keyLike(' ', true), a.shortcut)),
        )
        return action ? () => action.onExecute(row) : null
      }
      const onRowActivate = p.onRowActivate
      if (onRowActivate) return () => { onRowActivate(row) }
      const action =
        enabled.find((a) => a.primary) ??
        enabled.find((a) => a.shortcut !== undefined && matchesShortcut(keyLike('Enter'), a.shortcut))
      if (action) return () => action.onExecute(row)
      const onEdit = p.onEdit
      if (onEdit && perms.canEdit) return () => { onEdit(row) }
      return null
    },
    [latestProps, visibleActions, perms.canEdit],
  )

  const [pendingDelete, setPendingDelete] = useState<TRow | null>(null)
  const canEdit = props.onEdit !== undefined && perms.canEdit
  const canDelete = props.onDelete !== undefined && perms.canDelete
  const canAdd = props.onAdd !== undefined && perms.canAdd

  const requestEdit = (row: TRow) => {
    const onEdit = latestProps.current.onEdit
    if (onEdit && canEdit) void runAction(() => onEdit(row), 'screen')
  }

  const requestDelete = useCallback(
    (row: TRow) => {
      const onDelete = latestProps.current.onDelete
      if (!onDelete || !perms.canDelete) return
      if (latestProps.current.confirmDelete === false) void runAction(() => onDelete(row))
      else setPendingDelete(row)
    },
    [latestProps, perms.canDelete, runAction],
  )

  const confirmPendingDelete = useCallback(async () => {
    const onDelete = latestProps.current.onDelete
    if (!pendingDelete) return
    const id = getRowId(pendingDelete)
    const item = displayItems.find((entry) => entry.kind === 'row' && entry.rowId === id)
    if (canDelete && onDelete && item?.kind === 'row' && !props.loading && !props.error) {
      await runAction(() => onDelete(item.row))
    }
    setPendingDelete(null)
    focusGrid()
  }, [latestProps, pendingDelete, getRowId, displayItems, canDelete, props.loading, props.error, runAction, focusGrid])

  // ---- Edição --------------------------------------------------------------
  const editingApi = useGridEditing({
    editMode,
    enabled: perms.canEditCells && !groupingUnavailable,
    visibleColumns: visibleResolved,
    onEditCommit: props.onEditCommit,
    validateRow: props.validateRow,
    canEditCell: props.canEditCell,
    notifyError: (message) => {
      notify(message, 'error')
    },
  })

  const { active: editingActive, pending: editingPending, dirty: editingDirty, rowId: editingRowId, columnId: editingColumnId } = editingApi.status
  useEffect(() => {
    latestProps.current.onEditingStateChange?.({ active: editingActive, pending: editingPending, dirty: editingDirty,
      rowId: editingRowId, columnId: editingColumnId })
  }, [latestProps, editingActive, editingPending, editingDirty, editingRowId, editingColumnId])

  const { getCurrentState: getCurrentEdit } = editingApi
  const blockViewChange = useCallback(() => {
    const edit = getCurrentEdit()
    if (!edit) return false
    notify(edit.pending ? 'Aguarde a confirmação da alteração antes de mudar a visualização.'
      : 'Confirme a edição com Enter ou cancele com Esc antes de mudar a visualização.', 'info')
    const container = containerRef.current
    const editor = container?.querySelector<HTMLElement>('[data-grid-cell-editor] input:not(:disabled), [data-grid-cell-editor] select:not(:disabled), [data-grid-cell-editor] textarea:not(:disabled)')
    ;(editor ?? container)?.focus({ preventScroll: true })
    return true
  }, [getCurrentEdit, notify, containerRef])
  const dispatchViewChange = useCallback((action: GridViewAction) => {
    if (!blockViewChange()) dispatch(action)
  }, [blockViewChange])
  const toggleDensity = useCallback(() => {
    if (!blockViewChange()) dispatch({ type: 'density', density: view.density === 'compact' ? 'comfortable' : 'compact' })
  }, [view.density, blockViewChange])
  const setColumnAggregates = useCallback((values: Readonly<Record<string, GridAggregate>>) => {
    if (blockViewChange()) return
    dispatch({ type: 'set-columns', columns: columnStates.map((state) => {
      const column = columnsById.get(state.id)
      if (!column || !Object.prototype.hasOwnProperty.call(values, state.id)) return state
      const aggregate = values[state.id]
      if (!getAllowedAggregates(column).includes(aggregate)) return state
      return { ...state, aggregate: aggregate === (column.def.aggregate ?? 'none') ? undefined : aggregate }
    }) })
  }, [columnStates, columnsById, blockViewChange])

  const activate = useCallback(
    (row: TRow, trigger: 'enter' | 'dblclick' | 'space') => {
      if (editingApi.editing) return false
      const fn = primaryAction(row, trigger)
      if (!fn) return false
      void runAction(fn, 'screen')
      return true
    },
    [editingApi.editing, primaryAction, runAction],
  )

  // ---- Ordenação, filtros e paginação --------------------------------------
  const setSorting = useCallback(
    (next: GridSort[]) => {
      if (blockViewChange()) return
      dispatch({ type: 'sorting', sorting: next })
      if (isServer) updateQuery({ sorting: next })
      else setClientPage(1)
    },
    [isServer, updateQuery, blockViewChange],
  )

  const toggleSort = useCallback(
    (columnId: string, additive: boolean) => {
      if (!columnsById.get(columnId)?.sortable) return
      setSorting(nextSorting(sorting, columnId, additive && multiSort))
    },
    [columnsById, sorting, multiSort, setSorting],
  )

  const [pendingUnfiltered, setPendingUnfiltered] = useState<GridFilter[] | null>(null)

  const emitServerFilters = useCallback(
    (next: GridFilter[]) => {
      if (blockViewChange()) return
      if (latestProps.current.confirmUnfilteredLoad && next.length === 0) {
        setPendingUnfiltered(next)
        return
      }
      updateQuery({ filters: next })
    },
    [latestProps, updateQuery, blockViewChange],
  )

  const confirmUnfiltered = useCallback(() => {
    if (blockViewChange()) return
    if (pendingUnfiltered) updateQuery({ filters: pendingUnfiltered })
    setPendingUnfiltered(null)
  }, [pendingUnfiltered, updateQuery, blockViewChange])

  const setLocalFilters = useCallback((next: GridFilter[]) => {
    if (blockViewChange()) return
    dispatch({ type: 'filters', filters: next })
    setClientPage(1)
  }, [blockViewChange])

  const applyFilter = useCallback(
    (filter: GridFilter) => {
      if (filterTarget === 'server') {
        emitServerFilters([...serverFilters.filter((f) => f.columnId !== filter.columnId), filter])
      } else {
        setLocalFilters([...localFilters.filter((f) => f.columnId !== filter.columnId), filter])
      }
    },
    [filterTarget, serverFilters, localFilters, emitServerFilters, setLocalFilters],
  )

  const isRequired = useCallback(
    (columnId: string) => isServer && columnsById.get(columnId)?.def.requiredFilter === true,
    [isServer, columnsById],
  )

  const clearFilter = useCallback(
    (columnId: string) => {
      if (localFilters.some((f) => f.columnId === columnId)) {
        setLocalFilters(localFilters.filter((f) => f.columnId !== columnId))
      }
      if (serverFilters.some((f) => f.columnId === columnId)) {
        if (isRequired(columnId)) {
          notify(`O filtro "${columnsById.get(columnId)?.header ?? columnId}" é obrigatório.`, 'warning')
          return
        }
        emitServerFilters(serverFilters.filter((f) => f.columnId !== columnId))
      }
    },
    [localFilters, serverFilters, isRequired, notify, columnsById, emitServerFilters, setLocalFilters],
  )

  const clearAllFilters = useCallback(() => {
    if (localFilters.length > 0) setLocalFilters([])
    if (serverFilters.length > 0) {
      const kept = serverFilters.filter((f) => isRequired(f.columnId))
      if (kept.length > 0) notify('Filtros obrigatórios foram mantidos.', 'info')
      if (kept.length !== serverFilters.length) emitServerFilters(kept)
    }
  }, [localFilters, serverFilters, isRequired, notify, emitServerFilters, setLocalFilters])

  const activeFilters = useMemo(
    () => [
      ...serverFilters.map((f) => ({ filter: f, scope: 'server' as const })),
      ...localFilters.map((f) => ({ filter: f, scope: 'local' as const })),
    ],
    [serverFilters, localFilters],
  )
  const filteredColumnIds = useMemo(
    () => new Set(activeFilters.map((a) => a.filter.columnId)),
    [activeFilters],
  )
  const headerFilteredColumnIds = useMemo(() => {
    const ids = new Set(columnFiltersEnabled ? filteredColumnIds : [])
    // No modo servidor as tags não passam pelo filtro local, mas continuam
    // identificando as colunas pesquisadas no cabeçalho.
    for (const tag of props.searchTags ?? view.searchTags ?? NO_SEARCH_TAGS) {
      const column = tag.columnId ? columnsById.get(tag.columnId) : undefined
      if (column && tag.tipo !== '*' && column.def.searchable !== false) ids.add(column.id)
    }
    return ids
  }, [columnFiltersEnabled, filteredColumnIds, props.searchTags, view.searchTags, columnsById])
  const missingRequired = useMemo(
    () =>
      isServer
        ? resolved.filter(
            (c) => c.def.requiredFilter === true && !serverFilters.some((f) => f.columnId === c.id),
          )
        : [],
    [isServer, resolved, serverFilters],
  )

  const setFilterMode = useCallback((mode: GridFilterMode) => {
    if (blockViewChange()) return
    dispatch({ type: 'filter-mode', filterMode: mode })
  }, [blockViewChange])

  const setPage = useCallback(
    (p: number) => {
      if (blockViewChange()) return
      if (isServer) updateQuery({ page: p })
      else setClientPage(p)
    },
    [isServer, updateQuery, blockViewChange],
  )

  const setPageSize = useCallback(
    (size: number) => {
      if (blockViewChange()) return
      dispatch({ type: 'page-size', pageSize: size })
      if (isServer) updateQuery({ pageSize: size })
      else setClientPage(1)
    },
    [isServer, updateQuery, blockViewChange],
  )

  // ---- Editor de filtro / localizar ----------------------------------------
  const [filterEditor, setFilterEditor] = useState<FilterEditorState | null>(null)

  const closeFilterEditor = useCallback(() => {
    setFilterEditor(null)
  }, [])

  /** Modo locate do Delphi: próxima ocorrência entre as linhas carregadas. */
  const locate = useCallback(
    (columnId: string, text: string, operator: GridLocateOperator, includeCurrent: boolean) => {
      if (blockViewChange()) return false
      const column = columnsById.get(columnId)
      if (!column) return false
      const source: readonly TRow[] = grouping
        ? displayItems.flatMap((i) => (i.kind === 'row' ? [i.row] : []))
        : sortedRows
      const texts = source.map((r) => getCellText(r, column))
      const current = focusedRowId === null ? -1 : source.findIndex((r) => getRowId(r) === focusedRowId)
      const found = findLocateIndex(texts, current < 0 ? 0 : current, text, operator, includeCurrent || current < 0)
      if (found < 0) return false
      const id = getRowId(source[found])
      if (!isServer && paginationActive) setClientPage(Math.floor(found / pageSize) + 1)
      setFocusState({ key: rowKey(id), columnId, index: paginationActive ? found % pageSize : found })
      return true
    },
    [columnsById, grouping, displayItems, sortedRows, focusedRowId, getRowId, isServer, paginationActive, pageSize, blockViewChange],
  )

  const openFilterEditor = useCallback(
    (columnId: string, initialText: string, mode: 'filter' | 'locate' | 'auto' = 'auto') => {
      if (blockViewChange()) return false
      const focusSearch = latestProps.current.onSearchFocusRequest
      const column = columnsById.get(columnId)
      const searchColumnId = column?.filterable && column.def.searchable !== false ? column.id : undefined
      const preferSearch = mode === 'auto' && focusSearch
        && (!column?.filterable || searchColumnId !== undefined)
      if (!columnFiltersEnabled || preferSearch) {
        if (!focusSearch) return false
        // Digitar/colar usa a coluna; Ctrl+F apenas retorna à busca geral.
        // Sem esse contexto, a busca da Descrição virava uma busca geral.
        focusSearch(
          initialText === '' ? undefined : initialText,
          searchColumnId,
        )
        return true
      }
      if (!column?.filterable) return false
      if (mode === 'auto' && view.filterMode === 'disabled') return false
      const resolvedMode = mode === 'auto' ? (view.filterMode === 'locate' ? 'locate' : 'filter') : mode
      const anchor = headerElements.current.get(columnId) ?? containerRef.current
      if (!anchor) return false
      setFilterEditor({ columnId, anchor, initialText, mode: resolvedMode })
      if (resolvedMode === 'locate' && initialText !== '') {
        locate(columnId, initialText, view.locateOperator, true)
      }
      return true
    },
    [
      columnFiltersEnabled,
      columnsById,
      view.filterMode,
      view.locateOperator,
      locate,
      headerElements,
      containerRef,
      latestProps,
      blockViewChange,
    ],
  )

  // ---- Colunas -------------------------------------------------------------
  const setColumns = useCallback((next: GridColumnState[]) => {
    if (blockViewChange()) return
    dispatch({ type: 'set-columns', columns: next })
  }, [blockViewChange])

  const setColumnWidth = useCallback(
    (id: string, width: number) => {
      const column = columnsById.get(id)
      if (!column) return
      setColumns(columnStates.map((c) => (c.id === id ? { ...c, width: clampWidth(column, width) } : c)))
    },
    [columnsById, columnStates, setColumns],
  )

  const setColumnVisible = useCallback(
    (id: string, visible: boolean) => {
      if (!columnsById.get(id)?.hideable && !visible) return
      setColumns(columnStates.map((c) => (c.id === id ? { ...c, visible } : c)))
    },
    [columnsById, columnStates, setColumns],
  )

  const showAllColumns = useCallback(() => {
    setColumns(columnStates.map((c) => ({ ...c, visible: true })))
  }, [columnStates, setColumns])

  const moveColumn = useCallback(
    (id: string, delta: number) => {
      if (!columnsById.get(id)?.reorderable) return
      const index = orderedStates.findIndex((c) => c.id === id)
      setColumns(moveColumnState(orderedStates, id, index + delta))
    },
    [columnsById, orderedStates, setColumns],
  )

  const moveColumnTo = useCallback(
    (id: string, targetId: string) => {
      if (id === targetId || !columnsById.get(id)?.reorderable) return
      const target = orderedStates.findIndex((c) => c.id === targetId)
      if (target < 0) return
      setColumns(moveColumnState(orderedStates, id, target))
    },
    [columnsById, orderedStates, setColumns],
  )

  const pinColumn = useCallback(
    (id: string, pinned: GridPinned | null) => {
      setColumns(columnStates.map((c) => (c.id === id ? { ...c, pinned } : c)))
    },
    [columnStates, setColumns],
  )

  const autoFitSample = pageRows.length > 0 ? pageRows : rows

  const autoFitColumn = useCallback(
    (id: string) => {
      const column = columnsById.get(id)
      if (column?.resizable) setColumnWidth(id, computeAutoFitWidth(column, autoFitSample,
        getAutoFitFont(headerElements.current.get(id))))
    },
    [columnsById, autoFitSample, setColumnWidth, headerElements],
  )

  const autoFitAll = useCallback(() => {
    const container = containerRef.current
    const fixedWidth = visibleColumns.reduce((sum, entry) => sum + (entry.column.resizable ? 0 : entry.width), leadingWidth)
    const widths: Partial<Record<string, number>> = computeAutoFitWidths(
      visibleResolved.filter((column) => column.resizable), autoFitSample,
      container?.clientWidth ? container.clientWidth - fixedWidth : Infinity,
      getAutoFitFont(headerElements.current.get(visibleResolved[0]?.id)),
    )
    setColumns(columnStates.map((c) => Object.hasOwn(widths, c.id) ? { ...c, width: widths[c.id] ?? c.width } : c))
  }, [visibleColumns, visibleResolved, autoFitSample, columnStates, setColumns, containerRef, leadingWidth, headerElements])

  const restorePreferences = (kind: 'layout' | 'query' | 'all') => {
    if (blockViewChange()) return
    if (kind !== 'query') {
      dispatch({ type: 'reset-layout', defaults })
      fittedRows.current = false
      setColumnMeasurements(new Map())
    }
    if (kind !== 'layout') {
      dispatch({ type: 'reset-query', defaults })
      setClientPage(1)
      setGroupOverrides(new Map())
      restoreQuery(defaults, true, true)
    }
    notify(kind === 'layout' ? 'Layout padrão restaurado.'
      : kind === 'query' ? 'Consulta padrão restaurada.' : 'Preferências padrão restauradas.', 'info')
  }

  // ---- Agrupamento e detalhes ----------------------------------------------
  const groupByColumn = useCallback(
    (id: string) => {
      if (blockViewChange()) return
      if (!groupingEnabled || !groupableColumnIds.includes(id) || view.groupBy.includes(id)) return
      setGroupOverrides(new Map())
      dispatch({ type: 'groups-expanded', expanded: defaults.groupsExpanded })
      dispatch({ type: 'group-by', groupBy: [id, ...view.groupBy] })
    },
    [groupingEnabled, groupableColumnIds, view.groupBy, blockViewChange, defaults.groupsExpanded],
  )

  const ungroupColumn = useCallback(
    (id: string) => {
      if (blockViewChange()) return
      dispatch({ type: 'group-by', groupBy: view.groupBy.filter((g) => g !== id) })
    },
    [view.groupBy, blockViewChange],
  )

  const toggleGroup = useCallback(
    (key: string, expanded: boolean) => {
      if (blockViewChange()) return
      setGroupOverrides((m) => new Map(m).set(key, expanded))
    },
    [blockViewChange],
  )

  const setAllGroupsExpanded = useCallback((expanded: boolean) => {
    if (blockViewChange()) return
    dispatch({ type: 'groups-expanded', expanded })
    setGroupOverrides(new Map())
  }, [blockViewChange])

  const revealRow = useCallback((id: GridRowId) => {
    if (groupingUnavailable || props.loading || props.error || activeAction.current !== null || blockViewChange()) return false
    const index = sortedRows.findIndex((row) => getRowId(row) === id)
    if (index < 0) return false
    if (grouping) {
      const keys = groupPathForRow(sortedRows[index], view.groupBy, groupingColumnsById)
      setGroupOverrides((previous) => {
        if (keys.every((key) => previous.get(key) === true)) return previous
        const next = new Map(previous)
        for (const key of keys) next.set(key, true)
        return next
      })
    } else if (!isServer && paginationActive) setClientPage(Math.floor(index / pageSize) + 1)
    else return false
    return true
  }, [groupingUnavailable, props.loading, props.error, blockViewChange, sortedRows, getRowId, grouping,
    view.groupBy, groupingColumnsById, isServer, paginationActive, pageSize])

  const { replaceRow: replaceServerGroupingRow } = serverGrouping
  const replaceGroupingRow = useCallback((id: GridRowId, row: TRow) => {
    const reveal = grouping && (focusedRowId === id || getCurrentEdit()?.rowId === id)
    let path: string[] = []
    if (reveal) {
      try { path = groupPathForRow(row, view.groupBy, groupingColumnsById) }
      catch { return false }
    }
    if (!replaceServerGroupingRow(id, row)) return false
    if (path.length > 0) setGroupOverrides((previous) => {
      const next = new Map(previous)
      for (const key of path) next.set(key, true)
      return next
    })
    return true
  }, [grouping, focusedRowId, getCurrentEdit, view.groupBy, groupingColumnsById, replaceServerGroupingRow])

  const toggleDetail = useCallback((id: GridRowId) => {
    if (blockViewChange()) return
    setExpandedDetails((s) => {
      const next = new Set(s)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [blockViewChange])

  return {
    props,
    allRowsLoaded,
    dataRows,
    serverGrouping,
    replaceGroupingRow,
    groupingUnavailable,
    groupingError,
    groupingColumns,
    groupingColumnsById,
    domId,
    isServer,
    columnFiltersEnabled,
    editMode,
    selectionMode,
    perms,
    multiSort,
    allowedFilterModes,
    resolved,
    columnsById,
    view,
    dispatch: dispatchViewChange,
    blockViewChange,
    toggleDensity,
    prefs,
    columnStates,
    getAggregate,
    setColumnAggregates,
    orderedStates,
    visibleColumns,
    visibleResolved,
    leadingWidth,
    totalWidth,
    hasDetail,
    // dados
    rows,
    sortedRows,
    pageRows,
    displayItems,
    grouping,
    groupingEnabled,
    paginationActive,
    page,
    pageSize,
    pageSizeOptions,
    totalCount,
    sorting,
    query,
    localFilters,
    searchTags,
    // foco
    focusIndex,
    focusedItem,
    focusedColumn,
    focusedRow,
    setFocus,
    setFocusState,
    focusGrid,
    revealRow,
    // seleção
    selectedIds,
    selectedRows,
    selectedOnPage,
    pageRowIds,
    toggleRowSelection,
    selectByClick,
    togglePageSelection,
    // ações
    busy: busy || groupingUnavailable,
    actionPending: busy,
    runAction,
    isActionPending: () => activeAction.current !== null,
    isScreenActionPending: () => activeAction.current === 'screen',
    visibleActions,
    isActionEnabled,
    activate,
    canAdd,
    canEdit,
    canDelete,
    requestEdit,
    requestDelete,
    pendingDelete,
    setPendingDelete,
    confirmPendingDelete,
    // edição
    editing: editingApi,
    // sort/filtro/paginação
    toggleSort,
    setSorting,
    applyFilter,
    clearFilter,
    clearAllFilters,
    activeFilters,
    filteredColumnIds,
    headerFilteredColumnIds,
    filterTarget,
    missingRequired,
    setFilterMode,
    pendingUnfiltered,
    setPendingUnfiltered,
    confirmUnfiltered,
    setPage,
    setPageSize,
    filterEditor,
    openFilterEditor,
    closeFilterEditor,
    locate,
    // colunas
    setColumnWidth,
    setColumnVisible,
    showAllColumns,
    moveColumn,
    moveColumnTo,
    pinColumn,
    autoFitColumn,
    autoFitAll,
    restorePreferences,
    // grupos
    groupByColumn,
    ungroupColumn,
    toggleGroup,
    setAllGroupsExpanded,
    expandedDetails,
    toggleDetail,
    // feedback
    toast,
    setToast,
    notify,
  }
}

export type GridController<TRow extends object> = ReturnType<typeof useGridController<TRow>>
