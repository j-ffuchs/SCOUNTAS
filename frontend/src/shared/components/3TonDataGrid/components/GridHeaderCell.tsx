import { ArrowDownward, ArrowUpward, FilterAlt, MoreVert } from '@mui/icons-material'
import { Box, ButtonBase, IconButton, Tooltip } from '@mui/material'
import { alpha } from '@mui/material/styles'
import {
  memo,
  useRef,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from 'react'
import { RESIZE_KEYBOARD_STEP } from '../defaults'
import { type VisibleColumn } from '../hooks/useGridController'
import { cellSx, headerBg, overlay, visuallyHidden } from './styles'

export interface HeaderCellHandlers {
  onSort: (columnId: string, additive: boolean) => void
  onOpenMenu: (columnId: string, anchor: HTMLElement) => void
  onResize: (columnId: string, width: number) => void
  onAutoFit: (columnId: string) => void
  onDrop: (sourceId: string, targetId: string) => void
  registerHeader: (columnId: string, element: HTMLElement | null) => void
}

interface GridHeaderCellProps<TRow> {
  vc: VisibleColumn<TRow>
  sortDirection: 'asc' | 'desc' | null
  sortPriority: number | null
  filtered: boolean
  wrapHeader: boolean
  handlers: HeaderCellHandlers
}

const DRAG_TYPE = 'application/x-3ton-grid-column'

function GridHeaderCellInner<TRow>({
  vc,
  sortDirection,
  sortPriority,
  filtered,
  wrapHeader,
  handlers,
}: GridHeaderCellProps<TRow>) {
  const { column, width, stickyLeft } = vc
  const dragStart = useRef<{ x: number; width: number } | null>(null)

  const sortText =
    sortDirection === 'asc'
      ? ', ordenação crescente'
      : sortDirection === 'desc'
        ? ', ordenação decrescente'
        : ''
  const priorityText = sortPriority !== null ? ` (prioridade ${sortPriority})` : ''
  const label = `${column.header}${sortText}${priorityText}${filtered ? ', filtrado' : ''}`

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    dragStart.current = { x: e.clientX, width }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragStart.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return
    handlers.onResize(column.id, dragStart.current.width + e.clientX - dragStart.current.x)
  }

  const onResizeKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault()
      e.stopPropagation()
      const step = e.key === 'ArrowLeft' ? -RESIZE_KEYBOARD_STEP : RESIZE_KEYBOARD_STEP
      handlers.onResize(column.id, width + step)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      handlers.onAutoFit(column.id)
    }
  }

  const onSortClick = (e: MouseEvent) => {
    handlers.onSort(column.id, e.shiftKey)
  }

  const dragProps = column.reorderable
    ? {
        draggable: true,
        onDragStart: (e: DragEvent) => {
          e.dataTransfer.setData(DRAG_TYPE, column.id)
          e.dataTransfer.effectAllowed = 'move'
        },
        onDragOver: (e: DragEvent) => {
          if (e.dataTransfer.types.includes(DRAG_TYPE)) e.preventDefault()
        },
        onDrop: (e: DragEvent) => {
          const source = e.dataTransfer.getData(DRAG_TYPE)
          if (source) {
            e.preventDefault()
            handlers.onDrop(source, column.id)
          }
        },
      }
    : {}

  const SortIcon = sortDirection === 'desc' ? ArrowDownward : ArrowUpward

  return (
    <Box
      role="columnheader"
      aria-colindex={vc.index + 1}
      aria-sort={sortDirection === 'asc' ? 'ascending' : sortDirection === 'desc' ? 'descending' : 'none'}
      aria-label={label}
      ref={(el: HTMLDivElement | null) => {
        handlers.registerHeader(column.id, el)
      }}
      {...dragProps}
      sx={(theme) => ({
        ...cellSx,
        width,
        position: stickyLeft !== null ? 'sticky' : 'relative',
        left: stickyLeft ?? undefined,
        zIndex: stickyLeft !== null ? 2 : undefined,
        bgcolor: headerBg(theme),
        backgroundImage: filtered ? overlay(alpha(theme.palette.primary.main, theme.palette.mode === 'dark' ? 0.14 : 0.08)) : undefined,
        color: filtered ? 'primary.main' : 'text.primary',
        fontWeight: filtered ? 700 : 600,
        pr: 0,
        gap: 0.25,
        justifyContent: column.align === 'right' ? 'flex-end' : 'flex-start',
        '&:hover .tdg-col-menu, &:focus-within .tdg-col-menu': { opacity: 1 },
      })}
    >
      <Tooltip title={column.def.headerTooltip ?? ''} disableHoverListener={!column.def.headerTooltip}>
        <ButtonBase
          onClick={column.sortable ? onSortClick : undefined}
          disableRipple
          tabIndex={-1}
          aria-hidden
          sx={{
            flex: 1,
            minWidth: 0,
            height: '100%',
            justifyContent: 'inherit',
            textAlign: column.align,
            font: 'inherit',
            cursor: column.sortable ? 'pointer' : 'default',
            whiteSpace: wrapHeader ? 'normal' : 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            lineHeight: 1.2,
          }}
        >
          <Box component="span" sx={{
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            fontWeight: filtered ? 700 : 'inherit',
            textDecorationLine: filtered ? 'underline' : 'none',
            textDecorationThickness: '2px',
            textUnderlineOffset: '3px',
            pb: filtered ? 0.5 : 0,
          }}>
            {column.header}
          </Box>
        </ButtonBase>
      </Tooltip>
      {sortDirection && (
        <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', color: 'text.secondary' }}>
          <SortIcon sx={{ fontSize: 14 }} />
          {sortPriority !== null && (
            <Box component="span" sx={{ fontSize: '0.65rem', fontWeight: 700 }}>
              {sortPriority}
            </Box>
          )}
        </Box>
      )}
      {filtered && <FilterAlt sx={{ fontSize: 14, color: 'primary.main' }} aria-hidden />}
      {filtered && <Box component="span" sx={visuallyHidden}>(filtrado)</Box>}
      <IconButton
        size="small"
        className="tdg-col-menu"
        aria-label={`Menu da coluna ${column.header}`}
        aria-haspopup="menu"
        onClick={(e) => {
          e.stopPropagation()
          handlers.onOpenMenu(column.id, e.currentTarget)
        }}
        sx={{ p: 0.25, opacity: { xs: 1, md: 0.35 } }}
      >
        <MoreVert sx={{ fontSize: 16 }} />
      </IconButton>
      {column.resizable && (
        <Box
          role="separator"
          aria-orientation="vertical"
          aria-label={`Redimensionar coluna ${column.header}`}
          aria-valuenow={width}
          aria-valuemin={column.minWidth}
          aria-valuemax={column.maxWidth}
          tabIndex={0}
          draggable={false}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onLostPointerCapture={() => { dragStart.current = null }}
          onDoubleClick={() => {
            handlers.onAutoFit(column.id)
          }}
          onKeyDown={onResizeKey}
          sx={{
            width: 6,
            touchAction: 'none',
            alignSelf: 'stretch',
            cursor: 'col-resize',
            flexShrink: 0,
            '&:hover, &:focus-visible': { bgcolor: 'primary.main', outline: 'none' },
          }}
        />
      )}
    </Box>
  )
}

export const GridHeaderCell = memo(GridHeaderCellInner) as typeof GridHeaderCellInner
