import { ThreeTonActionBar } from 'shared/components/ThreeTonActionBar';
import { ThreeTonButton } from 'shared/components/ThreeTonButton';
import React, { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useUnsavedChanges } from '../ui/unsavedChanges';
import axios from 'axios';
import {
  Alert, AlertTitle, Box, Button, Checkbox, Dialog, DialogContent, DialogTitle, FormControlLabel,
  LinearProgress, Stack, Tab, Tabs, TextField, Typography,
  useMediaQuery,
} from '@mui/material';
import { ThreeTonDataGridWithSearch } from 'shared/components/3TonDataGrid';
import CollapsibleAlert from 'shared/components/CollapsibleAlert';
import { apiError } from '../../api/http';
import { useConfirm } from '../ui/ConfirmProvider';
import AnexoPreviewModal from '../ui/AnexoPreviewModal';
import AutorizacaoCampos from './AutorizacaoCampos';
import AutorizacaoPessoas from './AutorizacaoPessoas';
import AutorizacaoSecoes, { AutorizacoesVinculadas } from './AutorizacaoSecoes';
import AutorizacaoDocumentos, { AcaoAutorizacao } from './AutorizacaoDocumentos';
import AutorizacaoHistorico from './AutorizacaoHistorico';
import { ProgressoAutorizacao, ProximoPasso } from './AutorizacaoWorkflow';
import { ParecerAutorizacao, SituacaoAutorizacao } from './AutorizacaoIndicadores';
import { API, devolvidaParaAjustes, formatarDataHora, pdfAutorizacao, ROTULO_ENVIO_DIRETORIA, selecionarHorarioRegular,
  semEdicao, sugerirHorario } from './autorizacaoUi';
import useAvaliacaoAtividade from './useAvaliacaoAtividade';
import sugerirDescricaoParticipantes from './descricaoParticipantes';

const chavesPeriodo = ['dataInicio', 'horaInicio', 'dataFim', 'horaFim'];
const operacoesDialogo = ['anexar', 'removerPdf', 'cancelar', 'cancelar-atividade', 'revisar', 'parecer', 'devolver',
  'devolver-para-ajustes', 'regularizar'];
const colunasComparacao = [
  { id: 'informacao', accessor: 'informacao', header: 'Informação', minWidth: 160 },
  { id: 'antes', accessor: 'antes', header: 'Revisão anterior', minWidth: 140, textPreview: true },
  { id: 'depois', accessor: 'depois', header: 'Revisão atual', minWidth: 140, textPreview: true },
  { id: 'mudancas', accessor: 'mudancas', header: 'Mudanças na seleção', minWidth: 175, textPreview: true },
];
const daAtividade = (atividade, atual, opcoes) => {
  const mesmaSecao = atual.secaoId === atividade.secaoId;
  const chefeId = mesmaSecao && atual.chefeId ? atual.chefeId
    : opcoes.chefes.find((p) => p.usuarioId === atividade.responsavelOrganizadorId && p.secaoId === atividade.secaoId)?.id
      || (opcoes.secaoInicial === atividade.secaoId ? opcoes.chefeInicial : null);
  const periodo = Object.fromEntries(chavesPeriodo.map((campo) => [campo, atividade[campo]]));
  const foraDoMunicipioSede = opcoes.sedeId && atividade.municipioId && atividade.municipioId !== opcoes.sedeId;
  const emSede = atividade.emSede ?? (foraDoMunicipioSede ? false : null);
  return { ...atual, ...periodo, descricao: atividade.descricao, atividadeId: atividade.id, secaoId: atividade.secaoId, chefeId,
    municipioId: atividade.municipioId ?? (emSede === true ? opcoes.sedeId ?? null : null), emSede,
    secoes: atual.atividadeId === atividade.id ? atual.secoes
      : (atividade.secoes || []).map((s) => ({ ...s, responsavelId: null, participantes: [] })),
    horarioDescritivo: sugerirHorario(periodo), horarioRevisar: false,
    participantes: mesmaSecao ? atual.participantes : [], assistentes: mesmaSecao ? atual.assistentes : [] };
};

function iniciarFormulario(doc, atividade, opcoes) {
  if (doc) return { ...doc, ...doc.selecao };
  const base = {
    secaoId: opcoes.secaoInicial || (opcoes.secoes.length === 1 ? opcoes.secoes[0].id : null),
    chefeId: opcoes.chefeInicial, atividadeId: null, secoes: [], participantes: [], assistentes: [],
    emSede: true, municipioId: opcoes.sedeId ?? null,
  };
  return atividade ? daAtividade(atividade, base, opcoes) : base;
}

