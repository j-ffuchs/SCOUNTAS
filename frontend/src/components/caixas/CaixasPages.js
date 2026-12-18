import { useDraftChanges, useExclusiveSubmit, useUnsavedChanges } from '../ui/unsavedChanges';
import { ThreeTonActionBar } from 'shared/components/ThreeTonActionBar';
import { ThreeTonButton } from 'shared/components/ThreeTonButton';
import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Alert, Button, Chip, Dialog, DialogContent, DialogTitle, LinearProgress, MenuItem, Stack, TextField, Typography,
} from '@mui/material';
import HistoryOutlined from '@mui/icons-material/HistoryOutlined';
import ReceiptLongOutlined from '@mui/icons-material/ReceiptLongOutlined';
import { ThreeTonDataGridWithSearch } from 'shared/components/3TonDataGrid';
import { FilterContainer, FilterSelect, FilterTextField } from 'shared/components/filters';
import { apiError } from '../../api/http';
import usePostIdempotente from '../../api/usePostIdempotente';
import { useAuth } from '../../auth/AuthContext';
import { hasMenu } from '../../auth/accessPolicy';
import PageShell from '../ui/PageShell';
import DateField, { FilterDateField } from '../ui/DateField';
import { formatDate, todayLocalISO } from '../ui/format';
import { Seletor } from '../prestacao/PrestacaoCampos';
import { colunaMoeda, horario, moeda, semEdicao } from '../prestacao/prestacaoUi';
import { fatos, useConsulta } from './caixaUi';
import CaixaRelatorios, { titulosRecibos } from './CaixaRelatorios';
export { useConsulta } from './caixaUi';

const API = '/api/caixas';
const EXTRATO = '/caixas/extrato';
const caminhoDocumento = {
  DOACAO: ['doacoes', 'caixas-doacoes'],
  SOLICITACAO: ['solicitacoes', 'caixas-solicitacoes'],
  TRANSFERENCIA: ['transferencias', 'caixas-transferencias'],
};
const tipos = { GERAL: 'Geral', SECAO: 'Seção' };
const valores = [
  ['saldoAnterior', 'Saldo anterior'], ['entradas', 'Entradas'], ['saidas', 'Saídas'], ['saldoFinal', 'Saldo no fim do período'],
  ['saldoTotal', 'Saldo total atual'], ['saldoReservado', 'Reservado atual'], ['saldoDisponivel', 'Disponível atual'],
  ['saldoLivre', 'Livre de finalidade'],
];
const grupo = [
  ['saldoGeral', 'Caixa Geral'], ['saldoSecoes', 'Caixas das seções'], ['saldoColetivo', 'Recursos coletivos'],
  ['creditosIndividuais', 'Créditos individuais'],
];
const colunasPosicao = [
  { id: 'nome', accessor: 'nome', header: 'Caixa', minWidth: 165 },
  { id: 'tipo', accessor: (row) => tipos[row.tipo], header: 'Tipo' },
  { id: 'ramo', accessor: 'ramo', header: 'Ramo' },
  { id: 'ativo', accessor: (row) => row.ativo == null ? '—' : row.ativo ? 'Ativa' : 'Inativa', header: 'Situação da seção',
    format: (label) => label === '—' ? label : <Chip label={label} size="small" color={label === 'Ativa' ? 'success' : 'default'} /> },
  ...valores.map(([campo, label]) => colunaMoeda(campo, label, (row) => row[campo])),
];

function colunaFluxo(campo, header, color) {
  return {
    id: campo, header, valueType: 'currency', align: 'right',
    accessor: (row) => row[campo] == null ? null : row[campo] / 100,
    format: (valor) => valor == null ? '—' : <Typography component="span" variant="inherit" color={color}>{moeda(valor * 100)}</Typography>,
  };
}

