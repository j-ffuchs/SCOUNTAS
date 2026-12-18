import { useDraftChanges, useUnsavedChanges } from '../ui/unsavedChanges';
import { ThreeTonActionBar } from 'shared/components/ThreeTonActionBar';
import { ThreeTonButton } from 'shared/components/ThreeTonButton';
import React, { useEffect, useState } from 'react';
import axios from 'axios';
import {
  Alert, Button, Checkbox, Dialog, DialogContent, DialogTitle,
  FormControlLabel, LinearProgress, Stack, Typography,
} from '@mui/material';
import EditOutlined from '@mui/icons-material/EditOutlined';
import GroupOutlined from '@mui/icons-material/GroupOutlined';
import VisibilityOutlined from '@mui/icons-material/VisibilityOutlined';
import PersonRemoveOutlined from '@mui/icons-material/PersonRemoveOutlined';
import { ThreeTonDataGridWithSearch } from 'shared/components/3TonDataGrid';
import { apiError } from '../../api/http';
import { Seletor } from '../prestacao/PrestacaoCampos';
import { gridBadge } from '../ui/InfoBadge';
import { useConfirm } from '../ui/ConfirmProvider';
import { API, formatarDataHora, semEdicao } from './autorizacaoUi';
import { colunaParecer, colunaSituacao } from './AutorizacaoIndicadores';
import { SelecaoPessoas } from './AutorizacaoPessoas';

const membrosColunas = [
  { id: 'ueb', accessor: 'ueb', header: 'Registro UEB', width: 130 },
  { id: 'nome', accessor: 'nome', header: 'Nome completo', minWidth: 180 },
  { id: 'situacao', accessor: 'situacao', header: 'Situação' },
];
const secoesColunas = [
  { id: 'ramo', accessor: 'ramo', header: 'Ramo' },
  { id: 'nome', accessor: 'nome', header: 'Seção', minWidth: 120 },
  { id: 'responsavel', accessor: (s) => s.responsavel || 'A definir', header: 'Chefe responsável', minWidth: 135 },
  { id: 'jovens', accessor: (s) => s.vinculada?.jovens ?? s.participantes.length, header: 'Jovens', valueType: 'number' },
  { id: 'situacao', accessor: (s) => s.vinculada?.situacao, header: 'Autorização', ...gridBadge('autorizacaoAtividade') },
];
const secoesLegadasColunas = [...secoesColunas.slice(0, -1),
  { id: 'concordancia', accessor: (s) => s.concordouEm ? 'Registrada' : 'Pendente', header: 'Concordância' }];
const vinculosColunas = [
  { id: 'numero', accessor: (a) => a.numero || `Rascunho nº ${a.id}`, header: 'Número' },
  { id: 'tipo', accessor: (a) => a.tipo === 'ORIGEM' ? 'Origem' : 'Derivada', header: 'Tipo' },
  { id: 'ramo', accessor: 'ramo', header: 'Ramo' },
  { id: 'secao', accessor: 'secao', header: 'Seção', minWidth: 120 },
  { id: 'chefe', accessor: 'chefe', header: 'Chefe responsável' },
  { id: 'jovens', accessor: 'jovens', header: 'Jovens', valueType: 'number' },
  colunaSituacao,
  colunaParecer,
  { id: 'documento', accessor: (a) => a.divergente ? 'Revisão necessária' : a.temAssinado ? 'Assinado' : a.temOriginal ? 'Emitido' : 'Pendente', header: 'Documento' },
  { id: 'assinaturas', accessor: (a) => `${a.conferidas}/${a.fluxoSequencial ? 2 : 3}`, header: 'Conferências' },
  { id: 'finalizadaEm', accessor: (a) => a.finalizadaEm ?? a.emitidaEm, header: 'Finalização', format: formatarDataHora },
];
const abrirVinculo = (abrir) => ({
  id: 'consultar', kind: 'view', label: 'Consultar autorização', icon: <VisibilityOutlined />, placement: 'toolbar',
  visible: (row) => row.podeConsultar, onExecute: (row) => abrir(row.id),
});

