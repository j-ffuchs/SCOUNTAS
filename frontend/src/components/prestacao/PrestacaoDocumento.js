import { ThreeTonActionBar } from 'shared/components/ThreeTonActionBar';
import { ThreeTonButton } from 'shared/components/ThreeTonButton';
import React, { useEffect, useRef, useState } from 'react';
import { useUnsavedChanges } from '../ui/unsavedChanges';
import axios from 'axios';
import {
  Alert, Box, Button, Dialog, DialogContent, DialogTitle, LinearProgress, Stack, Tab, Tabs, Typography,
} from '@mui/material';
import CollapsibleAlert from '../../shared/components/CollapsibleAlert';
import { apiError } from '../../api/http';
import DateField from '../ui/DateField';
import { useConfirm } from '../ui/ConfirmProvider';
import { calcularParticipante, calcularResumo, divergenciasDe } from '../../shared/utils/prestacaoCalculos';
import { CampoTexto, Divergencias, ResumoFinanceiro, Seletor } from './PrestacaoCampos';
import PrestacaoParticipantes from './PrestacaoParticipantes';
import PrestacaoItens from './PrestacaoItens';
import PrestacaoAnexos from './PrestacaoAnexos';
import PrestacaoRateio from './PrestacaoRateio';
import { operacoes, semanticaPrestacao } from './PrestacaoOperacao';
import { API, decimal, horario, moeda } from './prestacaoUi';
import CaixaRelatorios from '../caixas/CaixaRelatorios';

const secoes = ['Participantes', 'Despesas', 'Outras receitas', 'Comprovantes'];
const confirmarFinalizacao = {
  title: 'Finalizar prestação de contas', confirmAction: 'send', confirmLabel: 'Confirmar finalização',
  message: <>Deseja finalizar esta prestação de contas?<br /><br />Após a finalização, ela será encaminhada para análise e aprovação e não poderá mais ser editada enquanto estiver na situação Aberta.</>,
};

function corpo(doc) {
  return {
    atividadeId: doc.atividadeId, data: doc.data, observacao: doc.observacao, versao: doc.versao,
    valorIndividual: decimal(doc.valorIndividual),
    ...(doc.financeiroAtividade && { financeiroAtividade: doc.financeiroAtividade.plano }),
    participantes: doc.participantes.filter((item) => item.participou).map((item) => ({
      associadoId: item.associadoId, participou: true, valorPago: decimal(item.valorPago),
      desconto: decimal(item.desconto), aPagar: decimal(item.aPagar),
      ...(doc.financeiroAtividade && { pagamentoConfirmado: item.pagamentoConfirmado }),
      observacao: item.observacao, justificativa: item.justificativa, motivoConvidado: item.motivoConvidado,
    })),
    justificativasNaoParticipantes: doc.participantes.filter((item) => !item.participou && item.creditoUtilizado > 0 && item.justificativa)
      .map(({ associadoId, justificativa }) => ({ associadoId, justificativa })),
    despesas: doc.despesas.map((item) => ({ ...item, quantidade: decimal(item.quantidadeMil, 3), unitario: decimal(item.unitario) })),
    receitas: doc.receitas.map((item) => ({ ...item, valor: decimal(item.valor) })),
  };
}

function atualizarConciliacao(doc, { valorIndividual, participantes }) {
  const anteriores = new Map(doc.participantes.map((pessoa) => [pessoa.associadoId, pessoa]));
  const atualizados = participantes.map((pessoa) => {
    const anterior = anteriores.get(pessoa.associadoId);
    if (!anterior) return pessoa;
    anteriores.delete(pessoa.associadoId);
    const { participou, valorPago, desconto, justificativa, observacao, motivoConvidado, convidado } = anterior;
    const complementoAnterior = anterior.complementoAnterior ?? anterior.aPagar;
    const registro = { ...pessoa, participou, valorPago, desconto, justificativa, observacao, motivoConvidado, convidado,
      pagamentoConfirmado: doc.financeiroAtividade ? anterior.pagamentoConfirmado : participou,
      complementoAnterior: complementoAnterior === pessoa.aPagar ? null : complementoAnterior };
    return { ...registro, ...calcularParticipante(registro) };
  });
  return { ...doc, valorIndividual, participantes: [...atualizados, ...anteriores.values()] };
}

