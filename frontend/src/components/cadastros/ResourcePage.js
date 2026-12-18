import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Box, Snackbar, Typography } from '@mui/material';
import Dialog from '../Dialog';
import PageShell from '../ui/PageShell';
import toGridColumns from '../ui/toGridColumns';
import { apiError } from '../../api/http';
import { ThreeTonDataGridWithSearch } from 'shared/components/3TonDataGrid';

export default function ResourcePage({
  title,
  description,
  storageKey,
  columns,
  load,
  remove,
  dialogTitle,
  dialogMaxWidth = 'sm',
  renderForm,
  Filters,
  filterOptions,
  confirmDelete,
  idInicial,
  limparAtalho,
  rowActions,
  deleteMessage = 'Registro excluído.',
}) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [open, setOpen] = useState(false);
  const [record, setRecord] = useState(null);
  const [snackbar, setSnackbar] = useState({ open: false, message: '', severity: 'success' });
  const loadRef = useRef(load);
  loadRef.current = load;
  const gridColumns = useMemo(() => toGridColumns(columns), [columns]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    loadRef.current()
      .then((data) => {
        if (active) setRows(data);
      })
      .catch((err) => {
        if (active) setSnackbar({ open: true, message: apiError(err, 'Erro ao carregar os registros.'), severity: 'error' });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [refreshKey]);

  useEffect(() => {
    if (!idInicial || loading) return;
    const encontrado = rows.find((row) => row.id === idInicial);
    if (encontrado) {
      setRecord(encontrado);
      setOpen(true);
    } else {
      setSnackbar({ open: true, severity: 'error', message: 'Registro indisponível no seu escopo.' });
    }
    limparAtalho?.();
  }, [idInicial, loading, rows, limparAtalho]);

  const close = () => {
    setOpen(false);
    setRecord(null);
  };

  const handleSaved = (message) => {
    setRefreshKey((value) => value + 1);
    close();
    setSnackbar({ open: true, message: message || 'Registro salvo.', severity: 'success' });
  };

  const renderGrid = (visibleRows, additionalFilters) => (
    <ThreeTonDataGridWithSearch
      gridId={storageKey}
      rows={visibleRows}
      additionalFilters={additionalFilters}
      columns={gridColumns}
      getRowId={(row) => row.id}
      loading={loading}
      ariaLabel={title}
      fillHeight
      onAdd={() => { setRecord(null); setOpen(true); }}
      onEdit={(row) => { setRecord(row); setOpen(true); }}
      rowActions={rowActions}
      onDelete={async (row) => {
        await remove(row);
        setRefreshKey((value) => value + 1);
        setSnackbar({ open: true, message: deleteMessage, severity: 'success' });
      }}
      confirmDelete={confirmDelete || {
        title: 'Excluir registro',
        description: () => 'Deseja excluir este registro? Esta ação não pode ser desfeita.',
      }}
      search={{ 'aria-label': `Pesquisar ${title}` }}
    />
  );

  return (
    <PageShell fillHeight spacing={3}>
      <Box>
        <Typography variant="h1" gutterBottom>{title}</Typography>
        <Typography color="text.secondary">{description}</Typography>
      </Box>

      <Dialog isOpen={open} onClose={close} title={dialogTitle(record)} maxWidth={dialogMaxWidth}>
        {open && renderForm({ record, onSaved: handleSaved })}
      </Dialog>

      {Filters ? <Filters rows={rows} {...filterOptions}>{renderGrid}</Filters> : renderGrid(rows)}

      <Snackbar open={snackbar.open} autoHideDuration={3500} onClose={() => setSnackbar((prev) => ({ ...prev, open: false }))} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
        <Alert severity={snackbar.severity} variant="filled" onClose={() => setSnackbar((prev) => ({ ...prev, open: false }))} sx={{ width: '100%' }}>
          {snackbar.message}
        </Alert>
      </Snackbar>
    </PageShell>
  );
}
