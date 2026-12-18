import { ThreeTonActionBar } from 'shared/components/ThreeTonActionBar';
import { useUnsavedChanges } from '../ui/unsavedChanges';
import { ThreeTonButton } from 'shared/components/ThreeTonButton';
import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { useSearchParams } from 'react-router-dom';
import {
  Alert, Box, Button, Chip, Dialog, DialogContent, DialogTitle, LinearProgress,
  Stack, Tab, Tabs, TextField, Typography,
} from '@mui/material';
import VisibilityOutlined from '@mui/icons-material/VisibilityOutlined';
import EditOutlined from '@mui/icons-material/EditOutlined';
import DeleteOutlined from '@mui/icons-material/DeleteOutlined';
import { ThreeTonDataGridWithSearch } from 'shared/components/3TonDataGrid';
import FinancialSummary from '../../shared/components/FinancialSummary';
import { apiError } from '../../api/http';
import usePostIdempotente from '../../api/usePostIdempotente';
import PageShell from '../ui/PageShell';
import { formatDate } from '../ui/format';
import { Seletor } from '../prestacao/PrestacaoCampos';
import { baixar, colunaMoeda, corSaldo, horario, moeda, semEdicao } from '../prestacao/prestacaoUi';
import CaixaRelatorios from './CaixaRelatorios';
import { totalDespesa } from '../../shared/utils/prestacaoCalculos';
import { useConsulta } from './CaixasPages';
import { meios } from './CaixaDocumentoForm';
import { acoesEvento, EventoContasAcao, semanticaEvento } from './EventoContasAcao';
import { API_EVENTOS, DestinacaoEvento, LinhaEvento, origens, rotuloCriterio } from './EventoContasCampos';

const situacoes = {
  RASCUNHO: ['Rascunho', 'default'], ABERTA: ['Aberta', 'info'], APROVADA: ['Aprovada', 'success'],
  REJEITADA: ['Rejeitada', 'error'], CANCELADA: ['Cancelada', 'default'], ESTORNADA: ['Estornada', 'warning'],
};
const abas = {
  operacoes: 'Operações', receitas: 'Receitas', despesas: 'Despesas', comuns: 'Despesas compartilhadas',
  reembolsos: 'Reembolsos', conciliacao: 'Conciliação', destinacao: 'Destinação', historico: 'Histórico', anexos: 'Comprovantes',
};
const camposResumo = [
  ['bruto', 'Receita bruta'], ['taxas', 'Taxas'], ['creditos', 'Créditos financiados'], ['despesas', 'Despesas próprias'],
  ['compartilhadas', 'Compartilhadas'], ['resultado', 'Resultado líquido'], ['pendente', 'A receber'],
];
const inicial = { operacoes: [], receitas: [], despesas: [], coberturas: [], distribuicao: null, observacoes: '' };
const coluna = (field, header, extra = {}) => ({ id: field, accessor: field, header, ...extra });
const monetaria = (field, header) => colunaMoeda(field, header, (row) => row[field]);
const asId = (row) => row.id ?? row.chave;

function Situacao({ valor }) {
  const [label, color] = situacoes[valor] || [valor, 'default'];
  return <Chip label={label} color={color} variant="outlined" size="small" />;
}

const colunasLista = [
  coluna('id', 'Nº', { valueType: 'number', width: 80 }), coluna('evento', 'Evento', { minWidth: 180 }),
  coluna('dataEvento', 'Data', { valueType: 'date', format: formatDate }), coluna('autor', 'Responsável'),
  coluna('situacao', 'Situação', { format: (valor) => <Situacao valor={valor} />, textValue: (valor) => situacoes[valor]?.[0] || valor }),
  ...camposResumo.map(([id, nome]) => colunaMoeda(id, nome, (row) => row.resumo?.[id], {
    accessor: (row) => row.resumo ? row.resumo[id] / 100 : null, format: (valor) => valor == null ? '—' : moeda(valor * 100),
  })),
];

function Resumo({ apuracao, operacoes }) {
  const resumo = apuracao?.resumo;
  const rows = [{ id: 'operacoes', label: 'Operações', value: operacoes }];
  if (resumo) {
    rows.push(...camposResumo.map(([campo, label]) => ({
      id: campo, label, value: moeda(resumo[campo]),
      emphasis: campo === 'resultado' ? 'balance' : campo === 'bruto' ? 'total' : undefined,
      color: campo === 'resultado' ? corSaldo(resumo.resultado) : undefined,
      separated: campo === 'resultado',
    })));
  }
  return <FinancialSummary rows={rows} />;
}

