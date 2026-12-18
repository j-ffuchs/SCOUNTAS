import { ThreeTonActionBar } from 'shared/components/ThreeTonActionBar';
import { ThreeTonButton } from 'shared/components/ThreeTonButton';
import React, { useId, useState } from 'react';
import axios from 'axios';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Alert, Button, Chip, Dialog, DialogContent, DialogTitle, FormControlLabel, LinearProgress,
  MenuItem, Stack, Switch, Tab, Tabs, Typography, useMediaQuery,
} from '@mui/material';
import { FilterContainer, FilterSelect } from 'shared/components/filters';
import VisibilityOutlined from '@mui/icons-material/VisibilityOutlined';
import { ThreeTonDataGridWithSearch } from 'shared/components/3TonDataGrid';
import { apiError } from '../../api/http';
import { useAuth } from '../../auth/AuthContext';
import { hasMenu, isAdmin } from '../../auth/accessPolicy';
import PageShell from '../ui/PageShell';
import { formatDate, todayLocalISO } from '../ui/format';
import { FilterDateField } from '../ui/DateField';
import { useConfirm } from '../ui/ConfirmProvider';
import { baixar, colunaMoeda, horario, moeda, semEdicao } from '../prestacao/prestacaoUi';
import { estados, Situacao, situacaoRecursos, useConsulta } from './caixaUi';
import CaixaRelatorios, { titulosRecibos } from './CaixaRelatorios';
import { CaixaAcaoForm, CaixaDocumentoForm, formas, meios, modalidades, nomesAcoes, semanticaCaixa } from './CaixaDocumentoForm';
import AnexosSolicitacao, { useEnvioAnexos } from './AnexosSolicitacao';
import { moedaDisponivel } from './ParcelasSolicitacao';

const telas = {
  DOACAO: { titulo: 'Lançamento de Doações', novo: 'Registrar doação', recurso: 'doacoes' },
  SOLICITACAO: { titulo: 'Solicitação de Recursos', novo: 'Solicitar recursos', recurso: 'solicitacoes' },
  TRANSFERENCIA: { titulo: 'Transferências entre Caixas', novo: 'Nova transferência', recurso: 'transferencias' },
};
const abas = ['Parcelas', 'Histórico', 'Comprovantes'];
const rowId = (row) => row.id;

function acoesPara(doc, gestor) {
  if (doc.situacao === 'RASCUNHO') return ['abrir', 'cancelar'];
  if (doc.situacao === 'ABERTA') {
    if (!gestor) return ['cancelar'];
    return doc.tipo === 'DOACAO' ? ['confirmar', 'rejeitar', 'cancelar'] : ['autorizar', 'rejeitar', 'cancelar'];
  }
  if (['EFETIVADA', 'CONFIRMADA'].includes(doc.situacao)) return gestor ? ['estornar'] : [];
  if (['AUTORIZADA', 'BAIXADA'].includes(doc.situacao)) {
    const adiantamento = doc.dados.modalidade === 'ADIANTAMENTO' && doc.atividadeId;
    const pendente = (tipo) => doc.historico.some((r) => r.acao === tipo && !doc.historico.some((d) => d.dados.eventoId === r.id));
    return [
      ...(gestor && doc.situacao === 'AUTORIZADA' ? ['baixar', doc.liberado ? 'encerrarLiberacao' : 'cancelar'] : []),
      ...(doc.pendente || (adiantamento && doc.liberado) ? ['comprovar'] : []),
      ...(adiantamento && doc.pendente ? ['solicitarConversao'] : []),
      ...(gestor && (doc.pendente || (doc.atividadeId && doc.utilizado)) ? ['devolver'] : []),
      ...(gestor && !doc.dados.modalidade && doc.pendente ? ['utilizar'] : []),
      ...(gestor && pendente('SOLICITACAO_COMPROVAR') ? ['aprovarComprovacao', 'rejeitarComprovacao'] : []),
      ...(gestor && pendente('SOLICITACAO_SOLICITARCONVERSAO') ? ['converter'] : []),
      ...(gestor && doc.liberado && !doc.utilizado && !doc.devolvido ? ['estornar'] : []),
    ];
  }
  return [];
}

function labelAcao(row) {
  const sufixo = row.acao.split('_').slice(1).join('_');
  return { REGISTRAR: 'Registro', EFETIVAR: 'Efetivação', CANCELAR_ATIVIDADE: 'Cancelamento da atividade' }[sufixo]
    || Object.entries(nomesAcoes).find(([id]) => id.toUpperCase() === sufixo)?.[1] || nomesAcoes[row.acao.toLowerCase()] || row.acao;
}

