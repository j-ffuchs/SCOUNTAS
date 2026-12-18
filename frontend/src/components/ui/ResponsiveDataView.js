import React from 'react';
import {
  Box,
  Button,
  Card,
  CardActions,
  CardContent,
  MenuItem,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TableSortLabel,
  TextField,
  Typography,
  useMediaQuery,
} from '@mui/material';
import { alpha, useTheme } from '@mui/material/styles';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import { motion, useReducedMotion } from 'framer-motion';
import { isSortable } from './useTableSort';

// width 1% faz a coluna encolher até o tamanho dos botões; sem isso a tabela joga a sobra de largura nela.
// sticky mantém os botões na borda direita quando a tabela precisa rolar na horizontal.
const actionCellSx = {
  width: '1%',
  whiteSpace: 'nowrap',
  pr: 4,
  position: 'sticky',
  right: 0,
  zIndex: 1,
  bgcolor: 'background.paper',
};

// A célula fixa precisa de fundo opaco; o tom do cabeçalho e do hover do tema é recriado por cima dele.
const tint = (color) => `linear-gradient(${color}, ${color})`;

const actionHeadSx = (theme) => ({
  ...actionCellSx,
  backgroundImage: tint(
    theme.palette.mode === 'dark' ? alpha('#FFFFFF', 0.03) : alpha(theme.palette.primary.main, 0.06)
  ),
});

const actionBodySx = (theme) => ({
  ...actionCellSx,
  'tr:hover > &': {
    backgroundImage: tint(alpha(theme.palette.primary.main, theme.palette.mode === 'dark' ? 0.12 : 0.06)),
  },
});

function SortHeaderCell({ column, sort }) {
  const active = sort.orderBy === column.key;
  const alignRight = column.align === 'right';
  return (
    <TableCell align={column.align || 'left'} sortDirection={active ? sort.order : false} sx={{ p: 0 }}>
      <TableSortLabel
        active={active}
        direction={active ? sort.order : 'asc'}
        onClick={() => sort.handleSort(column.key)}
        aria-label={`Ordenar por ${column.label}`}
        sx={{
          width: '100%',
          minHeight: 44,
          px: 4,
          py: 4,
          justifyContent: 'flex-start',
          flexDirection: alignRight ? 'row-reverse' : 'row',
        }}
      >
        {column.label}
      </TableSortLabel>
    </TableCell>
  );
}

function MobileSortBar({ columns, sort }) {
  const sortableColumns = columns.filter(isSortable);
  if (sortableColumns.length === 0) return null;
  const ascending = sort.order === 'asc';
  return (
    <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
      <TextField
        select
        label="Ordenar por"
        value={sort.orderBy || ''}
        onChange={(e) => sort.setSort(e.target.value, 'asc')}
        sx={{ flex: 1, minWidth: 0 }}
      >
        {sortableColumns.map((column) => (
          <MenuItem key={column.key} value={column.key}>
            {column.label}
          </MenuItem>
        ))}
      </TextField>
      <Button
        variant="outlined"
        onClick={() => sort.handleSort(sort.orderBy)}
        startIcon={ascending ? <ArrowUpwardIcon /> : <ArrowDownwardIcon />}
        aria-label={`Ordem ${ascending ? 'crescente' : 'decrescente'}. Tocar para inverter`}
        sx={{ minHeight: 56, flexShrink: 0 }}
      >
        {ascending ? 'Crescente' : 'Decrescente'}
      </Button>
    </Stack>
  );
}

/**
 * Visualização responsiva: tabela no desktop, cards no mobile.
 * columns: [{ key, label, align?, render?(row), sortType?, sortValue?(row), sortOrder?, sortable? }]
 * actions?: (row) => ReactNode
 * sort?: retorno de useTableSort; sem ele os cabeçalhos ficam estáticos
 */
export default function ResponsiveDataView({ columns, rows, getRowKey, actions, sort, emptyMessage = 'Nenhum registro encontrado' }) {
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('md'));
  const reduceMotion = useReducedMotion();

  if (!rows || rows.length === 0) {
    return (
      <Box sx={{ py: 6, textAlign: 'center' }}>
        <Typography color="text.secondary">{emptyMessage}</Typography>
      </Box>
    );
  }

  if (isMobile) {
    return (
      <Stack spacing={2}>
        {sort && <MobileSortBar columns={columns} sort={sort} />}
        {rows.map((row, index) => (
          <Card
            key={getRowKey(row)}
            component={motion.div}
            initial={reduceMotion ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={reduceMotion ? { duration: 0 } : { delay: index * 0.04, duration: 0.28 }}
          >
            <CardContent sx={{ pb: actions ? 1 : 2 }}>
              <Stack spacing={1.5}>
                {columns.map((column) => (
                  <Box key={column.key}>
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.25 }}>
                      {column.label}
                    </Typography>
                    {column.interactive ? (
                      <Box>{column.render ? column.render(row) : row[column.key]}</Box>
                    ) : (
                      <Typography
                        variant="body1"
                        sx={{
                          fontWeight: column.emphasize ? 700 : 500,
                          textAlign: column.align === 'right' ? 'right' : 'left',
                          color: column.color?.(row) || 'text.primary',
                        }}
                      >
                        {column.render ? column.render(row) : row[column.key]}
                      </Typography>
                    )}
                  </Box>
                ))}
              </Stack>
            </CardContent>
            {actions && (
              <CardActions sx={{ px: 4, pb: 4, pt: 0, gap: 2, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                {actions(row)}
              </CardActions>
            )}
          </Card>
        ))}
      </Stack>
    );
  }

  return (
    <TableContainer
      sx={{
        borderRadius: 3,
        border: '1px solid',
        borderColor: 'divider',
        bgcolor: 'background.paper',
        overflowX: 'auto',
      }}
    >
      <Table size="medium">
        <TableHead>
          <TableRow>
            {columns.map((column) => (
              sort && isSortable(column) ? (
                <SortHeaderCell key={column.key} column={column} sort={sort} />
              ) : (
                <TableCell key={column.key} align={column.align || 'left'}>
                  {column.label}
                </TableCell>
              )
            ))}
            {actions && <TableCell align="right" sx={actionHeadSx}>Ações</TableCell>}
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={getRowKey(row)} hover>
              {columns.map((column) => (
                <TableCell
                  key={column.key}
                  align={column.align || 'left'}
                  sx={{
                    fontWeight: column.emphasize ? 700 : 400,
                    color: column.color?.(row) || 'inherit',
                  }}
                >
                  {column.render ? column.render(row) : row[column.key]}
                </TableCell>
              ))}
              {actions && (
                <TableCell align="right" sx={actionBodySx}>
                  <Stack
                    direction="row"
                    spacing={2}
                    sx={{ justifyContent: 'flex-end', flexWrap: 'nowrap' }}
                  >
                    {actions(row)}
                  </Stack>
                </TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

export function RowActionButton({ children, ...props }) {
  return (
    <Button size="small" variant="outlined" sx={{ minHeight: { xs: 44, md: 40 }, whiteSpace: 'nowrap' }} {...props}>
      {children}
    </Button>
  );
}
