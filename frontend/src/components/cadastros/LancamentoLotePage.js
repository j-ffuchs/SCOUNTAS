import React, { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { Alert, Box, MenuItem, Snackbar, Typography } from '@mui/material';
import { ThreeTonActionBar } from 'shared/components/ThreeTonActionBar';
import { ThreeTonButton } from 'shared/components/ThreeTonButton';
import { useUnsavedChanges } from '../ui/unsavedChanges';
import { FilterContainer, FilterSelect } from 'shared/components/filters';
import PageShell from '../ui/PageShell';
import { gridBadge } from '../ui/InfoBadge';
import LancamentoSessaoFilter from './LancamentoSessaoFilter';
import LancamentoUsoFilter from './LancamentoUsoFilter';
import formatUsoCredito, { SEM_LANCAMENTO } from './formatUsoCredito';
import { apiError } from '../../api/http';
import useCriarCredito from '../../api/useCriarCredito';
import { formatCurrency, formatDate } from '../ui/format';
import { ThreeTonDataGridWithSearch } from 'shared/components/3TonDataGrid';

function dinheiro(valor) {
  const numero = Number(valor);
  if (!Number.isFinite(numero)) return 0;
  return Math.round((numero + Number.EPSILON) * 100) / 100;
}

function creditoDe(tickets, evento, percentual) {
  const quantidade = Number(tickets);
  if (!evento || !Number.isInteger(quantidade) || quantidade <= 0) return 0;
  return dinheiro((quantidade * Number(evento.valor) * Number(percentual)) / 100);
}

export default function LancamentoLotePage() {
  const criarCredito = useCriarCredito();
  const [eventos, setEventos] = useState([]);
  const [eventoId, setEventoId] = useState('');
  const [percentualGeral, setPercentualGeral] = useState(10);
  const [linhas, setLinhas] = useState([]);
  const [sessoes, setSessoes] = useState([]);
  const [sessaoId, setSessaoId] = useState('');
  const [filtroUso, setFiltroUso] = useState('');
  const [usoPorAssociado, setUsoPorAssociado] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [celulaPendente, setCelulaPendente] = useState(false);
  useUnsavedChanges({ dirty: celulaPendente || linhas.some((item) => item.tickets != null || item.valorTotal !== 0), busy: saving });
  const [error, setError] = useState('');
  const [snackbar, setSnackbar] = useState({ open: false, message: '', severity: 'success' });

  useEffect(() => {
    axios.get('/api/eventos', { params: { opcoes: '1' } })
      .then(({ data }) => {
        const habilitados = data.filter((item) => item.geraCreditos !== false);
        setEventos(habilitados);
        setEventoId((current) => current || (habilitados[0] ? String(habilitados[0].id) : ''));
      })
      .catch((err) => setError(apiError(err, 'Não foi possível carregar os eventos.')));
    axios.get('/api/percentual')
      .then(({ data }) => setPercentualGeral(Number(data.percentual)))
      .catch(() => setPercentualGeral(10));
    axios.get('/api/sessoes', { params: { opcoes: '1' } }).then(({ data }) => setSessoes(data)).catch(() => setSessoes([]));
    axios.get('/api/associados', { params: { opcoes: '1' } })
      .then(({ data }) => {
        setLinhas(data
          .filter((item) => item.ativo && item.recebeCredito)
          .map((item) => ({
            id: item.id,
            nome: item.nome,
            inscricao: item.inscricao,
            sessaoId: item.sessaoId,
            sessao: `${item.ramoNome} · ${item.sessaoNome}`,
            tickets: null,
            valorTotal: 0,
          })));
        setError('');
      })
      .catch((err) => setError(apiError(err, 'Não foi possível carregar os associados.')))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!eventoId) return undefined;
    const controller = new AbortController();
    axios.get('/api/lancamentos/lote', { params: { eventoId }, signal: controller.signal })
      .then(({ data }) => setUsoPorAssociado(new Map(data.map(({ associadoId, usos }) => (
        [String(associadoId), formatUsoCredito(usos)]
      )))))
      .catch((err) => {
        if (!axios.isCancel(err)) {
          setUsoPorAssociado(null);
          setSnackbar({ open: true, message: apiError(err, 'Erro ao carregar o uso dos créditos.'), severity: 'error' });
        }
      });
    return () => controller.abort();
  }, [eventoId, refreshKey]);

  const evento = eventos.find((item) => String(item.id) === String(eventoId)) || null;
  const percentual = evento && Number(evento.percentual) > 0 ? Number(evento.percentual) : percentualGeral;
  const linhasVisiveis = useMemo(
    () => linhas
      .filter((item) => !sessaoId || String(item.sessaoId) === sessaoId)
      .map((item) => ({
        ...item,
        usoCredito: usoPorAssociado ? usoPorAssociado.get(String(item.id)) ?? SEM_LANCAMENTO : '—',
      }))
      .filter((item) => !filtroUso || item.usoCredito === filtroUso),
    [linhas, sessaoId, usoPorAssociado, filtroUso],
  );
  const columns = useMemo(() => [
    { id: 'nome', header: 'Associado', accessor: 'nome' },
    { id: 'inscricao', header: 'Inscrição', accessor: 'inscricao' },
    { id: 'sessao', header: 'Seção', accessor: 'sessao' },
    {
      id: 'tickets',
      header: 'Tickets',
      accessor: 'tickets',
      valueType: 'integer',
      editable: true,
      align: 'right',
      width: 130,
      validateEditValue: (value) => (
        value == null || value === '' || (Number.isInteger(Number(value)) && Number(value) > 0)
          ? null
          : 'Informe um inteiro maior que zero.'
      ),
    },
    {
      id: 'valorTotal',
      header: 'Valor total',
      accessor: 'valorTotal',
      valueType: 'currency',
      editable: true,
      align: 'right',
      width: 160,
      format: (value) => formatCurrency(value || 0),
      textValue: (value) => formatCurrency(value || 0),
    },
    { id: 'usoCredito', header: 'Uso dos créditos do evento', accessor: 'usoCredito', width: 230, ...gridBadge('usoCredito') },
  ], []);

  const confirmar = async () => {
    setError('');
    if (!evento) {
      setError('Selecione o evento.');
      return;
    }
    const itens = linhasVisiveis
      .filter((item) => Number(item.tickets) > 0)
      .map((item) => ({ associadoId: item.id, tickets: Number(item.tickets), valorTotal: dinheiro(item.valorTotal) }));
    if (!itens.length) {
      setError('Informe o número de tickets de ao menos um associado.');
      return;
    }
    const semValor = itens.find((item) => !(item.valorTotal > 0));
    if (semValor) {
      setError('O valor total precisa ser maior que zero para quem tem tickets.');
      return;
    }
    setSaving(true);
    try {
      const { data } = await criarCredito('/api/lancamentos/lote', { eventoId: evento.id, itens });
      setRefreshKey((value) => value + 1);
      setSnackbar({ open: true, message: `${data.length} lançamento(s) registrado(s).`, severity: 'success' });
      const enviados = new Set(itens.map((item) => String(item.associadoId)));
      setLinhas((lista) => lista.map((item) => (
        enviados.has(String(item.id)) ? { ...item, tickets: null, valorTotal: 0 } : item
      )));
    } catch (err) {
      setError(apiError(err, 'Não foi possível lançar os créditos.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <PageShell fillHeight spacing={3}>
      <Box>
        <Typography variant="h1" gutterBottom>Lançamento de créditos</Typography>
        <Typography color="text.secondary">
          Informe os tickets vendidos por associado ativo. O valor total começa em tickets × valor do ticket × percentual de comissão e pode ser ajustado antes de confirmar.
        </Typography>
      </Box>
      {error && <Alert severity="error">{error}</Alert>}
      <FilterContainer>
        <FilterSelect
          label="Evento"
          value={eventoId}
          onChange={(event) => {
            setUsoPorAssociado(null);
            setEventoId(event.target.value);
          }}
          helperText={evento
            ? `${formatDate(evento.data)} · ticket ${formatCurrency(evento.valor)} · comissão ${Number(percentual)}%`
            : 'Cadastre um evento para lançar créditos.'}
          sx={{ flex: '1 1 260px', minWidth: 0 }}
        >
          {eventos.map((item) => (
            <MenuItem key={item.id} value={String(item.id)}>{item.descricao}</MenuItem>
          ))}
        </FilterSelect>
      </FilterContainer>
      {evento && (
        <Alert severity="info">
          {Number(evento.percentual) > 0
            ? `Comissão do evento: ${Number(percentual)}%.`
            : `O evento está com percentual 0. Usando a comissão geral: ${Number(percentual)}%.`}
          {' '}Exemplo: 10 tickets de {formatCurrency(evento.valor)} geram {formatCurrency(creditoDe(10, evento, percentual))}.
        </Alert>
      )}
      <ThreeTonDataGridWithSearch
        gridId="lancamento-lote"
        additionalFilters={{
          activeCount: [sessaoId, filtroUso].filter(Boolean).length,
          onClear: () => { setSessaoId(''); setFiltroUso(''); },
          dialog: {
            title: 'Filtros de lançamento em lote',
            content: (
              <FilterContainer>
                <LancamentoSessaoFilter sessoes={sessoes} sessaoId={sessaoId} onChange={setSessaoId} />
                <LancamentoUsoFilter value={filtroUso} onChange={setFiltroUso} incluirSemLancamento />
              </FilterContainer>
            ),
          },
        }}
        rows={linhasVisiveis}
        columns={columns}
        getRowId={(row) => row.id}
        loading={loading}
        ariaLabel="Lançamento de créditos"
        fillHeight
        editMode="cell"
        permissions={{ canAdd: false, canEdit: false, canDelete: false }}
        onEditingStateChange={({ dirty, pending }) => setCelulaPendente(dirty || pending)}
        onEditCommit={(patch) => {
          setLinhas((lista) => lista.map((item) => {
            if (String(item.id) !== String(patch.rowId)) return item;
            const next = { ...item, ...patch.changes };
            if (Object.prototype.hasOwnProperty.call(patch.changes, 'tickets')) {
              next.valorTotal = creditoDe(patch.changes.tickets, evento, percentual);
            }
            return next;
          }));
        }}
        search={{ 'aria-label': 'Pesquisar associados' }}
      />
      <ThreeTonActionBar>
        <ThreeTonButton action="confirm" onClick={confirmar} disabled={saving || !evento}
          disabledReason={!evento ? 'Selecione um evento.' : undefined} loadingLabel="Lançando…">Confirmar lançamentos</ThreeTonButton>
      </ThreeTonActionBar>
      <Snackbar open={snackbar.open} autoHideDuration={3500} onClose={() => setSnackbar((prev) => ({ ...prev, open: false }))} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
        <Alert severity={snackbar.severity} variant="filled" sx={{ width: '100%' }}>{snackbar.message}</Alert>
      </Snackbar>
    </PageShell>
  );
}