const colunasHistorico = [
  { id: 'dataHora', accessor: 'dataHora', header: 'Data e hora', format: horario },
  { id: 'acao', accessor: labelAcao, header: 'Ação' },
  { id: 'situacao', accessor: 'situacao', header: 'Situação', format: (status) => <Situacao status={status} /> },
  { id: 'usuario', accessor: 'usuario', header: 'Usuário' },
  { id: 'descricao', accessor: (row) => row.dados.descricao || row.descricao, header: 'Descrição', minWidth: 180, textPreview: true },
  colunaMoeda('valor', 'Valor', (row) => row.dados.valor),
  { id: 'documento', accessor: 'documento', header: 'Referência', textPreview: true },
  { id: 'pagamento', accessor: (row) => row.dados.meio && row.dados.beneficiario
    ? [row.dados.beneficiario, meios[row.dados.meio], formas[row.dados.formaLiberacao]].filter(Boolean).join(' · ') : '', header: 'Pagamento', textPreview: true },
];
const colunasParcelas = [
  { id: 'caixa', accessor: 'caixa', header: 'Caixa', minWidth: 140 },
  { id: 'restricao', accessor: 'finalidadeRestrita', header: 'Doação vinculada' },
  colunaMoeda('valor', 'Valor', (item) => item.valor),
];
const colunasAplicacao = [
  colunaMoeda('autorizado', 'Autorizado', (item) => item.autorizado),
  colunaMoeda('reservado', 'Reservado', (item) => item.reservado),
  colunaMoeda('liberado', 'Liberado', (item) => item.liberado),
  colunaMoeda('utilizado', 'Utilizado', (item) => item.utilizado),
  colunaMoeda('devolvido', 'Devolvido', (item) => item.devolvido),
  colunaMoeda('pendente', 'Saldo pendente', (item) => item.pendente),
];
const colunasDisponibilidade = [
  { id: 'disponivel', accessor: 'disponivel', header: 'Disponível', format: moedaDisponivel, align: 'right' },
  { id: 'projetado', accessor: 'projetado', header: 'Projetado', align: 'right',
    format: (valor) => <Typography component="span" variant="inherit" color={valor < 0 ? 'warning.main' : 'inherit'}>
      {moedaDisponivel(valor)}
    </Typography> },
];
const colunasAnexos = [{ id: 'nome', accessor: 'nome', header: 'Comprovante', minWidth: 230 }];

