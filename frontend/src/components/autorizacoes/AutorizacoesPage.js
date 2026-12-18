import { ThreeTonActionBar } from 'shared/components/ThreeTonActionBar';
import { ThreeTonButton } from 'shared/components/ThreeTonButton';
import React, { useCallback, useEffect, useId, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import axios from 'axios';
import {
  Alert, Checkbox, Chip, Dialog, DialogContent, DialogTitle, FormControlLabel, LinearProgress, Typography,
} from '@mui/material';
import EditOutlined from '@mui/icons-material/EditOutlined';
import SendOutlined from '@mui/icons-material/SendOutlined';
import VisibilityOutlined from '@mui/icons-material/VisibilityOutlined';
import { ThreeTonDataGridWithSearch } from 'shared/components/3TonDataGrid';
import { FilterContainer } from 'shared/components/filters';
import { apiError } from '../../api/http';
import PageShell from '../ui/PageShell';
import { FilterDateField } from '../ui/DateField';
import { situacoesAutorizacao } from '../ui/InfoBadge';
import { formatDate } from '../ui/format';
import MunicipioSelect from '../ui/MunicipioSelect';
import { Seletor } from '../prestacao/PrestacaoCampos';
import AutorizacaoEditor from './AutorizacaoEditor';
import { colunaParecer, colunaSituacao } from './AutorizacaoIndicadores';
import { API, devolvidaParaAjustes, etapasAutorizacao, formatarDataHora, formatarEspera, pdfAutorizacao,
  ROTULO_ENVIO_DIRETORIA, ROTULO_REENVIO_DIRETORIA, semEdicao } from './autorizacaoUi';

const colunas = [
  { id: 'numero', accessor: 'numero', header: 'Número', width: 150 },
  { id: 'descricao', accessor: 'descricao', header: 'Atividade', minWidth: 185 },
  { id: 'tipo', accessor: (row) => row.tipo === 'DERIVADA' ? 'Derivada' : 'Origem', header: 'Tipo',
    format: (tipo) => <Chip size="small" label={tipo} color={tipo === 'Derivada' ? 'info' : 'default'} variant="outlined" /> },
  { id: 'vinculadas', accessor: (row) => row.atividadeCompartilhada ? `Compartilhada · ${row.quantidadeVinculadas}` : '', header: 'Vínculos' },
  { ...colunaSituacao, width: 184 },
  colunaParecer,
  { id: 'assinaturas', accessor: (row) => `${row.conferidas}/${row.fluxoSequencial ? 2 : 3}`, header: 'Conferências', width: 116 },
  { id: 'etapaAtual', accessor: (row) => etapasAutorizacao[row.etapaAtual], header: 'Etapa atual', minWidth: 145 },
  { id: 'proximaAcao', accessor: 'proximaAcao', header: 'Próxima ação', minWidth: 155 },
  { id: 'responsavelProximaAcao', accessor: 'responsavelProximaAcao', header: 'Responsável pela ação', minWidth: 145 },
  { id: 'inicioEtapa', accessor: (row) => row.responsavelProximaAcao && row.inicioEtapa, header: 'Tempo de espera', format: formatarEspera },
  { id: 'minhaPendencia', accessor: (row) => row.minhaPendencia ? 'Sim' : '', header: 'Minha pendência',
    format: (valor) => valor && <Chip size="small" label="Sua ação" color="primary" variant="outlined" /> },
  { id: 'secoesParticipantes', accessor: (row) => row.secoesParticipantes?.join(', '), header: 'Seções participantes', visible: false },
  { id: 'ultimaAtualizacao', accessor: 'ultimaAtualizacao', header: 'Última atualização', format: formatarDataHora, visible: false },
  { id: 'ramo', accessor: 'ramo', header: 'Ramo' },
  { id: 'secao', accessor: 'secao', header: 'Seção responsável' },
  { id: 'organizadora', accessor: 'organizadora', header: 'Seção organizadora', visible: false },
  { id: 'municipio', accessor: (row) => row.municipio ? `${row.municipio.nome}/${row.municipio.uf}` : '', header: 'Município / UF' },
  { id: 'dataInicio', accessor: 'dataInicio', header: 'Data inicial', valueType: 'date', format: formatDate },
  { id: 'dataFim', accessor: 'dataFim', header: 'Data final', valueType: 'date', format: formatDate, visible: false },
  { id: 'chefe', accessor: 'chefe', header: 'Chefe responsável' },
  { id: 'participantes', accessor: 'participantes', header: 'Participantes', valueType: 'number', visible: false },
  { id: 'assistentes', accessor: 'assistentes', header: 'Chefes assistentes', valueType: 'number', visible: false },
  { id: 'emitidaEm', accessor: 'emitidaEm', header: 'Data de emissão', format: formatarDataHora, visible: false },
];
const situacoes = ['RASCUNHO', 'EM_TRAMITACAO', 'AGUARDANDO_PARECER', 'DEVOLVIDA_PARA_AJUSTES',
  'DEVOLVIDA_PARA_CORRECAO', 'AUTORIZADA', 'INDEFERIDA', 'CANCELADA']
  .map((id) => ({ id, nome: situacoesAutorizacao[id][0] }));
const etapas = Object.entries(etapasAutorizacao).map(([id, nome]) => ({ id, nome }));
const pareceres = [{ id: 'PENDENTE', nome: 'Pendente' }, { id: 'DEFERIDA', nome: 'Deferido' }, { id: 'INDEFERIDA', nome: 'Indeferido' }];
const opcoesIniciais = { secoes: [], chefes: [], contas: [], atividades: [] };

function Filtros({ id, atual, opcoes, rows, fechar, aplicar }) {
  const [filtros, setFiltros] = useState(atual);
  const alterar = (campo, valor) => setFiltros((prev) => ({ ...prev, [campo]: valor }));
  const ramos = [...new Map(opcoes.secoes.map((s) => [s.ramoId, { id: s.ramoId, nome: s.ramo }])).values()];
  const secoes = [...new Map([...opcoes.secoes, ...rows.map((a) => ({ id: a.secaoId, nome: a.secao, ramoId: a.ramoId }))].map((s) => [s.id, s])).values()];
  const organizadoras = [...new Map(rows.map((a) => [a.organizadoraId, { id: a.organizadoraId, nome: a.organizadora }])).values()];
  const atividades = [...new Map([...opcoes.atividades.map((a) => ({ id: a.id, nome: a.descricao })),
    ...rows.filter((a) => a.atividadeId).map((a) => ({ id: a.atividadeId, nome: a.descricao }))].map((a) => [a.id, a])).values()];
  return <Dialog open fullWidth maxWidth="sm" onClose={fechar} aria-labelledby={`${id}-title`}
    slotProps={{ paper: { id } }}>
    <DialogTitle id={`${id}-title`}>Filtros de autorizações</DialogTitle>
    <DialogContent dividers>
      <FilterContainer>
        <FilterDateField label="Período de" value={filtros.de} onChange={(e) => alterar('de', e.target.value)} sx={{ flex: '1 1 185px' }} />
        <FilterDateField label="Período até" min={filtros.de} value={filtros.ate}
          onChange={(e) => alterar('ate', e.target.value)} sx={{ flex: '1 1 185px' }} />
        <Seletor filtro label="Ramo" options={ramos} value={filtros.ramoId}
          onChange={(ramoId) => setFiltros((prev) => ({ ...prev, ramoId, secaoId: null }))} />
        <Seletor filtro label="Seção responsável" options={secoes.filter((s) => !filtros.ramoId || s.ramoId === filtros.ramoId)}
          value={filtros.secaoId} onChange={(v) => alterar('secaoId', v)} />
        <Seletor filtro label="Seção organizadora" options={organizadoras} value={filtros.organizadoraId} onChange={(v) => alterar('organizadoraId', v)} />
        <Seletor filtro label="Atividade vinculada" options={atividades} value={filtros.atividadeId} onChange={(v) => alterar('atividadeId', v)} />
        <Seletor filtro label="Tipo de autorização" options={[{ id: 'ORIGEM', nome: 'Origem' }, { id: 'DERIVADA', nome: 'Derivada' }]}
          value={filtros.tipo} onChange={(v) => alterar('tipo', v)} />
        <MunicipioSelect filtro value={filtros.municipioId} onChange={(v) => alterar('municipioId', v)} />
        <Seletor filtro label="Chefe responsável" options={opcoes.chefes} value={filtros.chefeId} onChange={(v) => alterar('chefeId', v)} />
        <Seletor filtro label="Situação" options={situacoes} value={filtros.situacao} onChange={(v) => alterar('situacao', v)} />
        <Seletor filtro label="Parecer" options={pareceres} value={filtros.parecer} onChange={(v) => alterar('parecer', v)} />
        <Seletor filtro label="Etapa atual" options={etapas} value={filtros.etapa} onChange={(v) => alterar('etapa', v)} />
        <FormControlLabel label="Com pendências no fluxo" control={<Checkbox checked={filtros.pendentes === '1'}
          onChange={(_, v) => alterar('pendentes', v ? '1' : null)} />} />
        <FormControlLabel label="Próximas da data da atividade" control={<Checkbox checked={filtros.proximas === '1'}
          onChange={(_, v) => alterar('proximas', v ? '1' : null)} />} />
        {[
          ['compartilhadas', 'Atividades compartilhadas'],
          ['derivadasPendentes', 'Derivadas pendentes'],
          ['vinculadasPendentes', 'Pendências nas autorizações vinculadas'],
          ['minhasPendencias', 'Minhas pendências'],
          ['reenviadas', 'Reenviadas aguardando novo parecer'],
        ].map(([campo, label]) => <FormControlLabel key={campo} label={label} control={<Checkbox checked={filtros[campo] === '1'}
          onChange={(_, v) => alterar(campo, v ? '1' : null)} />} />)}
      </FilterContainer>
    </DialogContent>
    <ThreeTonActionBar>
      <ThreeTonButton action="custom" onClick={() => aplicar({})}>Limpar</ThreeTonButton>
      <ThreeTonButton action="back" onClick={fechar}>Voltar</ThreeTonButton>
      <ThreeTonButton action="apply" disabled={Boolean(filtros.de && filtros.ate && filtros.de > filtros.ate)} onClick={() => aplicar(filtros)}>Aplicar</ThreeTonButton>
    </ThreeTonActionBar>
  </Dialog>;
}

const acoesDocumento = new Set(['anexar', 'removerPdf', 'conferir', 'autorizar', 'emitir', 'finalizar', 'parecer', 'devolver', 'devolver-para-ajustes']);
const acoesComModal = new Set(['finalizar', 'excluir', 'duplicar', 'anexar', 'removerPdf', 'autorizar', 'cancelar', 'revisar',
  'parecer', 'devolver', 'devolver-para-ajustes']);
const idValido = (id) => Number.isInteger(id) && id > 0 && id <= 2147483647;

export default function AutorizacoesPage() {
  const [busca, setBusca] = useSearchParams();
  const [rows, setRows] = useState([]);
  const [opcoesFiltro, setOpcoesFiltro] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [abrindo, setAbrindo] = useState(false);
  const [revisao, recarregar] = useState(0);
  const [erro, setErro] = useState('');
  const [opcoes, setOpcoes] = useState(opcoesIniciais);
  const [opcoesProntas, setOpcoesProntas] = useState(false);
  const [filtros, setFiltros] = useState(() => Object.fromEntries(['situacao', 'reenviadas', 'minhasPendencias']
    .filter((campo) => busca.has(campo)).map((campo) => [campo, busca.get(campo)])));
  const [modal, setModal] = useState(false);
  const filtroId = useId();
  const [editor, setEditor] = useState(null);
  const { de, ate, ...demaisFiltros } = filtros;
  const qtdFiltros = [de || ate, ...Object.values(demaisFiltros)].filter(Boolean).length;
  const idDocumento = Number(busca.get('documento'));
  const idAtividade = Number(busca.get('atividade'));

  useEffect(() => {
    const controller = new AbortController();
    axios.get(`${API}/opcoes`, { signal: controller.signal }).then(({ data }) => {
      setOpcoes(data);
      setOpcoesProntas(true);
    }).catch((error) => { if (!controller.signal.aborted) setErro(apiError(error, 'Não foi possível carregar as opções.')); });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setCarregando(true);
    axios.get(API, { params: filtros, signal: controller.signal })
      .then(({ data }) => {
        setRows(data);
        setOpcoesFiltro((anteriores) => Object.keys(filtros).length
          ? [...new Map([...anteriores, ...data].map((a) => [a.id, a])).values()] : data);
      })
      .catch((error) => { if (!controller.signal.aborted) setErro(apiError(error, 'Não foi possível carregar as autorizações.')); })
      .finally(() => { if (!controller.signal.aborted) setCarregando(false); });
    return () => controller.abort();
  }, [filtros, revisao]);

  const abrir = useCallback(async (id, acao, signal) => {
    setAbrindo(true);
    setErro('');
    try {
      const { data } = await axios.get(`${API}/${id}`, { signal });
      if (signal?.aborted) return;
      const permissao = acao === 'removerPdf' ? 'anexar' : acao;
      setEditor({ inicial: data, modo: acao === 'alterar' && data.acoes.alterar ? 'editar' : 'consultar',
        abaInicial: acao === 'historico' ? 'historico' : acoesDocumento.has(acao) ? 'documentos' : undefined,
        acaoInicial: acoesComModal.has(acao) && data.acoes[permissao] ? acao : undefined });
    } catch (error) {
      if (!signal?.aborted) setErro(apiError(error, 'Não foi possível abrir a autorização.'));
    } finally {
      if (!signal?.aborted) setAbrindo(false);
    }
  }, []);

  useEffect(() => {
    if (!opcoesProntas) return undefined;
    const controller = new AbortController();
    if (idValido(idDocumento)) abrir(idDocumento, 'consultar', controller.signal);
    else if (idValido(idAtividade) && opcoes.podeCriar) {
      setAbrindo(true);
      axios.get(`${API}/atividades/${idAtividade}`, { signal: controller.signal }).then(({ data }) => setEditor({
        inicial: null, modo: 'editar', atividade: { ...data, id: idAtividade },
      })).catch((error) => { if (!controller.signal.aborted) setErro(apiError(error, 'Não foi possível vincular a atividade.')); })
        .finally(() => { if (!controller.signal.aborted) setAbrindo(false); });
    }
    return () => controller.abort();
  }, [idDocumento, idAtividade, abrir, opcoes.podeCriar, opcoesProntas]);

  const baixar = async (row, tipo) => {
    setErro('');
    setAbrindo(true);
    try { await pdfAutorizacao(row, tipo, false); }
    catch (error) { setErro(apiError(error, 'Não foi possível baixar o PDF.')); }
    finally { setAbrindo(false); }
  };

  const acoes = [
    { id: 'consultar', kind: 'view', label: 'Consultar', primary: true, icon: <VisibilityOutlined fontSize="small" />, placement: 'toolbar' },
    { id: 'alterar', kind: 'edit', label: 'Alterar', icon: <EditOutlined fontSize="small" />, placement: 'toolbar' },
    { id: 'excluir', kind: 'delete', label: 'Excluir rascunho' },
    { id: 'duplicar', label: 'Duplicar autorização' },
    { id: 'parecer', label: 'Registrar parecer' },
    { id: 'finalizar', label: ROTULO_ENVIO_DIRETORIA, icon: <SendOutlined />,
      visible: (row) => row.fluxoGuiado && row.acoes.finalizar && !devolvidaParaAjustes(row) },
    { id: 'reenviar', label: ROTULO_REENVIO_DIRETORIA, icon: <SendOutlined />,
      visible: (row) => devolvidaParaAjustes(row) && row.acoes.finalizar, onExecute: (row) => abrir(row.id, 'finalizar') },
    { id: 'emitirOficial', label: 'Emitir PDF oficial',
      visible: (row) => !row.fluxoGuiado && row.acoes.finalizar && Boolean(row.decisao),
      onExecute: (row) => abrir(row.id, 'finalizar') },
    { id: 'documentos', label: 'Documentos e assinaturas', visible: (row) => row.fluxoGuiado,
      onExecute: (row) => abrir(row.id, 'emitir') },
    { id: 'pdf', label: 'Baixar PDF original', visible: (row) => row.acoes.pdf && (row.fluxoSequencial ? row.temOriginal : Boolean(row.numero)),
      onExecute: (row) => baixar(row, 'original') },
    { id: 'anexar', label: 'Anexar documento assinado', visible: (row) => row.acoes.anexar && (row.fluxoSequencial || !row.temAssinado) },
    { id: 'substituir', label: 'Substituir PDF assinado', visible: (row) => !row.fluxoSequencial && row.acoes.anexar && row.temAssinado,
      onExecute: (row) => abrir(row.id, 'anexar') },
    { id: 'baixarAssinado', label: 'Baixar PDF assinado', visible: (row) => row.temAssinado, onExecute: (row) => baixar(row, 'assinado') },
    { id: 'removerPdf', label: 'Remover PDF assinado', visible: (row) => !row.fluxoSequencial && row.acoes.anexar && row.temAssinado },
    { id: 'conferir', label: 'Conferir assinaturas', visible: (row) => row.acoes.conferir && row.temAssinado },
    { id: 'autorizar', label: 'Autorizar atividade' },
    { id: 'devolver', label: 'Devolver para correção' },
    { id: 'devolver-para-ajustes', label: 'Devolver para ajustes',
      visible: (row) => row.acoes['devolver-para-ajustes'] && !row.acoes.parecer },
    { id: 'cancelar', label: 'Cancelar autorização' },
    { id: 'revisar', label: 'Emitir nova revisão' },
    { id: 'historico', label: 'Consultar histórico' },
  ].map(({ id, ...acao }) => ({
    id, placement: 'more', visible: (row) => id === 'consultar' || id === 'historico' || row.acoes[id],
    onExecute: (row) => abrir(row.id, id), ...acao,
  }));

  return <PageShell fillHeight spacing={2}>
    <Typography variant="h1">Autorizações de Atividades Externas</Typography>
    {erro && <Alert severity="error" onClose={() => setErro('')}>{erro}</Alert>}
    {abrindo && <LinearProgress />}
    <ThreeTonDataGridWithSearch gridId="autorizacoes-atividades" ariaLabel="Autorizações de Atividades Externas"
      rows={rows} columns={colunas} getRowId={(row) => row.id} fillHeight loading={carregando}
      permissions={{ ...semEdicao, canAdd: Boolean(opcoes.podeCriar) }}
      onAdd={() => setEditor({ inicial: null, modo: 'editar' })} onRefresh={() => recarregar((prev) => prev + 1)}
      rowActions={acoes} emptyMessage="Nenhuma autorização para os filtros selecionados."
      additionalFilters={{ activeCount: qtdFiltros, open: modal, dialogId: filtroId,
        onOpen: () => setModal(true), onClear: () => setFiltros({}) }} />
    {modal && <Filtros id={filtroId} atual={filtros} opcoes={opcoes} rows={opcoesFiltro} fechar={() => setModal(false)}
      aplicar={(valor) => { setFiltros(valor); setModal(false); }} />}
    {editor && <AutorizacaoEditor key={editor.inicial?.id ?? editor.atividade?.id ?? 'novo'}
      {...editor} opcoes={opcoes} abrir={(id) => abrir(id, 'consultar')} atualizar={() => recarregar((prev) => prev + 1)}
      fechar={() => {
        setEditor(null);
        if (idDocumento || idAtividade) setBusca({}, { replace: true });
      }} />}
  </PageShell>;
}
