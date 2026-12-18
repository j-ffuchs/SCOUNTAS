import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { type GridController } from './useGridController'
import { type GridRowId } from '../types'
import { getTextPreviewText } from '../utils/textPreview'

interface TextPreview {
  rowId: GridRowId
  columnId: string
  title: string
  text: string
  rowLabel: string
}

/** A consulta conserva o texto da identidade aberta; nunca consulta API nem confirma um editor. */
export function useGridTextPreview<TRow extends object>(controllerRef: RefObject<GridController<TRow>>, isExporting: () => boolean) {
  const [preview, setPreview] = useState<TextPreview | null>(null)
  const current = useRef<TextPreview | null>(null)
  const returnFocus = useRef<TextPreview | null>(null)
  const owner = useRef<((open: boolean) => void) | undefined>(undefined)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      current.current = null
      const notify = owner.current
      owner.current = undefined
      notify?.(false)
    }
  }, [])
  useLayoutEffect(() => {
    if (preview !== null || returnFocus.current === null) return
    const closed = returnFocus.current
    returnFocus.current = null
    let active = true
    // A modal já saiu do DOM e seus cleanups terminaram. Resolver o foco pela
    // identidade atual, sem voltar ao índice ocupado por outro registro.
    queueMicrotask(() => {
      if (!active || !mounted.current || current.current !== null) return
      const ctrl = controllerRef.current
      const index = ctrl.displayItems.findIndex((item) => item.kind === 'row' && item.rowId === closed.rowId)
      if (index >= 0) ctrl.setFocus(index, closed.columnId)
      ctrl.focusGrid()
    })
    return () => { active = false }
  }, [preview, controllerRef])
  const open = useCallback((rowId: GridRowId, columnId: string) => {
    const ctrl = controllerRef.current
    if (current.current !== null || ctrl.props.loading || ctrl.props.error || ctrl.isActionPending()
      || isExporting() || ctrl.editing.getCurrentState() !== null) return
    const index = ctrl.displayItems.findIndex((item) => item.kind === 'row' && item.rowId === rowId)
    if (index < 0) return
    const item = ctrl.displayItems[index]
    const column = ctrl.visibleResolved.find((candidate) => candidate.id === columnId)
    if (item.kind !== 'row' || !column?.def.textPreview) return
    const text = getTextPreviewText(item.row, column)
    if (text === null) return
    const next: TextPreview = { rowId, columnId, title: column.header, text,
      rowLabel: ctrl.props.getRowLabel?.(item.row) ?? `Linha ${String(index + 1)}` }
    current.current = next
    owner.current = ctrl.props.onTextPreviewOpenChange
    ctrl.setFocus(index, columnId)
    setPreview(next)
    owner.current?.(true)
  }, [controllerRef, isExporting])
  const close = useCallback(() => {
    const closed = current.current
    if (!closed) return
    current.current = null
    returnFocus.current = closed
    const notify = owner.current
    owner.current = undefined
    setPreview(null)
    notify?.(false)
  }, [])
  const isOpen = useCallback(() => current.current !== null, [])
  return { preview, open, close, isOpen }
}
