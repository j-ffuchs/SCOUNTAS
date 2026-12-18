import React from 'react';
import {
  Box,
  FormControl,
  IconButton,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  Typography,
  useMediaQuery,
} from '@mui/material';
import { useTheme } from '@mui/material/styles';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';

function Pagination({
  currentPage,
  totalPages,
  itemsPerPage,
  totalItems,
  onPageChange,
  onItemsPerPageChange,
  showItemsPerPage = true,
  showNavigation = true,
  showTotal = true,
  centered = false,
}) {
  const theme = useTheme();
  const isSmallScreen = useMediaQuery(theme.breakpoints.down('sm'));

  const startIndex = (currentPage - 1) * itemsPerPage;
  const startRecord = totalItems > 0 ? startIndex + 1 : 0;
  const endRecord = Math.min(startIndex + itemsPerPage, totalItems);
  const safeTotalPages = Math.max(totalPages || 1, 1);

  const handleItemsChange = (event) => {
    if (onItemsPerPageChange) {
      onItemsPerPageChange({ target: { value: event.target.value } });
    }
  };

  return (
    <Stack
      direction="row"
      spacing={1.5}
      useFlexGap
      sx={{
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: centered ? 'center' : 'flex-start',
        width: centered ? '100%' : 'auto',
        flex: centered ? 'unset' : 1,
      }}
    >
      {showItemsPerPage && (
        <FormControl size="small" sx={{ minWidth: 96 }}>
          <InputLabel id="items-per-page-label">Itens</InputLabel>
          <Select
            labelId="items-per-page-label"
            label="Itens"
            value={itemsPerPage}
            onChange={handleItemsChange}
          >
            {[5, 10, 20, 50, 100].map((value) => (
              <MenuItem key={value} value={value}>
                {value}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
      )}

      {showNavigation && totalItems > 0 && (
        <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
          <IconButton
            aria-label="Página anterior"
            onClick={() => onPageChange(currentPage - 1)}
            disabled={currentPage === 1}
            color="primary"
          >
            <ChevronLeftIcon />
          </IconButton>

          <Typography variant="body2" sx={{ minWidth: isSmallScreen ? 36 : 110, textAlign: 'center', fontWeight: 650 }}>
            {isSmallScreen ? `${currentPage}/${safeTotalPages}` : `Página ${currentPage} de ${safeTotalPages}`}
          </Typography>

          <IconButton
            aria-label="Próxima página"
            onClick={() => onPageChange(currentPage + 1)}
            disabled={currentPage === safeTotalPages}
            color="primary"
          >
            <ChevronRightIcon />
          </IconButton>
        </Stack>
      )}

      {showTotal && (
        <Box sx={{ ml: centered ? 0 : { xs: 0, sm: 'auto' } }}>
          <Typography variant="body2" color="text.secondary">
            {totalItems > 0
              ? `Exibindo ${startRecord} - ${endRecord} de ${totalItems}`
              : 'Nenhum registro encontrado'}
          </Typography>
        </Box>
      )}
    </Stack>
  );
}

export default Pagination;
