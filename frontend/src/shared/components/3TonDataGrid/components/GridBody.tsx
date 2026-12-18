import { Box } from '@mui/material'
import { useVirtualizer } from '@tanstack/react-virtual'
import { useEffect, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { VIRTUAL_OVERSCAN } from '../defaults'

export interface RenderItemOptions {
  style?: CSSProperties
  measureRef?: (element: HTMLDivElement | null) => void
}

interface GridBodyProps {
  count: number
  focusIndex: number
  focusedCellId: string | null
  rowHeight: number
  renderItem: (index: number, options: RenderItemOptions) => ReactNode
  scrollRef: RefObject<HTMLDivElement | null>
  scrollWithinGrid?: boolean
}

function scrollCellIntoView(cellId: string | null, container: HTMLDivElement | null) {
  if (!cellId) return
  const element = document.getElementById(cellId)
  if (element && container) {
    // A grade ocupa uma área delimitada: navegar nela não deve deslocar os
    // painéis externos e esconder sua barra de ferramentas/cabeçalho.
    const cell = element.getBoundingClientRect()
    const viewport = container.getBoundingClientRect()
    const headerHeight = container.querySelector('[role="rowgroup"]')?.getBoundingClientRect().height ?? 0
    const top = viewport.top + container.clientTop + headerHeight
    const bottom = viewport.top + container.clientTop + container.clientHeight
    if (cell.top < top) container.scrollTop += cell.top - top
    else if (cell.bottom > bottom) container.scrollTop += cell.bottom - bottom
    const left = viewport.left + container.clientLeft
    const right = left + container.clientWidth
    if (cell.left < left) container.scrollLeft += cell.left - left
    else if (cell.right > right) container.scrollLeft += cell.right - right
    return
  }
  if (element && typeof element.scrollIntoView === 'function') {
    element.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
}

export function PlainGridBody({ count, focusIndex, focusedCellId, renderItem, scrollRef, scrollWithinGrid = false }: GridBodyProps) {
  useEffect(() => {
    if (focusIndex >= 0) scrollCellIntoView(focusedCellId, scrollWithinGrid ? scrollRef.current : null)
  }, [focusIndex, focusedCellId, scrollRef, scrollWithinGrid])

  const items: ReactNode[] = []
  for (let i = 0; i < count; i++) items.push(renderItem(i, {}))
  return <Box role="rowgroup">{items}</Box>
}

/** Corpo virtualizado (TanStack Virtual) com medição dinâmica para autoaltura/detalhes. */
export function VirtualGridBody({
  count,
  focusIndex,
  focusedCellId,
  rowHeight,
  renderItem,
  scrollRef,
  scrollWithinGrid = false,
}: GridBodyProps) {
  const virtualizer = useVirtualizer({
    count,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => rowHeight,
    overscan: VIRTUAL_OVERSCAN,
  })

  useEffect(() => {
    if (focusIndex < 0 || focusIndex >= count) return
    virtualizer.scrollToIndex(focusIndex, { align: 'auto' })
    scrollCellIntoView(focusedCellId, scrollWithinGrid ? scrollRef.current : null)
  }, [focusIndex, focusedCellId, count, virtualizer, scrollRef, scrollWithinGrid])

  return (
    <Box role="rowgroup" sx={{ position: 'relative', height: virtualizer.getTotalSize() }}>
      {virtualizer.getVirtualItems().map((v) =>
        renderItem(v.index, {
          measureRef: virtualizer.measureElement,
          style: {
            position: 'absolute',
            top: 0,
            left: 0,
            width: '100%',
            transform: `translateY(${v.start}px)`,
          },
        }),
      )}
    </Box>
  )
}