const colunasDocumento = [
  { id: 'dataHora', accessor: 'dataHora', header: 'Data e hora', format: horario },
  { id: 'documento', accessor: (row) => row.documento || row.operacaoId, header: 'Documento', minWidth: 150, textPreview: true },
  { id: 'descricao', accessor: 'descricao', header: 'Descrição', minWidth: 180, textPreview: true },
];
const colunasExtrato = [
  { id: 'competencia', accessor: 'competencia', header: 'Competência', valueType: 'date', format: formatDate },
  { id: 'fato', accessor: (row) => fatos[row.fato] || row.fato, header: 'Fato gerador',
    format: (label) => <Chip label={label} size="small" variant="outlined" /> },
  ...colunasDocumento,
  colunaFluxo('entrada', 'Entrada', 'success.main'),
  colunaFluxo('saida', 'Saída', 'error.main'),
  colunaMoeda('saldoAcumulado', 'Saldo acumulado', (row) => row.saldoAcumulado),
  { id: 'usuario', accessor: 'usuario', header: 'Usuário' },
];
const colunasReservas = [...colunasDocumento, colunaMoeda('valor', 'Valor reservado', (row) => row.valor)];
const rowId = (row) => row.id;

function Datas({ filtros, alterar }) {
  return <>
    <FilterDateField label="De" value={filtros.de ?? ''} max={filtros.ate} sx={{ flex: '1 1 145px' }} onChange={(e) => alterar('de', e.target.value)} />
    <FilterDateField label="Até" value={filtros.ate ?? ''} min={filtros.de} sx={{ flex: '1 1 145px' }} onChange={(e) => alterar('ate', e.target.value)} />
  </>;
}

function Indicadores({ dados, campos, label }) {
  return <Stack direction="row" component="dl" aria-label={label} sx={{ m: 0, flexWrap: 'wrap', gap: 2.5 }}>
    {campos.map(([campo, nome]) => <div key={campo}>
      <Typography component="dt" variant="caption" color="text.secondary">{nome}</Typography>
      <Typography component="dd" variant="body1" sx={{ m: 0, fontWeight: 650 }}>{moeda(dados[campo])}</Typography>
    </div>)}
  </Stack>;
}

function SaldoInicial({ caixas, fechar, concluir }) {
  const [caixaId, setCaixa] = useState(caixas.length === 1 ? caixas[0].id : null);
  const hoje = todayLocalISO('America/Sao_Paulo');
  const [campos, setCampos] = useState({ competencia: hoje, valor: '', documento: '', justificativa: '' });
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState('');
  const rascunho = useDraftChanges([caixaId, campos]);
  const pedirSaida = useUnsavedChanges({ dirty: rascunho.dirty, busy: ocupado, onLeave: fechar });
  const post = usePostIdempotente();
  const editar = ({ target: { name, value } }) => setCampos((anterior) => ({ ...anterior, [name]: value }));
  const salvar = async (event) => {
    event.preventDefault();
    if (!caixaId || ocupado) return;
    setOcupado(true);
    setErro('');
    try {
      await post(`${API}/${caixaId}/saldo-inicial`, campos);
      concluir();
    } catch (error) {
      setErro(apiError(error, 'Falha ao implantar o saldo inicial.'));
      setOcupado(false);
    }
  };
  const enviarFormulario = useExclusiveSubmit(salvar);
  return <Dialog open onClose={pedirSaida} fullWidth maxWidth="sm">
    <form onSubmit={enviarFormulario}>
      <DialogTitle>Implantar saldo inicial</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          {erro && <Alert severity="error">{erro}</Alert>}
          <Seletor label="Caixa" options={caixas} value={caixaId} onChange={setCaixa} required disabled={ocupado} />
          <DateField label="Data de referência" name="competencia" value={campos.competencia} onChange={editar}
            max={hoje} required disabled={ocupado} />
          <TextField label="Valor em reais" name="valor" value={campos.valor} onChange={editar} required disabled={ocupado}
            slotProps={{ htmlInput: { inputMode: 'decimal', maxLength: 17 } }} />
          <TextField label="Comprovante ou referência" name="documento" value={campos.documento} onChange={editar}
            slotProps={{ htmlInput: { maxLength: 240 } }} required disabled={ocupado} />
          <TextField label="Justificativa" name="justificativa" value={campos.justificativa} onChange={editar} multiline minRows={2}
            slotProps={{ htmlInput: { maxLength: 1000 } }} required disabled={ocupado} />
        </Stack>
      </DialogContent>
      <ThreeTonActionBar>
        <ThreeTonButton action="cancel" onClick={pedirSaida} disabled={ocupado} />
        <ThreeTonButton action="save" type="submit" loading={ocupado} disabled={!caixaId}>Implantar</ThreeTonButton>
      </ThreeTonActionBar>
    </form>
  </Dialog>;
}

