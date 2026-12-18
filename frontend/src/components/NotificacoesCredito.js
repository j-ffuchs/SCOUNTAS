import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import axios from 'axios';
import {
  Alert, Badge, Box, Button, Chip, Divider, IconButton, LinearProgress, Paper, Popover, Stack, Typography,
} from '@mui/material';
import NotificationsOutlinedIcon from '@mui/icons-material/NotificationsOutlined';
import CloseIcon from '@mui/icons-material/Close';
import VisibilityOutlined from '@mui/icons-material/VisibilityOutlined';
import { acaoNotificacaoCredito } from './acaoNotificacaoCredito';
import { apiError } from '../api/http';
import { formatCurrency, formatDate, todayLocalISO } from './ui/format';

const API = '/api/notificacoes';
const INTERVALO_MS = 15000;
const dataHora = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo',
});
const situacoes = {
  AUTORIZADA: { rotulo: 'Autorizada', cor: 'info', mensagem: 'Solicitação de crédito autorizada' },
  REJEITADA: { rotulo: 'Rejeitada', cor: 'error', mensagem: 'Solicitação de crédito rejeitada' },
  PAGA: { rotulo: 'Paga', cor: 'success', mensagem: 'Pagamento da solicitação registrado' },
};
const situacoesPrestacao = {
  ABERTA: { rotulo: 'Aberta', cor: 'info', mensagem: 'Nova prestação de contas aguardando aprovação' },
  ANALISE_ENCERRADA: { rotulo: 'Encerrada', cor: 'default', mensagem: 'Aviso de análise encerrado' },
  APROVADA: { rotulo: 'Aprovada', cor: 'success', mensagem: 'Prestação de contas aprovada' },
  REJEITADA: { rotulo: 'Rejeitada', cor: 'error', mensagem: 'Prestação de contas rejeitada' },
  RETORNADA_CORRECAO: { rotulo: 'Rascunho', cor: 'default', mensagem: 'Prestação de contas retornada para correção' },
  CANCELADA: { rotulo: 'Cancelada', cor: 'default', mensagem: 'Prestação de contas cancelada' },
  REGULARIZADA: { rotulo: 'Regularizada', cor: 'success', mensagem: 'Prestação de contas regularizada' },
  DIVERGENCIA: { rotulo: 'Divergência', cor: 'warning', mensagem: 'Divergência na prestação de contas' },
};
const situacoesCaixa = {
  ATIVIDADE_COMPARTILHADA: ['Atividade', 'info', 'Sua seção foi incluída em uma atividade compartilhada'],
  CONCORDANCIA_SOLICITADA: ['Conferência', 'info', 'Confira o rateio da prestação da atividade'],
  RATEIO_ALTERADO: ['Alteração', 'info', 'Rateio da atividade alterado'],
  RATEIO_CONTESTADO: ['Contestação', 'warning', 'Uma seção contestou o rateio'],
  COBERTURA_SOLICITADA: ['Complementação', 'warning', 'Cobertura complementar aguardando aprovação'],
  PRESTACAO_EM_ANALISE: ['Em análise', 'info', 'Prestação de contas aguardando aprovação'],
  PRESTACAO_APROVADA: ['Aprovada', 'success', 'Prestação de contas aprovada'],
  PRESTACAO_REJEITADA: ['Rejeitada', 'error', 'Prestação de contas rejeitada'],
  PRESTACAO_ESTORNADA: ['Estornada', 'warning', 'Prestação de contas estornada'],
  REEMBOLSO_PENDENTE: ['Pendente', 'warning', 'Prestação com reembolso a pagar'],
  DIVERGENCIA_CAIXA: ['Divergência', 'warning', 'Prestação com divergência financeira'],
  SALDO_INSUFICIENTE: ['Saldo insuficiente', 'warning', 'Recursos insuficientes para aprovar a prestação'],
  CREDITO_CAIXA: ['Entrada', 'success', 'Crédito registrado no caixa da seção'],
  DEBITO_CAIXA: ['Saída', 'info', 'Débito registrado no caixa da seção'],
  DOACAO_AGUARDANDO_CONFERENCIA: ['A conferir', 'info', 'Doação aguardando conferência'],
  DOACAO_RECEBIDA: ['Confirmada', 'success', 'Doação recebida pelo caixa da seção'],
  ESTORNO_CAIXA: ['Estorno', 'warning', 'Estorno registrado no caixa da seção'],
  ABERTA: ['Aberta', 'info', 'Solicitação de recursos aguardando autorização'],
  AUTORIZADA: ['Autorizada', 'info', 'Recursos do caixa autorizados'],
  REJEITADA: ['Rejeitada', 'error', 'Solicitação de recursos rejeitada'],
  PARCIALMENTE_LIBERADA: ['Parcialmente liberada', 'warning', 'Liberação parcial de recursos registrada'],
  LIBERADA: ['Liberada', 'success', 'Liberação de recursos concluída'],
  LIBERACAO_ENCERRADA: ['Liberação encerrada', 'default', 'Liberação encerrada com saldo de reserva liberado'],
  CANCELADA: ['Cancelada', 'default', 'Solicitação de recursos cancelada'],
  ESTORNADA: ['Estornada', 'warning', 'Liberação de recursos estornada'],
  COMPROVACAO_ENVIADA: ['Em análise', 'info', 'Comprovação de recursos recebida'],
  COMPROVACAO_APROVADA: ['Aprovada', 'success', 'Comprovação de recursos aprovada'],
  COMPROVACAO_REJEITADA: ['Rejeitada', 'error', 'Comprovação de recursos rejeitada'],
  CONVERSAO_SOLICITADA: ['Em análise', 'info', 'Conversão em custeio aguardando análise'],
  CONVERSAO_AUTORIZADA: ['Autorizada', 'success', 'Conversão em custeio autorizada'],
  DEVOLUCAO_CONFIRMADA: ['Devolução', 'success', 'Devolução de recursos confirmada'],
  DEVOLUCAO_PENDENTE: ['Pendente', 'warning', 'Acompanhe a devolução do saldo de recursos'],
  VENCIDA: ['Vencida', 'warning', 'Prazo de comprovação de recursos vencido'],
};

