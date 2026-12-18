const { hasMenu, hasManagementScope } = require('./accessPolicy');
const { resolverEscopo } = require('./userAccessScope');

const MENU = 'prestacao-contas';
const RASCUNHO = 'RASCUNHO';
const ABERTA = 'ABERTA';
const APROVADA = 'APROVADA';
const REJEITADA = 'REJEITADA';
const CANCELADA = 'CANCELADA';
const situacoes = [RASCUNHO, ABERTA, APROVADA, REJEITADA, CANCELADA, 'ESTORNADA'];
const podeRevisar = (user) => hasMenu(user, 'baixas');
const gerencia = (user) => hasManagementScope(user, MENU);
const podeCriar = (user) => hasMenu(user, MENU) && resolverEscopo(user).valido;
const podeConvidar = (user) => gerencia(user);
const podeIniciar = (user, secoes) => podeCriar(user) && (gerencia(user) || secoes.length < 2
  || secoes.some((s) => s.id === user.sessaoId && (s.organizadora || s.responsavelId === user.id)));

const transicoes = {
  finalizar: { origens: [RASCUNHO], destino: ABERTA, evento: 'FINALIZADA', descricao: 'Prestação de contas finalizada e encaminhada para análise.', aviso: ABERTA },
  aprovar: { origens: [ABERTA], destino: APROVADA, evento: APROVADA, descricao: 'Prestação de contas aprovada.', aviso: APROVADA },
  rejeitar: { origens: [ABERTA], destino: REJEITADA, evento: REJEITADA, descricao: 'Prestação de contas rejeitada.', aviso: REJEITADA, motivoObrigatorio: true },
  retornarParaCorrecao: { origens: [REJEITADA], destino: RASCUNHO, evento: 'RETORNADA_CORRECAO',
    descricao: 'Prestação de contas retornada para correção.', aviso: 'RETORNADA_CORRECAO' },
  retirarDaAnalise: { origens: [ABERTA], destino: RASCUNHO, evento: 'RETIRADA_ANALISE', descricao: 'Prestação de contas retirada da análise.', motivoObrigatorio: true },
  cancelar: { origens: [RASCUNHO, ABERTA, REJEITADA], destino: CANCELADA, evento: CANCELADA,
    descricao: 'Prestação de contas cancelada.', aviso: CANCELADA, motivoObrigatorio: true },
  regularizar: { origens: [APROVADA], evento: 'REGULARIZADA', descricao: 'Regularização financeira registrada.', aviso: 'REGULARIZADA', motivoObrigatorio: true },
  autorizarCancelamentoAtividade: { origens: [APROVADA], evento: 'CANCELAMENTO_ATIVIDADE',
    descricao: 'Cancelamento da atividade autorizado pela área financeira.', motivoObrigatorio: true },
  ciencia: { origens: [ABERTA], evento: 'CIENCIA', descricao: 'Manifestação de seção registrada.' },
  pagarReembolso: { origens: [APROVADA], evento: 'REEMBOLSO', descricao: 'Pagamento de reembolso comprovado.' },
  estornarFinanceiro: { origens: [APROVADA], destino: 'ESTORNADA', evento: 'ESTORNADA',
    descricao: 'Prestação de contas estornada.', motivoObrigatorio: true },
};

function permiteSituacao(acao, situacao) {
  return acao === 'alterar' ? situacao === RASCUNHO : transicoes[acao]?.origens.includes(situacao);
}

function acoes(user, doc, atividadeCancelada) {
  const acesso = hasMenu(user, MENU);
  const edita = acesso && (gerencia(user) || (user.id === doc.PCO_FK_RESPONSAVEL
    && (user.sessaoId === doc.PCO_FK_SESSAO || doc.secoes?.some((s) => s.id === user.sessaoId)))
    || doc.secoes?.some((s) => s.responsavelId === user.id && s.id === user.sessaoId));
  const revisa = acesso && podeRevisar(user);
  const permite = (acao) => permiteSituacao(acao, doc.PCO_SITUACAO);
  const financeiro = doc.PCO_REGULARIZACAO;
  return {
    consultar: acesso, historico: acesso, pdf: acesso && [ABERTA, APROVADA].includes(doc.PCO_SITUACAO),
    alterar: permite('alterar') && edita && !atividadeCancelada,
    finalizar: permite('finalizar') && edita && !atividadeCancelada,
    aprovar: permite('aprovar') && revisa && !atividadeCancelada,
    rejeitar: permite('rejeitar') && revisa && !atividadeCancelada,
    retornarParaCorrecao: permite('retornarParaCorrecao') && (edita || revisa) && !atividadeCancelada,
    retirarDaAnalise: permite('retirarDaAnalise') && (edita || revisa) && !atividadeCancelada,
    cancelar: permite('cancelar') && (edita || revisa),
    regularizar: permite('regularizar') && revisa && (financeiro.situacao === 'PENDENTE' || financeiro.divergencia === 'PENDENTE'),
    autorizarCancelamentoAtividade: permite('autorizarCancelamentoAtividade') && revisa && !atividadeCancelada
      && financeiro.situacao !== 'PENDENTE' && financeiro.divergencia !== 'PENDENTE' && !financeiro.cancelamentoAtividade,
    ciencia: permite('ciencia') && acesso && !atividadeCancelada,
    pagarReembolso: permite('pagarReembolso') && revisa && !atividadeCancelada,
    estornarFinanceiro: permite('estornarFinanceiro') && revisa && !atividadeCancelada,
  };
}

module.exports = { MENU, RASCUNHO, ABERTA, APROVADA, REJEITADA, CANCELADA, situacoes, transicoes,
  permiteSituacao, podeRevisar, podeCriar, podeConvidar, podeIniciar, acoes };
