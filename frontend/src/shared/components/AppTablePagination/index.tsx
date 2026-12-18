import { Box, TablePagination, type TablePaginationProps } from '@mui/material'

export interface AppTablePaginationProps {
  page: number
  pageSize: number
  total: number
  rowsPerPageOptions: readonly number[]
  onPageChange: (page: number) => void
  onPageSizeChange: (pageSize: number) => void
  labelRowsPerPage?: string
  labelDisplayedRows?: TablePaginationProps['labelDisplayedRows']
  disabled?: boolean
  hideTopBorder?: boolean
}

const defaultLabelDisplayedRows: NonNullable<TablePaginationProps['labelDisplayedRows']> = ({
  from,
  to,
  count,
}) => `${from}–${to} de ${count !== -1 ? count : `mais de ${to}`}`

export function AppTablePagination({
  page,
  pageSize,
  total,
  rowsPerPageOptions,
  onPageChange,
  onPageSizeChange,
  labelRowsPerPage = 'Linhas por página:',
  labelDisplayedRows = defaultLabelDisplayedRows,
  disabled = false,
  hideTopBorder = false,
}: AppTablePaginationProps) {
  const zeroBasedPage = Math.max(0, page - 1)
  const safeCount = Math.max(0, total)
  return (
    <Box sx={{ width: '100%', minWidth: 0, display: 'flex', justifyContent: 'flex-end', borderTop: hideTopBorder ? 0 : 1, borderColor: 'divider' }}>
      <TablePagination
        component="div"
        count={safeCount}
        page={safeCount === 0 ? 0 : Math.min(zeroBasedPage, Math.max(0, Math.ceil(safeCount / pageSize) - 1))}
        rowsPerPage={pageSize}
        disabled={disabled}
        showFirstButton
        showLastButton
        onPageChange={(_event, newPage) => onPageChange(newPage + 1)}
        onRowsPerPageChange={(event) => onPageSizeChange(parseInt(event.target.value, 10))}
        rowsPerPageOptions={[...rowsPerPageOptions]}
        labelRowsPerPage={labelRowsPerPage}
        labelDisplayedRows={labelDisplayedRows}
        sx={{ flex: '1 1 auto', maxWidth: '100%', '.MuiTablePagination-toolbar': { flexWrap: 'wrap', px: { xs: 1, sm: 2 } } }}
      />
    </Box>
  )
}
