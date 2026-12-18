import React, { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { ThreeTonActionBar } from 'shared/components/ThreeTonActionBar';
import { ThreeTonButton } from 'shared/components/ThreeTonButton';
import { useExclusiveSubmit, useUnsavedChanges } from '../ui/unsavedChanges';
import { createPortal } from 'react-dom';
import axios from 'axios';
import {
  Alert, Box, Button, Dialog, DialogContent, DialogTitle,
  LinearProgress, Paper, Stack, Tab, Tabs, TextField, Typography,
} from '@mui/material';
import RefreshIcon from '@mui/icons-material/Refresh';
import TuneIcon from '@mui/icons-material/Tune';
import PrintIcon from '@mui/icons-material/Print';
import { ThreeTonDataGrid } from 'shared/components/3TonDataGrid';
import { FilterContainer } from 'shared/components/filters';
import { apiError } from '../../api/http';
import { useAuth } from '../../auth/AuthContext';
import { hasMenu, isDirigente } from '../../auth/accessPolicy';
import CabecalhoRelatorio from '../relatorio/CabecalhoRelatorio';
import PageShell from '../ui/PageShell';
import toGridColumns from '../ui/toGridColumns';
import CaixaIndicadores from '../caixas/CaixaIndicadores';
import { API as prestacaoApi, ROTA as prestacaoRota } from '../prestacao/prestacaoUi';
import { API as autorizacaoApi, CAMINHO as autorizacaoRota } from '../autorizacoes/autorizacaoUi';
import {
  DashboardFilters, Field, MetricGroup, OverviewSection,
  badgeByKind, columns, filtersInitial, fmt, prioridades, titles,
} from './DashboardViews';

const endpoint = '/api/dashboard';
const empty = [];
const readonly = { canAdd: false, canDelete: false, canEdit: false };
const baseQuery = { page: 1, pageSize: 25, sorting: [], filters: [] };
const renderColumns = (spec) => toGridColumns(spec.map(([key, label, kind]) => ({
  key, label,
  badge: key === 'categoria' ? 'categoria' : badgeByKind[kind],
  sortType: kind === 'date' ? 'date' : ['money', 'number', 'percent'].includes(kind) ? 'number' : 'text',
  align: ['money', 'number', 'percent'].includes(kind) ? 'right' : 'left',
  render: kind ? (row) => fmt(row[key], kind) : undefined,
})));
const resourceName = { associados: 'Associado', eventos: 'Evento', solicitacoes: 'Solicitação', baixas: 'Operação' };

function useDashboardData(path, params, version) {
  const [state, setState] = useState({});
  const serialized = new URLSearchParams(params).toString();
  const key = path ? path + '?' + serialized : '';
  useEffect(() => {
    if (!key) return undefined;
    const controller = new AbortController();
    setState((current) => ({ key, loading: true, data: current.key === key ? current.data : undefined }));
    axios.get(key, { signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) setState({ key, data });
    }).catch((error) => {
      if (!controller.signal.aborted) setState({ key, error: apiError(error, 'Não foi possível consultar o dashboard.') });
    });
    return () => controller.abort();
  }, [key, version]);

  return key && state.key === key ? state : { loading: Boolean(key) };
}

function usePrint() {
  const [report, setReport] = useState(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!report || !ready) return undefined;
    const id = setTimeout(() => {
      document.body.classList.add('imprimindo-relatorio');
      try { window.print(); } finally {
        document.body.classList.remove('imprimindo-relatorio');
        setReport(null);
        setReady(false);
        setBusy(false);
      }
    }, 0);
    return () => clearTimeout(id);
  }, [report, ready]);

  async function print(load) {
    setBusy(true);
    setError('');
    try {
      setReport(await load());
    } catch (err) {
      setError(apiError(err, 'Não foi possível preparar o relatório.'));
      setBusy(false);
    }
  }
  return { report, busy, error, print, setReady };
}

