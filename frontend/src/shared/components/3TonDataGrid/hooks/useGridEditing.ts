import { useCallback, useRef, useState } from 'react'
import { type GridEditingStatus, type GridEditMode, type GridEditPatch, type GridRowId } from '../types'
import { type ResolvedColumn } from '../utils/columns'
import { getEditValue, parseEditDraft, sameValue, toEditDraft, type EditDraft } from '../utils/editing'

export interface GridEditState {
  rowKey: string
  rowId: GridRowId
  drafts: Readonly<Record<string, EditDraft>>
  initialDrafts: Readonly<Record<string, EditDraft>>
  errors: Readonly<Record<string, string>>
  rowError: string | null
  focusColumnId: string
  pending: boolean
  selectOnFocus?: boolean
}

interface UseGridEditingArgs<TRow> {
  editMode: GridEditMode
  enabled: boolean
  visibleColumns: readonly ResolvedColumn<TRow>[]
  onEditCommit: ((patch: GridEditPatch<TRow>) => void | Promise<void>) | undefined
  validateRow:
    | ((row: TRow, changes: Readonly<Record<string, unknown>>) => string | null)
    | undefined
  notifyError: (message: string) => void
  canEditCell?: (row: TRow, columnId: string) => boolean
}

export type CommitResult = 'committed' | 'unchanged' | 'invalid' | 'failed' | 'pending'

function editingStatus(editing: GridEditState | null): GridEditingStatus {
  return { active: editing !== null, pending: editing?.pending === true,
    dirty: editing !== null && Object.entries(editing.drafts).some(([id, value]) => !Object.is(value, editing.initialDrafts[id])),
    rowId: editing?.rowId ?? null, columnId: editing?.focusColumnId ?? null }
}

/**
 * Edição de célula/linha. Nunca muta a linha recebida: emite um patch e
 * mantém um override otimista até a tela confirmar ou falhar (rollback).
 */
export function useGridEditing<TRow>({
  editMode,
  enabled,
  visibleColumns,
  onEditCommit,
  validateRow,
  notifyError,
  canEditCell,
}: UseGridEditingArgs<TRow>) {
  const [editing, setEditing] = useState<GridEditState | null>(null)
  const currentEditing = useRef<GridEditState | null>(null)
  const replaceEditing = useCallback((next: GridEditState | null) => {
    currentEditing.current = next
    setEditing(next)
  }, [])
  const getCurrentState = useCallback(() => currentEditing.current, [])
  const getCurrentStatus = useCallback(() => editingStatus(currentEditing.current), [])
  const [overrides, setOverrides] = useState<ReadonlyMap<string, Readonly<Record<string, unknown>>>>(
    () => new Map(),
  )

  const canEdit = enabled && editMode !== 'readonly' && onEditCommit !== undefined

  const isEditable = useCallback(
    (column: ResolvedColumn<TRow> | undefined, row?: TRow) => canEdit && column?.editable === true
      && (row === undefined || canEditCell?.(row, column.id) !== false),
    [canEdit, canEditCell],
  )

  const start = useCallback(
    (rowKey: string, rowId: GridRowId, row: TRow, columnId: string, initialDraft?: EditDraft): boolean => {
      const column = visibleColumns.find((c) => c.id === columnId)
      if (currentEditing.current?.pending || !isEditable(column, row)) return false
      const targets =
        editMode === 'row' ? visibleColumns.filter((c) => isEditable(c, row)) : column ? [column] : []
      const drafts: Record<string, EditDraft> = {}
      for (const c of targets) drafts[c.id] = toEditDraft(row, c)
      const initialDrafts = { ...drafts }
      if (initialDraft !== undefined) drafts[columnId] = initialDraft
      replaceEditing({ rowKey, rowId, drafts, initialDrafts, errors: {}, rowError: null, focusColumnId: columnId, pending: false, selectOnFocus: initialDraft === undefined })
      return true
    },
    [editMode, isEditable, visibleColumns, replaceEditing],
  )

  const cancel = useCallback(() => {
    if (!currentEditing.current?.pending) replaceEditing(null)
  }, [replaceEditing])

  const setDraft = useCallback((columnId: string, value: EditDraft) => {
    const e = currentEditing.current
    if (e && !e.pending) replaceEditing({ ...e, drafts: { ...e.drafts, [columnId]: value } })
  }, [replaceEditing])

  const setFocusColumn = useCallback((columnId: string) => {
    const e = currentEditing.current
    if (e) replaceEditing({ ...e, focusColumnId: columnId })
  }, [replaceEditing])

  const commit = useCallback(
    async (row: TRow): Promise<CommitResult> => {
      const editing = currentEditing.current
      if (editing?.pending) return 'pending'
      if (!editing || !onEditCommit) return 'unchanged'
      const errors: Record<string, string> = {}
      const changes: Record<string, unknown> = {}
      for (const [columnId, draft] of Object.entries(editing.drafts)) {
        const column = visibleColumns.find((c) => c.id === columnId)
        if (!column) continue
        if (!isEditable(column, row)) { errors[columnId] = 'Esta célula não pode ser alterada.'; continue }
        // O valor original pode não ser mais uma opção disponível ou ter precisão
        // maior que a permitida para novas entradas. Apenas abri-lo não o regrava.
        if (Object.is(draft, toEditDraft(row, column))) continue
        const parsed = parseEditDraft(draft, row, column)
        if (!parsed.ok) errors[columnId] = parsed.error
        else if (!sameValue(parsed.value, getEditValue(row, column))) changes[columnId] = parsed.value
      }
      if (Object.keys(errors).length > 0) {
        replaceEditing({ ...editing, errors, rowError: null })
        return 'invalid'
      }
      if (Object.keys(changes).length === 0) {
        replaceEditing(null)
        return 'unchanged'
      }
      const rowError = validateRow?.(row, changes) ?? null
      if (rowError) {
        replaceEditing({ ...editing, errors: {}, rowError })
        return 'invalid'
      }
      const { rowKey, rowId } = editing
      replaceEditing({ ...editing, errors: {}, rowError: null, pending: true })
      setOverrides((m) => new Map(m).set(rowKey, changes))
      const clearOverride = () => {
        setOverrides((m) => {
          const next = new Map(m)
          next.delete(rowKey)
          return next
        })
      }
      try {
        await onEditCommit({ rowId, row, changes })
        clearOverride()
        replaceEditing(null)
        return 'committed'
      } catch (error) {
        clearOverride()
        replaceEditing(null)
        notifyError(
          `Falha ao salvar: ${error instanceof Error ? error.message : 'erro desconhecido'}. Valor exibido restaurado.`,
        )
        return 'failed'
      }
    },
    [onEditCommit, visibleColumns, validateRow, notifyError, isEditable, replaceEditing],
  )

  const status = editingStatus(editing)

  return {
    editing,
    getCurrentState,
    getCurrentStatus,
    status,
    isPending: () => currentEditing.current?.pending === true,
    overrides,
    canEdit,
    isEditable,
    start,
    cancel,
    commit,
    setDraft,
    setFocusColumn,
  }
}