function Detalhe({ doc, url, gestor, user, atualizar, fechar, categorias }) {
  const solicitacao = doc.tipo === 'SOLICITACAO';
  const estreito = useMediaQuery('(max-width: 599px)');
  const confirm = useConfirm();
  const [aba, setAba] = useState('Parcelas');
  const [acao, setAcao] = useState(null);
  const [arquivoPendente, setArquivoPendente] = useState(false);
  const [erro, setErro] = useState('');
  const [anexos, setAnexos] = useState(doc.anexos);
  const envio = useEnvioAnexos();
  const ocupado = arquivoPendente || envio.enviando;
  const caixaExtrato = doc.origemId || doc.itens.find((item) => gestor || item.secaoId === user?.sessaoId)?.caixaId;
  const anexosUrl = `${url}/${doc.id}/anexos`;
  const download = [{
    id: 'baixar', label: 'Baixar comprovante', primary: true, placement: 'toolbar',
    onExecute: async ({ id, nome }) => {
      try { await baixar(`${anexosUrl}/${id}`, nome); } catch (error) { setErro(apiError(error, 'Falha ao baixar o comprovante.')); }
    },
  }];
  async function enviar(e) {
    const [arquivo] = e.target.files;
    e.target.value = '';
    if (!arquivo || arquivoPendente) return;
    setErro('');
    setArquivoPendente(true);
    try {
      await axios.post(anexosUrl, arquivo, {
        headers: { 'Content-Type': arquivo.type, 'X-Nome-Arquivo': encodeURIComponent(arquivo.name) },
      });
      atualizar();
    } catch (error) {
      setErro(apiError(error, 'Não foi possível anexar o comprovante.'));
    } finally {
      setArquivoPendente(false);
    }
  }
  function excluir(row) {
    return confirm({
      title: 'Excluir anexo?', message: `O arquivo ${row.nome} será retirado da solicitação.`, confirmLabel: 'Excluir',
      onConfirm: async () => {
        setArquivoPendente(true);
        try {
          await axios.delete(`${anexosUrl}/${row.id}`);
          setAnexos((atual) => atual.filter(({ id }) => id !== row.id));
        } finally {
          setArquivoPendente(false);
        }
      },
    });
  }
  const c = doc.dados;
  const colunas = solicitacao ? [
    { ...colunasParcelas[0], minWidth: 85, textPreview: true }, { ...colunasParcelas[2], header: 'Solicitado' },
    ...(!estreito ? colunasDisponibilidade : []),
  ] : colunasParcelas;
  return <>
    <Dialog open fullWidth maxWidth="lg" onClose={ocupado ? undefined : fechar}>
      <DialogTitle>Documento nº {doc.numero} · {doc.finalidade}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={1.5}>
          {erro && <Alert severity="error" onClose={() => setErro('')}>{erro}</Alert>}
          <Stack direction="row" sx={{ gap: 1.5, alignItems: 'center', flexWrap: 'wrap' }}>
            <Situacao status={situacaoRecursos(doc)} /><Typography fontWeight={650}>{moeda(doc.valor)}</Typography>
            <Typography variant="body2">{formatDate(doc.competencia)} · {doc.autor}</Typography>
            {doc.prazo && <Typography variant="body2">Prazo {formatDate(doc.prazo)}</Typography>}
            {!!doc.pendente && <Chip label={`Pendente ${moeda(doc.pendente)}`} size="small" color="warning" />}
          </Stack>
          {(doc.secao || doc.atividade || doc.evento) && <Typography variant="body2">
            {[doc.secao, doc.atividade, doc.evento].filter(Boolean).join(' · ')}
          </Typography>}
          {doc.tipo === 'DOACAO' && <Typography variant="body2">
            {[c.anonima ? 'Anônima' : c.doador, meios[c.meio], c.restrita ? 'Finalidade vinculada' : 'Uso livre'].filter(Boolean).join(' · ')}
          </Typography>}
          {c.beneficiario && <Typography variant="body2">Favorecido previsto {c.beneficiario}</Typography>}
          {doc.tipo === 'SOLICITACAO' && <>
            <Typography variant="body2">{[modalidades[c.modalidade] || 'Modalidade histórica', formas[c.formaLiberacao],
              categorias?.find((categoria) => categoria.id === c.categoriaId)?.nome,
              doc.creditoOrigemId && `Solicitação de créditos nº ${doc.creditoOrigemId}`].filter(Boolean).join(' · ')}</Typography>
            {c.descricao && <Typography variant="body2">{c.descricao}</Typography>}
            {c.utilizacaoPrevista && <Typography variant="body2">Utilização prevista {formatDate(c.utilizacaoPrevista)}</Typography>}
            <Typography variant="body2">Liberado {moeda(doc.liberado)} · Comprovado {moeda(doc.comprovado ?? doc.utilizado)} ·
              Devolvido {moeda(doc.devolvido)} · Pendente {moeda(doc.pendente)}</Typography>
          </>}
          {doc.tipo === 'TRANSFERENCIA' && <Typography variant="body2">
            Saldo anterior na origem {moeda(c.saldoAnterior)} · Saldo resultante {moeda(c.saldoResultante)}
          </Typography>}
          {doc.observacoes && <Typography variant="body2">{doc.observacoes}</Typography>}
          <Tabs value={aba} variant="scrollable" onChange={(_, value) => setAba(value)}>
            {abas.map((nome) => <Tab key={nome} label={nome} value={nome} />)}
          </Tabs>
          {aba === 'Parcelas' && <ThreeTonDataGridWithSearch gridId={`caixas-documento-parcelas-${doc.tipo.toLowerCase()}`}
            rows={doc.itens} columns={colunas} getRowId={rowId} height="min(39vh, 330px)"
            renderDetail={solicitacao ? (item) => <Stack spacing={0.5} sx={{ p: 1 }}>
              <Typography variant="body2">{item.caixa}{item.finalidadeRestrita && ` · Doação vinculada: ${item.finalidadeRestrita}`}</Typography>
              <Typography variant="body2" color={item.projetado < 0 ? 'warning.main' : 'text.primary'}>
                Saldo disponível {moedaDisponivel(item.disponivel)} · Saldo projetado {moedaDisponivel(item.projetado)}
                {item.projetado < 0 && ' · Saldo insuficiente para autorizar'}
              </Typography>
              <Stack direction="row" sx={{ gap: 1.5, flexWrap: 'wrap' }}>
                {colunasAplicacao.map(({ id, header }) => <Typography key={id} variant="body2">
                  {header} {moedaDisponivel(item[id])}
                </Typography>)}
              </Stack>
            </Stack> : undefined}
            permissions={semEdicao} ariaLabel="Parcelas do documento" />}
          {aba === 'Histórico' && <ThreeTonDataGridWithSearch gridId="caixas-documento-historico"
            rows={doc.historico} columns={colunasHistorico} getRowId={rowId} height="min(39vh, 330px)"
            permissions={semEdicao} ariaLabel="Histórico do documento" />}
          {aba === 'Comprovantes' && (solicitacao ? <AnexosSolicitacao anexos={anexos} envio={envio} endpoint={anexosUrl}
            podeAnexar={doc.podeAnexar} podeExcluir={doc.podeExcluirAnexo} ocupado={ocupado}
            aoIncluir={(anexo) => setAnexos((atual) => [...atual.filter(({ id }) => id !== anexo.id), anexo])} aoExcluir={excluir} />
            : <ThreeTonDataGridWithSearch gridId="caixas-documento-anexos" rows={doc.anexos} columns={colunasAnexos}
            getRowId={rowId} height="min(34vh, 295px)" permissions={semEdicao} rowActions={download} ariaLabel="Comprovantes anexados"
            toolbarStart={doc.podeAnexar && <Button component="label" size="small" disabled={arquivoPendente}>
              Anexar comprovante
              <input type="file" hidden accept="application/pdf,image/png,image/jpeg,image/webp" onChange={enviar} />
            </Button>} />)}
        </Stack>
      </DialogContent>
      <ThreeTonActionBar>
        <CaixaRelatorios url={`${url}/${doc.id}`} recibos={doc.historico.filter((evento) => titulosRecibos[evento.acao])
          .map((evento) => ({ id: evento.id, tipo: evento.acao, dataHora: evento.dataHora }))} />
        {doc.baixaId && caixaExtrato && hasMenu(user, 'caixas-extrato') && <ThreeTonButton action="view" component={Link} disabled={ocupado}
          to={`/caixas/extrato?caixa=${caixaExtrato}&documento=${doc.id}`}>Ver extrato</ThreeTonButton>}
        <ThreeTonButton action="close" onClick={fechar} disabled={ocupado}>Fechar</ThreeTonButton>
        {acoesPara(doc, gestor).map((id) => <ThreeTonButton action={semanticaCaixa[id]} key={id} onClick={() => setAcao(id)} disabled={ocupado}>{nomesAcoes[id]}</ThreeTonButton>)}
      </ThreeTonActionBar>
    </Dialog>
    {acao && <CaixaAcaoForm acao={acao} doc={{ ...doc, anexos }} url={url} categorias={categorias} fechar={() => setAcao(null)} atualizar={() => {
      setAcao(null);
      atualizar();
    }} />}
  </>;
}