function SecaoDialog({ modo, registro, opcoes, parametros, membros, fechar, salvar }) {
  const [id, setId] = useState(registro?.id || null);
  const [responsavelId, setResponsavelId] = useState(registro?.responsavelId ?? null);
  const [somenteAdultos, setSomenteAdultos] = useState(Boolean(registro?.somenteAdultos));
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState('');
  const [selecionando, setSelecionando] = useState(modo === 'selecionar');
  const [ids, setIds] = useState(registro?.participantes || []);
  const rascunho = useDraftChanges([id, responsavelId, somenteAdultos, ids]);
  const pedirSaida = useUnsavedChanges({ dirty: rascunho.dirty, enabled: modo !== 'consultar', onLeave: fechar });
  useEffect(() => {
    if (!id || modo === 'consultar' || modo === 'legado') return undefined;
    const controller = new AbortController();
    setDados(null);
    setErro('');
    axios.get(`${API}/secoes-participantes/${id}/jovens`, { params: parametros, signal: controller.signal })
      .then(({ data }) => setDados(data))
      .catch((error) => { if (!controller.signal.aborted) setErro(apiError(error, 'Não foi possível consultar a seção.')); });
    return () => controller.abort();
  }, [id, parametros, modo]);
  const chefes = modo === 'legado' ? opcoes.contas?.filter((p) => p.secaoId === id) || [] : dados?.chefes || [];
  const chefe = (responsavelId && chefes.find((p) => p.id === responsavelId)) || (chefes.length === 1 ? chefes[0] : null);
  const jovens = dados?.jovens || [];
  const pessoas = new Map([...membros, ...(registro?.jovens || []), ...jovens].map((p) => [p.id, p]));
  const rows = ids.map((chave) => pessoas.get(chave)).filter(Boolean);
  function salvarSecao(participantes) {
    const secao = opcoes.disponiveis.find((s) => s.id === id);
    salvar({ ...secao, responsavelId: chefe?.id ?? null, responsavel: chefe?.nome ?? null,
      participantes, somenteAdultos, jovens: participantes.map((chave) => pessoas.get(chave)).filter(Boolean) });
  }
  if (modo === 'consultar') return <Dialog open fullWidth maxWidth="md" onClose={fechar}>
    <DialogTitle>Seleção inicial — {registro.nome}</DialogTitle>
    <DialogContent dividers sx={{ height: 'min(55dvh, 520px)', display: 'flex', flexDirection: 'column' }}>
      <ThreeTonDataGridWithSearch rows={rows} columns={membrosColunas} gridId="aae-consulta-convidados"
        ariaLabel="Jovens convidados" getRowId={(p) => p.id} permissions={semEdicao} fillHeight />
    </DialogContent>
    <ThreeTonActionBar><ThreeTonButton action="close" onClick={fechar}>Fechar</ThreeTonButton></ThreeTonActionBar>
  </Dialog>;
  return <Dialog open fullWidth maxWidth="sm" onClose={pedirSaida}>
    <DialogTitle>{registro ? 'Alterar seção participante' : 'Adicionar seção participante'}</DialogTitle>
    <DialogContent dividers>
      <Stack spacing={2}>
        {erro && <Alert severity="error">{erro}</Alert>}
        {id && !dados && !erro && modo !== 'legado' && <LinearProgress />}
        <Seletor label="Seção participante" options={opcoes.disponiveis} value={id} onChange={(novo) => {
          setId(novo); setIds([]); setResponsavelId(null); setSomenteAdultos(false);
        }} />
        {id && <Seletor label="Chefe responsável" value={chefe?.id} options={chefes} onChange={setResponsavelId} />}
        {id && dados && !chefe && <Alert severity="warning">{chefes.length
          ? 'Selecione um dos chefes responsáveis da seção.' : 'A seção precisa de um chefe de seção ativo com conta para finalizar.'}</Alert>}
        {modo !== 'legado' && id && <FormControlLabel label="Participação exclusivamente de adultos" control={
          <Checkbox checked={somenteAdultos} onChange={(_, checked) => { setSomenteAdultos(checked); if (checked) setIds([]); }} />
        } />}
        {modo !== 'legado' && id && <Button disabled={!dados || somenteAdultos} onClick={() => setSelecionando(true)}>
          Selecionar participantes ({ids.length})
        </Button>}
      </Stack>
    </DialogContent>
    <ThreeTonActionBar>
      <ThreeTonButton action="cancel" onClick={pedirSaida} />
      <ThreeTonButton action="confirm" disabled={!id || (modo === 'legado' ? !chefe : !dados)} onClick={() => salvarSecao(ids)}>
        Confirmar seção
      </ThreeTonButton>
    </ThreeTonActionBar>
    {selecionando && dados && <SelecaoPessoas tipo="jovens convidados" gridId="aae-selecao-convidados" filtroSelecionados
      colunas={membrosColunas} candidatos={jovens} atuais={rows.filter((p) => jovens.some((j) => j.id === p.id))}
      fechar={() => modo === 'selecionar' ? fechar() : setSelecionando(false)} confirmar={(novos) => {
        if (modo === 'selecionar') salvarSecao(novos);
        else { setIds(novos); setSelecionando(false); }
      }} />}
  </Dialog>;
}

