import { useExclusiveSubmit } from '../ui/unsavedChanges';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import {
  Alert, Button, LinearProgress, MenuItem, Paper, Stack, Table, TableBody, TableCell,
  TableContainer, TableHead, TableRow, TextField, Typography,
} from '@mui/material';
import { FilterContainer, FilterSelect } from 'shared/components/filters';
import DeleteOutlined from '@mui/icons-material/DeleteOutlined';
import EditOutlined from '@mui/icons-material/EditOutlined';
import VisibilityOutlined from '@mui/icons-material/VisibilityOutlined';
import { ThreeTonDataGridWithSearch } from 'shared/components/3TonDataGrid';
import { hasMenu, isDirigente } from '../../auth/accessPolicy';
import { SEM_VINCULO, useBranchSectionFilters, useUserAccessScope } from '../../auth/useBranchSectionFilters';
import { apiError } from '../../api/http';
import useCriarCredito from '../../api/useCriarCredito';
import Dialog, { useDialogForm } from '../Dialog';
import PageShell from '../ui/PageShell';
import BranchSectionSelect from '../ui/BranchSectionSelect';
import DownloadRecibosCredito, { permiteDownloadRecibos } from './DownloadRecibosCredito';
import FiltrosMesAno, { correspondeMesAno } from './FiltrosMesAno';
import DateField from '../ui/DateField';
import InfoBadge, { getInfoBadge, gridBadge } from '../ui/InfoBadge';
import { formatCurrency, formatDate, todayLocalISO } from '../ui/format';
import { useConfirm } from '../ui/ConfirmProvider';
import RecursosDaAtividade from '../caixas/RecursosDaAtividade';

const API = '/api/solicitacoes';
const SITUACOES_SOLICITACAO = ['ABERTA', 'AUTORIZADA', 'REJEITADA', 'BAIXADA', 'CANCELADA', 'ESTORNADA'];
const porNome = ([, a], [, b]) => a.localeCompare(b, 'pt-BR');

export const colunasDocumentos = [
  { id: 'id', header: 'Código', accessor: 'id', valueType: 'integer', width: 100 },
  { id: 'data', header: 'Data', accessor: 'data', valueType: 'date', format: formatDate, width: 120 },
  { id: 'chefeNome', header: 'Chefe de seção', accessor: 'chefeNome' },
  { id: 'atividadeDescricao', header: 'Atividade', accessor: 'atividadeDescricao' },
  { id: 'quantidade', header: 'Associados', accessor: 'quantidade', valueType: 'integer', width: 116 },
  { id: 'valor', header: 'Valor total', accessor: 'valor', valueType: 'currency', format: formatCurrency, align: 'right', width: 140 },
  { id: 'situacao', header: 'Situação', accessor: 'situacao', width: 145, ...gridBadge('situacao') },
];

const colunasItens = [
  { id: 'usar', header: 'Usar', accessor: 'usar', valueType: 'boolean', editable: true, width: 80, searchable: false },
  { id: 'situacao', header: 'Situação', accessor: 'situacao', width: 140, ...gridBadge('disponibilidade') },
  { id: 'nome', header: 'Associado', accessor: 'nome' },
  { id: 'inscricao', header: 'Inscrição', accessor: 'inscricao' },
  { id: 'saldo', header: 'Saldo', accessor: 'saldo', valueType: 'currency', format: formatCurrency, align: 'right' },
  {
    id: 'valor', header: 'Valor a usar', accessor: 'valor', valueType: 'currency', editable: true, width: 160,
    format: formatCurrency, align: 'right',
    validateEditValue: (value, row) => {
      if (Number(value) < 0) return 'Informe um valor igual ou maior que zero.';
      return Number(value) > Number(row.saldo) ? 'O valor não pode passar do saldo.' : null;
    },
  },
];

const formatDateTime = (value) => value && new Date(value).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });

export function DocumentoDetalhe({ doc, exibirUsos = false, rotaRecibos }) {
  const [mensagemRecibo, setMensagemRecibo] = useState(null);
  const exibirAcoes = Boolean(rotaRecibos) && permiteDownloadRecibos(doc);
  return (
    <Stack spacing={2}>
      <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
        <Typography variant="h3">Solicitação: {doc.id}</Typography>
        <InfoBadge value={doc.situacao} context="situacao" />
      </Stack>
      <Stack spacing={0.5}>
        <Typography>Data: <strong>{formatDate(doc.data)}</strong></Typography>
        <Typography>Chefe de Seção: <strong>{doc.chefeNome}</strong></Typography>
        <Typography>Atividade: <strong>{doc.atividadeDescricao}</strong></Typography>
        <Typography>Quantidade de associados: <strong>{doc.quantidade}</strong></Typography>
        <Typography>Valor total: <strong>{formatCurrency(doc.valor)}</strong></Typography>
      </Stack>
      {doc.observacao && <Typography>Observação: <strong>{doc.observacao}</strong></Typography>}
      {doc.decisaoEm && <Typography>Decisão de <strong>{doc.decisor || 'responsável'}</strong> em {formatDateTime(doc.decisaoEm)}</Typography>}
      {doc.motivo && <Typography>Motivo: <strong>{doc.motivo}</strong></Typography>}
      {doc.cancelamentoAtividade && (
        <Alert severity="info">
          Atividade cancelada em {formatDateTime(doc.cancelamentoAtividade.em)}. Motivo do cancelamento{' '}
          <strong>{doc.cancelamentoAtividade.motivo}</strong>
        </Alert>
      )}
      {doc.dataBaixa && (
        <Typography>Baixa {doc.baixaId} em {formatDate(doc.dataBaixa)} · {doc.responsavelBaixa} · {formatDateTime(doc.criadaBaixaEm)}</Typography>
      )}
      {doc.dataEstorno && (
        <Typography>Estorno {doc.estornoId} em {formatDateTime(doc.estornadaEm) || formatDate(doc.dataEstorno)} · {doc.responsavelEstorno}</Typography>
      )}
      {doc.observacaoEstorno && <Typography>Observação do estorno <strong>{doc.observacaoEstorno}</strong></Typography>}
      <TableContainer
        component={Paper}
        variant="outlined"
        role="region"
        aria-label="Lista de associados da solicitação"
        tabIndex={0}
        sx={{
          maxHeight: 'min(360px, 45dvh)', overflow: 'auto',
          '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main' },
          '& .MuiTableCell-root': { px: { xs: 2, sm: 4 } },
          ...(exibirAcoes && { '& .MuiTableCell-root:last-child': { px: 1 } }),
        }}
      >
        <Table stickyHeader size="small" aria-label="Itens da solicitação">
          <TableHead>
            <TableRow>
              <TableCell scope="col">Associado</TableCell>
              <TableCell scope="col">Inscrição</TableCell>
              <TableCell scope="col" align="right" sx={{ whiteSpace: 'nowrap' }}>Valor solicitado</TableCell>
              {exibirAcoes && <TableCell scope="col" align="center">Ações</TableCell>}
            </TableRow>
          </TableHead>
          <TableBody>
            {doc.itens.map((item) => (
              <TableRow key={item.id} hover>
                <TableCell component="th" scope="row" sx={{ overflowWrap: 'anywhere' }}>
                  {item.nome}
                  {exibirUsos && item.usos.filter((uso) => ['CONSUMIDO', 'ESTORNO'].includes(uso.situacao)
                    || (uso.situacao === 'LIBERADO' && (doc.situacao === 'CANCELADA'
                      || (doc.situacao === 'ESTORNADA' && !item.usos.some((parcela) => parcela.usoOrigemId))))).map((uso) => (
                    <Typography key={uso.id} variant="body2" color="text.secondary">
                      {uso.situacao === 'ESTORNO' ? `Estorno da parcela #${uso.usoOrigemId} · `
                        : uso.situacao === 'CONSUMIDO' ? `Consumo #${uso.id} · ` : 'Liberação registrada · '}
                      Lançamento {uso.lancamentoId} · {uso.evento || 'Evento'} · {formatCurrency(uso.valor)}
                    </Typography>
                  ))}
                </TableCell>
                <TableCell sx={{ whiteSpace: 'nowrap' }}>{item.inscricao}</TableCell>
                <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>{formatCurrency(item.valor)}</TableCell>
                {exibirAcoes && (
                  <TableCell align="center">
                    {item.associadoId && item.usos?.some((uso) => uso.situacao === 'CONSUMIDO' && uso.valor > 0) && (
                      <DownloadRecibosCredito doc={doc} rota={rotaRecibos} item={item} onMensagem={setMensagemRecibo} />
                    )}
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
      {mensagemRecibo && (
        <Alert severity={mensagemRecibo.tipo} onClose={() => setMensagemRecibo(null)}>{mensagemRecibo.texto}</Alert>
      )}
    </Stack>
  );
}

function sugerir(saldo, custo) {
  return custo > 0 ? Math.min(saldo, custo) : saldo;
}

function montarLinhas(contexto, atividade, itens) {
  const selecionados = new Map(itens.map((item) => [item.associadoId, item]));
  const rows = contexto.associados.map((item) => {
    const anterior = selecionados.get(item.id);
    selecionados.delete(item.id);
    const jaSolicitou = item.atividadesSolicitadas.includes(atividade.id);
    return {
      ...item, usar: Boolean(anterior), valor: anterior?.valor ?? (jaSolicitou ? 0 : sugerir(item.saldo, atividade.custo)),
      disponivel: !jaSolicitou, situacao: jaSolicitou ? 'Já solicitou' : 'Disponível',
    };
  });
  for (const item of selecionados.values()) {
    rows.push({
      id: item.associadoId, nome: item.nome, inscricao: item.inscricao, saldo: 0,
      situacao: 'Indisponível', disponivel: false, usar: true, valor: item.valor,
    });
  }
  return rows;
}

function Formulario({ doc, chefes, chefeFixo, somenteRamo, onSaved, user }) {
  const criarCredito = useCriarCredito();
  const [chefeId, setChefeId] = useState(String(doc?.chefeId || chefeFixo || (chefes.length === 1 ? chefes[0].id : '')));
  const [atividadeId, setAtividadeId] = useState(String(doc?.atividadeId || ''));
  const [data, setData] = useState(doc?.data || todayLocalISO('America/Sao_Paulo'));
  const [observacao, setObservacao] = useState(doc?.observacao || '');
  const [contexto, setContexto] = useState(null);
  const [grade, setGrade] = useState(null);
  const [erro, setErro] = useState('');
  const [saving, setSaving] = useState(false);
  const { formId, markDirty } = useDialogForm({ submitLabel: 'Gravar', saving });
  const atual = contexto?.chefe.id === Number(chefeId) ? contexto : null;
  const atividade = atual?.atividades.find((row) => row.id === Number(atividadeId));
  const chave = atividade ? `${chefeId}:${atividadeId}` : '';
  const linhas = useMemo(() => {
    if (!atividade) return [];
    if (grade?.chave === chave) return grade.linhas;
    return montarLinhas(atual, atividade, doc?.atividadeId === atividade.id ? doc.itens : []);
  }, [atividade, atual, chave, doc, grade]);
  const selecionadas = linhas.filter((item) => item.usar);
  const disponiveis = linhas.filter((item) => item.disponivel);
  const todosMarcados = disponiveis.length > 0 && disponiveis.every((item) => item.usar);
  const total = selecionadas.reduce((sum, item) => sum + Math.round(Number(item.valor || 0) * 100), 0) / 100;

  useEffect(() => {
    if (!chefeId) return undefined;
    const controller = new AbortController();
    axios.get(somenteRamo ? `${API}/ramo` : `${API}/contexto`, {
      params: { chefeId, documentoId: doc?.id }, signal: controller.signal,
    })
      .then(({ data: dados }) => { if (!controller.signal.aborted) setContexto(dados); })
      .catch((err) => { if (!controller.signal.aborted) setErro(apiError(err, 'Não foi possível carregar a seção.')); });
    return () => controller.abort();
  }, [chefeId, doc?.id, somenteRamo]);

  function alterarLinhas(proximo) {
    markDirty();
    setGrade({ chave, linhas: proximo });
  }

  function alterarChefe(value) {
    markDirty();
    setChefeId(value);
    setAtividadeId('');
    setGrade(null);
    setErro('');
  }

  function editarItem(patch) {
    alterarLinhas(linhas.map((item) => {
      if (String(item.id) !== String(patch.rowId)) return item;
      const next = { ...item, ...patch.changes };
      if ('valor' in patch.changes) next.usar = Number(next.valor) > 0;
      if (patch.changes.usar && !Number(next.valor)) next.valor = sugerir(item.saldo, atividade.custo);
      return next;
    }));
  }

  function alternarTodos() {
    alterarLinhas(linhas.map((item) => item.disponivel ? {
      ...item,
      usar: !todosMarcados,
      valor: Number(item.valor) > 0 ? item.valor : sugerir(item.saldo, atividade.custo),
    } : item));
  }

  const enviarFormulario = useExclusiveSubmit(gravar);
  async function gravar(event) {
    event.preventDefault();
    setErro('');
    if (!atividade || !selecionadas.length) {
      setErro('Selecione a atividade e ao menos um associado com valor positivo.');
      return;
    }
    const invalida = selecionadas.find((item) => !item.disponivel || !(item.valor > 0) || item.valor > item.saldo);
    if (invalida) {
      setErro(`Confira o valor e a disponibilidade de ${invalida.nome}.`);
      return;
    }
    setSaving(true);
    const payload = {
      chefeId, atividadeId, data, observacao,
      itens: selecionadas.map((item) => ({ associadoId: item.id, valor: Number(item.valor) })),
    };
    try {
      if (doc) await axios.put(`${API}/${doc.id}`, payload);
      else await criarCredito(somenteRamo ? `${API}/ramo` : API, payload);
      onSaved();
    } catch (err) {
      setErro(apiError(err, 'Não foi possível gravar a solicitação.'));
      setSaving(false);
    }
  }

  const opcoesChefe = doc && !chefes.some((row) => row.id === doc.chefeId)
    ? [{ id: doc.chefeId, nome: doc.chefeNome }, ...chefes] : chefes;
  return (
    <Stack component="form" id={formId} onSubmit={enviarFormulario} spacing={3} useFlexGap>
      {erro && <Alert severity="error">{erro}</Alert>}
      <Paper component="section" aria-label="Cabeçalho" variant="outlined" sx={{ p: 3 }}>
        <Stack spacing={3}>
          <Stack direction="row" spacing={2} sx={{ alignItems: 'center', flexWrap: 'wrap' }} useFlexGap>
            <Typography variant="h3">{doc ? `Solicitação ${doc.id}` : 'Nova solicitação'}</Typography>
            <InfoBadge value="ABERTA" context="situacao" />
            <Typography sx={{ ml: 'auto', fontWeight: 800 }}>Valor total {formatCurrency(total)}</Typography>
          </Stack>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={4} useFlexGap>
            <DateField label="Data" value={data} onChange={(event) => { markDirty(); setData(event.target.value); }} disabled={saving} required />
            <TextField select label="Chefe de seção" value={chefeId} disabled={saving || Boolean(chefeFixo)} required
              onChange={(event) => alterarChefe(event.target.value)}>
              <MenuItem value="" disabled>Selecione</MenuItem>
              {opcoesChefe.map((row) => <MenuItem key={row.id} value={String(row.id)}>{row.nome}{row.sessaoNome && ` · ${row.sessaoNome}`}</MenuItem>)}
            </TextField>
            <TextField select label="Atividade" value={atividade ? atividadeId : ''} disabled={saving || !atual} required
              onChange={(event) => { markDirty(); setAtividadeId(event.target.value); setGrade(null); }}>
              <MenuItem value="" disabled>Selecione</MenuItem>
              {atual?.atividades.map((row) => <MenuItem key={row.id} value={String(row.id)}>{row.descricao} · {formatCurrency(row.custo)}</MenuItem>)}
            </TextField>
          </Stack>
          <TextField label="Observação" value={observacao} disabled={saving} multiline
            onChange={(event) => { markDirty(); setObservacao(event.target.value); }} />
        </Stack>
      </Paper>
      {atividade && <RecursosDaAtividade key={chave} user={user} atividadeId={atividade.id} secaoId={atual.chefe.sessaoId}
        creditoOrigemId={doc?.atividadeId === atividade.id && doc.chefeId === Number(chefeId) ? doc.id : undefined} />}
      <Typography component="h3" variant="h4">Itens da solicitação</Typography>
      {chefeId && !atual && !erro && <LinearProgress aria-label="Carregando seção" />}
      {atual && !atividade && <Typography color="text.secondary">Selecione uma atividade para listar os associados.</Typography>}
      {atividade && (
        <ThreeTonDataGridWithSearch
          gridId="solicitacao-documento-itens" rows={linhas} columns={colunasItens} getRowId={(row) => row.id}
          ariaLabel="Itens da solicitação" height={380} editMode="cell"
          permissions={{ canAdd: false, canEdit: false, canDelete: false, canEditCells: !saving }}
          canEditCell={(row, col) => !saving && (row.disponivel || (col === 'usar' && row.usar))}
          onEditCommit={editarItem}
          toolbar={(
            <Button type="button" variant="outlined" size="small" disabled={saving || !disponiveis.length} onClick={alternarTodos}>
              {todosMarcados ? 'Desmarcar todos' : 'Marcar todos'}
            </Button>
          )}
          search={{ 'aria-label': 'Pesquisar associados' }}
        />
      )}
    </Stack>
  );
}

export default function SolicitacaoPage(props) {
  const { user, escopo, chave } = useUserAccessScope();
  return <Solicitacoes key={chave} user={user} escopo={escopo} {...props} />;
}

function Solicitacoes({ consultaId, navegacao, user, escopo }) {
  const somenteRamo = isDirigente(user) && !hasMenu(user, 'solicitacoes');
  const temMenu = hasMenu(user, 'solicitacoes', 'solicitacoes-ramo');
  const podeConsultar = temMenu && escopo.valido;
  const podeManter = podeConsultar && !somenteRamo;
  const confirm = useConfirm();
  const [rows, setRows] = useState([]);
  const [chefes, setChefes] = useState([]);
  const [catalogo, setCatalogo] = useState(null);
  const vinculos = useBranchSectionFilters(escopo, catalogo);
  const { secaoId } = vinculos;
  const [atividade, setAtividade] = useState(null);
  const [situacao, setSituacao] = useState('');
  const [mes, setMes] = useState('');
  const [ano, setAno] = useState('');
  const [dialogo, setDialogo] = useState(null);
  const [erro, setErro] = useState('');
  const [mensagem, setMensagem] = useState('');
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const chefeFixo = user?.categoria === 'Chefe de Seção' ? user.associadoId : null;
  const detalhe = useRef(null);
  const [atalho, setAtalho] = useState(null);
  const [repetirId, setRepetirId] = useState(null);
  const podeConsultarDocumento = useCallback((row) => podeConsultar &&
    (user?.categoria !== 'Chefe de Seção' || row.chefeId === chefeFixo), [podeConsultar, user?.categoria, chefeFixo]);
  const podeManterDocumento = (row) => podeManter && podeConsultarDocumento(row) && row.situacao === 'ABERTA';

  const atividades = useMemo(() => {
    const opcoes = new Map();
    for (const row of rows) {
      if (row.atividadeId != null) opcoes.set(String(row.atividadeId), `${row.atividadeDescricao} · #${row.atividadeId}`);
    }
    if (atividade && !opcoes.has(atividade.id)) opcoes.set(atividade.id, atividade.nome);
    return opcoes;
  }, [rows, atividade]);
  const linhas = useMemo(() => rows.filter((row) =>
    (!secaoId || row.sessaoId === secaoId)
    && (!atividade || String(row.atividadeId) === atividade.id)
    && (!situacao || row.situacao === situacao)
    && correspondeMesAno(row.data, mes, ano)), [rows, secaoId, atividade, situacao, mes, ano]);

  useEffect(() => {
    if (!podeConsultar) return undefined;
    const controller = new AbortController();
    setLoading(true);
    axios.get(API, { params: { formato: 'documento', secaoId }, signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setRows(data); })
      .catch((err) => { if (!controller.signal.aborted) setErro(apiError(err, 'Não foi possível consultar as solicitações.')); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [podeConsultar, refresh, secaoId]);

  useEffect(() => {
    if (!podeConsultar) return undefined;
    const controller = new AbortController();
    axios.get('/api/chefes', { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setChefes(data); })
      .catch((err) => { if (!controller.signal.aborted) setErro(apiError(err, 'Não foi possível carregar os chefes.')); });
    if (escopo.podeSelecionar) {
      axios.get(`${API}/opcoes`, { signal: controller.signal })
        .then(({ data }) => { if (!controller.signal.aborted) setCatalogo(data); })
        .catch((err) => { if (!controller.signal.aborted) setErro(apiError(err, 'Não foi possível carregar as seções.')); });
    }
    return () => controller.abort();
  }, [podeConsultar, escopo.podeSelecionar]);

  const carregarDetalhe = useCallback(async (id, modo) => {
    detalhe.current?.abort();
    const controller = new AbortController();
    detalhe.current = controller;
    setErro('');
    setRepetirId(null);
    setDialogo(null);
    try {
      const { data } = await axios.get(`${API}/${id}`, { signal: controller.signal });
      if (controller.signal.aborted) return;
      if (!podeConsultarDocumento(data)) {
        setErro('Você não tem acesso a esta solicitação.');
        return;
      }
      if (modo === 'editar' && data.situacao !== 'ABERTA') {
        setErro('Só uma solicitação aberta pode ser alterada.');
        recarregar();
        return;
      }
      setDialogo({ modo, doc: data });
    } catch (err) {
      if (controller.signal.aborted) return;
      if (modo === 'consulta') setRepetirId(id);
      setErro(apiError(err, 'Não foi possível consultar a solicitação.'));
    }
  }, [podeConsultarDocumento]);

  useEffect(() => {
    const valido = podeConsultar && Number.isInteger(consultaId) && consultaId > 0 && consultaId <= 2147483647;
    setAtalho(valido ? { id: consultaId } : null);
    return () => detalhe.current?.abort();
  }, [consultaId, navegacao, podeConsultar, user?.id]);

  const formularioAberto = dialogo?.modo === 'editar' || dialogo?.modo === 'nova';
  useEffect(() => {
    if (atalho && podeConsultar && !formularioAberto) {
      setAtalho(null);
      carregarDetalhe(atalho.id, 'consulta');
    }
  }, [atalho, podeConsultar, formularioAberto, carregarDetalhe]);

  function abrir(row, modo) {
    if (loading || !podeConsultarDocumento(row) || (modo === 'editar' && !podeManterDocumento(row))) return;
    carregarDetalhe(row.id, modo);
  }

  function atualizado(texto) {
    setDialogo(null);
    setMensagem(texto);
    window.dispatchEvent(new Event('scountas-creditos'));
    recarregar();
  }

  function recarregar() {
    setLoading(true);
    setRefresh((value) => value + 1);
  }

  async function excluir(row) {
    if (loading || !podeManterDocumento(row)) return;
    const ok = await confirm({
      title: `Excluir solicitação ${row.id}`,
      message: `Os créditos reservados de ${formatCurrency(row.valor)} serão liberados.`, confirmLabel: 'Excluir',
    });
    if (!ok) return;
    try {
      await axios.delete(`${API}/${row.id}`, { params: { formato: 'documento' } });
      atualizado('Solicitação excluída e reservas liberadas.');
    } catch (err) {
      setErro(apiError(err, 'Não foi possível excluir a solicitação.'));
      if ([404, 409].includes(err.response?.status)) recarregar();
    }
  }

  const acoes = podeConsultar ? [{
    id: 'consultar', kind: 'view', label: 'Consultar detalhes', primary: true, placement: 'toolbar',
    icon: <VisibilityOutlined fontSize="small" />, visible: podeConsultarDocumento,
    onExecute: (row) => abrir(row, 'consulta'),
  }] : [];
  if (podeManter) {
    acoes.push(
      { id: 'editar', kind: 'edit', label: 'Alterar', placement: 'toolbar', icon: <EditOutlined fontSize="small" />,
        visible: podeManterDocumento, onExecute: (row) => abrir(row, 'editar') },
      { id: 'excluir', kind: 'delete', label: 'Excluir', placement: 'toolbar', icon: <DeleteOutlined fontSize="small" />,
        visible: podeManterDocumento, onExecute: excluir },
    );
  }
  const dialogoPermitido = dialogo && (dialogo.modo === 'nova' ? podeConsultar
    : dialogo.modo === 'editar' ? podeManterDocumento(dialogo.doc) : podeConsultarDocumento(dialogo.doc));

  return (
    <PageShell fillHeight spacing={3}>
      <Typography variant="h1">Solicitação de créditos</Typography>
      {erro && <Alert severity="error" action={repetirId && <Button onClick={() => carregarDetalhe(repetirId, 'consulta')}>
        Tentar novamente
      </Button>}>{erro}</Alert>}
      {mensagem && <Alert severity="success" onClose={() => setMensagem('')}>{mensagem}</Alert>}
      <ThreeTonDataGridWithSearch
        gridId="solicitacoes-documentos" rows={podeConsultar ? linhas : []} columns={colunasDocumentos}
        additionalFilters={temMenu ? {
          activeCount: [!vinculos.fixo && secaoId, atividade, situacao, mes || ano].filter(Boolean).length,
          onClear: () => { vinculos.limpar(); setAtividade(null); setSituacao(''); setMes(''); setAno(''); },
          disabled: !podeConsultar,
          dialog: {
            title: 'Filtros de solicitações de créditos',
            content: (
              <FilterContainer>
                <BranchSectionSelect label="Seção" todos="Todas" value={secaoId} fixo={vinculos.fixo}
                  options={vinculos.secoes.map((secao) => ({ ...secao, nome: secao.ramoNome ? `${secao.ramoNome} · ${secao.nome}` : secao.nome }))}
                  onChange={vinculos.alterarSecao} sx={{ flex: { xs: '1 1 145px', sm: '1 1 220px' } }} />
                <FilterSelect label="Atividade" value={atividade?.id || ''} sx={{ flex: { xs: '1 1 145px', sm: '1 1 240px' } }}
                  onChange={(event) => {
                    const id = event.target.value;
                    setAtividade(id ? { id, nome: atividades.get(id) } : null);
                  }}>
                  <MenuItem value="">Todas</MenuItem>
                  {[...atividades].sort(porNome).map(([id, nome]) => <MenuItem key={id} value={id}>{nome}</MenuItem>)}
                </FilterSelect>
                <FilterSelect label="Situação" value={situacao} onChange={(event) => setSituacao(event.target.value)}
                  sx={{ flex: { xs: '1 1 120px', sm: '0 1 180px' } }}>
                  <MenuItem value="">Todas</MenuItem>
                  {SITUACOES_SOLICITACAO.map((valor) => <MenuItem key={valor} value={valor}>{getInfoBadge(valor, 'situacao')[0]}</MenuItem>)}
                </FilterSelect>
                <FiltrosMesAno datas={rows.map((row) => row.data)} mes={mes} ano={ano} onMesChange={setMes} onAnoChange={setAno} />
              </FilterContainer>
            ),
          },
        } : undefined}
        getRowId={(row) => row.id} loading={podeConsultar && loading}
        ariaLabel="Solicitações de créditos" fillHeight
        emptyMessage={escopo.valido ? undefined : SEM_VINCULO}
        permissions={{ canAdd: false, canEdit: false, canDelete: false }}
        toolbarStart={
          <Button size="small" variant="contained" disabled={!podeConsultar || !chefes.length}
            onClick={() => setDialogo({ modo: 'nova' })}>
            Nova solicitação
          </Button>
        }
        rowActions={acoes}
        search={{ 'aria-label': 'Pesquisar solicitações' }}
      />
      <Dialog key={dialogo?.modo || 'fechado'} isOpen={Boolean(dialogoPermitido)} onClose={() => setDialogo(null)} maxWidth="lg"
        title={dialogo?.modo === 'consulta' ? 'Consultar solicitação' : dialogo?.modo === 'editar' ? 'Editar solicitação' : 'Nova solicitação'}>
        {atalho && formularioAberto && <Alert severity="info">A solicitação do aviso será aberta quando você concluir ou fechar este formulário.</Alert>}
        {dialogo?.modo === 'consulta'
          ? <Stack spacing={3}>
            <RecursosDaAtividade user={user} atividadeId={dialogo.doc.atividadeId} secaoId={dialogo.doc.sessaoId} creditoOrigemId={dialogo.doc.id} />
            <DocumentoDetalhe doc={dialogo.doc} rotaRecibos={API} />
            <DownloadRecibosCredito doc={dialogo.doc} rota={API} />
          </Stack>
          : dialogo && (
            <Formulario doc={dialogo.doc} chefes={chefes} chefeFixo={chefeFixo} somenteRamo={somenteRamo} user={user}
              onSaved={() => atualizado('Solicitação gravada.')} />
          )}
      </Dialog>
    </PageShell>
  );
}