function Segregacao() {
  const url = '/api/caixas/segregacao';
  const consulta = useConsulta(url);
  const [valor, setValor] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState('');
  async function mudar(ativa) {
    setOcupado(true);
    setErro('');
    try {
      await axios.put(url, { ativa });
      setValor(ativa);
    } catch (error) {
      setErro(apiError(error, 'Falha ao alterar a segregação.'));
    } finally {
      setOcupado(false);
    }
  }
  return <Stack spacing={0.5}>
    {(erro || consulta.erro) && <Alert severity="error">{erro || consulta.erro}</Alert>}
    <FormControlLabel label="Exigir outro aprovador para solicitações e doações" control={<Switch size="small"
      disabled={ocupado || !consulta.data} checked={valor ?? consulta.data?.ativa ?? false} onChange={(_, ativa) => mudar(ativa)} />} />
  </Stack>;
}

const listarColunas = (tipo) => [
  { id: 'numero', accessor: 'numero', header: 'Nº', valueType: 'number', width: 80 },
  { id: 'competencia', accessor: 'competencia', header: 'Data', valueType: 'date', format: formatDate },
  { id: 'finalidade', accessor: 'finalidade', header: 'Finalidade', minWidth: 180, textPreview: true },
  { id: 'situacao', accessor: situacaoRecursos, header: 'Situação', format: (status) => <Situacao status={status} />,
    textValue: (status) => estados[status]?.[0] || status },
  colunaMoeda('valor', 'Valor', (doc) => doc.valor),
  ...(tipo === 'SOLICITACAO' ? [
    { id: 'secao', accessor: 'secao', header: 'Seção' },
    { id: 'ramo', accessor: 'ramo', header: 'Ramo' },
    { id: 'atividade', accessor: 'atividade', header: 'Atividade' },
    { id: 'origem', accessor: (doc) => doc.atividadeId ? 'Vinculada à atividade' : 'Independente', header: 'Origem' },
    { id: 'modalidade', accessor: (doc) => modalidades[doc.dados.modalidade] || 'Histórica', header: 'Modalidade' },
    { id: 'prazo', accessor: 'prazo', header: 'Prazo', valueType: 'date', format: (prazo, row) => prazo && row.pendente
      && prazo < todayLocalISO('America/Sao_Paulo') ? <Chip label={`Vencida · ${formatDate(prazo)}`} size="small" color="warning" /> : formatDate(prazo) },
    colunaMoeda('pendente', 'Pendência', (doc) => doc.pendente),
  ] : []),
  { id: 'autor', accessor: 'autor', header: 'Responsável' },
];