function PrintReport({ title, description, sections, onReady }) {
  return createPortal(
    <Box sx={{ display: 'none', '@media print': { display: 'block' } }}>
      <div className="relatorio-print">
        <CabecalhoRelatorio titulo={title} onReady={onReady} />
        <p>{description}</p>
        {sections.map(({ title: heading, spec, rows }) => (
          <React.Fragment key={heading}>
            <h3>{heading}</h3>
            <table>
              <thead><tr>{spec.map(([key, label]) => <th key={key}>{label}</th>)}</tr></thead>
              <tbody>
                {rows.map((row) => <tr key={row.id}>
                  {spec.map(([key, , kind]) => <td key={key}>{fmt(row[key], kind)}</td>)}
                </tr>)}
              </tbody>
            </table>
            {!rows.length && <p>Nenhum registro no recorte de {title.toLowerCase()}.</p>}
          </React.Fragment>
        ))}
      </div>
    </Box>, document.body
  );
}

function FiltersDescription({ params }) {
  const dateLabel = params.de || params.ate
    ? [params.de ? fmt(params.de, 'date') : 'Início do histórico', params.ate ? fmt(params.ate, 'date') : 'Sem data final'].join(' a ')
    : params.ano ? 'Ano ' + params.ano : 'Todo o histórico';
  return dateLabel + (params.ano && (params.de || params.ate) ? ' · ano ' + params.ano : '') +
    ' · ' + (params.perspectiva === 'operacional' ? 'Perspectiva operacional' : 'Perspectiva histórica');
}

function sectionColumns(resource, params) {
  return columns[resource].filter(([field]) => field !== 'parcela_evento' || params.evento);
}