export function PosicaoCaixasPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [filtros, setFiltros] = useState({});
  const [revisao, setRevisao] = useState(0);
  const [implantando, setImplantando] = useState(false);
  const [sucesso, setSucesso] = useState(false);
  const alterar = (campo, valor) => setFiltros((anterior) => ({
    ...anterior, [campo]: valor, ...(campo === 'ramoId' && { secaoId: null }),
  }));
  const consulta = useConsulta(API, filtros, revisao);
  const [opcoes, setOpcoes] = useState([]);
  useEffect(() => {
    if (consulta.data) setOpcoes(consulta.data.opcoes);
  }, [consulta.data]);
  const ramos = [...new Map(opcoes.filter((c) => c.ramoId).map((c) => [c.ramoId, { id: c.ramoId, nome: c.ramo }])).values()];
  const secoes = opcoes.filter((c) => c.secaoId && (!filtros.ramoId || c.ramoId === filtros.ramoId))
    .map((c) => ({ id: c.secaoId, nome: c.nome }));
  const caixasImplantacao = opcoes.filter((item) => item.podeImplantar);
  const acoes = hasMenu(user, 'caixas-extrato') ? [{
    id: 'extrato', label: 'Ver extrato', icon: <HistoryOutlined fontSize="small" />, primary: true, placement: 'toolbar',
    onExecute: ({ id }) => navigate(`${EXTRATO}?${new URLSearchParams({
      caixa: id, ...(filtros.de && { de: filtros.de }), ...(filtros.ate && { ate: filtros.ate }),
    })}`),
  }] : [];
  function implantado() {
    setImplantando(false);
    setSucesso(true);
    setRevisao((valor) => valor + 1);
  }
  return <PageShell fillHeight spacing={2}>
    <Typography variant="h1">Posição dos Caixas</Typography>
    {consulta.erro && <Alert severity="error">{consulta.erro}</Alert>}
    {sucesso && <Alert severity="success" onClose={() => setSucesso(false)}>Saldo inicial implantado.</Alert>}
    {consulta.data?.consolidado && <Indicadores label="Saldos atuais do grupo" dados={consulta.data.consolidado} campos={grupo} />}
    <ThreeTonDataGridWithSearch gridId="caixas-posicao" rows={consulta.data?.registros || []} columns={colunasPosicao}
      additionalFilters={{
        activeCount: [filtros.de || filtros.ate, filtros.ramoId, filtros.secaoId, filtros.tipo, filtros.situacao].filter(Boolean).length,
        onClear: () => setFiltros({}),
        dialog: {
          title: 'Filtros da posição dos caixas',
          content: (
            <FilterContainer>
              <Datas filtros={filtros} alterar={alterar} />
              <Seletor filtro label="Ramo" value={filtros.ramoId} options={ramos} onChange={(valor) => alterar('ramoId', valor)} />
              <Seletor filtro label="Seção" value={filtros.secaoId} options={secoes} onChange={(valor) => alterar('secaoId', valor)} />
              <FilterSelect label="Tipo" value={filtros.tipo ?? ''} sx={{ flex: '1 1 125px' }} onChange={(e) => alterar('tipo', e.target.value)}>
                <MenuItem value="">Todos</MenuItem>
                {Object.entries(tipos).map(([id, nome]) => <MenuItem key={id} value={id}>{nome}</MenuItem>)}
              </FilterSelect>
              <FilterSelect label="Situação da seção" value={filtros.situacao ?? ''} sx={{ flex: '1 1 145px' }} onChange={(e) => alterar('situacao', e.target.value)}>
                <MenuItem value="">Todas</MenuItem>
                <MenuItem value="ATIVA">Ativas</MenuItem><MenuItem value="INATIVA">Inativas</MenuItem>
              </FilterSelect>
            </FilterContainer>
          ),
        },
      }}
      getRowId={rowId} ariaLabel="Posição dos caixas" fillHeight loading={!!consulta.carregando} permissions={semEdicao} rowActions={acoes}
      toolbarStart={caixasImplantacao.length > 0 && <Button size="small" variant="contained" onClick={() => setImplantando(true)}>
        Implantar saldo inicial
      </Button>} />
    {implantando && <SaldoInicial caixas={caixasImplantacao} fechar={() => setImplantando(false)} concluir={implantado} />}
  </PageShell>;
}