function filtrosDosRecursos(rows, filtros) {
  return rows.filter((row) => (!filtros.de || row.competencia >= filtros.de) && (!filtros.ate || row.competencia <= filtros.ate)
    && [['secao', row.secaoId], ['ramo', row.ramoId], ['autor', row.autorId], ['atividade', row.atividadeId],
      ['modalidade', row.dados.modalidade || 'HISTORICA'], ['situacao', situacaoRecursos(row)],
      ['origem', row.atividadeId ? 'VINCULADA' : 'INDEPENDENTE']].every(([campo, valor]) => !filtros[campo] || String(valor) === filtros[campo]));
}

function FiltrosDosRecursos({ id, rows, inicial, fechar, aplicar }) {
  const [filtros, setFiltros] = useState(inicial);
  const alterar = (campo, valor) => setFiltros((atual) => ({ ...atual, [campo]: valor }));
  const periodoInvalido = Boolean(filtros.de && filtros.ate && filtros.de > filtros.ate);
  const opcoes = (id, nome) => [...new Map(rows.filter((r) => r[id]).map((r) => [r[id], r[nome]]))]
    .sort((a, b) => a[1].localeCompare(b[1], 'pt-BR'));
  const seletores = [
    ['secao', 'Seção', opcoes('secaoId', 'secao')], ['ramo', 'Ramo', opcoes('ramoId', 'ramo')],
    ['autor', 'Solicitante', opcoes('autorId', 'autor')], ['atividade', 'Atividade', opcoes('atividadeId', 'atividade')],
    ['situacao', 'Situação', Object.entries(estados).filter(([id]) => rows.some((r) => situacaoRecursos(r) === id)).map(([id, [nome]]) => [id, nome])],
    ['modalidade', 'Modalidade', [...Object.entries(modalidades), ['HISTORICA', 'Histórica']]],
    ['origem', 'Origem', [['INDEPENDENTE', 'Independente'], ['VINCULADA', 'Vinculada à atividade']]],
  ];
  return <Dialog open onClose={fechar} fullWidth maxWidth="sm" aria-labelledby={`${id}-titulo`} slotProps={{ paper: { id } }}>
    <DialogTitle id={`${id}-titulo`}>Filtros de solicitações de recursos</DialogTitle>
    <DialogContent dividers>
      <FilterContainer sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' }, pt: 1 }}>
        {seletores.map(([campo, label, itens]) => <FilterSelect key={campo} label={label} value={filtros[campo] || ''}
          onChange={(e) => alterar(campo, String(e.target.value))} sx={campo === 'origem' ? { gridColumn: '1 / -1' } : undefined}>
          <MenuItem value="">Todas as opções</MenuItem>
          {itens.map(([valor, nome]) => <MenuItem key={valor} value={String(valor)}>{nome}</MenuItem>)}
        </FilterSelect>)}
        <FilterDateField label="De" value={filtros.de || ''} max={filtros.ate} onChange={(e) => alterar('de', e.target.value)} />
        <FilterDateField label="Até" value={filtros.ate || ''} min={filtros.de} onChange={(e) => alterar('ate', e.target.value)}
          error={periodoInvalido} helperText={periodoInvalido ? 'Informe uma data igual ou posterior à data inicial.' : undefined} />
      </FilterContainer>
    </DialogContent>
    <ThreeTonActionBar>
      <ThreeTonButton action="cancel" onClick={fechar}>Cancelar</ThreeTonButton>
      <ThreeTonButton action="apply" disabled={periodoInvalido} onClick={() => aplicar(filtros)}>Aplicar</ThreeTonButton>
    </ThreeTonActionBar>
  </Dialog>;
}