export default function AutorizacaoSecoes({ doc, form, editavel, opcoes, alterar, abrir }) {
  const [disponiveis, setDisponiveis] = useState([]);
  const [modal, setModal] = useState(null);
  const [erro, setErro] = useState('');
  const confirm = useConfirm();
  const legado = doc?.compartilhada === false;
  const organizadoraId = form.secaoId;
  const autorizacaoId = doc?.id && doc.secaoId === organizadoraId ? doc.id : undefined;
  const parametros = React.useMemo(() => ({ organizadoraId, autorizacaoId }), [organizadoraId, autorizacaoId]);
  useEffect(() => {
    if (!editavel || !organizadoraId || legado) return undefined;
    const controller = new AbortController();
    axios.get(`${API}/secoes-participantes`, { params: parametros, signal: controller.signal })
      .then(({ data }) => setDisponiveis(data))
      .catch((error) => { if (!controller.signal.aborted) setErro(apiError(error, 'Não foi possível consultar as seções.')); });
    return () => controller.abort();
  }, [editavel, organizadoraId, legado, parametros]);
  const membros = doc?.membros || [];
  const rows = form.secoes.map((s) => ({
    ...s, participantes: legado ? membros.filter((m) => m.secaoId === s.id && m.tipo === 'PARTICIPANTE').map((m) => m.id) : s.participantes || [],
    vinculada: doc?.grupo?.vinculadas.find((a) => a.tipo === 'DERIVADA' && a.secaoId === s.id),
  }));
  const opcoesDaSecao = (legado ? opcoes.secoes : disponiveis).filter((s) => s.id !== organizadoraId
    && (s.id === modal?.registro?.id || !rows.some((atual) => atual.id === s.id)
       && !doc?.grupo?.vinculadas.some((a) => a.tipo === 'DERIVADA' && a.secaoId === s.id)))
    .map((s) => ({ ...s, rotulo: `${s.ramo} · ${s.nome}` }));
  const acoes = [
    { id: 'alterar', kind: 'edit', label: 'Alterar seção', icon: <EditOutlined />, placement: 'toolbar',
      visible: (s) => editavel && !s.vinculada, onExecute: (registro) => setModal({ registro, modo: 'editar' }) },
    { id: 'selecionar', label: 'Selecionar participantes', icon: <GroupOutlined />, placement: 'toolbar',
      visible: (s) => editavel && !s.vinculada && !legado && !s.somenteAdultos, onExecute: (registro) => setModal({ registro, modo: 'selecionar' }) },
    { id: 'consultarJovens', kind: 'view', label: 'Consultar participantes', icon: <VisibilityOutlined />, placement: 'toolbar',
      onExecute: (registro) => setModal({ registro, modo: 'consultar' }) },
    { id: 'remover', kind: 'delete', label: 'Remover seção', icon: <PersonRemoveOutlined />, placement: 'toolbar',
      visible: (s) => editavel && (!s.vinculada || s.vinculada.situacao === 'CANCELADA'), onExecute: async (s) => {
        if (!s.vinculada || await confirm({ title: 'Remover seção cancelada?', message: 'O convite sai da revisão atual. O cancelamento e os documentos da seção continuam disponíveis no histórico.',
          confirmLabel: 'Remover', cancelLabel: 'Voltar' })) alterar(form.secoes.filter((p) => p.id !== s.id));
      } },
    { ...abrirVinculo(abrir), visible: (s) => Boolean(s.vinculada?.podeConsultar), onExecute: (s) => abrir(s.vinculada.id) },
  ];
  return <>
    {erro && <Alert severity="error">{erro}</Alert>}
    <ThreeTonDataGridWithSearch gridId="aae-secoes-participantes" ariaLabel="Seções participantes" rows={rows}
      columns={legado ? secoesLegadasColunas : secoesColunas} getRowId={(s) => s.id} fillHeight compactLayout
      permissions={semEdicao} toolbarStart={editavel && <Button size="small" disabled={!organizadoraId || !opcoesDaSecao.length}
        onClick={() => setModal({ modo: 'editar' })}>Adicionar seção</Button>}
      rowActions={acoes} emptyMessage="Nenhuma seção convidada." />
    {modal && <SecaoDialog {...modal} modo={modal.modo === 'editar' && legado ? 'legado' : modal.modo}
      parametros={parametros} membros={membros} opcoes={{ ...opcoes, disponiveis: opcoesDaSecao }}
      fechar={() => setModal(null)} salvar={(s) => {
        alterar(modal.registro ? form.secoes.map((p) => p.id === modal.registro.id ? s : p) : [...form.secoes, s]);
        setModal(null);
      }} />}
  </>;
}

