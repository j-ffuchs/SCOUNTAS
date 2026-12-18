import { ChevronRight, ExpandMore, OpenInFull } from '@mui/icons-material'
import { Box, Checkbox, CircularProgress, IconButton } from '@mui/material'
import {
  memo,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type Ref,
} from 'react'
import { DETAIL_COLUMN_WIDTH, GROUP_INDENT, SELECTION_COLUMN_WIDTH } from '../defaults'
import { type GridEditState } from '../hooks/useGridEditing'
import { type VisibleColumn } from '../hooks/useGridController'
import { type GridAppearance, type GridAppearanceContext, type GridRowId } from '../types'
import { getCellValue } from '../utils/columns'
import { appearanceStyle, mergeAppearance } from '../utils/appearance'
import { type EditDraft } from '../utils/editing'
import { renderCellContent } from './GridCellContent'
import { getTextPreviewText } from '../utils/textPreview'
import { GridCellEditor } from './GridCellEditor'
import { CELL_CLASS, FOCUSED_CELL_CLASS, ROW_CLASS, cellSx, rowSx } from './styles'

export interface RowHandlers {
  onCellMouseDown: (index: number, columnId: string | null, e: MouseEvent) => void
  onCellClick: (index: number, columnId: string | null, e: MouseEvent) => void
  onCellDoubleClick: (index: number, columnId: string, e: MouseEvent) => void
  onContextMenu: (index: number, columnId: string | null, e: MouseEvent) => void
  onToggleSelect: (rowId: GridRowId) => void
  onToggleDetail: (rowId: GridRowId) => void
  onToggleGroup: (key: string, expanded: boolean) => void
  onDraftChange: (columnId: string, value: EditDraft) => void
  onEditorKeyDown: (columnId: string, e: KeyboardEvent<HTMLElement>) => void
  onEditorFocus: (columnId: string) => void
  onEditorBlur: (columnId: string) => void
  onTextPreview: (rowId: GridRowId, columnId: string) => void
}

export function cellDomId(domId: string, index: number, colIndex: number): string {
  return `${domId}-r${index}-c${colIndex}`
}

interface GridDataRowProps<TRow> {
  domId: string
  index: number
  row: TRow
  rowId: GridRowId
  depth: number
  columns: readonly VisibleColumn<TRow>[]
  totalWidth: number
  rowHeight: number
  wrapCells: boolean
  focusedColumnId: string | null
  selectable: boolean
  showCheckbox: boolean
  selected: boolean
  showDetail: boolean
  detailExpanded: boolean
  edit: GridEditState | null
  override: Readonly<Record<string, unknown>> | undefined
  ariaLabel: string
  getRowAppearance?: (row: TRow, context: GridAppearanceContext) => GridAppearance | null | undefined
  getCellAppearance?: (row: TRow, columnId: string, context: GridAppearanceContext) => GridAppearance | null | undefined
  canEditCells: boolean
  canEditCell?: (row: TRow, columnId: string) => boolean
  textPreviewDisabled: boolean
  handlers: RowHandlers
  style?: CSSProperties
  measureRef?: Ref<HTMLDivElement>
}

