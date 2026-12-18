import { Box, Checkbox } from '@mui/material'
import { type Ref } from 'react'
import { DETAIL_COLUMN_WIDTH, HEADER_HEIGHT, SELECTION_COLUMN_WIDTH } from '../defaults'
import { type GridSort } from '../types'
import { type VisibleColumn } from '../hooks/useGridController'
import { GridHeaderCell, type HeaderCellHandlers } from './GridHeaderCell'
import { cellSx, headerBg, visuallyHidden } from './styles'

interface GridHeaderProps<TRow> {
  columns: readonly VisibleColumn<TRow>[]
  sorting: readonly GridSort[]
  filteredColumnIds: ReadonlySet<string>
  showSelection: boolean
  showDetail: boolean
  pageSelection: 'none' | 'some' | 'all'
  pageSelectionDisabled: boolean
  onTogglePage: () => void
  wrapHeader: boolean
  totalWidth: number
  handlers: HeaderCellHandlers
  rowGroupRef?: Ref<HTMLDivElement>
}

export function GridHeader<TRow>({
  columns,
  sorting,
  filteredColumnIds,
  showSelection,
  showDetail,
  pageSelection,
  pageSelectionDisabled,
  onTogglePage,
  wrapHeader,
  totalWidth,
  handlers,
  rowGroupRef,
}: GridHeaderProps<TRow>) {
  const leadingSx = (left: number, width: number) =>
    ({
      ...cellSx,
      width,
      justifyContent: 'center',
      position: 'sticky',
      left,
      zIndex: 2,
      bgcolor: headerBg,
      px: 0,
    }) as const

  return (
    <Box ref={rowGroupRef} role="rowgroup" sx={{ position: 'sticky', top: 0, zIndex: 3 }}>
      <Box
        role="row"
        aria-rowindex={1}
        sx={(theme) => ({
          display: 'flex',
          minWidth: totalWidth,
          minHeight: HEADER_HEIGHT,
          bgcolor: headerBg(theme),
          borderBottom: `1px solid ${theme.palette.divider}`,
        })}
      >
        {showSelection && (
          <Box role="columnheader" sx={leadingSx(0, SELECTION_COLUMN_WIDTH)}>
            <Checkbox
              size="small"
              checked={pageSelection === 'all'}
              indeterminate={pageSelection === 'some'}
              disabled={pageSelectionDisabled}
              onChange={onTogglePage}
              slotProps={{ input: { 'aria-label': 'Selecionar todas as linhas da página' } }}
              sx={{ p: 0.5 }}
            />
          </Box>
        )}
        {showDetail && (
          <Box
            role="columnheader"
            sx={leadingSx(showSelection ? SELECTION_COLUMN_WIDTH : 0, DETAIL_COLUMN_WIDTH)}
          >
            <Box component="span" sx={visuallyHidden}>
              Detalhes
            </Box>
          </Box>
        )}
        {columns.map((vc) => {
          const sortIndex = sorting.findIndex((s) => s.columnId === vc.column.id)
          return (
            <GridHeaderCell
              key={vc.column.id}
              vc={vc}
              sortDirection={sortIndex >= 0 ? sorting[sortIndex].direction : null}
              sortPriority={sortIndex >= 0 && sorting.length > 1 ? sortIndex + 1 : null}
              filtered={filteredColumnIds.has(vc.column.id)}
              wrapHeader={wrapHeader || vc.column.def.wrapHeader === true}
              handlers={handlers}
            />
          )
        })}
        <Box sx={{ flex: 1 }} aria-hidden />
      </Box>
    </Box>
  )
}
