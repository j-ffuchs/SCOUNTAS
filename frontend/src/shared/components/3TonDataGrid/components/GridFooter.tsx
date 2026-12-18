import { Box, Typography } from '@mui/material'
import { AppTablePagination } from 'shared/components/AppTablePagination'

interface GridFooterProps {
  statusText: string
  paginationActive: boolean
  page: number
  pageSize: number
  total: number
  pageSizeOptions: readonly number[]
  disabled: boolean
  onPageChange: (page: number) => void
  onPageSizeChange: (pageSize: number) => void
}

export function GridFooter({
  statusText,
  paginationActive,
  page,
  pageSize,
  total,
  pageSizeOptions,
  disabled,
  onPageChange,
  onPageSizeChange,
}: GridFooterProps) {
  return (
    <Box
      sx={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        borderTop: 1,
        borderColor: 'divider',
        minWidth: 0,
        minHeight: 44,
        flexShrink: 0,
        bgcolor: 'background.paper',
      }}
    >
      <Typography variant="caption" color="text.secondary" role="status" sx={{ px: 1.5, py: 1 }}>
        {statusText}
      </Typography>
      {paginationActive && (
        <Box sx={{ flex: '1 1 224px', minWidth: 0, display: 'flex', justifyContent: 'flex-end' }}>
          <AppTablePagination
            page={page}
            pageSize={pageSize}
            total={total}
            rowsPerPageOptions={pageSizeOptions}
            onPageChange={onPageChange}
            onPageSizeChange={onPageSizeChange}
            disabled={disabled}
            hideTopBorder
          />
        </Box>
      )}
    </Box>
  )
}