function GridDataRowInner<TRow>(props: GridDataRowProps<TRow>) {
  const {
    domId,
    index,
    row,
    rowId,
    depth,
    columns,
    totalWidth,
    rowHeight,
    wrapCells,
    focusedColumnId,
    selectable,
    showCheckbox,
    selected,
    showDetail,
    detailExpanded,
    edit,
    override,
    ariaLabel,
    getRowAppearance,
    getCellAppearance,
    handlers,
    style,
    measureRef,
  } = props

  const appearanceContext = { selected }
  const rowAppearance = getRowAppearance?.(row, appearanceContext)
  const rowStyle = appearanceStyle(rowAppearance)
  const leadingSx = (left: number, width: number) =>
    ({ ...cellSx, width, position: 'sticky', left, zIndex: 1, justifyContent: 'center', px: 0 }) as const

  return (
    <Box
      ref={measureRef}
      role="row"
      data-index={index}
      data-stripe={index % 2 === 1 ? 'odd' : 'even'}
      aria-rowindex={index + 2}
      aria-selected={selectable ? selected : undefined}
      aria-label={ariaLabel}
      className={ROW_CLASS}
      title={rowAppearance?.description}
      style={rowStyle ? { ...rowStyle, ...style } : style}
      sx={(theme) => ({ ...rowSx(theme), minWidth: totalWidth, minHeight: rowHeight })}
    >
      {showCheckbox && (
        <Box role="gridcell" className={CELL_CLASS} sx={leadingSx(0, SELECTION_COLUMN_WIDTH)} style={rowStyle}>
          <Checkbox
            size="small"
            checked={selected}
            tabIndex={-1}
            onChange={() => {
              handlers.onToggleSelect(rowId)
            }}
            slotProps={{ input: { 'aria-label': `Selecionar ${ariaLabel}` } }}
            sx={{ p: 0.25 }}
          />
        </Box>
      )}
      {showDetail && (
        <Box
          role="gridcell"
          className={CELL_CLASS}
          sx={leadingSx(showCheckbox ? SELECTION_COLUMN_WIDTH : 0, DETAIL_COLUMN_WIDTH)}
          style={rowStyle}
        >
          <IconButton
            size="small"
            tabIndex={-1}
            aria-expanded={detailExpanded}
            aria-label={detailExpanded ? 'Recolher detalhes' : 'Expandir detalhes'}
            onClick={() => {
              handlers.onToggleDetail(rowId)
            }}
            sx={{ p: 0.25 }}
          >
            {detailExpanded ? <ExpandMore fontSize="small" /> : <ChevronRight fontSize="small" />}
          </IconButton>
        </Box>
      )}
      {columns.map((vc, colIndex) => {
        const { column } = vc
        const focused = focusedColumnId === column.id
        const appearance = mergeAppearance(rowAppearance, getCellAppearance?.(row, column.id, appearanceContext))
        const draft = edit?.drafts[column.id]
        const isEditing = draft !== undefined && !edit?.pending
        const previewText = getTextPreviewText(row, column)
        const previewOnly = previewText !== null && !(column.editable && props.canEditCells && props.canEditCell?.(row, column.id) !== false)
        const value =
          override && column.id in override ? override[column.id] : getCellValue(row, column)
        return (
          <Box
            key={column.id}
            id={cellDomId(domId, index, colIndex)}
            role="gridcell"
            title={appearance.description}
            style={appearanceStyle(appearance)}
            aria-colindex={colIndex + 1}
            aria-readonly={column.editable && props.canEditCells && props.canEditCell?.(row, column.id) !== false ? undefined : true}
            aria-invalid={edit?.errors[column.id] ? true : undefined}
            className={`${CELL_CLASS}${focused ? ` ${FOCUSED_CELL_CLASS}` : ''}`}
            onPointerDown={(event) => {
              if (previewOnly
                && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) event.stopPropagation()
            }}
            onDragStart={(event) => { if (previewOnly) { event.preventDefault(); event.stopPropagation() } }}
            onMouseDown={(e) => {
              handlers.onCellMouseDown(index, column.id, e)
            }}
            onClick={(e) => {
              handlers.onCellClick(index, column.id, e)
            }}
            onDoubleClick={(e) => {
              handlers.onCellDoubleClick(index, column.id, e)
            }}
            onContextMenu={(e) => {
              handlers.onContextMenu(index, column.id, e)
            }}
            sx={{
              ...cellSx,
              width: vc.width,
              position: vc.stickyLeft !== null ? 'sticky' : undefined,
              left: vc.stickyLeft ?? undefined,
              zIndex: vc.stickyLeft !== null ? 1 : undefined,
              justifyContent:
                column.align === 'right' ? 'flex-end' : column.align === 'center' ? 'center' : 'flex-start',
              textAlign: column.align,
              pl: colIndex === 0 && depth > 0 ? `${8 + depth * GROUP_INDENT}px` : undefined,
              whiteSpace: wrapCells ? 'normal' : 'nowrap',
              wordBreak: wrapCells ? 'break-word' : undefined,
              py: wrapCells ? 0.5 : 0,
              '& > .tdg-text': {
                overflow: 'hidden',
                textOverflow: wrapCells ? undefined : 'ellipsis',
              },
            }}
          >
            {isEditing ? (
              <GridCellEditor
                column={column}
                value={draft}
                error={edit?.errors[column.id]}
                autoFocus={edit?.focusColumnId === column.id}
                selectOnFocus={edit?.selectOnFocus}
                disabled={edit?.pending === true}
                onChange={(v) => {
                  handlers.onDraftChange(column.id, v)
                }}
                onKeyDown={(e) => {
                  handlers.onEditorKeyDown(column.id, e)
                }}
                onFocus={() => {
                  handlers.onEditorFocus(column.id)
                }}
                onBlur={() => { handlers.onEditorBlur(column.id) }}
              />
            ) : (
              <Box component="span" className="tdg-text" sx={{ minWidth: 0 }}>
                {renderCellContent(value, row, column)}
              </Box>
            )}
            {edit?.pending && draft !== undefined && (
              <CircularProgress size={12} sx={{ ml: 0.5, flexShrink: 0 }} aria-label="Salvando" />
            )}
            {!isEditing && previewText !== null && (
              <IconButton size="small" tabIndex={-1} aria-label={`Ver texto completo de ${column.header}`}
                disabled={props.textPreviewDisabled} sx={{ p: 0.25, ml: 0.5, flexShrink: 0, color: 'text.secondary' }}
                onPointerDown={(event) => { event.stopPropagation() }}
                onMouseDown={(event) => { event.preventDefault(); event.stopPropagation() }}
                onClick={(event) => { event.preventDefault(); event.stopPropagation(); handlers.onTextPreview(rowId, column.id) }}
                onDragStart={(event) => { event.preventDefault(); event.stopPropagation() }}
                onDoubleClick={(event) => { event.preventDefault(); event.stopPropagation() }}>
                <OpenInFull sx={{ fontSize: 15 }} />
              </IconButton>
            )}
          </Box>
        )
      })}
      <Box sx={{ flex: 1 }} aria-hidden />
    </Box>
  )
}

export const GridDataRow = memo(GridDataRowInner) as typeof GridDataRowInner