export function ComparacaoAutorizacao({ comparacao, fechar }) {
  return <Dialog open fullWidth maxWidth="md" onClose={fechar}>
    <DialogTitle>Alterações da revisão {comparacao.anterior} para a {comparacao.atual}</DialogTitle>
    <DialogContent dividers>
      <Stack spacing={2} sx={{ overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>
        <Box><Typography variant="subtitle2">Motivo da devolução</Typography><Typography>{comparacao.motivo}</Typography></Box>
        <Box><Typography variant="subtitle2">Ajustes realizados</Typography><Typography>{comparacao.ajustes}</Typography></Box>
        <ThreeTonDataGridWithSearch gridId="aae-comparacao-revisoes" ariaLabel="Alterações entre revisões"
          rows={comparacao.alteracoes} columns={colunasComparacao} getRowId={(item) => item.id}
          permissions={semEdicao} emptyMessage="Nenhum dado exibido mudou entre as revisões." />
      </Stack>
    </DialogContent>
    <ThreeTonActionBar><ThreeTonButton action="close" onClick={fechar}>Fechar</ThreeTonButton></ThreeTonActionBar>
  </Dialog>;
}

export default function AutorizacaoEditor({ inicial, atividade, modo, abaInicial, acaoInicial, opcoes, fechar, atualizar, abrir }) {
  const [doc, setDoc] = useState(inicial);
  const [valores, setValores] = useState(() => iniciarFormulario(inicial, atividade, opcoes));
  const [aba, setAba] = useState(abaInicial || 'participantes');
  const [abaDocumentacao, setAbaDocumentacao] = useState('signatarios');
  const [editando, setEditando] = useState(modo !== 'consultar'
    || devolvidaParaAjustes(inicial) && inicial.acoes.alterar && inicial.workflow?.finalizacao.permitida);
  const [sujo, setSujo] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState('');
  const [candidatos, setCandidatos] = useState([]);
  const [participantesDaAtividade, setParticipantesDaAtividade] = useState([]);
  const [buscando, setBuscando] = useState(false);
  const [operacao, setOperacao] = useState(operacoesDialogo.includes(acaoInicial) ? acaoInicial : null);
  const [conferencia, setConferencia] = useState(null);
  const [comparando, setComparando] = useState(false);
  const [previa, setPrevia] = useState(null);
  const [geradas, setGeradas] = useState([]);
  const confirm = useConfirm();
  const executando = useRef(false);
  const fechamentoConfirmado = useRef(false);
  const areaDados = useRef(null);
  const sair = useUnsavedChanges({ dirty: () => !fechamentoConfirmado.current && sujo,
    busy: () => !fechamentoConfirmado.current && executando.current, onLeave: encerrar });
  const fullScreen = useMediaQuery((theme) => theme.breakpoints.down('md'));
  const editavel = editando && (!doc || doc.acoes.alterar);
  const guiado = doc?.fluxoGuiado ?? !doc;
  const comHorarioRegular = (campos) => {
    if (doc) return campos;
    const horario = selecionarHorarioRegular(campos.dataInicio, opcoes.horarios);
    return { horaInicio: horario?.inicio, horaFim: horario?.fim, ...campos };
  };
  const form = comHorarioRegular(valores);
  const adicionais = doc?.compartilhada === false ? form.secoes.map(({ id }) => id).sort((a, b) => a - b).join(',') : '';
  const avaliacaoAtual = useAvaliacaoAtividade(`${API}/avaliar`, editavel, form);
  const avaliacao = editavel && sujo ? avaliacaoAtual : avaliacaoAtual ?? doc?.avaliacao;
  const secaoId = form.secaoId;
  const atividadeId = form.atividadeId;

  useEffect(() => {
    if (!editavel || !secaoId) return undefined;
    const controller = new AbortController();
    setBuscando(true);
    setCandidatos([]);
    axios.get(`${API}/candidatos`, { params: { secaoId, adicionais }, signal: controller.signal })
      .then(({ data }) => setCandidatos(data))
      .catch((error) => { if (!controller.signal.aborted) setErro(apiError(error, 'Não foi possível carregar os associados elegíveis.')); })
      .finally(() => { if (!controller.signal.aborted) setBuscando(false); });
    return () => controller.abort();
  }, [editavel, secaoId, adicionais]);

  useEffect(() => {
    setParticipantesDaAtividade([]);
    if (!editavel || !secaoId || !atividadeId || doc?.origemId) return undefined;
    const controller = new AbortController();
    axios.get(`${API}/atividades/${atividadeId}/participantes`, { params: { secaoId, adicionais }, signal: controller.signal })
      .then(({ data }) => setParticipantesDaAtividade(data))
      .catch((error) => {
        if (!controller.signal.aborted) setErro(apiError(error, 'Não foi possível consultar os participantes da atividade.'));
      });
    return () => controller.abort();
  }, [editavel, secaoId, adicionais, atividadeId, doc?.origemId]);

  const alterar = (campos) => {
    if (executando.current) return;
    setSujo(true);
    setValores((atual) => {
      const novo = { ...atual, ...campos };
      if (campos.dataInicio && campos.dataInicio !== atual.dataInicio) novo.dataFim = campos.dataInicio;
      const periodoAtual = comHorarioRegular(atual);
      const novoPeriodo = comHorarioRegular(novo);
      if (chavesPeriodo.some((campo) => periodoAtual[campo] !== novoPeriodo[campo])) {
        const automatico = !atual.horarioDescritivo || atual.horarioDescritivo === sugerirHorario(periodoAtual);
        if (automatico) novo.horarioDescritivo = sugerirHorario(novoPeriodo);
        novo.horarioRevisar = !automatico;
      }
      return novo;
    });
  };

  async function executar(trabalho) {
    if (executando.current) return;
    executando.current = true;
    setOcupado(true);
    setErro('');
    try {
      await trabalho();
    } catch (error) {
      setErro(apiError(error, 'Não foi possível completar a ação. Recarregue a autorização se ela tiver mudado.'));
    } finally {
      executando.current = false;
      setOcupado(false);
    }
  }

  async function importar(id) {
    if (!id) { alterar({ atividadeId: null }); return; }
    const preencher = await confirm({ title: 'Preencher com a atividade vinculada?',
      message: 'A descrição, o período, o município e os vínculos disponíveis serão copiados para o rascunho.',
      confirmLabel: 'Preencher', cancelLabel: 'Apenas vincular' });
    if (!preencher) { alterar({ atividadeId: id }); return; }
    await executar(async () => {
      const { data } = await axios.get(`${API}/atividades/${id}`);
      setValores((atual) => daAtividade({ ...data, id }, atual, opcoes));
      setSujo(true);
    });
  }

  async function importarParticipantes() {
    if (await confirm({ title: 'Importar participantes da atividade?',
      message: 'Os jovens elegíveis serão adicionados à seleção atual da autorização.', confirmLabel: 'Importar' })) {
      alterar({ participantes: [...new Set([...form.participantes, ...participantesDaAtividade])] });
    }
  }

  function salvo(novo) {
    setDoc(novo);
    setValores(iniciarFormulario(novo, null, opcoes));
    setSujo(false);
    setOperacao(null);
    if (novo.id !== doc?.id && novo.situacao === 'RASCUNHO') setEditando(true);
    if (devolvidaParaAjustes(novo) && !devolvidaParaAjustes(doc) && novo.acoes.alterar && novo.workflow?.finalizacao.permitida) {
      setEditando(true);
    }
    if (!novo.acoes.alterar) setEditando(false);
    atualizar(novo);
  }

  const salvar = () => executar(async () => {
    const corpo = { ...form, versao: doc?.versao };
    if (!doc) {
      const { data } = await axios.post(API, corpo);
      salvo(data);
      return;
    }
    const url = `${API}/${doc.id}`;
    try {
      const { data } = await axios.put(url, corpo);
      salvo(data);
    } catch (error) {
      if (error.response?.data?.codigo !== 'CONFIRMAR_DESATUALIZACAO_PDF') throw error;
      const continuar = await confirm({
        title: 'Documento assinado será desatualizado',
        message: 'Esta autorização já possui um documento assinado. As alterações realizadas exigirão a emissão e assinatura de uma nova versão do PDF padrão. Deseja continuar?',
        cancelLabel: 'Voltar',
        confirmLabel: 'Salvar alterações',
      });
      if (continuar) {
        const { data } = await axios.put(url, { ...corpo, confirmarDesatualizacao: true });
        salvo(data);
      }
    }
  });

  const receberAtualizacao = useEffectEvent((novo) => {
    if (executando.current || sujo || operacao || conferencia || novo.id !== doc?.id) return;
    if (novo.versao < doc.versao || JSON.stringify(novo) === JSON.stringify(doc)) return;
    salvo(novo);
  });
  const docId = doc?.id;
  useEffect(() => {
    if (!docId || sujo || ocupado || operacao || conferencia) return undefined;
    const controller = new AbortController();
    let consultando = false;
    async function consultar() {
      if (document.visibilityState === 'hidden' || consultando) return;
      consultando = true;
      try {
        const { data } = await axios.get(`${API}/${docId}`, { signal: controller.signal });
        if (!controller.signal.aborted) receberAtualizacao(data);
      } catch {
        // A próxima consulta será feita no retorno à aba ou no próximo intervalo.
      } finally {
        consultando = false;
      }
    }
    const timer = window.setInterval(consultar, 15000);
    window.addEventListener('focus', consultar);
    document.addEventListener('visibilitychange', consultar);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener('focus', consultar);
      document.removeEventListener('visibilitychange', consultar);
    };
  }, [docId, sujo, ocupado, operacao, conferencia]);

  const operar = (acao, campos = {}) => executar(async () => {
    const { data } = await axios.post(`${API}/${doc.id}/acoes/${acao}`, { versao: doc.versao, ...campos });
    if (acao === 'finalizar') {
      const anteriores = new Set(doc.grupo?.vinculadas.map((a) => a.id));
      const novas = !doc.origemId ? data.grupo?.vinculadas.filter((a) => a.tipo === 'DERIVADA' && !anteriores.has(a.id)) ?? [] : [];
      setGeradas(novas);
      setAba(novas.length ? 'vinculadas' : 'documentos');
    }
    salvo(data);
    if (acao === 'preparar-assinatura') await pdfAutorizacao(data, `versao/${campos.documentoId}`, false);
  });

  const confirmarAcao = async (acao, title, message, campos) => {
    if (await confirm({ title, message, confirmLabel: title.replace(/\?$/, '') })) await operar(acao, campos);
  };

  function encerrar() {
    fechamentoConfirmado.current = true;
    fechar();
  }

  const executarAcaoInicial = useEffectEvent((acao) => iniciar(acao));
  useEffect(() => {
    if (![...operacoesDialogo, 'emitir', 'finalizar', 'duplicar', 'autorizar', 'excluir'].includes(acaoInicial)) return;
    const timer = setTimeout(() => executarAcaoInicial(acaoInicial), 0);
    return () => clearTimeout(timer);
  }, [acaoInicial]);

  async function iniciar(acao) {
    if (acao === 'salvar') return salvar();
    if (acao === 'conferir') {
      setAbaDocumentacao('signatarios');
      setAba('documentos');
      if (doc.workflow?.sequencial) return abrirPdf('assinado', true);
      return;
    }
    if (acao === 'preparar-assinatura' && doc?.acoes[acao]) {
      setAba('documentos');
      return operar(acao, { documentoId: doc.workflow.documento.baseAssinaturaId });
    }
    if (acao === 'emitir' && doc?.acoes.emitir && !sujo) {
      setAba('documentos');
      return doc.workflow.documento.versao
        ? confirmarAcao('emitir', 'Reemitir PDF padrão?',
          'O PDF anterior ficará no histórico. Assine a nova via pelo GOV.BR e anexe o PDF assinado.')
        : operar('emitir');
    }
    if (operacoesDialogo.includes(acao)) {
      if (acao === 'anexar') setAba('documentos');
      setOperacao(acao);
      return;
    }
    if (acao === 'finalizar') {
      if (guiado) {
        if (!doc?.workflow.finalizacao.podeEnviar || !doc.acoes.finalizar || sujo) return;
        if (devolvidaParaAjustes(doc)) {
          setOperacao('finalizar');
          return;
        }
        if (await confirm({
          title: 'Enviar autorização para a diretoria?',
          message: <>Confira se os dados da atividade estão corretos e se a autorização padrão assinada foi anexada.
            <br /><br />Após o envio, a solicitação será encaminhada para análise da diretoria e não poderá mais ser alterada diretamente.</>,
          cancelLabel: 'Voltar e revisar',
          confirmLabel: 'Confirmar envio',
        })) await operar('finalizar');
        return;
      }
      if (pendencias.length) { setAba('secoes'); return; }
      if (!podeEmitir) { setAba('documentos'); return; }
      if (!novosConvites.length) return confirmarAcao('finalizar', 'Emitir PDF oficial?',
        'O SCOUNTAS atribuirá o número, arquivará o PDF com o parecer registrado e notificará os signatários vinculados.');
      if (await confirm({ title: 'Emitir PDF oficial e gerar rascunhos vinculados?', confirmLabel: 'Emitir e gerar rascunhos', cancelLabel: 'Voltar',
        message: <><span>Serão geradas {novosConvites.length} autorizações em rascunho.</span><br /><br />
          {novosConvites.map((s) => <React.Fragment key={s.id}>{s.nome} · {s.somenteAdultos ? 'Somente adultos' : `${s.participantes.length} jovens`}<br /></React.Fragment>)}
          <br /><span>Os chefes de cada seção deverão revisar seus rascunhos e emitir os respectivos PDFs oficiais.</span></> })) await operar('finalizar');
      return;
    }
    if (acao === 'concordar') return confirmarAcao('concordar', 'Registrar concordância?',
      'Confirme que a sua seção concorda com os dados desta versão.');
    if (acao === 'duplicar') return confirmarAcao('duplicar', 'Duplicar autorização?',
      'Será criado um rascunho independente com os dados da atividade e as pessoas elegíveis.');
    if (acao === 'autorizar' || acao === 'encaminhar') {
      const arquivo = doc.pdfs.find((p) => p.tipo === 'ASSINADO');
      if (arquivo && doc.acoes[acao] && doc.workflow?.sequencial) return confirmarAcao(acao,
        acao === 'autorizar' ? 'Concluir e Autorizar Atividade?' : 'Concluir e Encaminhar ao Diretor Presidente?',
        acao === 'autorizar' ? 'Confirme sua assinatura e a integridade da via que ficará disponível como documento definitivo.'
          : 'Encaminhe à Presidência a via assinada por você e pela chefia.',
        { documentoId: arquivo.id, sha256: arquivo.sha256, conferenciaFinal: acao === 'autorizar' });
      if (arquivo && acao === 'autorizar' && !doc.workflow?.sequencial) return confirmarAcao('autorizar', 'Autorizar atividade?',
        'Confirme a conferência final dos três signatários e do conteúdo do PDF assinado vigente.',
        { documentoId: arquivo.id, sha256: arquivo.sha256, conferenciaFinal: true });
    }
    if (acao === 'excluir' && await confirm({ title: 'Excluir rascunho?',
      message: 'O rascunho será removido da lista.', confirmLabel: 'Excluir' })) {
      return executar(async () => {
        await axios.delete(`${API}/${doc.id}`, { params: { versao: doc.versao } });
        atualizar(null);
        encerrar();
      });
    }
  }

  async function abrirVinculada(id) {
    if (ocupado || id === doc?.id || !abrir) return;
    await sair(() => abrir(id));
  }
  const abrirPdf = (tipo, visualizar) => executar(async () => setPrevia(await pdfAutorizacao(doc, tipo, visualizar)));
  const conferir = (s, arquivo) => doc.workflow?.sequencial ? setConferencia({ tipo: 'conferir', assinante: s })
    : guiado ? confirmarAcao('conferir', 'Registrar conferência?',
    `Confirme que comparou o conteúdo e a versão com a autorização padrão e verificou no VALIDAR do ITI a assinatura de ${s.nome} neste PDF.`,
    { documentoId: arquivo.id, sha256: arquivo.sha256, papel: s.papel, conferida: true, confirmado: true })
    : confirmarAcao('conferir', s.conferidoEm ? 'Revogar conferência?' : 'Registrar conferência?',
    s.conferidoEm ? `Revogar a conferência de ${s.nome} para o PDF vigente?`
      : `Confirme que verificou no ITI a assinatura de ${s.nome} neste PDF.`,
    { documentoId: arquivo.id, sha256: arquivo.sha256, papel: s.papel, conferida: !s.conferidoEm, confirmado: true });

  const pessoas = new Map([...(doc?.membros || []), ...(editavel ? candidatos : [])].map((item) => [item.id, item]));
  const rows = (ids) => ids.map((id) => pessoas.get(id)).filter(Boolean);
  const secaoVinculada = (s) => doc?.grupo?.vinculadas.some((a) => a.tipo === 'DERIVADA' && a.secaoId === s.id);
  const contasAdicionais = new Set(form.secoes.map((s) => s.responsavelId).filter(Boolean));
  const candidatosAssistentes = candidatos.filter((p) => p.funcao !== 'Beneficiário'
    && p.id !== form.chefeId && !contasAdicionais.has(p.usuarioId));
  const ramo = editavel ? opcoes.secoes.find((s) => s.id === secaoId)?.ramo : doc?.ramo;
  const legado = doc?.compartilhada === false;
  const descricaoSugerida = sugerirDescricaoParticipantes(ramo, legado && Boolean(form.secoes.length), null, form.somenteAdultos);
  const textoPadrao = !legado && form.secoes.length > 0 ? sugerirDescricaoParticipantes(ramo, form.secoes, form.descricaoParticipantes) : '';
  const abas = [
    ['participantes', `Participantes (${form.participantes.length})`],
    ['assistentes', `Chefes assistentes (${form.assistentes.length})`],
    ...(!doc?.origemId ? [['secoes', 'Outras seções']] : []),
    ...(doc?.grupo && (doc.origemId || doc.grupo.vinculadas.length > 1 || form.secoes.length) ? [['vinculadas', 'Autorizações']] : []),
    ['documentos', 'Documentação'], ['historico', 'Histórico'],
  ];
  const abaAtiva = abas.some(([valor]) => valor === aba) ? aba : 'participantes';
  const historicoAtivo = abaAtiva === 'historico';
  const ocupaLargura = ['secoes', 'vinculadas', 'historico'].includes(abaAtiva);
  const colunasAbas = historicoAtivo ? 'minmax(0, 1fr)'
    : { xs: '1fr', lg: ocupaLargura ? '1fr' : 'minmax(420px, 1.05fr) minmax(470px, 1fr)' };
  const emitirBloqueado = Boolean(doc?.origemId && (doc.grupo?.divergente || doc.grupo?.atividadeDivergente
    || doc.grupo?.origem.situacao === 'CANCELADA' || !(doc.grupo?.origem.finalizada ?? doc.grupo?.origem.numero)));
  const novosConvites = doc?.compartilhada && !doc.origemId ? form.secoes.filter((s) => !secaoVinculada(s)) : [];
  const pendencias = novosConvites.filter((s) => !s.responsavelId || (!s.somenteAdultos && !s.participantes?.length));
  const rascunho = doc?.situacao === 'RASCUNHO';
  const camposPendentes = doc?.camposPendentesEmissao ?? [];
  const parecerPendente = rascunho && !doc.parecer;
  const motivosEmissao = rascunho ? [
    sujo && 'Salve as alterações do rascunho.',
    !sujo && camposPendentes.length > 0 && `Preencha ${new Intl.ListFormat('pt-BR').format(camposPendentes)}.`,
    form.horarioRevisar && 'Revise o horário descritivo.',
    avaliacao?.erroGravacao,
    legado && doc.secoes?.some((s) => !s.concordouEm) && 'Aguarde a concordância das chefias das seções participantes.',
    doc.origemId && !form.somenteAdultos && !form.participantes.length
      && 'Selecione pelo menos um jovem ou marque a participação exclusivamente de adultos.',
    parecerPendente && (doc.acoes.parecer
      ? 'A finalização aguarda o parecer administrativo.'
      : 'A finalização aguarda o parecer administrativo da Presidência, da Diretoria de Métodos Educativos ou do ADMIN.'),
  ].filter(Boolean) : [];
  const podeEmitir = Boolean(doc?.acoes.finalizar && !motivosEmissao.length && !emitirBloqueado && !pendencias.length);
  const podeSalvar = editavel && Boolean(form.secaoId && form.chefeId);
  const finalizacao = doc?.workflow?.finalizacao;
  const motivoFinalizacao = sujo || !doc ? 'Salve o rascunho e emita a autorização padrão vigente.'
    : doc.workflow?.motivosAcoes?.finalizar.join(' ') || finalizacao?.motivo;
  function navegar(area, editar = false) {
    if (editar && doc?.acoes.alterar) setEditando(true);
    if (area !== 'dados') { setAba(area); return; }
    if (ocupaLargura) setAba('participantes');
    window.requestAnimationFrame(() => {
      areaDados.current?.scrollIntoView?.({ block: 'nearest' });
      areaDados.current?.focus();
    });
  }

  return <Dialog open fullWidth maxWidth="xl" fullScreen={fullScreen} onClose={sair}
    slotProps={{ paper: { sx: { height: { md: 'min(920px, calc(100dvh - 64px))' } } } }}>
    <DialogTitle>
      <Stack direction="row" sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
        <Typography component="span" variant="h6">Autorização de Atividade Externa</Typography>
        {doc?.numero && <Typography component="span" color="text.secondary" variant="body2">{doc.numero} · Revisão {doc.revisao}</Typography>}
        {doc && !doc.numero && <Typography component="span" color="text.secondary" variant="body2">Rascunho nº {doc.id}</Typography>}
        <SituacaoAutorizacao situacao={doc?.workflow?.situacao || doc?.situacao || 'RASCUNHO'} decisao={doc?.parecer?.decisao}
          temAssinado={doc?.pdfs?.some((pdf) => pdf.tipo === 'ASSINADO')} />
        {doc && <ParecerAutorizacao decisao={doc.parecer?.decisao} situacao={doc.situacao} />}
      </Stack>
    </DialogTitle>
    {ocupado && <LinearProgress />}
    <DialogContent dividers sx={{
      display: 'grid', gridTemplateColumns: guiado
        ? { xs: 'minmax(0, 1fr)', md: '152px minmax(0, 1fr)', lg: '176px minmax(0, 1fr)' }
        : 'minmax(0, 1fr)',
      gridTemplateRows: historicoAtivo
        ? { xs: guiado ? 'auto minmax(0, 1fr)' : 'minmax(0, 1fr)', md: 'minmax(0, 1fr)' }
        : { lg: 'minmax(0, 1fr)' },
      alignContent: 'start', gap: 2, minHeight: 0, px: { xs: 1.5, sm: 2.5 },
    }}>
      {guiado && <ProgressoAutorizacao workflow={doc?.workflow} navegar={navegar} />}
      <Box sx={{ display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 0 }}>
        {erro && <Alert severity="error" onClose={() => setErro('')} sx={{ mb: 1.5 }}>{erro}</Alert>}
        {geradas.length > 0 && <Alert severity="success" onClose={() => setGeradas([])} sx={{ mb: 1 }}>
          Rascunhos gerados {geradas.map((a) => `nº ${a.id} · ${a.secao}`).join(', ')}.
        </Alert>}
        {devolvidaParaAjustes(doc) && <Box sx={{ mb: 2 }}>
          <CollapsibleAlert key={doc.revisao} severity="warning" defaultExpanded summary="Sua autorização precisa de ajustes.">
            <Stack spacing={1}>
              <Typography variant="caption">{[doc.devolucao.usuario, doc.devolucao.funcao,
                formatarDataHora(doc.devolucao.registradoEm)].join(' · ')}</Typography>
              <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{doc.devolucao.motivo}</Typography>
              <Typography variant="body2">Corrija os dados solicitados, emita o PDF padrão e anexe a nova via assinada.
                Ao reenviar, descreva os ajustes para a diretoria.</Typography>
            </Stack>
          </CollapsibleAlert>
        </Box>}
        {guiado && <ProximoPasso workflow={doc?.workflow} sujo={sujo} ocupado={ocupado} podeSalvar={podeSalvar}
          salvo={Boolean(doc)} ajustando={devolvidaParaAjustes(doc)} agir={iniciar} navegar={navegar} />}
        {doc?.situacao === 'DEVOLVIDA' && <Alert severity="warning" sx={{ mb: 1 }}>
          {doc.devolucao?.tipo === 'DOCUMENTAL' ? 'Corrija o documento na etapa indicada.' : 'Corrija o rascunho e envie novamente para a diretoria.'}
          {' '}{doc.devolucao?.motivo}
        </Alert>}
        {doc?.origemId && <Alert severity={emitirBloqueado ? 'warning' : 'info'} sx={{ mb: 1 }}>
          Gerada a partir da autorização {doc.origemGeradora?.numero || `nº ${doc.origemId}`} da seção {doc.grupo?.origem.secao}.
          {doc.grupo?.atividadeDivergente ? ' O cadastro da atividade mudou. Aguarde a revisão da autorização de origem.'
            : doc.grupo?.divergente ? ' Os dados da atividade mudaram. Emita uma revisão antes de prosseguir.'
            : emitirBloqueado ? ' A autorização de origem precisa estar vigente e finalizada.' : ''}
        </Alert>}
        {!guiado && pendencias.length > 0 && <Alert severity="warning" sx={{ mb: 1 }} action={abaAtiva !== 'secoes'
          && <Button color="inherit" size="small" onClick={() => setAba('secoes')}>Abrir seções</Button>}>
          Confira a chefia e os participantes de {pendencias.map((s) => s.nome).join(', ')} antes de emitir o PDF oficial.
        </Alert>}
        {!guiado && motivosEmissao.length > 0 && <Alert severity="info" sx={{ mb: 1 }}
          action={parecerPendente && doc.acoes.parecer && !sujo && abaAtiva !== 'documentos'
            && <Button color="inherit" size="small" disabled={ocupado}
            onClick={() => iniciar('parecer')}>Registrar parecer</Button>}>
          <AlertTitle>Antes de emitir o PDF oficial</AlertTitle>
          {motivosEmissao.map((motivo) => <Typography key={motivo} variant="body2">{motivo}</Typography>)}
        </Alert>}
        <Box sx={{ display: 'grid', gridTemplateColumns: colunasAbas,
          gridTemplateRows: historicoAtivo ? 'minmax(0, 1fr)' : undefined,
          gap: 2, flex: 1, minHeight: historicoAtivo ? 200 : { lg: 0 } }}>
          {!ocupaLargura && <Box ref={areaDados} tabIndex={-1} aria-label="Dados da atividade"
            sx={{ overflowY: { lg: 'auto' }, pr: { lg: 1 }, py: { lg: 1 }, scrollPaddingBlock: { lg: '8px' } }}>
            <AutorizacaoCampos form={form} doc={doc} opcoes={opcoes} editavel={editavel} alterar={alterar}
              importar={importar} avaliacao={avaliacao} ocupado={ocupado} />
          </Box>}
          <Stack spacing={3} useFlexGap sx={{ minWidth: 0, minHeight: historicoAtivo ? 0 : { xs: 400, lg: 0 },
            overflow: historicoAtivo ? undefined : { lg: 'auto' } }}>
            <Tabs value={abaAtiva} onChange={(_, valor) => setAba(valor)} variant="scrollable" scrollButtons="auto" aria-label="Abas da autorização"
              sx={historicoAtivo ? { flexShrink: 0 } : undefined}>
              {abas.map(([valor, label]) => <Tab key={valor} id={`aae-tab-${valor}`} aria-controls="aae-painel" value={valor} label={label} />)}
            </Tabs>
            <Box id="aae-painel" role="tabpanel" aria-labelledby={`aae-tab-${abaAtiva}`}
              sx={{ display: 'flex', flexDirection: 'column', minHeight: historicoAtivo ? 0 : { xs: 330, lg: 240 }, flex: 1 }}>
              {abaAtiva === 'participantes' && <>
                <TextField label="Descrição dos participantes" size="small" multiline
                  value={form.descricaoParticipantes ?? descricaoSugerida} disabled={ocupado}
                  helperText={textoPadrao}
                  slotProps={{ input: { readOnly: !editavel }, htmlInput: { maxLength: 1000 } }}
                  onChange={(e) => alterar({ descricaoParticipantes: e.target.value })}
                  sx={{ mt: 3, mb: 1 }} />
                {editavel && form.descricaoParticipantes != null && <Button size="small" disabled={ocupado}
                  onClick={() => alterar({ descricaoParticipantes: null })} sx={{ alignSelf: 'flex-start', mb: 1 }}>
                  Usar descrição sugerida
                </Button>}
                {(guiado || doc?.origemId) && editavel && <FormControlLabel label="Participação exclusivamente de adultos" control={
                  <Checkbox disabled={ocupado || Boolean(form.participantes.length)} checked={Boolean(form.somenteAdultos)}
                    onChange={(_, somenteAdultos) => alterar({ somenteAdultos })} />
                } />}
                <AutorizacaoPessoas key="participantes" rows={rows(form.participantes)} podeEditar={editavel}
                podeSelecionar={Boolean(secaoId)} carregando={buscando} candidatos={candidatos.filter((p) => p.funcao === 'Beneficiário')}
                importar={participantesDaAtividade.some((id) => !form.participantes.includes(id)) ? importarParticipantes : undefined}
                editar={(participantes) => alterar({ participantes,
                  ...((guiado || doc?.origemId) && participantes.length ? { somenteAdultos: false } : {}) })} />
              </>}
              {abaAtiva === 'assistentes' && <AutorizacaoPessoas key="assistentes" assistentes rows={rows(form.assistentes)}
                podeEditar={editavel} podeSelecionar={Boolean(secaoId)} carregando={buscando} candidatos={candidatosAssistentes}
                editar={(assistentes) => alterar({ assistentes })} />}
              {abaAtiva === 'secoes' && <AutorizacaoSecoes doc={doc} form={form} opcoes={opcoes} editavel={editavel && (!legado || opcoes.gestao)}
                alterar={(secoes) => alterar({ secoes })} abrir={abrirVinculada} />}
              {abaAtiva === 'vinculadas' && <AutorizacoesVinculadas grupo={doc?.grupo} abrir={abrirVinculada}
                cancelar={!ocupado && !sujo && doc?.grupo?.podeCancelarAtividade ? () => iniciar('cancelar-atividade') : undefined} />}
              {abaAtiva === 'documentos' && <AutorizacaoDocumentos doc={doc} abrirPdf={abrirPdf} ocupado={ocupado}
                sujo={sujo} iniciar={iniciar} conferir={conferir}
                rejeitar={(assinante) => setConferencia({ tipo: 'rejeitar', assinante })}
                aba={abaDocumentacao} alterarAba={setAbaDocumentacao} />}
              {historicoAtivo && <AutorizacaoHistorico key={doc?.id} doc={doc} />}
            </Box>
          </Stack>
        </Box>
      </Box>
    </DialogContent>
    <ThreeTonActionBar info={sujo && <Typography variant="caption" role="status">Alterações não salvas</Typography>}>
      <ThreeTonButton action={editavel ? 'back' : 'close'} onClick={sair} disabled={ocupado} />
        {doc?.acoes.alterar && !editando && <ThreeTonButton action="edit" onClick={() => setEditando(true)}>Alterar</ThreeTonButton>}
        {doc?.comparacao && <ThreeTonButton action="view" disabled={ocupado} onClick={() => setComparando(true)}>Visualizar alterações</ThreeTonButton>}
        {!guiado && editavel && sujo && <ThreeTonButton action="save" saveShortcut disabledReason={avaliacao?.erroGravacao || (!podeSalvar ? 'Selecione a seção e o chefe responsável.' : undefined)}
          disabled={ocupado || !podeSalvar || Boolean(avaliacao?.erroGravacao)}
          onClick={salvar}>Salvar rascunho</ThreeTonButton>}
        {guiado && !doc?.workflow?.sequencial && (!doc || finalizacao?.permitida) &&
          (!finalizacao?.podeEnviar || doc.workflow.proximaAcao.codigo !== 'finalizar') &&
          <ThreeTonButton action="send" disabledReason={motivoFinalizacao} disabled={ocupado || sujo || !finalizacao?.podeEnviar}
            onClick={() => iniciar('finalizar')}>{ROTULO_ENVIO_DIRETORIA}</ThreeTonButton>}
        {!guiado && doc?.acoes.finalizar && <ThreeTonButton action="print" disabled={ocupado || !podeEmitir}
          onClick={() => iniciar('finalizar')}>Emitir PDF oficial</ThreeTonButton>}
        {doc?.acoes.concordar && <ThreeTonButton action="confirm" disabled={ocupado} onClick={() => iniciar('concordar')}>Registrar concordância</ThreeTonButton>}
        {!guiado && abaAtiva !== 'documentos' && doc?.acoes.anexar && !doc.pdfs.some((p) => p.tipo === 'ASSINADO') && <ThreeTonButton action="attach" disabled={ocupado}
          onClick={() => iniciar('anexar')}>Anexar PDF assinado</ThreeTonButton>}
        {doc?.acoes.autorizar && !doc.workflow?.sequencial && <ThreeTonButton action="authorize" disabled={ocupado} onClick={() => iniciar('autorizar')}>Autorizar atividade</ThreeTonButton>}
        {doc?.acoes.cancelar && <ThreeTonButton action="cancelRecord" disabled={ocupado || sujo} onClick={() => iniciar('cancelar')}>Cancelar autorização</ThreeTonButton>}
    </ThreeTonActionBar>
    {operacao && doc && <AcaoAutorizacao tipo={operacao} doc={doc} fechar={() => setOperacao(null)} concluido={salvo} />}
    {comparando && doc?.comparacao && <ComparacaoAutorizacao comparacao={doc.comparacao} fechar={() => setComparando(false)} />}
    {conferencia && doc && <AcaoAutorizacao {...conferencia} doc={doc} fechar={() => setConferencia(null)}
      concluido={(novo) => { setConferencia(null); salvo(novo); }} />}
    {previa && <AnexoPreviewModal anexo={previa} fechar={() => setPrevia(null)} />}
  </Dialog>;
}