function DataTable({ resource, params, version, onOpen, priority, onPriorityChange, filterForm }) {
  const [query, setQuery] = useState(baseQuery);
  const [draft, setDraft] = useState('');
  const [search, setSearch] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterId = useId();
  const resetPage = () => setQuery((current) => current.page === 1 ? current : { ...current, page: 1 });
  const { de, ate, ano, ativo, perspectiva, ...criteria } = params;
  const activeCount = [de || ate || ano, perspectiva !== filtersInitial.perspectiva,
    perspectiva !== 'operacional' && ativo, ...Object.values(criteria), priority].filter(Boolean).length;
  const sorting = query.sorting[0];
  const request = {
    ...params, busca: search, pagina: query.page - 1, tamanho: query.pageSize,
    ...(sorting && { ordenar: sorting.columnId, direcao: sorting.direction }),
    ...(priority && { prioridade: priority }),
  };
  const state = useDashboardData(endpoint + '/' + resource, request, version);
  const print = usePrint();
  const spec = useMemo(() => sectionColumns(resource, params), [resource, params]);
  const rowOpen = useCallback((row) => {
    if (resource === 'alertas') onOpen(row.recurso, row.registro);
    else onOpen(resource, row.id);
  }, [onOpen, resource]);
  const visibleColumns = useMemo(() => {
    const linkColumn = resource === 'alertas' ? 'tipo' : spec[0][0];
    return renderColumns(spec).map((col) => {
      if (col.id !== linkColumn) return col;
      return {
        ...col,
        format: (value, row) => <Button size="small" sx={{ px: 0, minWidth: 0, textAlign: 'left' }}
          onClick={(event) => { event.stopPropagation(); rowOpen(row); }}>
          {col.textValue?.(value, row) || String(value ?? row.id)}
        </Button>,
      };
    });
  }, [rowOpen, spec, resource]);
  const loadAll = async (signal) => {
    const response = await axios.get(endpoint + '/' + resource, { params: { ...request, exportar: 'sim' }, signal });
    return response.data.linhas;
  };
  return (
    <Paper variant="outlined" sx={{ minWidth: 0, p: { xs: 2, sm: 4 } }}>
      <Stack spacing={3} useFlexGap>
        <FilterContainer>
          <FilterContainer component="form" onSubmit={(event) => {
            event.preventDefault();
            setSearch(draft.trim());
            setQuery((value) => ({ ...value, page: 1 }));
          }} sx={{ flex: '1 1 300px', maxWidth: 470 }}>
            <Field label={resource === 'associados' ? 'Pesquisar pelo nome' : 'Pesquisar registros'} value={draft}
              onChange={setDraft} sx={{ flex: '1 1 150px' }} />
            <Button type="submit" size="small">Pesquisar</Button>
          </FilterContainer>
          {search && <Button size="small" onClick={() => { setDraft(''); setSearch(''); setQuery((value) => ({ ...value, page: 1 })); }}>Limpar busca</Button>}
          {resource === 'associados' && (
            <Box sx={{ flex: { sm: '0 1 220px' }, minWidth: 0 }}>
              <Field label="Ordenar associados por" value={sorting ? sorting.columnId + ':' + sorting.direction : 'disponivel:desc'}
                options={[
                  { id: 'disponivel:desc', nome: 'Maior saldo disponível' }, { id: 'gerado:desc', nome: 'Maior crédito gerado' },
                  { id: 'utilizado:desc', nome: 'Maior valor utilizado' }, { id: 'reservado:desc', nome: 'Maior valor reservado' },
                  { id: 'ultima_movimentacao:asc', nome: 'Movimentação mais antiga' },
                  ...(sorting && !['disponivel:desc','gerado:desc','utilizado:desc','reservado:desc','ultima_movimentacao:asc'].includes(sorting.columnId + ':' + sorting.direction) ?
                    [{ id: sorting.columnId + ':' + sorting.direction, nome: 'Ordenação da tabela' }] : []),
                ]}
                onChange={(value) => {
                  const [columnId, direction] = value.split(':');
                  setQuery((current) => ({ ...current, page: 1, sorting: [{ columnId, direction }] }));
                }} />
            </Box>
          )}
        </FilterContainer>
        {resource === 'alertas' && state.data &&
          <Typography variant="body2" color="text.secondary">Identificados em {fmt(state.data.identificado_em, 'date')}. Use Abrir registro para conferir a origem.</Typography>}
        {state.error && <Alert severity="error">{state.error}</Alert>}
        {print.error && <Alert severity="error">{print.error}</Alert>}
        <ThreeTonDataGrid gridId={'dashboard-' + resource} rows={state.data?.linhas || empty} columns={visibleColumns}
          ariaLabel={titles[resource]} getRowId={(row) => row.id} permissions={readonly} autoHeight
          dataMode="server" filterMode="disabled" enableGrouping={false} multiSort={false}
          queryState={query} onQueryStateChange={setQuery} totalRows={state.data?.total || 0}
          loading={state.loading} onRowActivate={rowOpen}
          additionalFilters={{
            activeCount, disabled: !filterForm.options, open: filtersOpen, dialogId: filterId,
            onOpen: () => setFiltersOpen(true),
            onClear: () => { filterForm.reset(); if (priority) onPriorityChange(''); },
          }}
          toolbar={<Button size="small" startIcon={<PrintIcon />} disabled={!state.data?.total || state.loading || print.busy}
            onClick={() => print.print(async () => [{ title: titles[resource], spec, rows: await loadAll() }])}>
            Imprimir / PDF
          </Button>}
          rowActions={[{ id: 'abrir', label: 'Abrir registro', onExecute: rowOpen }]}
          emptyMessage="Nenhum registro no recorte."
          exportFileName={'scountas-' + resource}
          loadAllRowsForExport={({ signal }) => loadAll(signal)} />
        {filtersOpen && <Dialog open fullWidth maxWidth="md" onClose={() => setFiltersOpen(false)}
          aria-labelledby={`${filterId}-title`} slotProps={{ paper: { id: filterId } }}>
          <DialogTitle id={`${filterId}-title`}>Filtros do dashboard</DialogTitle>
          <DialogContent dividers>
            <Stack spacing={4} useFlexGap>
              {resource === 'alertas' && <Field label="Prioridade" value={priority}
                onChange={(value) => { onPriorityChange(value); resetPage(); }}
                options={[{ id: '', nome: 'Todas' }, ...Object.entries(prioridades).map(([id, [nome]]) => ({ id, nome }))]} />}
              <DashboardFilters {...filterForm} reset={undefined} inDialog
                apply={() => { filterForm.apply(); resetPage(); setFiltersOpen(false); }} />
            </Stack>
          </DialogContent>
          <ThreeTonActionBar><ThreeTonButton action="close" onClick={() => setFiltersOpen(false)} /></ThreeTonActionBar>
        </Dialog>}
        {print.report && <PrintReport title={titles[resource]} description={<FiltersDescription params={params} />}
          sections={print.report} onReady={print.setReady} />}
      </Stack>
    </Paper>
  );
}

