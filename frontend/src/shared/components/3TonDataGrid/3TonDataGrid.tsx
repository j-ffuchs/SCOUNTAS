import { Alert, Box, Button, LinearProgress, Paper, Snackbar } from '@mui/material'
import { flushSync } from 'react-dom'
import {
  useCallback,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from 'react'
import { ConfirmDialog } from 'shared/components/ConfirmDialog'
import { apresentarErro } from 'shared/erro/apresentarErro'
import { GridTotalsRow } from './components/GridAuxRows'
import { GridRowsBody } from './components/GridRowsBody'
import { GridColumnsPanel } from './components/GridColumnsPanel'
import { GridEmptyState, type GridBodyState } from './components/GridEmptyState'
import { GridExportDialog, type ExportScopeOption } from './components/GridExportDialog'
import { GridFilterEditor } from './components/GridFilterEditor'
import { GridFooter } from './components/GridFooter'
import { GridHelpDialog } from './components/GridHelpDialog'
import { GridSummaryDialog } from './components/GridSummaryDialog'
import { GridGroupingDialog } from './components/GridGroupingDialog'
import { GridTextPreviewDialog } from './components/GridTextPreviewDialog'
import { GridHeader } from './components/GridHeader'
import { type HeaderCellHandlers } from './components/GridHeaderCell'
import { GridMenu } from './components/GridMenu'
import { GridToolbar } from './components/GridToolbar'
import { cellDomId, type RowHandlers } from './components/GridDataRow'
import {
  buildColumnMenuItems,
  buildContextMenuItems,
  buildMoreMenuItems,
  buildRecordActionItems,
  type MenuApi,
} from './components/menuItems'
import { containerSx } from './components/styles'
import {
  DEFAULT_EMPTY_MESSAGE,
  DEFAULT_HEIGHT,
  FILTERED_EMPTY_MESSAGE,
  HEADER_HEIGHT,
  ROW_HEIGHT,
  VIRTUALIZATION_THRESHOLD,
} from './defaults'
import { useGridClipboard } from './hooks/useGridClipboard'
import { useGridController, type ExportScope } from './hooks/useGridController'
import { useGridExport } from './hooks/useGridExport'
import { useGridExportAll } from './hooks/useGridExportAll'
import { useGridKeyboard } from './hooks/useGridKeyboard'
import { useGridTextPreview } from './hooks/useGridTextPreview'
import { useResolvedGridPreferences } from './persistence/environment'
import { type GridRowId, type ThreeTonDataGridProps } from './types'
import { AGGREGATE_LABELS, computeAggregate, formatAggregate, getAllowedAggregates } from './utils/aggregation'
import { DEFAULT_EXPORT_PROVIDERS } from './utils/export'
import { applyFilters, describeFilter } from './utils/filtering'
import { filterRowsBySearch } from './utils/grid-search'
import { isInteractiveTarget } from './utils/keyboard'
import { getTextPreviewText } from './utils/textPreview'

type CellActivationRequest = {
  rowId: GridRowId
  columnId: string | null
  select: boolean
  activateRow: boolean
  programmatic?: boolean
} | { groupKey: string }
interface PendingCellActivation { request: CellActivationRequest; resolve: (started: boolean) => void }
interface PendingRowFocus {
  token: string | number
  rowId: GridRowId
  scope: string
  origin: Element | null
}

interface ContextMenuState {
  top: number
  left: number
  rowId?: GridRowId
  columnId: string | null
}

/**
 * Grid padrão do ERP 3Ton. Reproduz a experiência da cxGrid customizada do
 * Delphi (teclado, filtro rápido, layout persistido, menu de contexto) sem
 * conhecer endpoints nem regras de negócio.
 */
export function ThreeTonDataGrid<TRow extends object>(inputProps: ThreeTonDataGridProps<TRow>) {
  const preferences = useResolvedGridPreferences(inputProps)
  const scope = JSON.stringify([inputProps.gridId, preferences?.key, preferences?.schemaVersion])
  return <GridInstance key={scope} {...inputProps} preferences={preferences} />
}

function GridInstance<TRow extends object>(props: ThreeTonDataGridProps<TRow>) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const headerElements = useRef(new Map<string, HTMLElement>())
  const ctrl = useGridController(props, { containerRef, headerElements })
  const filteredRowsRef = useRef(ctrl.sortedRows)
  const currentController = useRef(ctrl)
  useLayoutEffect(() => {
    filteredRowsRef.current = ctrl.sortedRows
    currentController.current = ctrl
  })
  const { notify, visibleColumns, displayItems, focusIndex, focusedColumn, getAggregate } = ctrl
  const focusRequestAtendida = useRef<string | number | undefined>(undefined)
  const pendingRowFocus = useRef<PendingRowFocus | null>(null)
  const { focusGrid } = ctrl
  const providers = props.exportProviders ?? DEFAULT_EXPORT_PROVIDERS
  const clipboard = useGridClipboard<TRow>({ enabled: ctrl.perms.canCopy, notify })
  const exportRows = useGridExport<TRow>({
    providers,
    fileName: props.exportFileName ?? props.gridId ?? 'grid',
    title: props.ariaLabel,
    notify,
  })
  const exportContext = JSON.stringify([ctrl.query, props.searchTags ?? ctrl.view.searchTags, ctrl.localFilters, props.preferenceContext, ctrl.totalCount, props.preferences?.key])
  const exportAll = useGridExportAll<TRow>(exportContext, !props.loading && ctrl.perms.canExport)
  const exportIsRunning = exportAll.isRunning
  const textPreview = useGridTextPreview(currentController, exportIsRunning)
  const isTextPreviewOpen = textPreview.isOpen

  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null)
  const [columnMenu, setColumnMenu] = useState<{ columnId: string; anchor: HTMLElement } | null>(null)
  const [moreAnchor, setMoreAnchor] = useState<HTMLElement | null>(null)
  const [moreActionsAnchor, setMoreActionsAnchor] = useState<HTMLElement | null>(null)
  const [columnsAnchor, setColumnsAnchor] = useState<HTMLElement | null>(null)
  const [exportOpen, setExportOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const [summaryConfig, setSummaryConfig] = useState<{ columnId?: string } | null>(null)
  const [groupingOpen, setGroupingOpen] = useState(false)
  const groupingCloseFocusFrame = useRef<number | null>(null)
  useLayoutEffect(() => {
    if (!groupingOpen || groupingCloseFocusFrame.current === null) return
    cancelAnimationFrame(groupingCloseFocusFrame.current)
    groupingCloseFocusFrame.current = null
  }, [groupingOpen])
  const [confirmPreferences, setConfirmPreferences] = useState<'layout' | 'query' | 'all' | 'reload' | null>(null)
  const [toolbarElement, setToolbarElement] = useState<HTMLDivElement | null>(null)
  const [headerElement, setHeaderElement] = useState<HTMLDivElement | null>(null)
  const [totalsElement, setTotalsElement] = useState<HTMLDivElement | null>(null)

  const rowHeight = ROW_HEIGHT[ctrl.view.density]
  const fillHeight = props.fillHeight && !props.autoHeight
  const virtual = !props.autoHeight && (
    props.virtualization === true ||
    ((props.virtualization ?? 'auto') === 'auto' && displayItems.length > VIRTUALIZATION_THRESHOLD)
  )
  const height = fillHeight || props.autoHeight ? undefined : props.height ?? (virtual ? DEFAULT_HEIGHT : undefined)
  useLayoutEffect(() => {
    const container = containerRef.current
    if (!fillHeight || !container || !headerElement) return
    const updateStickyHeight = () => {
      const headerHeight = headerElement.offsetHeight || HEADER_HEIGHT
      container.style.setProperty('--tdg-sticky-height', `${headerHeight + (totalsElement?.offsetHeight ?? 0)}px`)
    }
    updateStickyHeight()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(updateStickyHeight)
    observer?.observe(headerElement)
    if (totalsElement) observer?.observe(totalsElement)
    return () => {
      observer?.disconnect()
      container.style.removeProperty('--tdg-sticky-height')
    }
  }, [fillHeight, headerElement, totalsElement])

  const copyRowsWithColumns = useCallback(
    (rows: readonly TRow[], includeHeaders: boolean, label: string) => {
      void clipboard.copyRows(rows, ctrl.visibleResolved, includeHeaders, label)
    },
    [clipboard, ctrl.visibleResolved],
  )

  const menuApi: MenuApi<TRow> = {
    copyCell: (row, column) => {
      void clipboard.copyCell(row, column)
    },
    copyRows: copyRowsWithColumns,
    openColumns: () => {
      if (ctrl.blockViewChange()) return
      setColumnsAnchor(toolbarElement)
    },
    openExport: () => {
      if (ctrl.blockViewChange()) return
      setExportOpen(true)
    },
    openHelp: () => {
      setHelpOpen(true)
    },
    openSummaries: (columnId) => { if (!ctrl.blockViewChange()) setSummaryConfig({ columnId }) },
    openGrouping: () => {
      if (ctrl.blockViewChange() || ctrl.isActionPending() || exportIsRunning() || isTextPreviewOpen()) return
      setGroupingOpen(true)
    },
    openFilter: (columnId, mode) => {
      ctrl.openFilterEditor(columnId, '', mode)
    },
    focusSearch: () => {
      if (ctrl.blockViewChange()) return
      const focus = props.onSearchFocusRequest
      if (!focus) return
      window.setTimeout(() => { focus(undefined, null) }, 0)
    },
    requestResetPreferences: (kind) => {
      if (ctrl.blockViewChange()) return
      setConfirmPreferences(kind)
    },
  }

  const keyboard = useGridKeyboard(ctrl, {
    getViewportHeight: () => containerRef.current?.clientHeight ?? 0,
    copyFocusedCell: () => {
      if (ctrl.focusedRow && focusedColumn) void clipboard.copyCell(ctrl.focusedRow, focusedColumn.column)
    },
    copyRows: (rows) => {
      copyRowsWithColumns(rows, false, `${rows.length} linha(s) copiada(s).`)
    },
    openContextMenuAtFocus: () => {
      const id = focusIndex >= 0 ? cellDomId(ctrl.domId, focusIndex, focusedColumn?.index ?? 0) : null
      const rect = (id ? document.getElementById(id) : containerRef.current)?.getBoundingClientRect()
      setContextMenu({
        top: rect ? rect.top + rect.height / 2 : 0,
        left: rect ? rect.left + 16 : 0,
        rowId: ctrl.focusedItem?.kind === 'row' ? ctrl.focusedItem.rowId : undefined,
        columnId: focusedColumn?.column.id ?? null,
      })
    },
    openColumnMenu: (columnId) => {
      const anchor = headerElements.current.get(columnId)
      if (anchor) setColumnMenu({ columnId, anchor })
    },
    openTextPreview: textPreview.open,
  })

  // ---- Edição inline -------------------------------------------------------
  const beginCommit = (controller: typeof ctrl, row: TRow, keepEditorFocus: boolean) => {
    const focused = document.activeElement
    const cameFromEditor = focused instanceof Element && containerRef.current?.contains(focused)
      && focused.closest('[data-grid-cell-editor]') !== null
    const promise = controller.editing.commit(row)
    // Focar antes de remover/desabilitar o input/select impede que o Chromium
    // mande o teclado ao body. O blur para outro controle preserva a escolha.
    if (keepEditorFocus && cameFromEditor && controller.editing.isPending()) controller.focusGrid()
    return promise
  }
  const commitEdit = async (next?: 'next' | 'prev', restoreFocus = true) => {
    const controller = currentController.current
    if (controller.editing.isPending()) return false
    const active = controller.editing.editing
    const source = controller.displayItems.find((item) => item.kind === 'row' && item.rowId === active?.rowId)
    if (source?.kind !== 'row') return active === null
    const result = await beginCommit(controller, source.row, restoreFocus)
    if (result === 'invalid' || result === 'failed' || result === 'pending') return false
    const latest = currentController.current
    if (restoreFocus) latest.focusGrid()
    if (next && active && latest.props.editMode === 'cell') {
      const rowIndex = latest.displayItems.findIndex((item) => item.kind === 'row' && item.rowId === source.rowId)
      const targetRow = rowIndex < 0 ? undefined : latest.displayItems[rowIndex]
      if (targetRow?.kind !== 'row') return true
      const editable = latest.visibleResolved.filter((c) => latest.editing.isEditable(c, targetRow.row))
      const pos = editable.findIndex((c) => c.id === active.focusColumnId)
      const targetIndex = pos + (next === 'next' ? 1 : -1)
      if (pos >= 0 && targetIndex >= 0 && targetIndex < editable.length) {
        const target = editable[targetIndex]
        latest.setFocus(rowIndex, target.id)
        latest.editing.start(targetRow.key, targetRow.rowId, targetRow.row, target.id)
      }
    }
    return true
  }

  const [requestedCell, setRequestedCell] = useState<PendingCellActivation | null>(null)
  const changingCell = useRef(false)
  const processedRequest = useRef<PendingCellActivation | null>(null)
  const queuedRequest = useRef<PendingCellActivation | null>(null)
  const mounted = useRef(true)
  useLayoutEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false; queuedRequest.current?.resolve(false)
      if (groupingCloseFocusFrame.current !== null) cancelAnimationFrame(groupingCloseFocusFrame.current)
    }
  }, [])
  const activateCell = useCallback((request: CellActivationRequest) => {
    if (isTextPreviewOpen()) return false
    const current = currentController.current
    if ('groupKey' in request) {
      const groupIndex = current.displayItems.findIndex((item) => item.kind === 'group' && item.key === request.groupKey)
      if (groupIndex >= 0) { current.setFocus(groupIndex, null); current.focusGrid() }
      return false
    }
    const screenAction = request.programmatic === true && current.isScreenActionPending()
    const actionPending = current.isActionPending()
    if (request.programmatic && (current.props.loading || current.props.error || exportIsRunning()
      || current.editing.isPending() || actionPending && !screenAction)) return false
    const index = current.displayItems.findIndex((item) => item.kind === 'row' && item.rowId === request.rowId)
    if (index < 0) return false
    const item = current.displayItems[index]
    if (item.kind !== 'row') return false
    current.setFocus(index, request.columnId)
    if (request.select) current.selectByClick(item.rowId, { ctrlKey: false, metaKey: false, shiftKey: false })
    const column = current.visibleResolved.find((c) => c.id === request.columnId)
    const started = Boolean((!actionPending || screenAction) && column && current.editing.isEditable(column, item.row)
      && current.editing.start(item.key, item.rowId, item.row, column.id))
    if (!started && request.activateRow) current.activate(item.row, 'dblclick')
    current.focusGrid()
    return started
  }, [exportIsRunning, isTextPreviewOpen])
  useLayoutEffect(() => {
    if (!requestedCell || processedRequest.current === requestedCell) return
    let active = true
    // Uma ativação pode confirmar o editor de outra grid e usar flushSync.
    // Entregar callbacks de consumidores fora do lifecycle, ainda pelo ID atual.
    queueMicrotask(() => {
      if (!active || !mounted.current || queuedRequest.current !== requestedCell
        || processedRequest.current === requestedCell) return
      processedRequest.current = requestedCell
      queuedRequest.current = null
      changingCell.current = false
      // Consumir antes de qualquer callback: o consumidor pode fechar a tela ou
      // iniciar outra solicitação. O cleanup não cancela uma entrega já iniciada.
      setRequestedCell((current) => current === requestedCell ? null : current)
      let started = false
      try { started = activateCell(requestedCell.request) }
      finally { requestedCell.resolve(started) }
    })
    return () => { active = false }
  }, [activateCell, requestedCell])
  const requestCell = async (request: CellActivationRequest): Promise<boolean> => {
    const current = currentController.current
    const active = current.editing.editing
    const screenAction = 'rowId' in request && request.programmatic === true && current.isScreenActionPending()
    if (current.editing.isPending() || (active && current.isActionPending() && !screenAction)) return false
    if (changingCell.current) {
      const queued = queuedRequest.current
      // O browser pode entregar click/click/dblclick antes de consumir a fila.
      // Promover só o mesmo alvo mantém o gesto sem duplicar commit/ativação.
      if ('rowId' in request && request.activateRow && queued && 'rowId' in queued.request
        && request.rowId === queued.request.rowId && request.columnId === queued.request.columnId) {
        const promoted = { ...queued, request: { ...queued.request, activateRow: true } }
        queuedRequest.current = promoted
        setRequestedCell(promoted)
      }
      return false
    }
    if ('rowId' in request && active?.rowId === request.rowId
      && (current.props.editMode === 'row' || active.focusColumnId === request.columnId)) return true
    changingCell.current = true
    if (active) {
      const source = current.displayItems.find((item) => item.kind === 'row' && item.rowId === active.rowId)
      if (source?.kind !== 'row') { changingCell.current = false; return false }
      const result = await beginCommit(current, source.row, true)
      if (result === 'invalid' || result === 'failed' || result === 'pending') { changingCell.current = false; return false }
    }
    if (!mounted.current) { changingCell.current = false; return false }
    return new Promise<boolean>((resolve) => {
      const latest = currentController.current
      if ('rowId' in request && latest.props.dataMode !== 'server' && latest.paginationActive) {
        const index = latest.sortedRows.findIndex((row) => latest.props.getRowId(row) === request.rowId)
        if (index >= 0) latest.setPage(Math.floor(index / latest.pageSize) + 1)
      }
      const pending = { request, resolve }
      queuedRequest.current = pending
      setRequestedCell(pending)
    })
  }
  useImperativeHandle(props.editingRef, () => ({
    commit: () => commitEdit(),
    getFilteredRows: () => filteredRowsRef.current,
    replaceGroupingRow: (rowId, row) => {
      let replaced = false
      flushSync(() => { replaced = currentController.current.replaceGroupingRow(rowId, row) })
      return replaced
    },
    startCellEdit: (rowId, columnId) => {
      const current = currentController.current
      const row = current.sortedRows.find((item) => current.props.getRowId(item) === rowId)
      const column = current.visibleResolved.find((item) => item.id === columnId)
      if (!row || current.props.loading || current.props.error || exportIsRunning()
        || current.isActionPending() && !current.isScreenActionPending() || !current.editing.isEditable(column, row)) return Promise.resolve(false)
      return requestCell({ rowId, columnId, select: false, activateRow: false, programmatic: true })
    },
  }))

  const { active: editingActive, dirty: editingDirty, pending: editingPending, rowId: editingRowId } = ctrl.editing.status
  useLayoutEffect(() => {
    if (!editingActive || displayItems.some((item) => item.kind === 'row' && item.rowId === editingRowId)) return
    let active = true
    queueMicrotask(() => {
      if (!active || !mounted.current) return
      const current = currentController.current
      const status = current.editing.getCurrentStatus()
      if (!status.active || status.rowId !== editingRowId
        || current.displayItems.some((item) => item.kind === 'row' && item.rowId === status.rowId)) return
      // Uma releitura tardia pode retirar o alvo depois de Tab abrir o próximo
      // editor limpo. Nunca descartar rascunho alterado ou escrita despachada.
      if (!status.dirty && !status.pending) current.editing.cancel()
      if (document.activeElement === document.body) current.focusGrid()
    })
    return () => { active = false }
  }, [displayItems, editingActive, editingDirty, editingPending, editingRowId])

  const focusScope = JSON.stringify([props.gridId, props.preferences?.key])
  const layerFocusBlocked = editingActive || exportAll.busy || textPreview.preview !== null
    || requestedCell !== null || contextMenu !== null || columnMenu !== null || moreAnchor !== null
    || columnsAnchor !== null || exportOpen || helpOpen || summaryConfig !== null || groupingOpen || confirmPreferences !== null
    || ctrl.filterEditor !== null || ctrl.pendingDelete !== null || ctrl.pendingUnfiltered
    || ctrl.prefs.status === 'loading'
  const rowFocusBlocked = layerFocusBlocked || ctrl.busy
  useLayoutEffect(() => {
    if (!ctrl.serverGrouping.pending || props.loading || props.error || layerFocusBlocked) return
    // Fechar o submenu pode deixar o antigo gatilho desabilitado e o teclado
    // no body. Esperar a restauração do Popover e conferir o foco atual evita
    // tomar outro controle escolhido pelo usuário enquanto a coleta aguarda.
    const frame = requestAnimationFrame(() => {
      if (!mounted.current) return
      const current = currentController.current
      if (!current.serverGrouping.pending || current.props.loading || current.props.error
        || current.isActionPending() || current.editing.getCurrentState() !== null
        || isTextPreviewOpen() || exportIsRunning()) return
      const focused = document.activeElement
      const disabledTrigger = focused instanceof HTMLElement && toolbarElement?.contains(focused)
        && focused.matches(':disabled, [aria-disabled="true"]')
      if (focused === document.body || disabledTrigger) current.focusGrid()
    })
    return () => { cancelAnimationFrame(frame) }
  }, [ctrl.serverGrouping.pending, props.loading, props.error, layerFocusBlocked, toolbarElement,
    focusScope, exportContext, props.groupingRefreshKey, isTextPreviewOpen, exportIsRunning])
  useLayoutEffect(() => {
    const token = props.focusRequest
    if (token === undefined) { pendingRowFocus.current = null; return }
    if (token === focusRequestAtendida.current) return
    if (props.focusRowId === undefined) {
      if (props.loading || props.error || displayItems.length === 0) return
      pendingRowFocus.current = null
      focusRequestAtendida.current = token
      focusGrid()
      return
    }
    let request = pendingRowFocus.current
    if (request?.token !== token) {
      request = { token, rowId: props.focusRowId, scope: focusScope, origin: document.activeElement }
      pendingRowFocus.current = request
    }
    // O token pertence ao alvo/contexto que o originou. Trocar só o ID não
    // transforma uma solicitação antiga em navegação para outro registro.
    if (request.rowId !== props.focusRowId || request.scope !== focusScope) {
      focusRequestAtendida.current = token
      pendingRowFocus.current = null
      return
    }
    if (rowFocusBlocked || props.loading || props.error) return
    let active = true
    // As camadas internas também restauram foco fora do lifecycle. Resolver
    // depois dos cleanups e novamente pelo ID evita índices e retornos antigos.
    queueMicrotask(() => {
      if (!active || !mounted.current || pendingRowFocus.current !== request) return
      const current = currentController.current
      if (current.props.focusRequest !== token || current.props.focusRowId !== request.rowId
        || current.props.loading || current.props.error || current.isActionPending()
        || current.editing.getCurrentState() !== null || isTextPreviewOpen() || exportIsRunning()) return
      const index = current.displayItems.findIndex((item) => item.kind === 'row' && item.rowId === request.rowId)
      const container = containerRef.current
      if (!current.focusedColumn || !container) return
      const focused = document.activeElement
      const layer = focused?.closest('[role="dialog"], [role="menu"], [role="listbox"]')
      if (layer && !layer.contains(container)) return
      if (request.origin?.isConnected && focused !== request.origin && focused !== document.body
        && !container.contains(focused)) {
        focusRequestAtendida.current = token
        pendingRowFocus.current = null
        return
      }
      if (index < 0) {
        if (current.props.revealRowOnFocus) current.revealRow(request.rowId)
        return
      }
      focusRequestAtendida.current = token
      pendingRowFocus.current = null
      current.setFocus(index, current.focusedColumn.column.id)
      current.focusGrid()
    })
    return () => { active = false }
  }, [props.focusRequest, props.focusRowId, props.revealRowOnFocus, props.loading, props.error, displayItems, focusedColumn?.column.id, focusScope,
    rowFocusBlocked, focusGrid, isTextPreviewOpen, exportIsRunning])

  // ---- Handlers estáveis para as linhas memoizadas -------------------------
  const live: RowHandlers = {
    onCellMouseDown: (_index, _columnId, e) => {
      const container = containerRef.current
      if (currentController.current.editing.editing && e.button === 0
        && container && !isInteractiveTarget(e.target, container)) e.preventDefault()
    },
    onCellClick: (index, columnId, e: MouseEvent) => {
      const container = containerRef.current
      const item = displayItems[index]
      if (container && isInteractiveTarget(e.target, container)) {
        ctrl.setFocus(index, columnId ?? undefined)
        return
      }
      if (item.kind === 'group') {
        void requestCell({ groupKey: item.key })
        return
      }
      if (item.kind !== 'row') {
        ctrl.setFocus(index, columnId ?? undefined)
        ctrl.focusGrid()
        return
      }
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) {
        ctrl.setFocus(index, columnId ?? undefined)
        if (!ctrl.editing.editing) ctrl.focusGrid()
        ctrl.selectByClick(item.rowId, e)
        return
      }
      const previewColumn = ctrl.visibleResolved.find((column) => column.id === columnId)
      if (previewColumn && getTextPreviewText(item.row, previewColumn) !== null && !ctrl.editing.isEditable(previewColumn, item.row)) {
        e.preventDefault(); e.stopPropagation()
        textPreview.open(item.rowId, previewColumn.id)
        return
      }
      const current = currentController.current
      if (!current.editing.getCurrentState() && !changingCell.current) {
        // Foco/marcação de um clique comum pertencem ao próprio evento, não à
        // entrega posterior de callbacks de ativação. Resolver sempre pelo ID.
        const rowIndex = current.displayItems.findIndex((candidate) => candidate.kind === 'row' && candidate.rowId === item.rowId)
        if (rowIndex < 0) return
        const target = current.displayItems[rowIndex]
        if (target.kind !== 'row') return
        current.setFocus(rowIndex, columnId)
        current.selectByClick(target.rowId, e)
        current.focusGrid()
        const column = current.visibleResolved.find((candidate) => candidate.id === columnId)
        if (!current.isActionPending() && !current.props.loading && !current.props.error && !exportIsRunning()
          && current.editing.isEditable(column, target.row)) {
          void requestCell({ rowId: target.rowId, columnId, select: false, activateRow: false })
        }
        return
      }
      void requestCell({ rowId: item.rowId, columnId, select: true, activateRow: false })
    },
    onCellDoubleClick: (index, columnId, e) => {
      const container = containerRef.current
      if (!container || isInteractiveTarget(e.target, container) || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return
      const item = displayItems[index]
      const column = ctrl.visibleResolved.find((candidate) => candidate.id === columnId)
      if (item.kind === 'row' && column && getTextPreviewText(item.row, column) !== null && !ctrl.editing.isEditable(column, item.row)) {
        e.preventDefault(); e.stopPropagation()
        textPreview.open(item.rowId, column.id)
        return
      }
      if (item.kind === 'row') void requestCell({ rowId: item.rowId, columnId, select: false, activateRow: true })
    },
    onContextMenu: (index, columnId, e) => {
      e.preventDefault()
      ctrl.setFocus(index, columnId ?? undefined)
      const item = displayItems[index]
      setContextMenu({ top: e.clientY, left: e.clientX, columnId, rowId: item.kind === 'row' ? item.rowId : undefined })
    },
    onToggleSelect: ctrl.toggleRowSelection,
    onToggleDetail: ctrl.toggleDetail,
    onToggleGroup: ctrl.toggleGroup,
    onDraftChange: ctrl.editing.setDraft,
    onEditorFocus: ctrl.editing.setFocusColumn,
    onEditorBlur: () => { if (props.commitOnBlur) void commitEdit(undefined, false) },
    onTextPreview: textPreview.open,
    onEditorKeyDown: (_columnId, e: KeyboardEvent<HTMLElement>) => {
      if (e.key === 'Enter') {
        e.preventDefault()
        e.stopPropagation()
        void commitEdit()
      } else if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        if (!ctrl.editing.isPending()) { ctrl.editing.cancel(); ctrl.focusGrid() }
      } else if (e.key === 'Tab' && props.editMode === 'cell') {
        e.preventDefault()
        e.stopPropagation()
        void commitEdit(e.shiftKey ? 'prev' : 'next')
      }
    },
  }
  const handlersRef = useRef(live)
  useLayoutEffect(() => {
    handlersRef.current = live
  })
  const rowHandlers = useMemo<RowHandlers>(
    () => ({
      onCellMouseDown: (...a) => {
        handlersRef.current.onCellMouseDown(...a)
      },
      onTextPreview: (...a) => { handlersRef.current.onTextPreview(...a) },
      onCellClick: (...a) => {
        handlersRef.current.onCellClick(...a)
      },
      onCellDoubleClick: (...a) => {
        handlersRef.current.onCellDoubleClick(...a)
      },
      onContextMenu: (...a) => {
        handlersRef.current.onContextMenu(...a)
      },
      onToggleSelect: (...a) => {
        handlersRef.current.onToggleSelect(...a)
      },
      onToggleDetail: (...a) => {
        handlersRef.current.onToggleDetail(...a)
      },
      onToggleGroup: (...a) => {
        handlersRef.current.onToggleGroup(...a)
      },
      onDraftChange: (...a) => {
        handlersRef.current.onDraftChange(...a)
      },
      onEditorFocus: (...a) => {
        handlersRef.current.onEditorFocus(...a)
      },
      onEditorKeyDown: (...a) => {
        handlersRef.current.onEditorKeyDown(...a)
      },
      onEditorBlur: (...a) => { handlersRef.current.onEditorBlur(...a) },
    }),
    [],
  )

  const { toggleSort, setColumnWidth, autoFitColumn, moveColumnTo, blockViewChange } = ctrl
  const headerHandlers = useMemo<HeaderCellHandlers>(
    () => ({
      onSort: toggleSort,
      onOpenMenu: (columnId, anchor) => {
        if (blockViewChange()) return
        setColumnMenu({ columnId, anchor })
      },
      onResize: setColumnWidth,
      onAutoFit: autoFitColumn,
      onDrop: moveColumnTo,
      registerHeader: (columnId, element) => {
        if (element) headerElements.current.set(columnId, element)
        else headerElements.current.delete(columnId)
      },
    }),
    [toggleSort, setColumnWidth, autoFitColumn, moveColumnTo, headerElements, blockViewChange],
  )

  // ---- Estados do corpo ----------------------------------------------------
  const hasActiveFilters = ctrl.activeFilters.length > 0 || (props.searchTags?.length ?? 0) > 0
  const bodyState: GridBodyState | null = props.error || ctrl.groupingError != null
    ? 'error'
    : ctrl.serverGrouping.pending || props.loading && props.rows.length === 0
      ? 'loading'
      : visibleColumns.length === 0
        ? 'no-columns'
        : displayItems.length === 0
          ? hasActiveFilters
            ? 'empty-filtered'
            : 'empty'
          : null
  const errorMessage =
    (ctrl.groupingError != null ? apresentarErro(ctrl.groupingError, 'Não foi possível carregar o resultado integral para agrupar.').mensagem : undefined) ?? props.errorMessage ??
    (props.error instanceof Error ? props.error.message : 'Ocorreu um erro inesperado. Tente novamente.')

  const activeCellId =
    bodyState === null && focusIndex >= 0
      ? cellDomId(
          ctrl.domId,
          focusIndex,
          ctrl.focusedItem?.kind === 'row' ? (focusedColumn?.index ?? 0) : 0,
        )
      : undefined

  // ---- Totais --------------------------------------------------------------
  const totals = useMemo(() => {
    if (props.fixedTotals) return props.fixedTotals
    const aggColumns = visibleColumns.filter((v) => getAggregate(v.column) !== 'none')
    if (aggColumns.length === 0) return null
    // O contrato legado remoto fornece uma única métrica por coluna. Só usar
    // estes valores se todas as métricas exibidas ainda forem as da origem.
    const serverValues = ctrl.isServer && props.serverAggregates && aggColumns.every(({ column }) =>
      getAggregate(column) === (column.def.aggregate ?? 'none')
      && Object.prototype.hasOwnProperty.call(props.serverAggregates, column.id))
      ? props.serverAggregates : undefined
    const scope = ctrl.allRowsLoaded ? ctrl.view.totalsScope : 'page'
    const source =
      scope === 'selected' ? ctrl.selectedRows : scope === 'page' ? ctrl.pageRows : ctrl.sortedRows
    const values: Record<string, string> = {}
    for (const { column } of aggColumns) {
      const agg = getAggregate(column)
      try {
        const raw = serverValues ? serverValues[column.id] : computeAggregate(source, column, agg)
        values[column.id] = `${AGGREGATE_LABELS[agg]}: ${formatAggregate(raw, column, agg)}`
      } catch {
        // Não ocultar valores inválidos nem expor dados brutos no diagnóstico.
        values[column.id] = `${AGGREGATE_LABELS[agg]}: indisponível (valor inválido)`
      }
    }
    const label = serverValues
      ? 'Totais gerais (servidor)'
      : scope === 'selected'
        ? `Totais das selecionadas (${source.length})`
        : scope === 'page'
          ? 'Totais da página atual'
          : `Totais das linhas filtradas (${source.length})`
    return { values, label }
  }, [props.fixedTotals, visibleColumns, getAggregate, ctrl.isServer, ctrl.allRowsLoaded, props.serverAggregates, ctrl.view.totalsScope, ctrl.selectedRows, ctrl.pageRows, ctrl.sortedRows])

  // ---- Rodapé --------------------------------------------------------------
  const selectedText = ctrl.selectedIds.size > 0 ? ` · ${ctrl.selectedIds.size} selecionado(s)` : ''
  const statusText = ctrl.isServer && ctrl.grouping
    ? ctrl.serverGrouping.ready ? `${ctrl.sortedRows.length} registro(s) de todo o resultado filtrado${selectedText}`
      : `Agrupamento: ${ctrl.serverGrouping.loaded} de ${ctrl.totalCount} registro(s) carregados${selectedText}`
    : ctrl.isServer
    ? `${ctrl.totalCount} registro(s) no servidor${
        ctrl.view.filters.length > 0 ? ` · ${ctrl.pageRows.length} na página após filtro local` : ''
      }${selectedText}`
    : `${ctrl.totalCount} registro(s)${
        ctrl.totalCount !== props.rows.length ? ` de ${props.rows.length} carregados` : ''
      }${ctrl.grouping ? ' · paginação desativada durante o agrupamento' : ''}${selectedText}`

  // ---- Exportação ----------------------------------------------------------
  const exportScopes: ExportScopeOption[] = !ctrl.allRowsLoaded
    ? [
        { scope: 'page', label: `Página atual (${ctrl.pageRows.length})` },
        { scope: 'selected', label: `Selecionadas nesta página (${ctrl.selectedRows.length})`, disabled: ctrl.selectedRows.length === 0 },
        ...(props.loadAllRowsForExport || props.onExportAllRequest
          ? [{ scope: 'server-all' as const, label: `Todos os resultados no servidor (${ctrl.totalCount})`, disabled: Boolean(props.loading) || ctrl.totalCount === 0 }]
          : []),
      ]
    : [
        { scope: 'filtered', label: `Todas as linhas filtradas (${ctrl.sortedRows.length})` },
        ...(ctrl.paginationActive ? [{ scope: 'page' as const, label: `Página atual (${ctrl.pageRows.length})` }] : []),
        { scope: 'selected', label: `Selecionadas (${ctrl.selectedRows.length})`, disabled: ctrl.selectedRows.length === 0 },
      ]
  const defaultExportScope: ExportScope =
    ctrl.selectedRows.length > 0 ? 'selected' : ctrl.allRowsLoaded ? 'filtered' : 'page'

  const runExport = (providerId: string, scope: ExportScope, includeHeaders: boolean) => {
    if (scope === 'server-all') {
      if (props.loadAllRowsForExport) {
        void exportAll.run(props.loadAllRowsForExport, {
          format: providerId, includeHeaders, totalRows: ctrl.totalCount,
          columnIds: ctrl.visibleResolved.filter((c) => c.exportable).map((c) => c.id),
          queryState: { ...ctrl.query, filters: ctrl.query.filters.map((filter) => ({ ...filter })), sorting: ctrl.query.sorting.map((sort) => ({ ...sort })) },
          searchTags: (props.searchTags ?? ctrl.view.searchTags ?? []).map((tag) => ({ ...tag })),
        }, (allRows) => {
          const searched = filterRowsBySearch(allRows, props.columns, ctrl.searchTags)
          const filtered = applyFilters(searched, ctrl.localFilters, ctrl.columnsById)
          if (filtered.length === 0) throw new Error('Nenhuma linha atende aos filtros atuais para exportar.')
          if (!exportRows(providerId, filtered, ctrl.visibleResolved, includeHeaders)) {
            throw new Error('Não foi possível gerar o arquivo de exportação. Tente novamente.')
          }
          setExportOpen(false)
        })
        return
      }
      exportAll.cancel()
      setExportOpen(false)
      const request = props.onExportAllRequest
      if (!request) return
      void ctrl.runAction(() =>
        request({
          format: providerId,
          includeHeaders,
          columnIds: ctrl.visibleResolved.filter((c) => c.exportable).map((c) => c.id),
          queryState: ctrl.query,
        }),
      )
      return
    }
    exportAll.cancel()
    setExportOpen(false)
    const rows =
      scope === 'selected' ? ctrl.selectedRows : scope === 'page' ? ctrl.pageRows : ctrl.sortedRows
    exportRows(providerId, rows, ctrl.visibleResolved, includeHeaders)
  }

  // ---- Menus ---------------------------------------------------------------
  const contextItem = contextMenu?.rowId !== undefined
    ? displayItems.find((item) => item.kind === 'row' && item.rowId === contextMenu.rowId)
    : undefined
  const contextRow = contextItem?.kind === 'row' ? contextItem.row : null
  const activeRow = bodyState === null ? ctrl.focusedRow : null
  const toolbarActions = props.showToolbar === false ? [] : buildRecordActionItems(ctrl, activeRow, 'toolbar')
  const moreActions = props.showToolbar === false ? [] : buildRecordActionItems(ctrl, activeRow, 'more')
  if (moreActionsAnchor && moreActions.length === 0) setMoreActionsAnchor(null)
  const contextColumn = contextMenu?.columnId ? (ctrl.columnsById.get(contextMenu.columnId) ?? null) : null
  const columnMenuColumn = columnMenu ? ctrl.columnsById.get(columnMenu.columnId) : undefined

  const filterEditorColumn = ctrl.filterEditor ? ctrl.columnsById.get(ctrl.filterEditor.columnId) : undefined
  const existingFilter = ctrl.filterEditor
    ? ctrl.activeFilters.find(
        (a) => a.filter.columnId === ctrl.filterEditor?.columnId && a.scope === ctrl.filterTarget,
      )?.filter
    : undefined

  const pageSelection =
    ctrl.selectedOnPage === 0
      ? 'none'
      : ctrl.selectedOnPage === ctrl.pageRowIds.length
        ? 'all'
        : 'some'
  const loadingPreferences = ctrl.prefs.status === 'loading'
  const resetTitle = confirmPreferences === 'layout' ? 'Restaurar layout padrão'
    : confirmPreferences === 'query' ? 'Restaurar consulta padrão'
      : confirmPreferences === 'reload' ? 'Carregar preferências salvas'
        : 'Restaurar todas as preferências'
  const resetDescription = confirmPreferences === 'layout' ? 'A aparência desta grade voltará ao padrão.'
    : confirmPreferences === 'query' ? 'Os critérios de consulta desta grade voltarão ao padrão.'
      : confirmPreferences === 'reload' ? 'As alterações locais desta grade serão descartadas após carregar a versão do servidor.'
        : 'A aparência e os critérios de consulta desta grade voltarão ao padrão.'

  return (
    <Paper
      variant="outlined"
      aria-busy={loadingPreferences || undefined}
      inert={loadingPreferences || undefined}
      sx={{ position: 'relative', display: 'flex', flexDirection: 'column', minWidth: 0, maxWidth: '100%', overflow: 'hidden',
        ...(loadingPreferences && !ctrl.prefs.cached ? { visibility: 'hidden' } : {}),
        ...(fillHeight ? { flex: '1 1 0px', minHeight: 'min-content' } : {}) }}
    >
      {loadingPreferences && <LinearProgress aria-label="Carregando preferências da grade"
        sx={{ position: 'absolute', inset: '0 0 auto', visibility: 'visible', zIndex: 2 }} />}
      {ctrl.prefs.error != null && (
        <Alert severity="warning" sx={{ borderRadius: 0 }}
          action={<Button color="inherit" size="small" onClick={() => {
            if (ctrl.blockViewChange()) return
            if (ctrl.prefs.conflict) setConfirmPreferences('reload')
            else ctrl.prefs.retry()
          }}>{ctrl.prefs.conflict ? 'Carregar versão salva' : 'Tentar novamente'}</Button>}>
          {ctrl.prefs.conflict && ctrl.prefs.error instanceof Error ? ctrl.prefs.error.message
            : 'Não foi possível sincronizar as preferências da grade.'}
        </Alert>
      )}
      <Box ref={setToolbarElement} sx={{ flexShrink: 0 }}>
        {props.showToolbar !== false && (
        <GridToolbar
          compact={props.compactLayout}
          additionalFilters={props.additionalFilters}
          canChangeFilters={() => !ctrl.busy && !ctrl.blockViewChange()}
          resetPage={() => { if (!ctrl.isServer || ctrl.page !== 1) ctrl.setPage(1) }}
          startSlot={props.toolbarStart}
          slot={props.toolbar}
          onAdd={ctrl.canAdd ? () => { if (!ctrl.blockViewChange()) props.onAdd?.() } : undefined}
          onOpenActions={props.showActionsMenu ? (anchor) => {
            if (ctrl.blockViewChange()) return
            const rect = anchor.getBoundingClientRect()
            setContextMenu({
              top: rect.bottom,
              left: rect.left,
              rowId: ctrl.focusedItem?.kind === 'row' ? ctrl.focusedItem.rowId : undefined,
              columnId: focusedColumn?.column.id ?? null,
            })
          } : undefined}
          actionsMenuOpen={contextMenu !== null}
          recordActions={toolbarActions}
          moreActionsOpen={moreActionsAnchor !== null && moreActions.length > 0}
          onOpenMoreActions={moreActions.length > 0 ? setMoreActionsAnchor : undefined}
          onRefresh={props.onRefresh ? () => { if (!ctrl.blockViewChange()) props.onRefresh?.() } : undefined}
          disabled={ctrl.busy}
          filterChips={(ctrl.columnFiltersEnabled ? ctrl.activeFilters : []).map(({ filter, scope }) => ({
            key: `${scope}-${filter.columnId}`,
            label: `${describeFilter(filter, ctrl.columnsById.get(filter.columnId))}${
              ctrl.isServer && scope === 'local' ? ' (local)' : ''
            }`,
            onDelete:
              scope === 'server' && ctrl.columnsById.get(filter.columnId)?.def.requiredFilter
                ? undefined
                : () => {
                    ctrl.clearFilter(filter.columnId)
                  },
          }))}
          onClearFilters={ctrl.clearAllFilters}
          onOpenColumns={(anchor) => { if (!ctrl.blockViewChange()) setColumnsAnchor(anchor) }}
          onOpenGrouping={menuApi.openGrouping}
          groupingActive={ctrl.grouping}
          density={ctrl.view.density}
          onToggleDensity={ctrl.toggleDensity}
          wrapCells={ctrl.view.wrapCells}
          onToggleWrap={() => {
            ctrl.dispatch({ type: 'wrap', wrapCells: !ctrl.view.wrapCells })
          }}
          onOpenExport={
            ctrl.perms.canExport
              ? () => {
                  if (ctrl.blockViewChange()) return
                  setExportOpen(true)
                }
              : undefined
          }
          onOpenHelp={() => {
            setHelpOpen(true)
          }}
          onOpenMore={(anchor) => { if (!ctrl.blockViewChange()) setMoreAnchor(anchor) }}
          saveStatus={props.preferences ? ctrl.prefs.saveStatus : null}
        />
        )}
      </Box>

      {ctrl.columnFiltersEnabled && ctrl.missingRequired.length > 0 && (
        <Alert
          severity="warning"
          sx={{ borderRadius: 0 }}
          action={
            <Button
              size="small"
              color="inherit"
              onClick={() => {
                ctrl.openFilterEditor(ctrl.missingRequired[0].id, '', 'filter')
              }}
            >
              Filtrar
            </Button>
          }
        >
          Informe o filtro obrigatório: {ctrl.missingRequired.map((c) => c.header).join(', ')}.
        </Alert>
      )}
      {ctrl.editing.editing?.rowError && (
        <Alert severity="error" sx={{ borderRadius: 0 }} role="alert">
          {ctrl.editing.editing.rowError}
        </Alert>
      )}
      {ctrl.grouping && (ctrl.serverGrouping.pending || ctrl.groupingError != null) && <Alert
        severity={ctrl.groupingError != null ? 'warning' : 'info'} sx={{ borderRadius: 0 }}
        action={<Box sx={{ display: 'flex', gap: 1 }}>
          {ctrl.serverGrouping.pending ? <Button color="inherit" size="small" onClick={ctrl.serverGrouping.cancel}>Cancelar carregamento</Button>
            : ctrl.serverGrouping.error != null ? <Button color="inherit" size="small" onClick={ctrl.serverGrouping.retry}>Tentar novamente</Button>
              : (props.onRetry || props.onRefresh) && <Button color="inherit" size="small" onClick={props.onRetry ?? props.onRefresh}>Tentar novamente</Button>}
          <Button color="inherit" size="small" onClick={() => { ctrl.dispatch({ type: 'group-by', groupBy: [] }) }}>Limpar Agrupamento</Button>
        </Box>}>
        {ctrl.serverGrouping.pending ? `Carregando todo o resultado para agrupar: ${ctrl.serverGrouping.loaded} de ${ctrl.totalCount}.`
          : 'O agrupamento não foi concluído. Confira o motivo abaixo ou limpe o agrupamento.'}
      </Alert>}

      <Box sx={{ height: 4, flexShrink: 0 }}>
        {(ctrl.busy || (props.loading && props.rows.length > 0)) && (
          <LinearProgress aria-label="Atualizando dados" />
        )}
      </Box>

      <Box
        ref={containerRef}
        role="grid"
        aria-label={props.ariaLabel}
        aria-rowcount={(ctrl.isServer && !ctrl.grouping ? ctrl.totalCount : displayItems.length) + 1}
        aria-colcount={visibleColumns.length}
        aria-multiselectable={ctrl.selectionMode === 'multiple' ? true : undefined}
        aria-busy={props.loading || ctrl.serverGrouping.pending ? true : undefined}
        aria-activedescendant={activeCellId}
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.target === event.currentTarget && !event.nativeEvent.isComposing && ctrl.serverGrouping.pending
            && event.key === 'Escape' && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
            event.preventDefault(); event.stopPropagation(); if (!event.repeat) ctrl.serverGrouping.cancel(); return
          }
          keyboard.onKeyDown(event)
        }}
        onPaste={keyboard.onPaste}
        sx={(theme) => ({ ...containerSx(theme), height, maxHeight: fillHeight || props.autoHeight ? 'none' : height ?? '70vh',
          ...(fillHeight ? {
            flex: '1 1 0px',
            // Reserve espaço para as linhas entre o cabeçalho e os totais fixos.
            contain: 'size',
            minHeight: `calc(${rowHeight * (props.minBodyRows ?? 1)}px + var(--tdg-sticky-height, ${HEADER_HEIGHT}px))`,
          } : {}) })}
      >
        <Box sx={{ minWidth: ctrl.totalWidth, width: '100%' }}>
          <GridHeader
            rowGroupRef={fillHeight ? setHeaderElement : undefined}
            columns={visibleColumns}
            sorting={ctrl.sorting}
            filteredColumnIds={ctrl.headerFilteredColumnIds}
            showSelection={ctrl.selectionMode === 'multiple'}
            showDetail={ctrl.hasDetail}
            pageSelection={pageSelection}
            pageSelectionDisabled={ctrl.pageRowIds.length === 0}
            onTogglePage={ctrl.togglePageSelection}
            wrapHeader={false}
            totalWidth={ctrl.totalWidth}
            handlers={headerHandlers}
          />
          {bodyState ? (
            <Box role="rowgroup">
              <Box role="row">
                <Box role="gridcell" aria-colspan={Math.max(1, visibleColumns.length)}>
                  <GridEmptyState
                    compact={props.compactLayout}
                    state={bodyState}
                    emptyMessage={props.emptyMessage ?? DEFAULT_EMPTY_MESSAGE}
                    filteredMessage={FILTERED_EMPTY_MESSAGE}
                    errorMessage={errorMessage}
                    error={props.error ?? ctrl.groupingError}
                    onRetry={ctrl.serverGrouping.error != null ? ctrl.serverGrouping.retry : props.onRetry ?? props.onRefresh}
                    onClearFilters={ctrl.clearAllFilters}
                    onShowColumns={ctrl.showAllColumns}
                  />
                </Box>
              </Box>
            </Box>
          ) : (
            <GridRowsBody
              ctrl={ctrl}
              virtual={virtual}
              rowHeight={rowHeight}
              activeCellId={activeCellId ?? null}
              handlers={rowHandlers}
              scrollRef={containerRef}
            />
          )}
          {totals && !props.error && !props.loading && visibleColumns.length > 0 && (
            <GridTotalsRow
              rowGroupRef={fillHeight ? setTotalsElement : undefined}
              label={totals.label}
              values={totals.values}
              columns={visibleColumns}
              leadingWidth={ctrl.leadingWidth}
              totalWidth={ctrl.totalWidth}
            />
          )}
        </Box>
      </Box>

      {(props.showFooter !== false || ctrl.paginationActive) && <GridFooter
        statusText={statusText}
        paginationActive={ctrl.paginationActive}
        page={ctrl.page}
        pageSize={ctrl.pageSize}
        total={ctrl.totalCount}
        pageSizeOptions={ctrl.pageSizeOptions}
        disabled={Boolean(props.loading) || ctrl.busy}
        onPageChange={ctrl.setPage}
        onPageSizeChange={ctrl.setPageSize}
      />}

      <GridMenu
        open={contextMenu !== null}
        anchorPosition={contextMenu ? { top: contextMenu.top, left: contextMenu.left } : null}
        items={contextMenu ? buildContextMenuItems(ctrl, menuApi, contextRow, contextColumn) : []}
        onClose={() => {
          setContextMenu(null)
        }}
        ariaLabel="Menu de contexto do grid"
      />
      <GridMenu
        open={columnMenu !== null && columnMenuColumn !== undefined}
        anchorEl={columnMenu?.anchor ?? null}
        items={columnMenuColumn ? buildColumnMenuItems(ctrl, menuApi, columnMenuColumn) : []}
        onClose={() => {
          setColumnMenu(null)
        }}
        ariaLabel={`Menu da coluna ${columnMenuColumn?.header ?? ''}`}
      />
      <GridMenu
        open={moreAnchor !== null}
        anchorEl={moreAnchor}
        items={moreAnchor ? buildMoreMenuItems(ctrl, menuApi) : []}
        onClose={() => {
          setMoreAnchor(null)
        }}
        ariaLabel="Mais opções do grid"
      />
      <GridMenu
        open={moreActionsAnchor !== null && moreActions.length > 0}
        anchorEl={moreActionsAnchor}
        items={moreActions}
        onClose={() => setMoreActionsAnchor(null)}
        ariaLabel="Mais ações da lista"
      />

      {groupingOpen && <GridGroupingDialog
        columns={ctrl.groupingColumns.filter((column) => column.groupable).map((column) => ({ id: column.id, header: column.header }))}
        groupBy={ctrl.view.groupBy}
        unavailableReason={props.enableGrouping === false ? 'O agrupamento está desativado nesta lista.'
          : ctrl.groupingColumns.every((column) => !column.groupable) ? 'Nenhuma coluna desta lista permite agrupamento.'
            : ctrl.isServer && !props.loadAllRowsForGrouping
              ? 'Esta lista precisa carregar todos os registros para agrupar. O carregamento integral ainda não está disponível.' : null}
        blocked={ctrl.actionPending || ctrl.editing.status.active || exportAll.busy || Boolean(props.loading) || Boolean(props.error)
          || ctrl.prefs.status === 'loading'}
        pending={ctrl.serverGrouping.pending}
        progress={{ loaded: ctrl.serverGrouping.loaded, total: ctrl.totalCount }}
        errorMessage={props.error == null && ctrl.groupingError == null ? null
          : 'Não foi possível obter os dados para agrupar. Feche esta configuração para consultar o motivo.'}
        onToggle={(id) => { if (ctrl.view.groupBy.includes(id)) ctrl.ungroupColumn(id); else ctrl.groupByColumn(id) }}
        onClear={() => { ctrl.dispatch({ type: 'group-by', groupBy: [] }) }}
        onExpandAll={() => { ctrl.setAllGroupsExpanded(true) }} onCollapseAll={() => { ctrl.setAllGroupsExpanded(false) }}
        onCancelLoading={ctrl.serverGrouping.cancel} onRetry={ctrl.serverGrouping.retry}
        onClose={() => {
          setGroupingOpen(false)
          if (groupingCloseFocusFrame.current !== null) cancelAnimationFrame(groupingCloseFocusFrame.current)
          groupingCloseFocusFrame.current = requestAnimationFrame(() => {
            groupingCloseFocusFrame.current = null
            if (!mounted.current) return
            const current = currentController.current
            if (JSON.stringify([current.props.gridId, current.props.preferences?.key]) !== focusScope) return
            const focused = document.activeElement
            const localTrigger = focused instanceof HTMLElement && toolbarElement?.contains(focused)
              && focused.getAttribute('aria-label') === 'Agrupar colunas'
            if (focused === document.body || localTrigger || focused instanceof HTMLElement && focused.matches(':disabled')) current.focusGrid()
          })
        }} />}

      {summaryConfig && (
        <GridSummaryDialog
          columns={ctrl.orderedStates.filter((state) => !summaryConfig.columnId || state.id === summaryConfig.columnId).flatMap((state) => {
            const column = ctrl.columnsById.get(state.id)
            return column ? [{ id: column.id, header: column.header, aggregate: ctrl.getAggregate(column),
              allowedAggregates: getAllowedAggregates(column), visible: state.visible }] : []
          })}
          scopeDescription={!ctrl.allRowsLoaded
            ? 'Em listas paginadas, sumários personalizados consideram a página atual. Totais gerais só aparecem quando fornecidos pela tela para o cálculo escolhido.'
            : ctrl.view.totalsScope === 'selected'
              ? 'Considera as linhas selecionadas que atendem aos filtros. Você pode mudar o conjunto em Mais opções do grid.'
              : ctrl.view.totalsScope === 'page'
                ? 'Considera a página atual. Você pode mudar o conjunto em Mais opções do grid.'
                : 'Considera todas as linhas filtradas, incluindo as outras páginas. Você pode mudar o conjunto em Mais opções do grid.'}
          onClose={() => { setSummaryConfig(null) }}
          onApply={(values) => { ctrl.setColumnAggregates(values); setSummaryConfig(null) }}
        />
      )}

      <GridColumnsPanel
        anchor={columnsAnchor}
        columns={ctrl.orderedStates}
        columnsById={ctrl.columnsById}
        onClose={() => {
          setColumnsAnchor(null)
        }}
        onToggle={ctrl.setColumnVisible}
        onMove={ctrl.moveColumn}
        onPin={ctrl.pinColumn}
        onShowAll={ctrl.showAllColumns}
        onRestoreDefault={() => menuApi.requestResetPreferences('layout')}
      />

      {ctrl.filterEditor && filterEditorColumn && (
        <GridFilterEditor
          key={`${ctrl.filterEditor.columnId}-${ctrl.filterEditor.mode}`}
          anchor={ctrl.filterEditor.anchor}
          column={filterEditorColumn}
          mode={ctrl.filterEditor.mode}
          initialText={ctrl.filterEditor.initialText}
          existing={existingFilter}
          target={ctrl.filterTarget}
          locateOperator={ctrl.view.locateOperator}
          applyOnBlur={props.filterApplyOnBlur ?? false}
          liveDebounceMs={
            ctrl.filterTarget === 'server' ? (props.serverFilterDebounceMs ?? 0) : 0
          }
          onLocateOperatorChange={(operator) => {
            ctrl.dispatch({ type: 'locate-operator', operator })
          }}
          onLocate={(text, includeCurrent) =>
            ctrl.locate(filterEditorColumn.id, text, ctrl.view.locateOperator, includeCurrent)
          }
          onApply={ctrl.applyFilter}
          onClear={() => {
            ctrl.clearFilter(filterEditorColumn.id)
          }}
          onClose={ctrl.closeFilterEditor}
        />
      )}

      <GridHelpDialog
        open={helpOpen}
        onClose={() => {
          setHelpOpen(false)
        }}
      />
      {textPreview.preview && <GridTextPreviewDialog title={textPreview.preview.title} text={textPreview.preview.text}
        rowLabel={textPreview.preview.rowLabel} onClose={textPreview.close} />}

      {exportOpen && (
        <GridExportDialog
          open
          providers={providers}
          scopes={exportScopes}
          defaultScope={defaultExportScope}
          onCancel={() => {
            exportAll.cancel()
            setExportOpen(false)
          }}
          onExport={runExport}
          progress={exportAll.progress}
          error={exportAll.error}
        />
      )}

      <ConfirmDialog
        open={ctrl.pendingDelete !== null}
        title={(props.confirmDelete !== false && props.confirmDelete?.title) || 'Excluir registro'}
        description={
          ctrl.pendingDelete && props.confirmDelete !== false && props.confirmDelete?.description
            ? props.confirmDelete.description(ctrl.pendingDelete)
            : 'Deseja realmente excluir o registro selecionado?'
        }
        confirmLabel="Excluir"
        confirmAction="delete"
        loading={ctrl.busy}
        onConfirm={() => {
          void ctrl.confirmPendingDelete()
        }}
        onCancel={() => {
          ctrl.setPendingDelete(null)
        }}
      />
      <ConfirmDialog
        open={confirmPreferences !== null}
        title={resetTitle}
        description={resetDescription}
        confirmLabel={confirmPreferences === 'reload' ? 'Carregar' : 'Restaurar'}
        onConfirm={() => {
          setConfirmPreferences(null)
          if (confirmPreferences === 'reload') ctrl.prefs.reloadSaved()
          else if (confirmPreferences) ctrl.restorePreferences(confirmPreferences)
        }}
        onCancel={() => setConfirmPreferences(null)}
      />
      <ConfirmDialog
        open={ctrl.pendingUnfiltered !== null}
        title="Carregar todos os registros?"
        description="Nenhum filtro será aplicado e a consulta pode retornar um volume grande de dados."
        confirmLabel="Carregar"
        onConfirm={ctrl.confirmUnfiltered}
        onCancel={() => {
          ctrl.setPendingUnfiltered(null)
        }}
      />

      <Snackbar
        key={ctrl.toast?.id}
        open={ctrl.toast !== null}
        autoHideDuration={3000}
        onClose={() => {
          ctrl.setToast(null)
        }}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        {ctrl.toast ? (
          <Alert
            severity={ctrl.toast.severity}
            variant="filled"
            onClose={() => {
              ctrl.setToast(null)
            }}
          >
            {ctrl.toast.message}
          </Alert>
        ) : undefined}
      </Snackbar>
    </Paper>
  )
}