function DetalheOperacao({ caixaId, operacaoId, fechar }) {
  const consulta = useConsulta(`${API}/${caixaId}/operacoes/${operacaoId}`);
  const { user } = useAuth();
  const movimento = consulta.data?.[0];
  const [recurso, menu] = caminhoDocumento[movimento?.documentoFluxoTipo] ?? [];
  const rota = movimento?.documentoFluxoTipo === 'SOLICITACAO' && hasMenu(user, 'caixas-autorizacao') ? 'autorizacao'
    : hasMenu(user, menu) ? recurso : null;
  return <Dialog open onClose={fechar} fullWidth maxWidth="sm">
    <DialogTitle>Documento financeiro</DialogTitle>
    <DialogContent dividers>
      {consulta.carregando && <LinearProgress />}
      {consulta.erro && <Alert severity="error">{consulta.erro}</Alert>}
      {consulta.data?.map((mov) => <Stack spacing={1} key={mov.id} sx={{ mb: 2 }}>
        <Typography variant="subtitle1">{fatos[mov.fato] || mov.fato}</Typography>
        <Typography>{mov.descricao}</Typography>
        {mov.observacoes && <Typography variant="body2">{mov.observacoes}</Typography>}
        <Typography variant="body2">Referência {mov.documento || mov.operacaoId}</Typography>
        <Typography variant="body2">{mov.usuario} · {horario(mov.dataHora)}</Typography>
        <Indicadores label="Saldos na efetivação" dados={mov}
          campos={[[ 'saldoAnterior', 'Saldo anterior' ], [ 'valor', mov.natureza === 'ENTRADA' ? 'Entrada' : 'Saída' ], [ 'saldoPosterior', 'Saldo posterior' ]]} />
      </Stack>)}
    </DialogContent>
    <ThreeTonActionBar>
      {movimento && titulosRecibos[movimento.tipo] && <CaixaRelatorios recibos={[{ id: operacaoId, tipo: movimento.tipo,
        url: `${API}/${caixaId}/operacoes/${operacaoId}/recibo` }]} />}
      {rota && <ThreeTonButton action="view" component={Link} to={`/caixas/${rota}?documento=${movimento.documentoFluxoId}`}>
        Abrir documento nº {movimento.documentoFluxoNumero}
      </ThreeTonButton>}
      {movimento?.prestacaoEventoId && hasMenu(user, 'caixas-prestacao-eventos') && <ThreeTonButton action="view" component={Link}
        to={`/caixas/prestacao-eventos?documento=${movimento.prestacaoEventoId}`}>Abrir prestação do evento</ThreeTonButton>}
      <ThreeTonButton action="close" onClick={fechar}>Fechar</ThreeTonButton>
    </ThreeTonActionBar>
  </Dialog>;
}