export default function CaixaDocumentosPage({ tipo, financeiro = false }) {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const [revisao, setRevisao] = useState(0);
  const [criando, setCriando] = useState(false);
  const [filtros, setFiltros] = useState({});
  const { de, ate, ...demaisFiltros } = filtros;
  const [modalFiltros, setModalFiltros] = useState(false);
  const modalFiltrosId = useId();
  const solicitacao = tipo === 'SOLICITACAO';
  const tela = telas[tipo];
  const titulo = financeiro ? 'Autorização e Baixa de Recursos' : tela.titulo;
  const url = '/api/caixas/' + tela.recurso;
  const query = financeiro ? { modo: 'financeiro' } : {};
  const id = params.get('documento');
  const lista = useConsulta(url, query, revisao);
  const opcoes = useConsulta(url + '/opcoes', query, revisao);
  const detalhe = useConsulta(id ? `${url}/${id}` : null, query, revisao);
  const atualizar = () => setRevisao((valor) => valor + 1);
  const abrir = (docId) => setParams(docId ? { documento: docId } : {});
  const acoes = [{ id: 'detalhe', label: 'Consultar', icon: <VisibilityOutlined fontSize="small" />,
    primary: true, placement: 'toolbar', onExecute: (row) => abrir(row.id) }];
  const erro = lista.erro || opcoes.erro;
  const rows = lista.data || [];
  return <PageShell fillHeight spacing={2}>
    <Typography variant="h1">{titulo}</Typography>
    {erro && <Alert severity="error">{erro}</Alert>}
    {financeiro && isAdmin(user) && <Segregacao />}
    {id && (detalhe.carregando || detalhe.erro) && <Dialog open onClose={() => abrir(null)} fullWidth maxWidth="sm">
      <DialogTitle>Consultar documento</DialogTitle>
      <DialogContent>{detalhe.erro ? <Alert severity="error">{detalhe.erro}</Alert> : <LinearProgress />}</DialogContent>
      <ThreeTonActionBar><ThreeTonButton action="close" onClick={() => abrir(null)}>Fechar</ThreeTonButton></ThreeTonActionBar>
    </Dialog>}
    <ThreeTonDataGridWithSearch gridId={`caixas-${financeiro ? 'autorizacao' : tela.recurso}`}
      columns={listarColunas(tipo)} rows={solicitacao ? filtrosDosRecursos(rows, filtros) : rows} getRowId={rowId} permissions={semEdicao}
      ariaLabel={titulo} fillHeight loading={!!lista.carregando} rowActions={acoes}
      additionalFilters={solicitacao ? { activeCount: [de || ate, ...Object.values(demaisFiltros)].filter(Boolean).length, open: modalFiltros,
        dialogId: modalFiltrosId, onOpen: () => setModalFiltros(true), onClear: () => setFiltros({}) } : undefined}
      toolbarStart={!financeiro && <Button size="small" variant="contained" disabled={!opcoes.data?.caixas.length} onClick={() => setCriando(true)}>
        {tela.novo}
      </Button>} />
    {solicitacao && modalFiltros && <FiltrosDosRecursos id={modalFiltrosId} rows={rows} inicial={filtros}
      fechar={() => setModalFiltros(false)} aplicar={(novos) => { setFiltros(novos); setModalFiltros(false); }} />}
    {criando && opcoes.data && <CaixaDocumentoForm tipo={tipo} titulo={solicitacao ? 'Solicitar recursos do caixa' : tela.novo} url={url} opcoes={opcoes.data}
      fechar={() => setCriando(false)} concluir={(docId) => { setCriando(false); atualizar(); abrir(docId); }} />}
    {detalhe.data && <Detalhe key={detalhe.data.id} doc={detalhe.data} url={url} gestor={!!opcoes.data?.financeiro}
      categorias={opcoes.data?.categorias} user={user} atualizar={atualizar} fechar={() => abrir(null)} />}
  </PageShell>;
}