function PagedDetail({ parentResource, resource, title, data, page, onPage, onOpen }) {
  const gridColumns = useMemo(() => renderColumns(columns[resource]), [resource]);
  if (!data.total) return null;
  return (
    <Stack spacing={0.75}>
      <Typography variant="h6">{title}</Typography>
      <ThreeTonDataGrid gridId={`dashboard-detalhe-${parentResource}-${resource}`} rows={data.linhas} columns={gridColumns}
        ariaLabel={title} getRowId={(row) => row.id} permissions={readonly} height={310} showToolbar={false}
        pagination={false} enableGrouping={false} filterMode="disabled"
        onRowActivate={onOpen} rowActions={onOpen ? [{ id: 'abrir', label: 'Abrir registro', onExecute: onOpen }] : []} />
      {data.total > 50 && <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
        <Button disabled={!page} onClick={() => onPage(page - 1)}>Anterior</Button>
        <Typography variant="caption">Página {page + 1} de {Math.ceil(data.total / 50)}</Typography>
        <Button disabled={(page + 1) * 50 >= data.total} onClick={() => onPage(page + 1)}>Próxima</Button>
      </Stack>}
    </Stack>
  );
}

const detailSections = {
  associados: [['lancamentos', 'Lançamentos do associado'], ['solicitacoes', 'Solicitações do associado']],
  eventos: [['lancamentos', 'Lançamentos do evento']],
  solicitacoes: [['usos', 'Alocações vinculadas']],
  baixas: [['solicitacoes', 'Solicitações contempladas'], ['usos', 'Alocações dos créditos']],
};

function RecordDialog({ target, params, version, onClose, onOpen, gestor }) {
  const { resource, id } = target;
  const [page, setPage] = useState([0, 0]);
  const path = endpoint + '/' + resource + '/' + id;
  const detailParams = target.full ? {} : params;
  const response = useDashboardData(path, { ...detailParams, primeira: page[0], segunda: page[1] }, version);
  const printer = usePrint();
  const record = response.data?.registro;
  const title = resourceName[resource] + ' #' + id + (record?.nome ? ' · ' + record.nome : '');
  const activeSections = detailSections[resource];
  const fullLink = (type, id) => onOpen(type, id, true);
  const sectionData = (data, index) => data[index === 0 ? 'primeira' : 'segunda'];
  const fields = sectionColumns(resource, params);
  const visibleFields = fields.filter(([key]) => key !== 'id');
  const move = (column, value) => setPage((current) => current.map((number, index) => index === column ? value : number));
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="lg" aria-labelledby="dashboard-record-title">
      <DialogTitle id="dashboard-record-title">{title}</DialogTitle>
      <DialogContent dividers>
        {response.loading && <LinearProgress />}
        {response.error && <Alert severity="error">{response.error}</Alert>}
        {printer.error && <Alert severity="error">{printer.error}</Alert>}
        {!!record && (
          <Stack spacing={2}>
            <Box component="dl" sx={{ display: 'grid', gap: 1.5, m: 0,
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%,145px), 1fr))' }}>
              {visibleFields.map(([key, label, kind]) => <Box key={key}>
                <Typography component="dt" variant="caption" color="text.secondary">{label}</Typography>
                <Typography component="dd" variant="body2" sx={{ m: 0, fontWeight: 700 }}>{fmt(record[key], kind)}</Typography>
              </Box>)}
            </Box>
            {record.observacao && <Typography variant="body2">Observações · {record.observacao}</Typography>}
            {gestor && (record.baixa_id || record.origem || record.estorno_id) && <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
              {(record.baixa_id || record.origem) && <Button size="small" onClick={() => fullLink('baixas', record.baixa_id || record.origem)}>
                Abrir baixa #{record.baixa_id || record.origem}
              </Button>}
              {record.estorno_id && <Button size="small" onClick={() => fullLink('baixas', record.estorno_id)}>Abrir estorno #{record.estorno_id}</Button>}
            </Stack>}
            {record.tipo === 'ESTORNO' || record.situacao === 'ESTORNADA' ? <Alert severity="info">
              Usos liberados podem incluir realocações anteriores. A composição original por evento pode estar incompleta.
            </Alert> : null}
            {resource === 'associados' && !target.full && <Button sx={{ alignSelf: 'flex-start' }} size="small" onClick={() => fullLink(resource, id)}>Abrir extrato completo</Button>}
            {activeSections.map(([type, label], index) => {
              const data = sectionData(response.data, index);
              if (!data.total) return null;
              return <PagedDetail key={type} parentResource={resource} resource={type} title={label} data={data} page={page[index]}
                onPage={(value) => move(index, value)} onOpen={type === 'solicitacoes' ? (row) => fullLink(type, row.id) : undefined} />;
            })}
            {resource === 'associados' && target.full && <Typography variant="caption" color="text.secondary">
              As solicitações vinculadas a baixas ou estornos abrem o histórico da operação.
            </Typography>}
            {printer.report && <PrintReport title={title} description={target.full ? 'Histórico integral do registro' : <FiltersDescription params={params} />}
              sections={printer.report} onReady={printer.setReady} />}
          </Stack>
        )}
      </DialogContent>
      <ThreeTonActionBar>
        <ThreeTonButton action="print" loading={printer.busy} disabled={!record || response.loading}
          onClick={() => printer.print(async () => {
            const { data } = await axios.get(path, { params: { ...detailParams, relatorio: 'sim' } });
            return [{ title: 'Identificação', spec: fields, rows: [data.registro] },
              ...activeSections.map(([type, heading], index) => ({ title: heading, spec: columns[type], rows: sectionData(data, index).linhas }))];
          })}>Imprimir / PDF</ThreeTonButton>
        <ThreeTonButton action="close" onClick={onClose} />
      </ThreeTonActionBar>
    </Dialog>
  );
}

