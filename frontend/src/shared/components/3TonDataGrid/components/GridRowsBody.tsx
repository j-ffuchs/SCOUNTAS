import { type MouseEvent, type RefObject } from 'react'
import { type GridController } from '../hooks/useGridController'
import { GridDetailRow, GridGroupRow } from './GridAuxRows'
import { PlainGridBody, VirtualGridBody, type RenderItemOptions } from './GridBody'
import { GridDataRow, type RowHandlers } from './GridDataRow'

interface GridRowsBodyProps<TRow extends object> {
  ctrl: GridController<TRow>
  virtual: boolean
  rowHeight: number
  activeCellId: string | null
  handlers: RowHandlers
  scrollRef: RefObject<HTMLDivElement | null>
}

/** Renderiza os itens de exibição (linhas, grupos e detalhes), com ou sem virtualização. */
export function GridRowsBody<TRow extends object>({
  ctrl,
  virtual,
  rowHeight,
  activeCellId,
  handlers,
  scrollRef,
}: GridRowsBodyProps<TRow>) {
  const { displayItems, visibleColumns, focusIndex, focusedColumn, props } = ctrl
  const rowOffset = ctrl.paginationActive ? (ctrl.page - 1) * ctrl.pageSize : 0
  const colSpan = visibleColumns.length + (ctrl.selectionMode === 'multiple' ? 1 : 0) + (ctrl.hasDetail ? 1 : 0)
  const editState = ctrl.editing.editing

  const onGroupClick = (index: number, e: MouseEvent) => {
    handlers.onCellClick(index, null, e)
  }

  const renderItem = (index: number, options: RenderItemOptions) => {
    const item = displayItems[index]
    if (item.kind === 'group') {
      const column = ctrl.groupingColumnsById.get(item.columnId)
      return (
        <GridGroupRow
          key={item.key}
          domId={ctrl.domId}
          index={index}
          groupKey={item.key}
          label={`${column?.header ?? item.columnId}: ${item.text}`}
          count={item.count}
          depth={item.depth}
          expanded={item.expanded}
          focused={index === focusIndex}
          colSpan={colSpan}
          totalWidth={ctrl.totalWidth}
          rowHeight={rowHeight}
          onToggle={handlers.onToggleGroup}
          onMouseDown={(groupIndex, e) => { handlers.onCellMouseDown(groupIndex, null, e) }}
          onClick={onGroupClick}
          style={options.style}
          measureRef={options.measureRef}
        />
      )
    }
    if (item.kind === 'detail') {
      return (
        <GridDetailRow
          key={item.key}
          index={index}
          colSpan={colSpan}
          totalWidth={ctrl.totalWidth}
          style={options.style}
          measureRef={options.measureRef}
        >
          {props.renderDetail?.(item.row)}
        </GridDetailRow>
      )
    }
    return (
      <GridDataRow
        key={item.key}
        domId={ctrl.domId}
        index={index}
        row={item.row}
        rowId={item.rowId}
        depth={item.depth}
        columns={visibleColumns}
        totalWidth={ctrl.totalWidth}
        rowHeight={rowHeight}
        wrapCells={ctrl.view.wrapCells}
        focusedColumnId={index === focusIndex ? (focusedColumn?.column.id ?? null) : null}
        selectable={ctrl.selectionMode !== 'none'}
        showCheckbox={ctrl.selectionMode === 'multiple'}
        selected={ctrl.selectedIds.has(item.rowId)}
        showDetail={ctrl.hasDetail}
        detailExpanded={ctrl.expandedDetails.has(item.rowId)}
        edit={editState?.rowKey === item.key ? editState : null}
        override={ctrl.editing.overrides.get(item.key)}
        ariaLabel={props.getRowLabel?.(item.row) ?? `Linha ${rowOffset + index + 1}`}
        handlers={handlers}
        getRowAppearance={props.getRowAppearance}
        getCellAppearance={props.getCellAppearance}
        canEditCells={ctrl.editing.canEdit}
        canEditCell={props.canEditCell}
        textPreviewDisabled={Boolean(props.loading) || Boolean(props.error) || ctrl.busy || ctrl.editing.status.active}
        style={options.style}
        measureRef={options.measureRef}
      />
    )
  }

  const Body = virtual ? VirtualGridBody : PlainGridBody
  return (
    <Body
      count={displayItems.length}
      focusIndex={focusIndex}
      focusedCellId={activeCellId}
      rowHeight={rowHeight}
      renderItem={renderItem}
      scrollRef={scrollRef}
      scrollWithinGrid={props.fillHeight || props.height !== undefined || virtual}
    />
  )
}
