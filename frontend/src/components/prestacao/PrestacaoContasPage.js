import { ThreeTonActionBar } from 'shared/components/ThreeTonActionBar';
import { ThreeTonButton } from 'shared/components/ThreeTonButton';
import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import {
  Alert, Box, Button, Checkbox, Dialog, DialogContent, DialogTitle, FormControlLabel, LinearProgress, Snackbar,
  ToggleButton, Typography,
} from '@mui/material';
import CheckCircleOutlined from '@mui/icons-material/CheckCircleOutlined';
import EditOutlined from '@mui/icons-material/EditOutlined';
import HighlightOff from '@mui/icons-material/HighlightOff';
import HistoryOutlined from '@mui/icons-material/HistoryOutlined';
import PictureAsPdfOutlined from '@mui/icons-material/PictureAsPdfOutlined';
import VisibilityOutlined from '@mui/icons-material/VisibilityOutlined';
import { ThreeTonDataGridWithSearch } from 'shared/components/3TonDataGrid';
import { FilterContainer, FilterToggleGroup } from 'shared/components/filters';
import { apiError } from '../../api/http';
import { FilterDateField } from '../ui/DateField';
import PageShell from '../ui/PageShell';
import BranchSectionSelect from '../ui/BranchSectionSelect';
import { SEM_VINCULO, useBranchSectionFilters, useUserAccessScope } from '../../auth/useBranchSectionFilters';
import { formatDate } from '../ui/format';
import PrestacaoDocumento from './PrestacaoDocumento';
import PrestacaoOperacao, { operacoes, especiais } from './PrestacaoOperacao';
import PrestacaoCategorias from './PrestacaoCategorias';
import { Seletor, Situacao } from './PrestacaoCampos';
import { API, baixar, colunaMoeda, horario, moeda, semEdicao, situacoes, totais } from './prestacaoUi';

const inicial = { data: [], loading: true };
const catalogo = { atividades: [], categorias: [], destinos: {}, podeCriar: false, podeConvidar: false };
const campos = [
  ['atividadeId', 'Atividade', 'atividade'],
  ['responsavelId', 'Responsável', 'responsavel'],
];
const nomesEventos = {
  INCLUIDA: 'Prestação criada', ALTERADA: 'Prestação alterada', RASCUNHO_SALVO: 'Rascunho salvo', FINALIZADA: 'Finalização',
  APROVADA: 'Aprovação', REJEITADA: 'Rejeição', RETIRADA_ANALISE: 'Retirada da análise', RETORNADA_CORRECAO: 'Retorno para correção',
  REABERTA: 'Reabertura', CANCELADA: 'Cancelamento', REGULARIZADA: 'Regularização',
  PARTICIPANTE_INCLUIDO: 'Participantes incluídos', PARTICIPANTE_REMOVIDO: 'Participantes removidos', DESPESAS_ALTERADAS: 'Despesas alteradas',
  DIVERGENCIA_FINANCEIRA: 'Divergência financeira', CANCELAMENTO_ATIVIDADE: 'Autorização de cancelamento da atividade',
  ANEXO_INCLUIDO: 'Comprovante incluído', ANEXO_REMOVIDO: 'Comprovante removido',
};
const filtroSituacao = { RASCUNHO: 'Rascunhos', ABERTA: 'Abertas', APROVADA: 'Aprovadas', REJEITADA: 'Rejeitadas', CANCELADA: 'Canceladas', ESTORNADA: 'Estornadas' };
const colunasHistorico = [
  { id: 'data', accessor: 'data', header: 'Data e hora', format: horario },
  { id: 'usuario', accessor: 'usuario', header: 'Usuário' },
  { id: 'evento', accessor: (row) => nomesEventos[row.evento] || row.evento, header: 'Evento' },
  { id: 'anterior', accessor: 'anterior', header: 'Situação anterior', format: (valor) => <Situacao valor={valor} /> },
  { id: 'situacao', accessor: 'situacao', header: 'Situação', format: (valor) => <Situacao valor={valor} /> },
  { id: 'descricao', accessor: 'descricao', header: 'Descrição', textPreview: true },
];
const colunas = [
  { id: 'numero', accessor: 'numero', header: 'Documento', width: 120 },
  { id: 'atividade', accessor: 'atividade', header: 'Atividade', minWidth: 160 },
  { id: 'situacao', accessor: 'situacao', header: 'Situação', width: 122, format: (valor) => <Situacao valor={valor} />,
    textValue: (valor) => situacoes[valor]?.[0] || valor },
  colunaMoeda('saldo', 'Saldo', (item) => item.resumo.saldo, {
    format: (valor) => <Box component="span" sx={{ color: valor < 0 ? 'error.main' : valor > 0 ? 'success.main' : 'text.primary' }}>{moeda(valor * 100)}</Box>,
  }),
  { id: 'ramo', accessor: 'ramo', header: 'Ramo', sensitive: true, copyable: true, exportable: true },
  { id: 'secao', accessor: 'secao', header: 'Seção', sensitive: true, copyable: true, exportable: true },
  { id: 'responsavel', accessor: 'responsavel', header: 'Responsável' },
  { id: 'inicio', accessor: 'inicio', header: 'Data da atividade', valueType: 'date', format: formatDate },
  { id: 'data', accessor: 'data', header: 'Data da prestação', valueType: 'date', format: formatDate },
  { id: 'participantes', accessor: (item) => item.resumo.participantes, header: 'Participantes', valueType: 'number' },
  ...totais.slice(1, -2).map(([campo, label]) => colunaMoeda(campo, label, (item) => item.resumo[campo])),
  { id: 'regularizacao', header: 'Regularização', accessor: (doc) => {
    if (doc.regularizacao.divergencia === 'PENDENTE') return 'Divergência pendente';
    return { PENDENTE: 'Saldo pendente', REGULARIZADA: 'Regularizada' }[doc.regularizacao.situacao] || 'Não se aplica';
  } },
];