function LimitsDialog({ onClose, onSave }) {
  const response = useDashboardData(endpoint + '/limites', {}, 0);
  const [form, setForm] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const values = { ...response.data, ...form };
  const dirty = Object.keys(form).some((key) => String(form[key] ?? '') !== String(response.data?.[key] ?? ''));
  const leave = useUnsavedChanges({ dirty, busy, onLeave: onClose });
  const submit = useExclusiveSubmit(save);
  async function save(event) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      await axios.put(endpoint + '/limites', values);
      onSave();
    } catch (err) {
      setError(apiError(err, 'Não foi possível salvar os limites.'));
      setBusy(false);
    }
  }
  return (
    <Dialog open onClose={leave} fullWidth maxWidth="xs" aria-labelledby="dashboard-limits-title">
      <Box component="form" onSubmit={submit}>
        <DialogTitle id="dashboard-limits-title">Limites dos alertas</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2} sx={{ mt: 0.5 }}>
            {response.loading && <LinearProgress />}
            {(error || response.error) && <Alert severity="error">{error || response.error}</Alert>}
            <TextField size="small" fullWidth label="Antiguidade em dias" type="number" required value={values.dias ?? ''}
              disabled={!response.data || busy} onChange={(event) => setForm({ ...form, dias: event.target.value })}
              helperText="Solicitações abertas que atingiram este limite."
              slotProps={{ htmlInput: { min: 1, max: 3650, step: 1 } }} />
            <TextField size="small" fullWidth label="Janela de baixas recentes em dias" type="number" required value={values.recentes ?? ''}
              disabled={!response.data || busy} onChange={(event) => setForm({ ...form, recentes: event.target.value })}
              helperText="Inclui o dia atual."
              slotProps={{ htmlInput: { min: 1, max: 3650, step: 1 } }} />
            <TextField size="small" fullWidth label="Saldo elevado em reais" value={values.saldo ?? ''} disabled={!response.data || busy}
              onChange={(event) => setForm({ ...form, saldo: event.target.value })}
              helperText="Saldo disponível para quem nunca solicitou. Vazio desativa este alerta."
              slotProps={{ htmlInput: { inputMode: 'decimal' } }} />
          </Stack>
        </DialogContent>
        <ThreeTonActionBar>
          <ThreeTonButton action="save" type="submit" loading={busy} disabled={!response.data} saveShortcut>Salvar limites</ThreeTonButton>
          <ThreeTonButton action="cancel" onClick={leave} disabled={busy} />
        </ThreeTonActionBar>
      </Box>
    </Dialog>
  );
}