function Grade({ nome, rows, columns, actions, onAdd, toolbarStart }) {
  return <ThreeTonDataGridWithSearch gridId={`prestacao-eventos-${nome}`} rows={rows} columns={columns}
    getRowId={asId} ariaLabel={abas[nome] || nome} permissions={{ ...semEdicao, canAdd: Boolean(onAdd) }}
    rowActions={actions} onAdd={onAdd} toolbarStart={toolbarStart} fillHeight minBodyRows={3} />;
}

function Documento({ inicialDoc, opcoes, fechar, atualizarLista }) {
  const [doc, setDoc] = useState(inicialDoc);
  const [conteudo, setConteudo] = useState(inicialDoc?.conteudo || inicial);
  const [eventoId, setEventoId] = useState(inicialDoc?.eventoId ?? null);
  const [aba, setAba] = useState('operacoes');
  const [modal, setModal] = useState(null);
  const [sujo, setSujo] = useState(false);
  const [previa, setPrevia] = useState(null);
  const [erro, setErro] = useState('');
  const [erroPrevia, setErroPrevia] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const encerrar = useUnsavedChanges({ dirty: sujo, busy: ocupado, onLeave: fechar });
  const post = usePostIdempotente();
  const financeiro = opcoes.financeiro;
  const editavel = !doc || doc.editavel;
  const consultaCreditos = useConsulta(financeiro && eventoId ? `${API_EVENTOS}/eventos/${eventoId}/creditos` : null);
  const apuracao = sujo ? previa : doc?.apuracao;
  const prestacaoId = doc?.id;
  const versao = doc?.versao;
  const caixas = doc?.caixas || opcoes.caixas;
  const nomeCaixa = (id) => caixas.find((c) => c.id === id)?.nome || opcoes.caixas.find((c) => c.id === id)?.nome || 'Caixa';
  const nomeOp = (id) => conteudo.operacoes.find((o) => o.chave === id)?.descricao || 'Despesa comum';

  useEffect(() => {
    if (!sujo || !eventoId) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const { data } = await axios.post(API_EVENTOS + '/prever', { eventoId, prestacaoId, versao, ...conteudo }, { signal: controller.signal });
        if (!controller.signal.aborted) {
          setPrevia(data);
          setErroPrevia('');
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setPrevia(null);
          setErroPrevia(apiError(error, 'Não foi possível calcular a prévia.'));
        }
      }
    }, 280);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [conteudo, eventoId, prestacaoId, versao, sujo]);

  function editar(patch) {
    setSujo(true);
    setPrevia(null);
    setErroPrevia('');
    setConteudo((estado) => ({ ...estado, ...patch }));
  }
  function aplicarDocumento(data) {
    setDoc(data);
    setConteudo(data.conteudo);
    setSujo(false);
    setModal(null);
    setErro('');
    atualizarLista(data.id);
  }
  async function salvar() {
    if (ocupado || !eventoId) return;
    setOcupado(true);
    setErro('');
    try {
      const entrada = { eventoId, versao: doc?.versao, ...conteudo };
      const { data } = doc ? await axios.put(`${API_EVENTOS}/${doc.id}`, entrada) : await post(API_EVENTOS, entrada);
      aplicarDocumento(data);
    } catch (error) {
      setErro(apiError(error, 'Falha ao gravar o rascunho.'));
    } finally {
      setOcupado(false);
    }
  }
  async function anexar(e) {
    const [arquivo] = e.target.files;
    e.target.value = '';
    if (!arquivo || !doc) return;
    setOcupado(true);
    try {
      const { data: anexo } = await axios.post(`${API_EVENTOS}/${doc.id}/anexos`, arquivo,
        { headers: { 'Content-Type': arquivo.type, 'X-Nome-Arquivo': encodeURIComponent(arquivo.name) } });
      setDoc((atual) => ({ ...atual, anexos: [...atual.anexos.filter((a) => a.id !== anexo.id), anexo] }));
    } catch (error) {
      setErro(apiError(error, 'Falha ao anexar comprovante.'));
    } finally {
      setOcupado(false);
    }
  }

  const incluirLinha = editavel && eventoId && (aba === 'operacoes' || conteudo.operacoes.length > 0)
    ? () => setModal({ linha: null }) : undefined;
  const destinoArray = aba === 'comuns' ? 'despesas' : aba;
  const salvarLinha = (linha) => {
    const itens = conteudo[destinoArray];
    const patch = { [destinoArray]: itens.some((item) => item.chave === linha.chave)
      ? itens.map((item) => item.chave === linha.chave ? linha : item) : [...itens, linha] };
    if (aba === 'operacoes' && linha.caixas.length === 1) {
      patch.receitas = conteudo.receitas.map((r) => r.operacao === linha.chave ? { ...r, rateio: null } : r);
      patch.despesas = conteudo.despesas.map((d) => d.operacao === linha.chave ? { ...d, rateio: null, caixaExclusivo: null } : d);
    }
    editar(patch);
    setModal(null);
  };
  const remover = (linha) => {
    if (aba === 'operacoes' && [...conteudo.receitas, ...conteudo.despesas]
      .some((item) => item.operacao === linha.chave || item.rateioOperacoes?.destinos.some(({ id }) => id === linha.chave))) {
      setErro('Remova ou redirecione os lançamentos vinculados antes de remover a operação.');
      return;
    }
    editar({ [destinoArray]: conteudo[destinoArray].filter((item) => item.chave !== linha.chave) });
  };
  const acoesLinhas = editavel ? [
    { id: 'editar', kind: 'edit', label: 'Alterar', icon: <EditOutlined fontSize="small" />, primary: true, placement: 'toolbar',
      visible: (linha) => !!linha.chave, onExecute: (linha) => setModal({ linha }) },
    { id: 'remover', kind: 'delete', label: 'Excluir', icon: <DeleteOutlined fontSize="small" />, placement: 'toolbar',
      visible: (linha) => !!linha.chave, onExecute: remover },
  ] : [];
  const rateios = [...(apuracao?.receitas || []), ...(apuracao?.despesas || [])];
  const acoesComRateio = [...acoesLinhas, {
    id: 'rateio', label: 'Ver rateio', primary: !editavel, placement: 'toolbar',
    visible: (linha) => rateios.some((r) => r.chave === linha.chave && r.rateio.length > 0),
    onExecute: (linha) => setModal({ rateio: rateios.find((r) => r.chave === linha.chave).rateio }),
  }];
  const recibos = conteudo.receitas.map((r) => ({
    ...r, operacaoNome: nomeOp(r.operacao), meioNome: meios[r.meio], origemNome: origens[r.origem],
    liquido: (r.conferido ?? r.bruto) - r.taxas, pendente: (r.conferido ?? r.bruto) - r.taxas - r.recebido,
    diferenca: (r.conferido ?? r.bruto) - r.bruto,
  }));
  const colsReceita = [
    coluna('operacaoNome', 'Operação'), coluna('origemNome', 'Origem'), coluna('meioNome', 'Meio'),
    coluna('data', 'Data', { valueType: 'date', format: formatDate }), monetaria('bruto', 'Bruto'),
    monetaria('taxas', 'Taxas'), monetaria('liquido', 'Líquido'), coluna('documento', 'Comprovante', { textPreview: true }),
  ];
  const despesas = conteudo.despesas.map((d) => ({
    ...d, operacaoNome: nomeOp(d.operacao),
    total: d.total ?? (d.quantidadeMil && d.unitario ? totalDespesa(d.quantidadeMil, d.unitario) : 0),
    grupo: d.caixaExclusivo ? nomeCaixa(d.caixaExclusivo) : d.operacao ? nomeOp(d.operacao) : 'Entre operações',
  }));
  const colsDespesa = [
    coluna('descricao', 'Despesa', { minWidth: 170 }), coluna('grupo', 'Responsabilidade'), coluna('categoriaNome', 'Categoria'),
    coluna('fornecedor', 'Fornecedor'), monetaria('total', 'Valor total'),
    { id: 'reembolso', header: 'Reembolso', accessor: (d) => d.reembolsar ? 'Sim' : '—' },
    { id: 'taxa', header: 'Taxa vinculada', accessor: (d) => d.taxaReceita ? 'Sim' : '—' },
  ];
  const reembolsos = despesas.filter((d) => d.reembolsar).map((d) => {
    const partes = (doc?.reservas || []).filter((r) => r.despesa === d.chave);
    const pago = partes.reduce((total, item) => total + item.pago, 0);
    const cancelado = ['CANCELADA', 'ESTORNADA'].includes(doc?.situacao);
    return { ...d, pago, pendente: cancelado ? 0 : d.total - pago, situacao: cancelado ? 'Cancelado'
      : !doc?.efetivacaoId ? 'Aguardando efetivação' : pago === d.total ? 'Reembolsado' : pago ? 'Parcialmente reembolsado' : 'Pendente' };
  });
  const financeiroFaltas = apuracao?.insuficiencias ?? [];
  const dist = apuracao?.distribuicao;
  const resultados = (apuracao?.caixas || []).map((c) => ({ ...c, caixa: nomeCaixa(c.id) }));
  const operacoes = conteudo.operacoes.map((o) => ({
    ...o, ...(apuracao?.operacoes.find((item) => item.id === o.chave)), caixasNomes: o.caixas.map(({ id }) => nomeCaixa(id)).join(', '),
  }));
  const despesasGeral = apuracao?.operacoes.find((item) => item.id === 'COMUNS');
  if (despesasGeral) operacoes.push(despesasGeral);
  const historico = (doc?.historico || []).map((h) => ({ ...h, motivo: h.dados.motivo || '', documento: h.dados.documento || '',
    meio: meios[h.dados.meio] || '', valor: h.dados.valor || 0 }));
  const anexaveis = doc && !['REJEITADA', 'CANCELADA', 'ESTORNADA'].includes(doc.situacao) && (financeiro || doc.editavel);
  const conteudoAba = {
    operacoes: () => <Grade nome="operacoes" rows={operacoes} actions={acoesLinhas} onAdd={incluirLinha} columns={[
      coluna('descricao', 'Operação'), coluna('caixasNomes', 'Caixas participantes', { minWidth: 200, textPreview: true }),
      coluna('responsavel', 'Responsável'), ...camposResumo.map(([id, nome]) => monetaria(id, nome)),
    ]} />,
    receitas: () => <Grade nome="receitas" rows={recibos} columns={colsReceita} actions={acoesComRateio} onAdd={incluirLinha} />,
    despesas: () => <Grade nome="despesas" rows={despesas.filter((d) => d.operacao)} columns={colsDespesa}
      actions={acoesComRateio} onAdd={incluirLinha} />,
    comuns: () => <Grade nome="comuns" rows={despesas.filter((d) => !d.operacao)} columns={colsDespesa}
      actions={acoesComRateio} onAdd={incluirLinha} />,
    reembolsos: () => <Grade nome="reembolsos" rows={reembolsos} columns={[
      coluna('descricao', 'Despesa'), coluna('pagador', 'Favorecido'), monetaria('total', 'Valor devido'),
      monetaria('pago', 'Valor pago'), monetaria('pendente', 'Pendente'), coluna('situacao', 'Situação'),
    ]} />,
    conciliacao: () => <Grade nome="conciliacao" rows={recibos} columns={[
      coluna('operacaoNome', 'Operação'), coluna('meioNome', 'Meio'), monetaria('bruto', 'Informado'),
      { id: 'conferido', header: 'Conferido', accessor: (r) => r.conferido == null ? null : r.conferido / 100,
        valueType: 'currency', format: (valor) => valor == null ? '—' : moeda(valor * 100) },
      monetaria('taxas', 'Taxas'), monetaria('recebido', 'Recebido'), monetaria('pendente', 'Pendente'),
      monetaria('diferenca', 'Divergência'), coluna('divergencia', 'Justificativa', { textPreview: true }),
    ]} />,
    destinacao: () => <Grade nome="destinacao" rows={resultados} toolbarStart={editavel && financeiro &&
      <Button size="small" onClick={() => setModal({ destinos: true })}>Editar destinação</Button>} columns={[
      coluna('caixa', 'Caixa'), ...camposResumo.map(([id, nome]) => monetaria(id, nome)), monetaria('reembolsos', 'A reembolsar'),
    ]} />,
    historico: () => <Grade nome="historico" rows={historico} columns={[
      coluna('dataHora', 'Data e hora', { format: horario }), coluna('usuario', 'Responsável'),
      coluna('acao', 'Ação', { format: (value) => acoesEvento[value] || ({ CRIAR: 'Registro', SALVAR: 'Rascunho salvo' }[value]) || value }),
      coluna('situacao', 'Situação', { format: (valor) => <Situacao valor={valor} /> }),
      coluna('motivo', 'Justificativa', { textPreview: true }), coluna('documento', 'Comprovante'),
      coluna('meio', 'Pagamento'), monetaria('valor', 'Valor pago'),
    ]} />,
    anexos: () => <Grade nome="anexos" rows={doc?.anexos || []} columns={[coluna('nome', 'Comprovante')]}
      toolbarStart={anexaveis && <Button component="label" size="small" disabled={ocupado}>
        Anexar comprovante <input type="file" hidden accept="application/pdf,image/png,image/jpeg,image/webp" onChange={anexar} />
      </Button>} actions={[{
      id: 'baixar', label: 'Baixar', primary: true, placement: 'toolbar', onExecute: ({ id, nome }) =>
        baixar(`${API_EVENTOS}/${doc.id}/anexos/${id}`, nome).catch((error) => setErro(apiError(error, 'Erro ao baixar.'))),
    }]} />,
  };

  return <>
    <Dialog fullScreen open onClose={encerrar}>
      <DialogTitle sx={{ px: { xs: 2, sm: 3, md: 4 }, py: 2 }}>
        {doc ? `Prestação de contas de evento nº ${doc.id}` : 'Nova prestação de contas de evento'}
      </DialogTitle>
      <DialogContent dividers sx={{ display: 'flex', flexDirection: 'column', minHeight: 0, minWidth: 0,
        gap: 2, overflowY: 'auto', px: { xs: 2, sm: 3, md: 4 }, py: 2 }}>
        {(erro || erroPrevia) && <Alert severity={erro ? 'error' : 'warning'} sx={{ flexShrink: 0 }}
          onClose={() => { setErro(''); setErroPrevia(''); }}>{erro || erroPrevia}</Alert>}
        <Box sx={{ display: 'grid', flex: '1 1 0px', minWidth: 0, minHeight: 'min-content', gap: 2,
          gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: '16rem minmax(0, 1fr)' },
          gridTemplateRows: { xs: 'auto minmax(min-content, 1fr)', md: 'minmax(min-content, 1fr)' } }}>
          <Box component="aside" sx={{ alignSelf: 'start', minWidth: 0 }}>
            <Resumo apuracao={apuracao} operacoes={conteudo.operacoes.length} />
          </Box>
          <Stack spacing={1.5} useFlexGap sx={{ minWidth: 0, minHeight: 'min-content' }}>
            <Stack direction="row" sx={{ gap: 2, alignItems: 'center', flexWrap: 'wrap', pt: 1 }}>
              {doc ? <Typography variant="h6" sx={{ overflowWrap: 'anywhere' }}>{doc.evento}</Typography> : <Box sx={{ width: 'min(460px, 100%)' }}>
                <Seletor label="Evento" options={opcoes.eventos} value={eventoId} onChange={(id) => { setEventoId(id); setSujo(true); }} required />
              </Box>}
              <Situacao valor={doc?.situacao || 'RASCUNHO'} />
              {doc?.situacao === 'APROVADA' && !doc.efetivacaoId && <Chip label="Aguardando liquidação" size="small" color="warning" />}
            </Stack>
            <Tabs value={aba} onChange={(_, value) => setAba(value)} variant="scrollable" scrollButtons="auto"
              aria-label="Itens da prestação de contas de evento" sx={{ minHeight: 44, '& .MuiTab-root': { minHeight: 44 } }}>
              {Object.entries(abas).map(([id, label]) => <Tab key={id} value={id} label={label} />)}
            </Tabs>
            {aba === 'destinacao' && (financeiroFaltas.length > 0 || dist) &&
              <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
                {financeiroFaltas.length > 0 && <Chip color="warning" size="small"
                  label={`Déficit a cobrir ${moeda(financeiroFaltas.reduce((sum, item) => sum + item.valor, 0))}`} />}
                {dist && <Typography variant="body2">
                  {rotuloCriterio(dist.criterio)} · {dist.destinos.map((item) => `${nomeCaixa(item.caixaId)} ${moeda(item.valor)}`).join(' · ')}
                  {' · '}Saldo antes da distribuição {moeda(dist.saldoAnterior)} · Projetado {moeda(dist.saldoResultante)}
                </Typography>}
              </Stack>}
            <Box sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0px', minWidth: 0, minHeight: 'min-content' }}>
              {conteudoAba[aba]()}
            </Box>
            {editavel && aba === 'operacoes' && <TextField label="Observações gerais" size="small" value={conteudo.observacoes}
              onChange={(e) => editar({ observacoes: e.target.value })} />}
          </Stack>
        </Box>
      </DialogContent>
      <ThreeTonActionBar>
        {doc?.apuracao && ['ABERTA', 'APROVADA', 'ESTORNADA'].includes(doc.situacao) && <CaixaRelatorios
          url={`${API_EVENTOS}/${doc.id}`} recibos={doc.recibos} demonstrativo
          secoes={doc.caixas.filter((c) => c.secaoId && doc.apuracao.caixas.some((r) => r.id === c.id))
            .map((c) => ({ id: c.secaoId, nome: c.nome }))} />}
        <ThreeTonButton action={editavel ? 'back' : 'close'} disabled={ocupado} onClick={encerrar} />
        {editavel && <ThreeTonButton action="save" saveShortcut onClick={salvar} disabled={!eventoId || ocupado || (!!doc && !sujo)}>Salvar rascunho</ThreeTonButton>}
        {doc?.acoes.map((acao) => <ThreeTonButton action={semanticaEvento[acao]} key={acao} disabled={sujo || ocupado} onClick={() => setModal({ acao })}>{acoesEvento[acao]}</ThreeTonButton>)}
      </ThreeTonActionBar>
    </Dialog>
    {modal && Object.hasOwn(modal, 'linha') && <LinhaEvento tipo={aba} inicial={modal.linha} conteudo={conteudo} opcoes={opcoes}
      creditos={consultaCreditos.data || []} financeiro={financeiro} fechar={() => setModal(null)} aplicar={salvarLinha} />}
    {modal?.destinos && <DestinacaoEvento inicial={conteudo} apuracao={apuracao} caixas={opcoes.caixas}
      fechar={() => setModal(null)} aplicar={(patch) => { editar(patch); setModal(null); }} />}
    {modal?.acao && <EventoContasAcao doc={doc} acao={modal.acao} fechar={() => setModal(null)} concluir={aplicarDocumento} />}
    {modal?.rateio && <Dialog open fullWidth maxWidth="md" onClose={() => setModal(null)}>
      <DialogTitle>Composição do rateio</DialogTitle>
      <DialogContent dividers>
        <ThreeTonDataGridWithSearch gridId="prestacao-eventos-rateio-linha" ariaLabel="Composição do rateio"
          height="min(44vh, 360px)" permissions={semEdicao} getRowId={asId}
          rows={modal.rateio.map((item, id) => ({
            ...item, id, caixa: nomeCaixa(item.caixaId), operacaoNome: item.operacao ? nomeOp(item.operacao) : '',
            valor: item.valor ?? item.bruto - item.taxas - item.creditos,
          }))} columns={[
            coluna('caixa', 'Caixa'), coluna('operacaoNome', 'Operação'), coluna('base', 'Base', { valueType: 'number' }),
            monetaria('valor', 'Valor atribuído'),
          ]} />
      </DialogContent>
      <ThreeTonActionBar><ThreeTonButton action="close" onClick={() => setModal(null)}>Fechar</ThreeTonButton></ThreeTonActionBar>
    </Dialog>}
  </>;
}