function ModalFiltros({ id, atual, docs, fechar, aplicar }) {
  const [filtros, setFiltros] = useState(atual);
  const alterar = (campo, valor) => setFiltros((anterior) => ({ ...anterior, [campo]: valor }));
  return <Dialog open onClose={fechar} fullWidth maxWidth="sm" aria-labelledby={`${id}-title`}
    slotProps={{ paper: { id } }}>
    <DialogTitle id={`${id}-title`}>Filtros da prestação de contas</DialogTitle>
    <DialogContent dividers>
      <FilterContainer>
        <FilterDateField label="Data da prestação de" value={filtros.de} sx={{ flex: '1 1 185px' }}
          onChange={(event) => alterar('de', event.target.value)} />
        <FilterDateField label="Data da prestação até" min={filtros.de} value={filtros.ate} sx={{ flex: '1 1 185px' }}
          onChange={(event) => alterar('ate', event.target.value)} />
        {campos.map(([id, label, campo]) => <Seletor filtro key={id} label={label} value={filtros[id]}
          options={[...new Map(docs.map((item) => [item[id], { id: item[id], nome: item[campo] }])).values()]
            .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))} onChange={(valor) => alterar(id, valor)} />)}
        <Seletor filtro label="Situação" value={filtros.situacao}
          options={Object.entries(situacoes).map(([id, [nome]]) => ({ id, nome }))} onChange={(valor) => alterar('situacao', valor)} />
        <FormControlLabel label="Com regularização ou divergência pendente" control={<Checkbox checked={filtros.pendentes}
          onChange={(_, marcado) => alterar('pendentes', marcado)} />} />
      </FilterContainer>
    </DialogContent>
    <ThreeTonActionBar>
      <ThreeTonButton action="custom" onClick={() => aplicar({}, true)}>Limpar</ThreeTonButton><ThreeTonButton action="back" onClick={fechar}>Voltar</ThreeTonButton>
      <ThreeTonButton action="apply" disabled={Boolean(filtros.de && filtros.ate && filtros.ate < filtros.de)} onClick={() => aplicar(filtros)}>Aplicar</ThreeTonButton>
    </ThreeTonActionBar>
  </Dialog>;
}

export default function PrestacaoContasPage() {
  const { user, escopo, chave } = useUserAccessScope();
  return <PrestacaoContas key={chave} user={user} escopo={escopo} />;
}