function DadosAprovacao({ doc }) {
  const { situacao, saldoRegularizado, cancelamentoAtividade } = doc.regularizacao ?? {};
  const { destinacoes = [], responsavel, observacao } = saldoRegularizado?.destino || doc.aprovacao.destino || {};
  const pendente = situacao === 'PENDENTE';
  const mostrarSaldo = situacao && !pendente && situacao !== 'NAO_SE_APLICA';
  const resumo = `${pendente ? 'Saldo pendente. ' : ''}Aprovação registrada por ${doc.aprovacao.usuario} em ${horario(doc.aprovacao.data)}.`;
  const temDetalhes = mostrarSaldo || destinacoes.length > 0 || responsavel || observacao || cancelamentoAtividade;
  return <CollapsibleAlert severity={pendente ? 'info' : 'success'} summary={resumo}>
    {temDetalhes ? <>
      {mostrarSaldo && <Typography variant="body2">Saldo {situacao.toLowerCase()}.</Typography>}
      {destinacoes.map((item, indice) => <Typography key={indice} variant="body2">{item.tipo} · {moeda(item.valor)}</Typography>)}
      {responsavel && <Typography variant="body2">Responsável pela regularização · {responsavel}</Typography>}
      {observacao && <Typography variant="body2">{observacao}</Typography>}
      {cancelamentoAtividade && <Typography variant="body2">
        Cancelamento da atividade autorizado por {cancelamentoAtividade.usuario} · {cancelamentoAtividade.motivo}
      </Typography>}
    </> : null}
  </CollapsibleAlert>;
}

function Auditoria({ finalizacao, alteradaEm }) {
  if (!finalizacao && !alteradaEm) return null;
  return <Box component="details" sx={{ px: 2, py: 1, overflowWrap: 'anywhere' }}>
    <Typography component="summary" variant="body2" color="text.secondary" sx={{ cursor: 'pointer', fontWeight: 650 }}>
      Auditoria
    </Typography>
    <Stack spacing={1} sx={{ pt: 1, color: 'text.secondary' }}>
      {finalizacao && <Typography variant="body2">Última finalização por {finalizacao.usuario} em {horario(finalizacao.data)}.</Typography>}
      {alteradaEm && <Typography variant="body2">Última alteração em {horario(alteradaEm)}.</Typography>}
    </Stack>
  </Box>;
}

