import { type ClipboardEvent, type KeyboardEvent } from 'react'
import { ROW_HEIGHT } from '../defaults'
import { isPrintableKey, matchesShortcut, parseShortcut } from '../utils/keyboard'
import { getEditorType } from '../utils/editing'
import { type GridController } from './useGridController'
import { type GridRowId } from '../types'
import { getTextPreviewText } from '../utils/textPreview'

interface KeyboardHandlers<TRow> {
  getViewportHeight: () => number
  copyFocusedCell: () => void
  copyRows: (rows: readonly TRow[]) => void
  openContextMenuAtFocus: () => void
  openColumnMenu: (columnId: string) => void
  openTextPreview: (rowId: GridRowId, columnId: string) => void
}

function isEnterOrSpace(shortcut: string): boolean {
  const parsed = parseShortcut(shortcut)
  return !parsed.shift && !parsed.alt && ((parsed.key === 'enter' && !parsed.ctrl) || parsed.key === ' ')
}

/**
 * Navegação e atalhos do grid. Só reage quando o foco está no próprio
 * contêiner do grid: inputs, editores, menus e diálogos nunca disparam atalhos.
 */
export function useGridKeyboard<TRow extends object>(
  ctrl: GridController<TRow>,
  handlers: KeyboardHandlers<TRow>,
) {
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget || e.nativeEvent.isComposing) return
    // F1 pertence ao ERP/host; nem atalhos de ações da linha devem consumi-lo.
    if (e.key === 'F1') return
    if (ctrl.editing.editing) {
      // A confirmação transfere o foco do input desabilitado para esta grade.
      // Esc pertence à edição atual e nunca cancela uma escrita já despachada.
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        if (!ctrl.editing.isPending()) ctrl.editing.cancel()
      }
      return
    }
    const { displayItems, focusIndex, focusedItem, focusedColumn, visibleColumns, props } = ctrl
    const ctrlKey = e.ctrlKey || e.metaKey
    const colIndex = focusedColumn?.index ?? 0
    const lastIndex = displayItems.length - 1

    const navigable = (index: number, direction: 1 | -1): number => {
      let i = Math.max(0, Math.min(lastIndex, index))
      while (displayItems[i]?.kind === 'detail') {
        const next = i + direction
        if (next < 0 || next > lastIndex) {
          i -= direction
          break
        }
        i = next
      }
      return i
    }
    const moveRow = (index: number, direction: 1 | -1) => {
      e.preventDefault()
      if (displayItems.length === 0) return
      ctrl.setFocus(navigable(index, direction), focusedColumn?.column.id ?? null)
    }
    const moveColumn = (index: number) => {
      e.preventDefault()
      if (visibleColumns.length === 0 || focusIndex < 0) return
      const target = visibleColumns[Math.max(0, Math.min(visibleColumns.length - 1, index))]
      ctrl.setFocus(focusIndex, target.column.id)
    }
    const pageStep = () => {
      const height = handlers.getViewportHeight()
      const step = Math.floor(height / ROW_HEIGHT[ctrl.view.density]) - 1
      return step > 1 ? step : 10
    }

    const row = focusedItem?.kind === 'row' ? focusedItem.row : null

    if (!ctrl.busy && focusedItem?.kind === 'row' && focusedColumn
      && ctrl.editing.isEditable(focusedColumn.column, focusedItem.row)
      && getEditorType(focusedColumn.column) !== 'boolean' && getEditorType(focusedColumn.column) !== 'enum'
      && e.key !== ' ' && isPrintableKey(e)) {
      if (ctrl.editing.start(focusedItem.key, focusedItem.rowId, focusedItem.row, focusedColumn.column.id, e.key)) {
        e.preventDefault()
        return
      }
    }

    if (row) {
      for (const action of ctrl.visibleActions(row)) {
        if (action.shortcut && !isEnterOrSpace(action.shortcut) && matchesShortcut(e, action.shortcut)) {
          e.preventDefault()
          if (ctrl.isActionEnabled(action, row)) void ctrl.runAction(() => action.onExecute(row), 'screen')
          return
        }
      }
    }

    switch (e.key) {
      case 'ArrowDown':
        if (e.altKey && focusedColumn) {
          e.preventDefault()
          if (row && getTextPreviewText(row, focusedColumn.column) !== null && focusedItem?.kind === 'row') {
            handlers.openTextPreview(focusedItem.rowId, focusedColumn.column.id)
            return
          }
          handlers.openColumnMenu(focusedColumn.column.id)
          return
        }
        moveRow(focusIndex + 1, 1)
        return
      case 'ArrowUp':
        moveRow(focusIndex - 1, -1)
        return
      case 'ArrowLeft':
        if (focusedItem?.kind === 'group' && focusedItem.expanded) {
          e.preventDefault()
          ctrl.toggleGroup(focusedItem.key, false)
          return
        }
        moveColumn(colIndex - 1)
        return
      case 'ArrowRight':
        if (focusedItem?.kind === 'group' && !focusedItem.expanded) {
          e.preventDefault()
          ctrl.toggleGroup(focusedItem.key, true)
          return
        }
        moveColumn(colIndex + 1)
        return
      case 'Home':
        if (ctrlKey) moveRow(0, 1)
        else moveColumn(0)
        return
      case 'End':
        if (ctrlKey) moveRow(lastIndex, -1)
        else moveColumn(visibleColumns.length - 1)
        return
      case 'PageDown':
        moveRow(focusIndex + pageStep(), 1)
        return
      case 'PageUp':
        moveRow(focusIndex - pageStep(), -1)
        return
      case 'Enter':
        e.preventDefault()
        if (focusedItem?.kind === 'group') {
          ctrl.toggleGroup(focusedItem.key, !focusedItem.expanded)
        } else if (focusedItem?.kind === 'row' && focusedColumn) {
          if (getTextPreviewText(focusedItem.row, focusedColumn.column) !== null && !ctrl.editing.isEditable(focusedColumn.column, focusedItem.row)) {
            handlers.openTextPreview(focusedItem.rowId, focusedColumn.column.id)
            return
          }
          const started =
            !ctrl.busy && ctrl.editing.isEditable(focusedColumn.column, focusedItem.row) &&
            ctrl.editing.start(focusedItem.key, focusedItem.rowId, focusedItem.row, focusedColumn.column.id)
          if (!started) ctrl.activate(focusedItem.row, 'enter')
        }
        return
      case 'F2':
        if (focusedItem?.kind === 'row' && focusedColumn) {
          e.preventDefault()
          if (!ctrl.busy) ctrl.editing.start(focusedItem.key, focusedItem.rowId, focusedItem.row, focusedColumn.column.id)
        }
        return
      case 'Insert':
        if (ctrl.canAdd && props.onAdd) {
          e.preventDefault()
          props.onAdd()
        }
        return
      case 'Delete':
        if (ctrl.canDelete && row) {
          e.preventDefault()
          ctrl.requestDelete(row)
        }
        return
      case 'F5':
        if (props.onRefresh) {
          e.preventDefault()
          props.onRefresh()
        }
        return
      case 'F10':
        if (e.shiftKey) {
          e.preventDefault()
          handlers.openContextMenuAtFocus()
        }
        return
      case 'ContextMenu':
        e.preventDefault()
        handlers.openContextMenuAtFocus()
        return
    }

    if (ctrlKey && !e.altKey) {
      const key = e.key.toLowerCase()
      if (key === 'f' && props.onSearchFocusRequest) {
        e.preventDefault()
        props.onSearchFocusRequest(undefined, null)
      } else if (key === 'c' && ctrl.perms.canCopy) {
        e.preventDefault()
        if (e.shiftKey) {
          handlers.copyRows(ctrl.selectedRows.length > 0 ? ctrl.selectedRows : row ? [row] : [])
        } else {
          handlers.copyFocusedCell()
        }
      } else if (key === 'a' && ctrl.selectionMode === 'multiple') {
        e.preventDefault()
        ctrl.togglePageSelection()
      }
      return
    }

    if (e.key === ' ') {
      if (row && ctrl.selectionMode === 'multiple' && focusedItem?.kind === 'row') {
        e.preventDefault()
        ctrl.toggleRowSelection(focusedItem.rowId)
        return
      }
      if (row && props.spaceActivates && ctrl.activate(row, 'space')) {
        e.preventDefault()
        return
      }
    }

    if (isPrintableKey(e) && focusedColumn) {
      if (ctrl.openFilterEditor(focusedColumn.column.id, e.key)) e.preventDefault()
    }
  }

  const onPaste = (e: ClipboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget || !ctrl.focusedColumn) return
    const rawText = e.clipboardData.getData('text')
    const text = rawText.trim()
    const item = ctrl.focusedItem, column = ctrl.focusedColumn.column
    if (rawText && !ctrl.busy && !ctrl.editing.editing && item?.kind === 'row' && ctrl.editing.isEditable(column, item.row)
      && getEditorType(column) !== 'boolean' && getEditorType(column) !== 'enum'
      && ctrl.editing.start(item.key, item.rowId, item.row, column.id, rawText)) {
      e.preventDefault()
      return
    }
    if (text && ctrl.openFilterEditor(column.id, text)) e.preventDefault()
  }

  return { onKeyDown, onPaste }
}