export default function EventoContasPage() {
  const [params, setParams] = useSearchParams();
  const [rev, setRev] = useState(0);
  const [novo, setNovo] = useState(false);
  const id = params.get('documento');
  const lista = useConsulta(API_EVENTOS, {}, rev);
  const opcoes = useConsulta(API_EVENTOS + '/opcoes');
  const detalhe = useConsulta(id && !novo ? `${API_EVENTOS}/${encodeURIComponent(id)}` : null);
  const fechar = () => { setNovo(false); setParams({}); };
  const erro = lista.erro || opcoes.erro || detalhe.erro;
  const acoes = [{
    id: 'consultar', kind: 'view', label: 'Consultar', icon: <VisibilityOutlined fontSize="small" />, primary: true, placement: 'toolbar',
    onExecute: (row) => setParams({ documento: row.id }),
  }];
  return <PageShell fillHeight spacing={2}>
    <Typography variant="h1">Prestação de Contas de Eventos</Typography>
    {erro && <Alert severity="error" onClose={id ? fechar : undefined}>{erro}</Alert>}
    {detalhe.carregando && <LinearProgress />}
    <ThreeTonDataGridWithSearch gridId="prestacao-eventos-lista" rows={lista.data || []} columns={colunasLista}
      getRowId={asId} rowActions={acoes} permissions={semEdicao} fillHeight loading={!!lista.carregando} ariaLabel="Prestações de contas de eventos"
      toolbarStart={<Button size="small" variant="contained" disabled={!opcoes.data?.eventos.length} onClick={() => setNovo(true)}>
        Nova prestação
      </Button>} />
    {opcoes.data && (novo || detalhe.data) && <Documento key={novo ? 'novo' : detalhe.data.id} inicialDoc={novo ? null : detalhe.data}
      opcoes={opcoes.data} fechar={fechar} atualizarLista={() => setRev((i) => i + 1)} />}
  </PageShell>;
}