export default function PrestacaoDocumento({ inicial, modo, opcoes, fechar, salvo, recarregar, operar, consultarHistorico, relatorio, user }) {
  const confirm = useConfirm();
  const [doc, setDoc] = useState(inicial);
  const [aba, setAba] = useState(0);
  const [despesaAnexo, setDespesaAnexo] = useState(null);
  const [sujo, setSujo] = useState(false);
  const [celulaPendente, setCelulaPendente] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState('');
  const [impeditivas, setImpeditivas] = useState([]);
  const [conflito, setConflito] = useState(false);
  const [previa, setPrevia] = useState(null);
  const requisicao = useRef(null);
  const temAlteracoes = sujo || celulaPendente;
  const encerrar = useUnsavedChanges({ dirty: temAlteracoes, busy: ocupado && !requisicao.current,
    onLeave: fechar, onNavigate: () => fechar({ navegando: true }) });
  const editavel = doc?.situacao === 'RASCUNHO' && (modo === 'novo' || (modo === 'alterar' && Boolean(doc.acoes?.alterar)));
  const podeEditar = editavel && !ocupado;
  const atividades = opcoes.atividades.map(({ id, atividade, secao }) => ({ id, nome: atividade, rotulo: `${atividade} · ${secao}` }));

  useEffect(() => {
    setDoc(inicial); setSujo(false); setCelulaPendente(false); setErro(''); setImpeditivas([]); setConflito(false);
  }, [inicial]);
  useEffect(() => () => requisicao.current?.abort(), []);
  useEffect(() => {
    if (!editavel || !doc?.financeiroAtividade || aba < 4 || (!sujo && doc.financeiroAtividade.apuracao)) return undefined;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      const caminho = doc.id ? `${API}/${doc.id}/prever-rateio` : `${API}/atividades/${doc.atividadeId}/prever-rateio`;
      axios.post(caminho, corpo(doc), { signal: controller.signal }).then(({ data }) => {
        if (!controller.signal.aborted) setPrevia({ doc, financeiro: data });
      }).catch((error) => {
        if (!controller.signal.aborted) setPrevia({ doc, erro: apiError(error, 'Não foi possível simular o rateio.') });
      });
    }, 300);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [doc, editavel, aba, sujo]);
  async function selecionar(atividadeId) {
    if (doc && temAlteracoes && !await confirm({
      title: 'Trocar atividade?', message: 'As alterações desta prestação serão descartadas.', confirmLabel: 'Trocar',
    })) return;
    setCelulaPendente(false);
    requisicao.current?.abort();
    if (!atividadeId) { setDoc(null); setSujo(false); setOcupado(false); return; }
    const controller = new AbortController();
    requisicao.current = controller;
    setOcupado(true);
    setErro('');
    try {
      const { data } = await axios.get(`${API}/atividades/${atividadeId}/participantes`, { signal: controller.signal });
      if (!controller.signal.aborted) { setDoc(data); setSujo(false); setAba(0); }
    } catch (error) {
      if (!controller.signal.aborted) setErro(apiError(error, 'Não foi possível carregar a atividade.'));
    } finally {
      if (!controller.signal.aborted) { setOcupado(false); requisicao.current = null; }
    }
  }

  function alterar(campo, valor) {
    setDoc((atual) => ({ ...atual, [campo]: typeof valor === 'function' ? valor(atual[campo]) : valor }));
    setSujo(true);
  }

  async function gravar(finalizando = false) {
    setOcupado(true);
    setErro('');
    setImpeditivas([]);
    setConflito(false);
    try {
      const payload = corpo(doc);
      const { data } = finalizando ? await axios.post(`${API}/${doc.id}/acoes/finalizar`, payload)
        : doc.id ? await axios.put(`${API}/${doc.id}`, payload) : await axios.post(API, payload);
      setDoc(data);
      setSujo(false);
      salvo(data, { mensagem: finalizando ? 'Prestação de contas finalizada com sucesso e encaminhada para análise.' : 'Rascunho salvo.' });
    } catch (error) {
      const conciliacao = error.response?.data?.conciliacao;
      if (conciliacao) setDoc((atual) => atualizarConciliacao(atual, conciliacao));
      setConflito(Boolean(doc.id && error.response?.status === 409 && !conciliacao));
      setImpeditivas(error.response?.data?.impeditivas ?? []);
      setErro(apiError(error, finalizando ? 'Não foi possível finalizar a prestação.' : 'Não foi possível salvar o rascunho.'));
    } finally {
      setOcupado(false);
    }
  }

  const resumo = doc && (editavel ? calcularResumo(doc.participantes, doc.despesas, doc.receitas) : doc.resumo);
  const previaAtual = previa?.doc === doc ? previa : null;
  const detalhado = doc && { ...doc, resumo,
    ...(previaAtual?.financeiro && { financeiroAtividade: previaAtual.financeiro }) };
  const advertencias = doc && (editavel ? divergenciasDe(doc.participantes) : doc.divergencias)?.filter((item) => !item.critica);
  const atividadeTitulo = modo === 'novo' ? null : doc?.atividade;
  const chaveDocumento = doc?.id ?? doc?.atividadeId;
  const financeiro = doc?.regularizacao;
  return <Dialog open fullScreen onClose={encerrar} aria-labelledby="prestacao-doc-titulo">
    <DialogTitle id="prestacao-doc-titulo" sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center',
      columnGap: { xs: 2, sm: 3 }, px: { xs: 2, sm: 3, md: 4 }, py: 2 }}>
      <Box component="span" sx={{ flexShrink: 0, maxWidth: atividadeTitulo ? '50%' : '100%', overflowWrap: 'anywhere' }}>
        {doc?.numero ? `Prestação de contas nº ${doc.numero}` : 'Nova prestação de contas'}
      </Box>
      {atividadeTitulo && <Typography component="span" variant="h2"
        sx={(theme) => ({ minWidth: 0, textAlign: 'right', overflowWrap: 'anywhere',
          [theme.breakpoints.down('sm')]: { fontSize: theme.typography.h4.fontSize } })}>{atividadeTitulo}</Typography>}
    </DialogTitle>
    {ocupado && <LinearProgress />}
    <DialogContent dividers sx={{ display: 'flex', flexDirection: 'column', minHeight: 0, minWidth: 0,
      overflowY: 'auto', px: { xs: 2, sm: 3, md: 4 }, py: 2 }}>
      <Stack spacing={3} useFlexGap sx={{ flex: 1, minWidth: 0, minHeight: 'min-content' }}>
        {erro && <Alert severity="error" action={conflito && <Button color="inherit" onClick={async () => {
          await encerrar(() => recarregar(doc.id));
        }}>Recarregar</Button>}>
          {erro}
          {impeditivas.slice(1).map((item) => <Typography variant="body2" key={`${item.associadoId}-${item.tipo}`}>{item.mensagem}</Typography>)}
        </Alert>}

        {modo === 'novo' && <Seletor label="Atividade" required options={atividades} value={doc?.atividadeId}
          onChange={selecionar} disabled={ocupado} />}

        {doc && <Box sx={{ display: 'grid', flex: '1 1 0px', minWidth: 0, minHeight: 'min-content', gap: 2,
          gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: '16rem minmax(0, 1fr)' },
          gridTemplateRows: { xs: 'auto minmax(min-content, 1fr)', md: 'minmax(min-content, 1fr)' } }}>
          <Stack component="aside" aria-label="Resumo e auditoria" spacing={1} sx={{ alignSelf: 'start', minWidth: 0 }}>
            <ResumoFinanceiro resumo={resumo} cabecalho={doc} />
            <Auditoria key={chaveDocumento} finalizacao={doc.finalizacao} alteradaEm={doc.alteradaEm} />
          </Stack>
          <Stack spacing={3} useFlexGap sx={{ minWidth: 0, minHeight: 'min-content' }}>
            <Box sx={{ display: 'grid', gap: 2, alignItems: 'start', pt: 1,
              gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: '14rem minmax(0, 1fr)' } }}>
              <DateField size="small" required label="Data da prestação de contas" value={doc.data} disabled={!podeEditar}
                onChange={(event) => alterar('data', event.target.value)} />
              <CampoTexto label="Observações gerais" value={doc.observacao} disabled={!podeEditar}
                onChange={(valor) => alterar('observacao', valor)} multiline maxRows={5} />
            </Box>
            {doc.rejeicao && <CollapsibleAlert key={`rejeicao-${chaveDocumento}`} severity={doc.situacao === 'REJEITADA' ? 'error' : 'info'}
              summary={`Última rejeição por ${doc.rejeicao.usuario} em ${horario(doc.rejeicao.data)}.`}>
              {doc.rejeicao.motivo && <Typography variant="body2">{doc.rejeicao.motivo}</Typography>}
            </CollapsibleAlert>}
            {doc.aprovacao && <DadosAprovacao key={`aprovacao-${chaveDocumento}`} doc={doc} />}
            {advertencias?.length > 0 && <Divergencias itens={advertencias} />}
            {financeiro?.ultimaDivergencia && (financeiro.divergencia === 'PENDENTE'
              ? <Alert severity="warning" sx={{ overflowWrap: 'anywhere' }}>{financeiro.ultimaDivergencia}</Alert>
              : <CollapsibleAlert key={`divergencia-${chaveDocumento}`} summary="Última divergência financeira">
                <Typography variant="body2">{financeiro.ultimaDivergencia}</Typography>
              </CollapsibleAlert>)}
            {editavel && doc.pagamentosLegados && <Alert severity="info">
              Revise os valores deste documento anterior e grave a prestação para declarar os pagamentos.
            </Alert>}
            <Tabs value={aba} onChange={(_, valor) => {
              if (!celulaPendente) { setDespesaAnexo(null); setAba(valor); }
            }}
              aria-label="Itens da prestação de contas" variant="scrollable" scrollButtons="auto"
              sx={{ minHeight: 44, '& .MuiTab-root': { minHeight: 44 } }}>
              {[...secoes, ...(doc.financeiroAtividade ? ['Rateio entre Seções', 'Destinação do Resultado'] : [])]
                .map((label, indice) => <Tab key={label} label={label} id={`prestacao-tab-${indice}`} aria-controls={`prestacao-painel-${indice}`} />)}
            </Tabs>
            <Box role="tabpanel" id={`prestacao-painel-${aba}`} aria-labelledby={`prestacao-tab-${aba}`}
              sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0px', minWidth: 0, minHeight: 'min-content' }}>
              {aba === 0 && <PrestacaoParticipantes doc={detalhado} editavel={podeEditar} podeConvidar={opcoes.podeConvidar}
                alterar={(fn) => alterar('participantes', fn)}
                onEditingStateChange={({ dirty, pending }) => setCelulaPendente(dirty || pending)} />}
              {[1, 2].includes(aba) && <PrestacaoItens key={aba} tipo={aba === 1 ? 'despesas' : 'receitas'} doc={detalhado}
                categorias={opcoes.categorias} editavel={podeEditar} alterar={(fn) => alterar(aba === 1 ? 'despesas' : 'receitas', fn)}
                abrirAnexos={(id) => { setDespesaAnexo(id); setAba(3); }} />}
              {aba === 3 && <PrestacaoAnexos doc={detalhado} alteravel={podeEditar} sujo={sujo} despesaId={despesaAnexo}
                fecharFiltro={() => setDespesaAnexo(null)} atualizado={(dados) => { setDoc(dados); salvo(dados, { manterModo: true }); }} />}
              {aba >= 4 && doc.financeiroAtividade && <PrestacaoRateio doc={detalhado} editavel={podeEditar} destinacao={aba === 5} erroPrevia={previaAtual?.erro} user={user}
                operar={operar} onChange={(plano) => alterar('financeiroAtividade', (atual) => ({ ...atual, plano }))} />}
            </Box>
          </Stack>
        </Box>}
      </Stack>
    </DialogContent>
    <ThreeTonActionBar>
      {doc?.financeiroAtividade?.apuracao && ['ABERTA', 'APROVADA', 'ESTORNADA'].includes(doc.situacao) && <CaixaRelatorios
        url={`${API}/${doc.id}`} recibos={doc.financeiroAtividade.recibos} demonstrativo
        secoes={doc.financeiroAtividade.caixas.filter((c) => c.secaoId && (doc.financeiroAtividade.financeiro
          || doc.financeiroAtividade.projecoes.some((p) => p.caixaId === c.id))).map((c) => ({ id: c.secaoId, nome: c.nome }))} />}
      <ThreeTonButton action={editavel ? 'back' : 'close'} onClick={encerrar} disabled={ocupado && !requisicao.current} />
      {doc?.acoes?.historico && <ThreeTonButton action="view" disabled={ocupado} onClick={() => consultarHistorico(doc)}>Histórico</ThreeTonButton>}
      {!temAlteracoes && doc?.acoes?.pdf && <ThreeTonButton action="print" onClick={() => relatorio(doc)}>Gerar PDF</ThreeTonButton>}
      {!temAlteracoes && Object.entries(operacoes).filter(([id]) => doc?.acoes?.[id]).map(([id, label]) => (
        <ThreeTonButton action={semanticaPrestacao[id]} key={id} disabled={ocupado} onClick={() => operar(id, doc)}>{label}</ThreeTonButton>
      ))}
      {editavel && <ThreeTonButton action="save" saveShortcut onClick={() => gravar()} disabled={ocupado || celulaPendente
        || (doc.id && !sujo && !doc.pagamentosLegados && !doc.participantes.some((pessoa) => pessoa.participou && pessoa.complementoAnterior != null))}>
        Salvar
      </ThreeTonButton>}
      {editavel && doc.acoes?.finalizar && <ThreeTonButton action="send"
        disabled={ocupado || celulaPendente} onClick={async () => { if (await confirm(confirmarFinalizacao)) await gravar(true); }}>
        Finalizar
      </ThreeTonButton>}
    </ThreeTonActionBar>
  </Dialog>;
}