function IndicadoresPrestacao({ version, navegar }) {
  const { data, loading, error } = useDashboardData(prestacaoApi + '/indicadores', {}, version);
  const abrir = (filtro = '') => () => navegar(prestacaoRota + filtro);
  return <Stack spacing={1.5}>
    <Typography variant="h2">Prestação de contas de atividades</Typography>
    {loading && <LinearProgress aria-label="Carregando prestações de contas" />}
    {error && <Alert severity="error">{error}</Alert>}
    {data && <MetricGroup items={[
      { label: 'Em elaboração', value: data.rascunhos ?? 0, kind: 'number', onClick: abrir('?situacao=RASCUNHO') },
      { label: 'Aguardando análise', value: data.abertas, kind: 'number', onClick: abrir('?situacao=ABERTA') },
      { label: 'Rejeitadas', value: data.rejeitadas, kind: 'number', onClick: abrir('?situacao=REJEITADA') },
      { label: 'Aprovadas', value: data.aprovadas, kind: 'number', onClick: abrir('?situacao=APROVADA') },
      { label: 'Receitas aprovadas', value: data.receitas / 100, onClick: abrir('?situacao=APROVADA') },
      { label: 'Despesas aprovadas', value: data.despesas / 100, onClick: abrir('?situacao=APROVADA') },
      { label: 'Regularizações pendentes', value: data.pendentes, kind: 'number', onClick: abrir('?regularizacao=PENDENTE') },
    ]} />}
  </Stack>;
}

function PendenciasAutorizacoes({ version, navegar }) {
  const { data } = useDashboardData(autorizacaoApi + '/pendencias-ajustes', {}, version);
  const itens = [
    { label: 'Devolvidas para ajustes', value: data?.devolvidas, filtro: 'situacao=DEVOLVIDA_PARA_AJUSTES' },
    { label: 'Reenviadas aguardando análise', value: data?.reenviadas, filtro: 'reenviadas=1' },
  ].filter(({ value }) => value > 0);
  if (!itens.length) return null;
  return <Stack spacing={1.5}>
    <Typography variant="h2">Pendências nas autorizações de atividade</Typography>
    <MetricGroup items={itens.map(({ label, value, filtro }) => ({ label, value, kind: 'number',
      onClick: () => navegar(`${autorizacaoRota}?minhasPendencias=1&${filtro}`) }))} />
  </Stack>;
}

