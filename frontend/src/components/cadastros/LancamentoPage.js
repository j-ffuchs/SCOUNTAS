import { useExclusiveSubmit } from '../ui/unsavedChanges';
import React, { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import {
  Alert,
  Autocomplete,
  Box,
  MenuItem,
  Snackbar,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { FilterContainer, FilterSelect } from 'shared/components/filters';
import Dialog, { useDialogForm } from '../Dialog';
import PageShell from '../ui/PageShell';
import DateField from '../ui/DateField';
import toGridColumns from '../ui/toGridColumns';
import LancamentoSessaoFilter from './LancamentoSessaoFilter';
import LancamentoUsoFilter from './LancamentoUsoFilter';
import formatUsoCredito from './formatUsoCredito';
import { apiError } from '../../api/http';
import useCriarCredito from '../../api/useCriarCredito';
import { formatCurrency, formatDate, todayLocalISO } from '../ui/format';
import { ThreeTonDataGridWithSearch } from 'shared/components/3TonDataGrid';

const columns = [
  { key: 'associadoNome', label: 'Associado', emphasize: true },
  { key: 'data', label: 'Data', sortType: 'date', render: (row) => formatDate(row.data) },
  { key: 'tickets', label: 'Tickets', align: 'right', sortType: 'number', render: (row) => (row.tickets == null ? '—' : row.tickets) },
  { key: 'valor', label: 'Valor', align: 'right', sortType: 'number', render: (row) => formatCurrency(row.valor) },
  { key: 'valorTotal', label: 'Venda', align: 'right', sortType: 'number', render: (row) => formatCurrency(row.valorTotal) },
  { key: 'percentual', label: '%', align: 'right', sortType: 'number', render: (row) => `${Number(row.percentual)}%` },
  { key: 'credito', label: 'Crédito', align: 'right', sortType: 'number', render: (row) => formatCurrency(row.credito) },
  { key: 'usoCredito', label: 'Uso em solicitações', badge: 'usoCredito' },
];

function LancamentoForm({ record, evento, percentual, associados, onSaved }) {
  const criarCredito = useCriarCredito();
  const [associadoId, setAssociadoId] = useState(record?.associadoId ? String(record.associadoId) : '');
  const [data, setData] = useState(record?.data || todayLocalISO());
  const [tickets, setTickets] = useState(record?.tickets == null ? '' : String(record.tickets));
  const [valor, setValor] = useState(record ? record.valor : (evento?.valor ?? ''));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const { formId, markDirty } = useDialogForm({
    submitLabel: record ? 'Salvar' : 'Incluir',
    saving,
  });
  const track = (setter) => (event) => {
    markDirty();
    setter(event.target.value);
  };

  const venda = useMemo(() => {
    const unit = Number(valor);
    if (!Number.isFinite(unit) || unit <= 0) return null;
    if (String(tickets).trim() === '') return unit;
    const count = Number(tickets);
    if (!Number.isInteger(count) || count <= 0) return null;
    return count * unit;
  }, [tickets, valor]);
  const credito = venda == null ? null : venda * Number(percentual) / 100;
  const associado = associados.find((item) => String(item.id) === String(associadoId)) || null;

  const onSubmit = async (event) => {
    event.preventDefault();
    setError('');
    if (!associadoId) {
      setError('Selecione o associado.');
      return;
    }
    setSaving(true);
    const payload = {
      associadoId,
      eventoId: evento.id,
      data,
      tickets: String(tickets).trim() === '' ? null : Number(tickets),
      valor,
    };
    try {
      if (record) await axios.put(`/api/lancamentos/${record.id}`, payload);
      else await criarCredito('/api/lancamentos', payload);
      onSaved(record ? 'Lançamento alterado.' : 'Lançamento incluído.');
    } catch (err) {
      setError(apiError(err, 'Não foi possível salvar o lançamento.'));
      setSaving(false);
    }
  };

  const enviarFormulario = useExclusiveSubmit(onSubmit);
  return (
    <Stack component="form" id={formId} spacing={3} useFlexGap onSubmit={enviarFormulario}>
      {error && <Alert severity="error">{error}</Alert>}
      <Autocomplete
        options={associados}
        value={associado}
        onChange={(_, option) => {
          markDirty();
          setAssociadoId(option ? String(option.id) : '');
        }}
        getOptionLabel={(option) => `${option.nome} · ${option.inscricao}`}
        isOptionEqualToValue={(option, value) => option.id === value.id}
        renderInput={(params) => <TextField {...params} label="Associado" required />}
      />
      <DateField label="Data do lançamento" value={data} onChange={track(setData)} required />
      <TextField
        label="Nº de tickets"
        type="number"
        value={tickets}
        onChange={track(setTickets)}
        helperText="Opcional. Se ficar em branco, informe o valor da venda manualmente."
        slotProps={{ htmlInput: { min: 1, step: 1 } }}
      />
      <TextField
        label={String(tickets).trim() === '' ? 'Valor da venda' : 'Valor do ticket'}
        type="number"
        value={valor}
        onChange={track(setValor)}
        required
        helperText={String(tickets).trim() === '' ? 'Sem tickets, este valor é o total da venda.' : 'Preenchido com o valor do evento. Pode ser ajustado.'}
        slotProps={{ htmlInput: { min: 0.01, step: 0.01 } }}
      />
      <Alert severity="info">
        {Number(evento?.percentual) > 0
          ? `Percentual do evento: ${Number(percentual)}%.`
          : `O evento está com percentual 0. Usando o percentual geral: ${Number(percentual)}%.`}
        {venda != null && (
          <> Venda {formatCurrency(venda)} · crédito {formatCurrency(credito)}.</>
        )}
      </Alert>
    </Stack>
  );
}

export default function LancamentoPage() {
  const [eventos, setEventos] = useState([]);
  const [eventoId, setEventoId] = useState('');
  const [sessoes, setSessoes] = useState([]);
  const [sessaoId, setSessaoId] = useState('');
  const [filtroUso, setFiltroUso] = useState('');
  const [rows, setRows] = useState([]);
  const [associados, setAssociados] = useState([]);
  const [percentual, setPercentual] = useState(10);
  const [open, setOpen] = useState(false);
  const [record, setRecord] = useState(null);
  const [snackbar, setSnackbar] = useState({ open: false, message: '', severity: 'success' });
  const [refreshKey, setRefreshKey] = useState(0);
  const gridColumns = useMemo(() => toGridColumns(columns), []);

  useEffect(() => {
    axios.get('/api/eventos', { params: { opcoes: '1' } }).then(({ data }) => {
      setEventos(data);
      const inicial = data.find((item) => item.geraCreditos !== false) ?? data[0];
      setEventoId((current) => current || (inicial ? String(inicial.id) : ''));
    }).catch((err) => {
      setSnackbar({ open: true, message: apiError(err, 'Erro ao carregar eventos.'), severity: 'error' });
    });
    axios.get('/api/associados', { params: { opcoes: '1' } }).then(({ data }) => setAssociados(data.filter((item) => item.recebeCredito)));
    axios.get('/api/sessoes', { params: { opcoes: '1' } }).then(({ data }) => setSessoes(data)).catch((err) => {
      setSnackbar({ open: true, message: apiError(err, 'Erro ao carregar seções.'), severity: 'error' });
    });
    axios.get('/api/percentual').then(({ data }) => setPercentual(data.percentual));
  }, []);

  useEffect(() => {
    if (!eventoId) return undefined;
    const controller = new AbortController();
    axios.get('/api/lancamentos', { params: { eventoId }, signal: controller.signal })
      .then(({ data }) => setRows(data.map((row) => ({ ...row, usoCredito: formatUsoCredito(row.usos) }))))
      .catch((err) => {
        if (!axios.isCancel(err)) {
          setSnackbar({ open: true, message: apiError(err, 'Erro ao carregar lançamentos.'), severity: 'error' });
        }
      });
    return () => controller.abort();
  }, [eventoId, refreshKey]);

  const linhasVisiveis = useMemo(
    () => rows.filter((row) => (
      (!sessaoId || String(row.sessaoId) === sessaoId) && (!filtroUso || row.usoCredito === filtroUso)
    )),
    [rows, sessaoId, filtroUso],
  );
  const associadosDaSessao = useMemo(
    () => associados.filter((item) => !sessaoId || String(item.sessaoId) === sessaoId),
    [associados, sessaoId],
  );
  const evento = eventos.find((item) => String(item.id) === String(eventoId)) || null;
  const percentualEfetivo = evento && Number(evento.percentual) > 0 ? Number(evento.percentual) : percentual;

  return (
    <PageShell fillHeight spacing={3}>
      <Box>
        <Typography variant="h1" gutterBottom>Lançamento de créditos</Typography>
        <Typography color="text.secondary">
          Escolha o evento e lance os tickets vendidos. O crédito usa o percentual do evento; se ele estiver zerado, usa o percentual geral.
        </Typography>
      </Box>

      <FilterContainer>
        <FilterSelect
          label="Evento"
          value={eventoId}
          onChange={(event) => {
            setRows([]);
            setEventoId(event.target.value);
          }}
          helperText={evento ? evento.geraCreditos === false ? 'Este evento está desabilitado para novos lançamentos.'
            : `${formatDate(evento.data)} · ticket ${formatCurrency(evento.valor)}` : 'Cadastre um evento para lançar créditos.'}
          sx={{ flex: '1 1 260px', minWidth: 0 }}
        >
          {eventos.map((item) => (
            <MenuItem key={item.id} value={String(item.id)}>{item.descricao}</MenuItem>
          ))}
        </FilterSelect>
      </FilterContainer>

      <Dialog
        isOpen={open}
        onClose={() => { setOpen(false); setRecord(null); }}
        title={record ? 'Alterar lançamento' : 'Incluir lançamento'}
        maxWidth="sm"
      >
        {open && evento && (
          <LancamentoForm
            record={record}
            evento={evento}
            percentual={percentualEfetivo}
            associados={record ? associados : associadosDaSessao}
            onSaved={(message) => {
              setRefreshKey((value) => value + 1);
              setOpen(false);
              setRecord(null);
              setSnackbar({ open: true, message, severity: 'success' });
            }}
          />
        )}
      </Dialog>

      <ThreeTonDataGridWithSearch
        gridId="lancamentos"
        additionalFilters={{
          activeCount: [sessaoId, filtroUso].filter(Boolean).length,
          onClear: () => { setSessaoId(''); setFiltroUso(''); },
          dialog: {
            title: 'Filtros de lançamentos',
            content: (
              <FilterContainer>
                <LancamentoSessaoFilter sessoes={sessoes} sessaoId={sessaoId} onChange={setSessaoId} />
                <LancamentoUsoFilter value={filtroUso} onChange={setFiltroUso} />
              </FilterContainer>
            ),
          },
        }}
        rows={linhasVisiveis}
        columns={gridColumns}
        getRowId={(row) => row.id}
        ariaLabel="Lançamentos do evento"
        fillHeight
        permissions={{ canAdd: Boolean(evento) && evento.geraCreditos !== false, canEdit: evento?.geraCreditos !== false }}
        onAdd={() => { setRecord(null); setOpen(true); }}
        onEdit={(row) => { setRecord(row); setOpen(true); }}
        onDelete={async (row) => {
          await axios.delete(`/api/lancamentos/${row.id}`);
          setRefreshKey((value) => value + 1);
          setSnackbar({ open: true, message: 'Lançamento excluído.', severity: 'success' });
        }}
        confirmDelete={{
          title: 'Excluir lançamento',
          description: (row) => `Excluir o lançamento de ${row.associadoNome}?`,
        }}
        search={{ 'aria-label': 'Pesquisar lançamentos' }}
      />
      <Snackbar open={snackbar.open} autoHideDuration={3500} onClose={() => setSnackbar((prev) => ({ ...prev, open: false }))} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
        <Alert severity={snackbar.severity} variant="filled" sx={{ width: '100%' }}>{snackbar.message}</Alert>
      </Snackbar>
    </PageShell>
  );
}
