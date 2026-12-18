import { ChevronRight, ExpandMore } from '@mui/icons-material'
import { Box, IconButton, Tooltip } from '@mui/material'
import { type CSSProperties, type MouseEvent, type ReactNode, type Ref } from 'react'
import { GROUP_INDENT } from '../defaults'
import { type VisibleColumn } from '../hooks/useGridController'
import { cellDomId } from './GridDataRow'
import { CELL_CLASS, FOCUSED_CELL_CLASS, cellSx, groupRowBg, headerBg } from './styles'

interface GroupRowProps {
  domId: string
  index: number
  groupKey: string
  label: string
  count: number
  depth: number
  expanded: boolean
  focused: boolean
  colSpan: number
  totalWidth: number
  rowHeight: number
  onToggle: (key: string, expanded: boolean) => void
  onMouseDown: (index: number, e: MouseEvent) => void
  onClick: (index: number, e: MouseEvent) => void
  style?: CSSProperties
  measureRef?: Ref<HTMLDivElement>
}

export function GridGroupRow({
  domId,
  index,
  groupKey,
  label,
  count,
  depth,
  expanded,
  focused,
  colSpan,
  totalWidth,
  rowHeight,
  onToggle,
  onMouseDown,
  onClick,
  style,
  measureRef,
}: GroupRowProps) {
  return (
    <Box
      ref={measureRef}
      role="row"
      data-index={index}
      aria-rowindex={index + 2}
      aria-expanded={expanded}
      aria-level={depth + 1}
      style={style}
      sx={(theme) => ({
        display: 'flex',
        minWidth: totalWidth,
        minHeight: rowHeight,
        bgcolor: groupRowBg(theme),
        borderBottom: `1px solid ${theme.palette.divider}`,
      })}
    >
      <Box
        id={cellDomId(domId, index, 0)}
        role="gridcell"
        aria-colspan={colSpan}
        className={`${CELL_CLASS}${focused ? ` ${FOCUSED_CELL_CLASS}` : ''}`}
        onMouseDown={(e) => { onMouseDown(index, e) }}
        onClick={(e) => {
          onClick(index, e)
        }}
        sx={{
          ...cellSx,
          position: 'sticky',
          left: 0,
          borderRight: 0,
          pl: `${depth * GROUP_INDENT}px`,
          fontWeight: 600,
          gap: 0.5,
        }}
      >
        <IconButton
          size="small"
          tabIndex={-1}
          aria-label={expanded ? `Recolher grupo ${label}` : `Expandir grupo ${label}`}
          aria-expanded={expanded}
          onClick={(e) => {
            e.stopPropagation()
            onToggle(groupKey, !expanded)
          }}
          sx={{ p: 0.25 }}
        >
          {expanded ? <ExpandMore fontSize="small" /> : <ChevronRight fontSize="small" />}
        </IconButton>
        {label}
        <Box component="span" sx={{ color: 'text.secondary', fontWeight: 400 }}>
          ({count} {count === 1 ? 'registro' : 'registros'})
        </Box>
      </Box>
    </Box>
  )
}

interface DetailRowProps {
  index: number
  colSpan: number
  totalWidth: number
  children: ReactNode
  style?: CSSProperties
  measureRef?: Ref<HTMLDivElement>
}

export function GridDetailRow({ index, colSpan, totalWidth, children, style, measureRef }: DetailRowProps) {
  return (
    <Box
      ref={measureRef}
      role="row"
      data-index={index}
      aria-rowindex={index + 2}
      style={style}
      sx={(theme) => ({
        display: 'flex',
        minWidth: totalWidth,
        borderBottom: `1px solid ${theme.palette.divider}`,
        bgcolor: 'background.default',
      })}
    >
      <Box
        role="gridcell"
        aria-colspan={colSpan}
        sx={{ position: 'sticky', left: 0, p: 1.5, pl: 6, minWidth: 0, maxWidth: '100%' }}
      >
        {children}
      </Box>
    </Box>
  )
}

interface TotalsRowProps<TRow> {
  label: string
  columns: readonly VisibleColumn<TRow>[]
  values: Readonly<Record<string, string>>
  leadingWidth: number
  totalWidth: number
  rowGroupRef?: Ref<HTMLDivElement>
}

export function GridTotalsRow<TRow>({ label, columns, values, leadingWidth, totalWidth, rowGroupRef }: TotalsRowProps<TRow>) {
  return (
    <Box ref={rowGroupRef} role="rowgroup" sx={{ position: 'sticky', bottom: 0, zIndex: 2 }}>
      <Box role="row" aria-hidden sx={{ minWidth: totalWidth, bgcolor: headerBg, borderTop: 1, borderColor: 'divider' }}>
        <Box role="gridcell" aria-colspan={columns.length} sx={{ position: 'sticky', left: 0, width: 'fit-content',
          maxWidth: '100%', px: 1, py: 0.25, fontSize: '0.7rem', color: 'text.secondary' }}>
          {label}
        </Box>
      </Box>
      <Box
        role="row"
        aria-label={label}
        sx={(theme) => ({
          display: 'flex',
          minWidth: totalWidth,
          minHeight: 30,
          bgcolor: headerBg(theme),
          borderTop: `2px solid ${theme.palette.divider}`,
          fontWeight: 600,
        })}
      >
        {leadingWidth > 0 && (
          <Box role="gridcell" sx={{ ...cellSx, width: leadingWidth, position: 'sticky', left: 0, bgcolor: headerBg }} />
        )}
        {columns.map((vc) => (
          <Box
            key={vc.column.id}
            role="gridcell"
            aria-label={values[vc.column.id] ? `${vc.column.header}: ${values[vc.column.id]}` : undefined}
            sx={{
              ...cellSx,
              width: vc.width,
              justifyContent: vc.column.align === 'right' ? 'flex-end' : 'flex-start',
              position: vc.stickyLeft !== null ? 'sticky' : undefined,
              left: vc.stickyLeft ?? undefined,
              bgcolor: headerBg,
              fontWeight: 600,
            }}
          >
            <Tooltip title={values[vc.column.id] ? `${vc.column.header}: ${values[vc.column.id]}` : ''} describeChild arrow>
              <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {values[vc.column.id] ?? ''}
              </Box>
            </Tooltip>
          </Box>
        ))}
        <Box sx={{ flex: 1 }} aria-hidden />
      </Box>
    </Box>
  )
}