function Aviso({ item, marcando, onMarcar, onAcao }) {
  const acao = acaoNotificacaoCredito(item);
  const prestacao = item.tipo === 'PRESTACAO_CONTAS';
  const caixa = item.tipo === 'SOLICITACAO_CAIXA';
  const coletivo = item.tipo === 'CAIXA';
  const autorizacao = item.tipo === 'AUTORIZACAO_ATIVIDADE';
  const [rotulo, cor, mensagem] = situacoesCaixa[item.situacao] || [];
  const situacao = (autorizacao ? { rotulo: 'Atividade externa', cor: 'info', mensagem: item.mensagem }
    : (caixa || coletivo) && rotulo ? { rotulo, cor, mensagem } : (prestacao ? situacoesPrestacao : situacoes)[item.situacao])
    || { rotulo: 'Aviso', cor: 'default', mensagem: 'Notificação' };
  const campos = autorizacao ? [] : coletivo ? [['Referência', item.titulo], ...(item.numero ? [['Documento', 'Nº ' + item.numero]] : [])] : prestacao ? [
    ['Prestação de contas', `Nº ${item.prestacaoId}`], ['Atividade', item.atividadeDescricao], ['Seção', item.secao],
  ] : caixa ? [['Solicitação', `Nº ${item.numero}`], ['Finalidade', item.finalidade]] : [
    ['Solicitação', `Nº ${item.solicitacaoId} · ${formatDate(item.dataSolicitacao)}`],
    ['Atividade', item.atividadeDescricao],
    ['Chefe de seção', item.chefeNome],
    ['Nº de associados', item.quantidade],
    ['Valor total', formatCurrency(item.valor)],
  ];
  if (!prestacao && !caixa && !coletivo && !autorizacao) campos.push([
    item.situacao === 'REJEITADA' ? 'Rejeição' : 'Autorização',
    [item.decisor, item.decisaoEm && dataHora.format(new Date(item.decisaoEm))].filter(Boolean).join(' · ') || 'Dados indisponíveis',
  ]);
  if (item.motivo) campos.push(['Motivo', item.motivo]);
  if (item.finalizadaPor) campos.push(['Finalizada por', item.finalizadaPor]);
  if (item.dataPagamento) {
    campos.push(['Pagamento', [item.responsavelPagamento, formatDate(item.dataPagamento)].filter(Boolean).join(' · ')]);
  }

  return (
    <Paper component="article" variant="outlined" sx={{ p: 1.5, overflowWrap: 'anywhere' }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start', justifyContent: 'space-between' }}>
        <Box>
          <Typography component="h3" variant="subtitle2">{situacao.mensagem}</Typography>
          <Typography variant="caption" color="text.secondary">{dataHora.format(new Date(item.criadaEm))}</Typography>
        </Box>
        <Chip size="small" label={situacao.rotulo} color={situacao.cor} variant="outlined" />
      </Stack>
      {campos.length > 0 && <Box component="dl" sx={{
        display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr)', gap: 0.5, columnGap: 1.5, my: 1.5,
      }}>
        {campos.map(([rotulo, valor]) => (
          <React.Fragment key={rotulo}>
            <Typography component="dt" variant="body2" color="text.secondary">{rotulo}</Typography>
            <Typography component="dd" variant="body2" sx={{ m: 0 }}>{valor}</Typography>
          </React.Fragment>
        ))}
      </Box>}
      {acao && onAcao && <Button size="small" startIcon={<VisibilityOutlined />} disabled={marcando}
        onClick={() => onAcao(item, acao)}>{acao.rotulo}</Button>}
      {!item.lida && (
        <Button size="small" color="primary" disabled={marcando} onClick={() => onMarcar(item.id)}>
          Marcar como lida
        </Button>
      )}
    </Paper>
  );
}