export function ExtratoCaixasPage() {
  const [params, setParams] = useSearchParams();
  const catalogo = useConsulta(API + '/opcoes');
  const caixas = catalogo.data || [];
  const caixaId = Number(params.get('caixa')) || caixas[0]?.id || null;
  const [filtros, setFiltros] = useState(() => ({ de: params.get('de'), ate: params.get('ate'), documento: params.get('documento') }));
  const operacao = params.get('operacao');
  const setOperacao = (id) => setParams((anteriores) => {
    const novos = new URLSearchParams(anteriores);
    if (id) novos.set('operacao', id); else novos.delete('operacao');
    return novos;
  });
  const [reservas, setReservas] = useState(false);
  function limparFiltros() {
    setFiltros({});
    const novos = new URLSearchParams(params);
    for (const chave of ['de', 'ate', 'documento']) novos.delete(chave);
    if (novos.toString() !== params.toString()) setParams(novos, { replace: true });
  }
  const alterar = (campo, valor) => setFiltros((anterior) => ({ ...anterior, [campo]: valor }));
  const consulta = useConsulta(caixaId ? `${API}/${caixaId}/extrato` : null, filtros);
  const acoes = [{
    id: 'documento', label: 'Ver documento', icon: <ReceiptLongOutlined fontSize="small" />, primary: true, placement: 'toolbar',
    onExecute: (row) => setOperacao(row.operacaoId),
  }];
  return <PageShell fillHeight spacing={2}>
    <Typography variant="h1">Extrato de Movimentações</Typography>
    {(catalogo.erro || consulta.erro) && <Alert severity="error">{catalogo.erro || consulta.erro}</Alert>}
    <FilterContainer>
      <Seletor filtro label="Caixa" options={caixas} value={caixaId} onChange={(valor) => setParams((anteriores) => {
        const novos = new URLSearchParams(anteriores);
        if (valor) novos.set('caixa', valor);
        else novos.delete('caixa');
        novos.delete('operacao');
        return novos;
      })} />
    </FilterContainer>
    {consulta.data && <Indicadores label="Resumo do extrato" dados={consulta.data.saldo} campos={valores} />}
    <ThreeTonDataGridWithSearch gridId="caixas-extrato" rows={consulta.data?.movimentos || []} columns={colunasExtrato}
      additionalFilters={{
        activeCount: [filtros.de || filtros.ate, filtros.fato, filtros.documento, filtros.eventoId, filtros.atividadeId].filter(Boolean).length,
        disabled: !caixaId,
        onClear: limparFiltros,
        dialog: {
          title: 'Filtros do extrato',
          content: (
            <FilterContainer>
              <Datas filtros={filtros} alterar={alterar} />
              <Seletor filtro label="Fato gerador" options={Object.entries(fatos).map(([id, nome]) => ({ id, nome }))}
                value={filtros.fato} onChange={(valor) => alterar('fato', valor)} />
              <FilterTextField label="Documento" value={filtros.documento ?? ''} sx={{ flex: '1 1 160px' }}
                onChange={(e) => alterar('documento', e.target.value)} />
              {[['eventoId', 'Nº do evento'], ['atividadeId', 'Nº da atividade']].map(([campo, label]) => (
                <FilterTextField key={campo} label={label} type="number" value={filtros[campo] ?? ''} sx={{ flex: '1 1 110px' }}
                  slotProps={{ htmlInput: { min: 1 } }} onChange={(e) => alterar(campo, e.target.value)} />
              ))}
            </FilterContainer>
          ),
        },
      }}
      getRowId={rowId} ariaLabel="Movimentações do caixa" fillHeight
      loading={!!(consulta.carregando || catalogo.carregando)} permissions={semEdicao} rowActions={acoes}
      toolbar={consulta.data && <Button size="small" onClick={() => setReservas(true)} disabled={!consulta.data.reservas.length}>
        Ver reservas vigentes
      </Button>} />
    {operacao && <DetalheOperacao caixaId={caixaId} operacaoId={operacao} fechar={() => setOperacao(null)} />}
    {reservas && <Dialog open fullWidth maxWidth="md" onClose={() => setReservas(false)}>
      <DialogTitle>Reservas vigentes</DialogTitle>
      <DialogContent dividers>
        <ThreeTonDataGridWithSearch gridId="caixas-reservas" columns={colunasReservas} rows={consulta.data?.reservas || []}
          getRowId={rowId} ariaLabel="Reservas vigentes" height="min(48vh, 380px)" permissions={semEdicao} />
      </DialogContent>
      <ThreeTonActionBar><ThreeTonButton action="close" onClick={() => setReservas(false)}>Fechar</ThreeTonButton></ThreeTonActionBar>
    </Dialog>}
  </PageShell>;
}