function PrestacaoContas({ user, escopo }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [busca, setBusca] = useSearchParams();
  const [lista, setLista] = useState(inicial);
  const [opcoes, setOpcoes] = useState(catalogo);
  const vinculos = useBranchSectionFilters(escopo, opcoes.vinculos);
  const { ramoId, secaoId } = vinculos;
  const [filtros, setFiltros] = useState({});
  const [modalFiltro, setModalFiltro] = useState(false);
  const filtroId = useId();
  const [categorias, setCategorias] = useState(false);
  const [editor, setEditor] = useState(null);
  const [operacao, setOperacao] = useState(null);
  const [historico, setHistorico] = useState(null);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [abrindo, setAbrindo] = useState(false);
  const controle = useRef(null);
  const ultimaNotificacao = useRef(null);
  const situacao = busca.get('situacao') || '';
  const pendentes = busca.get('regularizacao') === 'PENDENTE';

  const carregarOpcoes = useCallback(async (signal) => {
    const { data } = await axios.get(`${API}/opcoes`, { signal });
    if (!signal?.aborted) setOpcoes(data);
  }, []);

  const carregar = useCallback(async (signal) => {
    if (!escopo.valido) return;
    setLista((estado) => ({ ...estado, loading: true }));
    try {
      const { data } = await axios.get(API, { params: { ramoId, secaoId }, signal });
      if (!signal?.aborted) setLista({ data, loading: false, ramoId, secaoId });
    } catch (error) {
      if (!signal?.aborted) {
        setLista((estado) => ({ ...estado, loading: false }));
        setErro(apiError(error, 'Não foi possível consultar as prestações.'));
      }
    }
  }, [escopo.valido, ramoId, secaoId]);
  useEffect(() => {
    const controller = new AbortController();
    carregar(controller.signal);
    return () => controller.abort();
  }, [carregar]);
  useEffect(() => {
    if (!escopo.valido) return undefined;
    const controller = new AbortController();
    carregarOpcoes(controller.signal).catch((error) => {
      if (!controller.signal.aborted) setErro(apiError(error, 'Não foi possível carregar as opções.'));
    });
    return () => { controller.abort(); controle.current?.abort(); };
  }, [carregarOpcoes, escopo.valido]);

  const abrir = useCallback(async (id, acao) => {
    controle.current?.abort();
    const controller = new AbortController();
    controle.current = controller;
    setAbrindo(true);
    setErro('');
    try {
      const path = acao === 'historico' ? `${API}/${id}/historico` : `${API}/${id}`;
      const { data } = await axios.get(path, {
        signal: controller.signal, params: ['alterar', 'aprovar'].includes(acao) ? { modo: acao } : undefined,
      });
      if (controller.signal.aborted) return;
      if (acao === 'historico') setHistorico({ id, data });
      else if (Object.hasOwn(operacoes, acao) || Object.hasOwn(especiais, acao)) {
        if (!data.acoes[acao]) throw new Error('A operação não está disponível na situação atual.');
        setOperacao({ doc: data, acao });
      } else setEditor({ doc: data, modo: acao === 'alterar' && data.acoes.alterar ? 'alterar' : 'consultar' });
    } catch (error) {
      if (!controller.signal.aborted) setErro(apiError(error, error.response ? 'Não foi possível abrir a prestação.' : error.message));
    } finally {
      if (!controller.signal.aborted) setAbrindo(false);
    }
  }, []);

  const idNotificado = location.state?.consultarPrestacao;
  useEffect(() => {
    if (!escopo.valido || !Number.isInteger(idNotificado) || editor || ultimaNotificacao.current === location.key) return;
    ultimaNotificacao.current = location.key;
    abrir(idNotificado, 'consultar');
  }, [abrir, editor, escopo.valido, idNotificado, location.key]);

  const fecharEditor = useCallback(({ navegando } = {}) => {
    setEditor(null);
    if (!navegando && idNotificado && ultimaNotificacao.current === location.key) {
      navigate(location.pathname + location.search, { replace: true });
    }
  }, [idNotificado, location, navigate]);

  async function pdf(doc) {
    setErro('');
    setAbrindo(true);
    try {
      await baixar(`${API}/${doc.id}/pdf`, `Prestacao_${doc.numero}.pdf`);
    } catch (error) {
      setErro(apiError(error, 'Não foi possível gerar o relatório.'));
    } finally {
      setAbrindo(false);
    }
  }

  function atualizar(doc, { manterModo = false, mensagem = 'Prestação de contas atualizada.' } = {}) {
    setOperacao(null);
    setEditor((anterior) => anterior && { doc, modo: manterModo ? anterior.modo : doc.acoes.alterar ? 'alterar' : 'consultar' });
    setAviso(mensagem);
    carregar();
    carregarOpcoes().catch((error) => setErro(apiError(error, 'Não foi possível atualizar as opções.')));
    window.dispatchEvent(new Event('scountas-prestacoes'));
  }

  function recarregar(id, abrirDocumento = true) {
    setOperacao(null);
    carregar();
    if (abrirDocumento) abrir(id, 'alterar');
  }

  function mudarSituacao(valor, somentePendentes) {
    const params = new URLSearchParams(busca);
    if (valor) params.set('situacao', valor); else params.delete('situacao');
    if (somentePendentes === true) params.set('regularizacao', 'PENDENTE');
    if (somentePendentes === false) params.delete('regularizacao');
    setBusca(params, { replace: true });
  }
  function limparFiltros() {
    setFiltros({});
    vinculos.limpar();
    const params = new URLSearchParams(busca);
    params.delete('situacao');
    params.delete('regularizacao');
    setBusca(params, { replace: true });
    setModalFiltro(false);
  }

  function aplicar(novos, limpar = false) {
    if (limpar) {
      limparFiltros();
      return;
    }
    const { situacao: valor, pendentes: somentePendentes, ...demais } = novos;
    setFiltros(demais);
    mudarSituacao(valor, somentePendentes);
    setModalFiltro(false);
  }

  const dados = lista.ramoId === ramoId && lista.secaoId === secaoId ? lista.data : inicial.data;
  const rows = useMemo(() => dados.filter((doc) =>
    (!situacao || doc.situacao === situacao)
    && (!pendentes || doc.regularizacao.situacao === 'PENDENTE' || doc.regularizacao.divergencia === 'PENDENTE')
    && (!filtros.de || (doc.data && doc.data >= filtros.de))
    && (!filtros.ate || (doc.data && doc.data <= filtros.ate))
    && campos.every(([id]) => !filtros[id] || filtros[id] === doc[id])),
  [dados, filtros, situacao, pendentes]);
  const acoes = [
    { id: 'consultar', kind: 'view', label: 'Consultar', icon: <VisibilityOutlined fontSize="small" />, primary: true, placement: 'toolbar' },
    { id: 'alterar', kind: 'edit', label: 'Alterar', icon: <EditOutlined fontSize="small" />, placement: 'toolbar' },
    ...Object.entries(operacoes).map(([id, label]) => ({
      id, label, placement: ['aprovar', 'rejeitar'].includes(id) ? 'toolbar' : 'more',
      icon: id === 'aprovar' ? <CheckCircleOutlined fontSize="small" /> : id === 'rejeitar' ? <HighlightOff fontSize="small" /> : undefined,
    })),
    { id: 'pdf', kind: 'report', label: 'Gerar relatório PDF', icon: <PictureAsPdfOutlined fontSize="small" />, placement: 'more' },
    { id: 'historico', label: 'Consultar histórico', icon: <HistoryOutlined fontSize="small" />, placement: 'more' },
  ].map((acao) => ({ ...acao, visible: (row) => row.acoes[acao.id], onExecute: (row) => acao.id === 'pdf' ? pdf(row) : abrir(row.id, acao.id) }));

  return <PageShell fillHeight spacing={2}>
    <Typography variant="h1">Prestação de contas</Typography>
    {erro && !editor && <Alert severity="error" onClose={() => setErro('')}>{erro}</Alert>}
    {abrindo && <LinearProgress />}
    <FilterContainer>
      <FilterToggleGroup exclusive value={situacao} size="small" aria-label="Filtrar por situação"
        onChange={(_, valor) => mudarSituacao(valor || '')}>
        <ToggleButton value="">Todas</ToggleButton>
        {Object.entries(filtroSituacao).map(([id, label]) => <ToggleButton key={id} value={id}>{label}</ToggleButton>)}
      </FilterToggleGroup>
      <BranchSectionSelect label="Ramo" todos="Todos" value={ramoId} options={vinculos.ramos}
        onChange={vinculos.alterarRamo} fixo={vinculos.fixo} sx={{ flex: '1 1 145px', maxWidth: 230 }} />
      <BranchSectionSelect label="Seção" todos="Todas" value={secaoId}
        options={vinculos.secoes.map((secao) => ({ ...secao, nome: !ramoId && secao.ramoNome ? `${secao.ramoNome} · ${secao.nome}` : secao.nome }))}
        onChange={vinculos.alterarSecao} fixo={vinculos.fixo} sx={{ flex: '1 1 145px', maxWidth: 260 }} />
    </FilterContainer>
    <ThreeTonDataGridWithSearch gridId="prestacao-contas" rows={rows} columns={colunas} ariaLabel="Prestações de contas"
      getRowId={(doc) => doc.id} fillHeight loading={escopo.valido && lista.loading} onRefresh={escopo.valido ? () => carregar() : undefined}
      permissions={{ ...semEdicao, canAdd: opcoes.podeCriar }} onAdd={() => setEditor({ doc: null, modo: 'novo' })}
      additionalFilters={{ activeCount: [situacao, pendentes, !vinculos.fixo && ramoId, !vinculos.fixo && secaoId,
        filtros.de || filtros.ate, ...campos.map(([campo]) => filtros[campo])].filter(Boolean).length,
        disabled: !escopo.valido, open: modalFiltro, dialogId: filtroId, onOpen: () => setModalFiltro(true), onClear: limparFiltros }}
      toolbar={opcoes.podeGerirCategorias && <Button size="small" onClick={() => setCategorias(true)}>Categorias de despesas</Button>}
      rowActions={acoes} emptyMessage={escopo.valido ? 'Nenhuma prestação para os filtros selecionados.' : SEM_VINCULO} />
    {editor && <PrestacaoDocumento inicial={editor.doc} modo={editor.modo} opcoes={opcoes} user={user}
      fechar={fecharEditor} salvo={atualizar} recarregar={recarregar} operar={(acao, doc) => abrir(doc.id, acao)}
      consultarHistorico={(doc) => abrir(doc.id, 'historico')} relatorio={pdf} />}
    {erro && editor && <Snackbar open message={erro} onClose={() => setErro('')} />}
    {modalFiltro && <ModalFiltros id={filtroId} atual={{ ...filtros, situacao, pendentes }} docs={dados}
      fechar={() => setModalFiltro(false)} aplicar={aplicar} />}
    {operacao && <PrestacaoOperacao doc={operacao.doc} operacao={operacao.acao} destinos={opcoes.destinos}
      fechar={() => setOperacao(null)} atualizado={atualizar} recarregar={() => recarregar(operacao.doc.id, Boolean(editor))} />}
    {historico && <Dialog open onClose={() => setHistorico(null)} fullWidth maxWidth="lg">
      <DialogTitle>Histórico da prestação nº {historico.id}</DialogTitle>
      <DialogContent dividers>
        <ThreeTonDataGridWithSearch gridId="prestacao-historico" ariaLabel="Histórico da prestação de contas"
          rows={historico.data} columns={colunasHistorico} getRowId={(item) => item.id}
          height="clamp(250px, 47vh, 530px)" permissions={semEdicao} emptyMessage="Nenhum evento registrado." />
      </DialogContent>
      <ThreeTonActionBar><ThreeTonButton action="close" onClick={() => setHistorico(null)}>Fechar</ThreeTonButton></ThreeTonActionBar>
    </Dialog>}
    {categorias && <PrestacaoCategorias categorias={opcoes.categorias} atualizar={carregarOpcoes} fechar={() => setCategorias(false)} />}
    <Snackbar open={Boolean(aviso)} autoHideDuration={3500} message={aviso} onClose={() => setAviso('')} />
  </PageShell>;
}