export default function DashboardPage({ navegar }) {
  const { user } = useAuth();
  const [tab, setTab] = useState('resumo');
  const [draft, setDraft] = useState(filtersInitial);
  const [params, setParams] = useState(filtersInitial);
  const [version, setVersion] = useState(0);
  const [target, setTarget] = useState(null);
  const [settings, setSettings] = useState(false);
  const [notice, setNotice] = useState('');
  const [priority, setPriority] = useState('');
  const [expanded, setExpanded] = useState(true);
  const options = useDashboardData(endpoint + '/filtros', {}, version);
  const overview = useDashboardData(endpoint + '/resumo', params, version);
  const summary = overview.data;
  const gestor = summary?.gestor ?? options.data?.gestor;
  const podeConfigurar = isDirigente(user) ? hasMenu(user, 'configuracoes') : options.data?.podeConfigurar;
  const tabs = gestor ? Object.keys(titles) : ['resumo', 'solicitacoes', 'alertas'];
  if (hasMenu(user, 'caixas-posicao')) tabs.push('caixas');
  const open = useCallback((resource, id, full = false) => setTarget({ resource, id, full }), []);
  const refresh = () => setVersion((value) => value + 1);
  const filterKey = JSON.stringify(params);
  const filterForm = {
    options: options.data, values: draft, dirty: JSON.stringify(draft) !== filterKey,
    change: (name, value) => setDraft((current) => ({ ...current, [name]: value })),
    reset: () => { setDraft(filtersInitial); setParams(filtersInitial); },
    apply: () => setParams(draft),
  };
  return (
    <PageShell>
      <Stack spacing={tab === 'resumo' ? 2.5 : 2} useFlexGap>
        <Stack direction={{ xs: 'column', sm: 'row' }} sx={{ justifyContent: 'space-between', alignItems: { sm: 'flex-start' }, gap: 1.5 }}>
          <Box>
            <Typography component="h1" variant="h4" sx={{ fontWeight: 800 }}>Dashboard gerencial</Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
              <FiltersDescription params={params} /> · {user?.nome}
            </Typography>
            {summary && <Typography variant="caption" color="text.secondary">
              Atualizado em {new Date(summary.atualizado_em).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}
            </Typography>}
          </Box>
          <Stack direction="row" sx={{ gap: 0.75, flexWrap: 'wrap' }}>
            <Button size="small" startIcon={<RefreshIcon />} onClick={refresh}>Atualizar</Button>
            {tab === 'resumo' && <Button size="small" onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>{expanded ? 'Recolher filtros' : 'Mostrar filtros'}</Button>}
            {podeConfigurar && <Button size="small" startIcon={<TuneIcon />} onClick={() => setSettings(true)}>Limites dos alertas</Button>}
          </Stack>
        </Stack>
        {(overview.error || options.error) && <Alert severity="error">{overview.error || options.error}</Alert>}
        {notice && <Alert severity="success" onClose={() => setNotice('')}>{notice}</Alert>}
        {tab === 'resumo' && expanded && options.data && <DashboardFilters {...filterForm} />}
        {overview.loading && <LinearProgress aria-label="Carregando indicadores" />}
        {params.evento && ['resumo','solicitacoes','baixas'].includes(tab) && <Alert severity="info">
          As solicitações exibem o valor integral e a parcela atribuível ao evento. A composição de baixas estornadas pode estar indisponível.
        </Alert>}
        <Paper variant="outlined" sx={{ overflow: 'hidden', flexShrink: 0 }}>
          <Tabs value={tab} onChange={(_, value) => setTab(value)} variant="scrollable" scrollButtons="auto" aria-label="Seções do dashboard">
            {tabs.map((key) => <Tab key={key} id={'dashboard-tab-' + key} aria-controls="dashboard-section" label={key === 'caixas' ? 'Caixas coletivos' : titles[key]} value={key} />)}
          </Tabs>
        </Paper>
        <Stack id="dashboard-section" role="tabpanel" aria-labelledby={'dashboard-tab-' + tab} spacing={2}
          useFlexGap>
          {tab === 'caixas' && <CaixaIndicadores revisao={version} navegar={navegar} />}
          {tab !== 'caixas' && summary && <OverviewSection summary={summary} resource={tab} filters={params} go={setTab} open={open} />}
          {tab === 'resumo' && hasMenu(user, 'prestacao-contas') && <IndicadoresPrestacao version={version} navegar={navegar} />}
          {tab === 'resumo' && hasMenu(user, 'autorizacoes-atividades') && <PendenciasAutorizacoes version={version} navegar={navegar} />}
          {tab !== 'caixas' && tab !== 'resumo' && (gestor || ['solicitacoes', 'alertas'].includes(tab)) &&
            <DataTable key={tab} resource={tab} params={params} filterForm={filterForm}
              version={version} onOpen={open} priority={tab === 'alertas' ? priority : ''} onPriorityChange={setPriority} />}
        </Stack>
      </Stack>
      {target && <RecordDialog key={target.resource + target.id + target.full}
        target={target} params={params} version={version} gestor={gestor} onOpen={open} onClose={() => setTarget(null)} />}
      {settings && podeConfigurar && <LimitsDialog onClose={() => setSettings(false)} onSave={() => {
        setSettings(false);
        setNotice('Limites dos alertas atualizados.');
        refresh();
      }} />}
    </PageShell>
  );
}