export default function NotificacoesCredito({ historico = true, financeiro = false, usuarioId, onConsultar, onQuantidade, onNavegar }) {
  const [pendencias, setPendencias] = useState([]);
  const [leituras, setLeituras] = useState({});
  const tituloId = useId();
  const painelId = useId();
  const contagem = useRef(null);
  const lista = useRef(null);
  const leitura = useRef(null);
  const acaoEmCurso = useRef(false);
  const [total, setTotal] = useState(0);
  const [anchor, setAnchor] = useState(null);
  const [itens, setItens] = useState([]);
  const [proximaPagina, setProximaPagina] = useState(null);
  const [carregando, setCarregando] = useState(false);
  const [marcando, setMarcando] = useState(false);
  const [erro, setErro] = useState('');

  const atualizarContagem = useCallback(async () => {
    contagem.current?.abort();
    const controller = new AbortController();
    contagem.current = controller;
    try {
      const config = { signal: controller.signal };
      if (financeiro) {
        const { data: grupos } = await axios.get(`${API}/pendencias`, config);
        if (controller.signal.aborted) return;
        setPendencias(grupos);
        onQuantidade?.(grupos.reduce((soma, grupo) => soma + grupo.quantidade, 0));
        setLeituras(Object.fromEntries(grupos.map(({ situacao }) => [
          situacao, localStorage.getItem(`scountas.pendencia.${usuarioId}.${situacao}`),
        ])));
      }
      if (!historico) return;
      const { data } = await axios.get(`${API}/nao-lidas`, config);
      if (!controller.signal.aborted) setTotal(data.total);
    } catch (error) {
      if (!controller.signal.aborted && [401, 403].includes(error.response?.status)) {
        setTotal(0);
        setPendencias([]);
        onQuantidade?.(0);
      }
    }
  }, [financeiro, historico, usuarioId, onQuantidade]);

  useEffect(() => {
    const atualizarSeVisivel = () => {
      if (!document.hidden) atualizarContagem();
    };
    atualizarContagem();
    const timer = window.setInterval(atualizarSeVisivel, INTERVALO_MS);
    window.addEventListener('focus', atualizarSeVisivel);
    window.addEventListener('scountas-creditos', atualizarSeVisivel);
    window.addEventListener('scountas-prestacoes', atualizarSeVisivel);
    document.addEventListener('visibilitychange', atualizarSeVisivel);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', atualizarSeVisivel);
      window.removeEventListener('scountas-creditos', atualizarSeVisivel);
      window.removeEventListener('scountas-prestacoes', atualizarSeVisivel);
      document.removeEventListener('visibilitychange', atualizarSeVisivel);
      contagem.current?.abort();
      lista.current?.abort();
      leitura.current?.abort();
    };
  }, [atualizarContagem]);

  async function carregar(antesDe) {
    lista.current?.abort();
    const controller = new AbortController();
    lista.current = controller;
    setCarregando(true);
    setErro('');
    try {
      const { data } = await axios.get(API, { params: { antesDe }, signal: controller.signal });
      if (controller.signal.aborted) return;
      setItens((anteriores) => (antesDe ? [...anteriores, ...data.itens] : data.itens));
      setProximaPagina(data.proximaPagina);
    } catch (error) {
      if (!controller.signal.aborted) setErro(apiError(error, 'Não foi possível carregar as notificações.'));
    } finally {
      if (!controller.signal.aborted) setCarregando(false);
    }
  }

  async function marcarLida(id) {
    if (leitura.current) return false;
    const controller = new AbortController();
    leitura.current = controller;
    setMarcando(true);
    setErro('');
    try {
      const todas = id === undefined;
      if (!todas || historico) {
        await axios.put(todas ? `${API}/lidas` : `${API}/${id}/lida`, undefined, { signal: controller.signal });
      }
      if (controller.signal.aborted) return;
      if (todas) {
        pendencias.forEach(ler);
        setTotal(0);
      }
      setItens((anteriores) => anteriores.map((item) => (todas || item.id === id ? { ...item, lida: true } : item)));
      atualizarContagem();
      return true;
    } catch (error) {
      if (!controller.signal.aborted) setErro(apiError(error, 'Não foi possível registrar a leitura.'));
    } finally {
      leitura.current = null;
      if (!controller.signal.aborted) setMarcando(false);
    }
  }

  function abrir(event) {
    acaoEmCurso.current = false;
    setAnchor(event.currentTarget);
    setItens([]);
    setProximaPagina(null);
    if (historico) carregar();
    atualizarContagem();
  }

  async function executarAcao(item, acao) {
    if (acaoEmCurso.current) return;
    acaoEmCurso.current = true;
    if (!item.lida && !await marcarLida(item.id)) {
      acaoEmCurso.current = false;
      return;
    }
    fechar();
    onNavegar(acao.destino, { state: acao.state });
  }

  function ler(item) {
    localStorage.setItem(`scountas.pendencia.${usuarioId}.${item.situacao}`, item.versao);
    setLeituras((anteriores) => ({ ...anteriores, [item.situacao]: item.versao }));
  }

  async function consultar(item) {
    try {
      const { data } = await axios.get(`${API}/pendencias`);
      const atual = data.find((grupo) => grupo.situacao === item.situacao);
      setPendencias(data);
      onQuantidade?.(data.reduce((soma, grupo) => soma + grupo.quantidade, 0));
      if (!atual) return;
      ler(atual);
      fechar();
      onConsultar(atual.situacao);
    } catch (error) {
      setPendencias([]);
      onQuantidade?.(0);
      setErro(apiError(error, 'Não foi possível consultar a pendência.'));
    }
  }

  const novas = total + pendencias.filter((item) => leituras[item.situacao] !== item.versao).length;

  function fechar() {
    lista.current?.abort();
    setAnchor(null);
  }

  return (
    <>
      <IconButton
        color="inherit"
        aria-label={novas ? `Notificações (${novas} não lidas)` : 'Notificações'}
        aria-haspopup="dialog"
        aria-expanded={Boolean(anchor)}
        aria-controls={anchor ? painelId : undefined}
        onClick={abrir}
        sx={{ flexShrink: 0, p: { xs: 0.75, sm: 1 } }}
      >
        <Badge color="error" variant="dot" invisible={novas === 0}>
          <NotificationsOutlinedIcon />
        </Badge>
      </IconButton>
      <Popover
        open={Boolean(anchor)}
        anchorEl={anchor}
        onClose={fechar}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{ paper: {
          id: painelId, role: 'dialog', 'aria-labelledby': tituloId,
          sx: { width: 440, maxWidth: 'calc(100vw - 32px)', maxHeight: 'min(70vh, 640px)' },
        } }}
      >
        <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', px: 2, py: 1 }}>
          <Typography id={tituloId} component="h2" variant="h6">Notificações</Typography>
          <Button size="small" sx={{ ml: 'auto' }} onClick={() => marcarLida()}
            disabled={marcando || carregando || (!novas && !itens.some((item) => !item.lida))}>
            Marcar todas como lidas
          </Button>
          <IconButton aria-label="Fechar notificações" onClick={fechar} size="small"><CloseIcon /></IconButton>
        </Stack>
        <Divider />
        {carregando && <LinearProgress aria-label="Carregando notificações" />}
        <Stack spacing={1.5} sx={{ p: 1.5 }}>
          {erro && <Alert severity="error">{erro}</Alert>}
          {pendencias.map((item) => {
            const dias = Math.max(0, Math.round((Date.parse(todayLocalISO('America/Sao_Paulo')) - Date.parse(item.desde)) / 86400000));
            return (
              <Paper component="article" variant="outlined" sx={{ p: 1.5 }} key={item.situacao}>
                <Typography component="h3" variant="subtitle2">Solicitações aguardando {item.situacao === 'ABERTA' ? 'autorização' : 'baixa'}</Typography>
                <Typography>{item.quantidade} {item.quantidade === 1 ? 'solicitação' : 'solicitações'} · {formatCurrency(item.valor)}</Typography>
                <Typography variant="body2">Mais antiga desde {formatDate(item.desde)} ({dias} {dias === 1 ? 'dia' : 'dias'})</Typography>
                <Button size="small" onClick={() => consultar(item)}>Consultar solicitações</Button>
                {leituras[item.situacao] !== item.versao && <Button size="small" onClick={() => ler(item)}>Marcar como lida</Button>}
              </Paper>
            );
          })}
          {!carregando && !erro && !pendencias.length && !itens.length && (
            <Typography variant="body2" color="text.secondary">Nenhuma notificação.</Typography>
          )}
          {itens.map((item) => <Aviso key={item.id} item={item} marcando={marcando} onMarcar={marcarLida}
            onAcao={onNavegar && executarAcao} />)}
          {proximaPagina && (
            <Button disabled={carregando || marcando} onClick={() => carregar(proximaPagina)}>Ver notificações anteriores</Button>
          )}
        </Stack>
      </Popover>
    </>
  );
}