export function AutorizacoesVinculadas({ grupo, abrir, cancelar }) {
  const rows = grupo?.vinculadas || [];
  const total = (predicado) => rows.filter(predicado).length;
  return <>
    <Alert severity={grupo?.regularizada ? 'success' : 'info'} sx={{ mb: 1 }}>
      {grupo?.regularizada ? 'Documentação da atividade regularizada.' : 'Documentação da atividade pendente.'}
      {grupo?.faltantes > 0 && ` Seções aguardando geração: ${grupo.faltantes}.`}
    </Alert>
    <Typography variant="body2" sx={{ mb: 1 }}>
      {rows.length} autorizações · {total((a) => a.situacao === 'RASCUNHO')} rascunhos · {' '}
      {total((a) => a.situacao === 'AGUARDANDO_PARECER' || a.situacao === 'ASSINATURAS_CONCLUIDAS' && a.decisao !== 'INDEFERIDA')} aguardando aprovação · {' '}
      {total((a) => a.situacao === 'AUTORIZADA')} autorizadas · {' '}
      {total((a) => ['AGUARDANDO_ASSINATURAS', 'AGUARDANDO_CONFERENCIA', 'EM_ASSINATURA'].includes(a.situacao))} com assinaturas pendentes · {' '}
      {total((a) => a.situacao !== 'CANCELADA' && a.decisao === 'INDEFERIDA')} indeferidas · {' '}
      {total((a) => a.situacao === 'CANCELADA')} canceladas
    </Typography>
    <ThreeTonDataGridWithSearch gridId="aae-autorizacoes-vinculadas" ariaLabel="Autorizações vinculadas"
      rows={rows} columns={vinculosColunas} getRowId={(a) => a.id} permissions={semEdicao}
      toolbar={cancelar && <Button size="small" color="error" onClick={cancelar}>Cancelar atividade compartilhada</Button>}
      rowActions={[abrirVinculo(abrir)]} fillHeight compactLayout />
  </>;
}
