const { Op, fn, col } = require('sequelize');
const { Associado, Atividade, Sessao, SolCreditoDoc } = require('../models');
const { hasMenu, isAdmin, isDirigente } = require('./accessPolicy');
const { dateOnly } = require('./creditoService');
const { filtro } = require('./atividadeSecoes');

const dataLocal = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' });
const situacoes = ['ABERTA', 'REJEITADA', 'AUTORIZADA', 'BAIXADA'];

const chefiaDaSecao = (secaoId) => secaoId ? [{ model: Associado, as: 'Chefe', attributes: [],
  where: { ASS_FK_SESSAO: secaoId }, required: true }] : [];

async function resumirAtividades(escopo, gestor, hoje, incluirTotais, secaoId) {
  const atividades = await Atividade.findAll({
    attributes: ['ID_ATIVIDADE', 'ATI_DESCRICAO', 'ATI_DATA_INI', 'ATI_DATA_FIN', 'ATI_CUSTO_INDIV'],
    where: { ...escopo, ATI_SITUACAO: 'ABERTA', ATI_DATA_INI: { [Op.gte]: hoje } },
    include: gestor ? [{ model: Sessao, attributes: ['SES_NOME'] }] : [],
    order: [['ATI_DATA_INI', 'ASC'], ['ID_ATIVIDADE', 'ASC']],
    limit: 2,
  });
  if (!atividades.length) return [];

  const totais = incluirTotais ? await SolCreditoDoc.findAll({
    attributes: ['SCD_FK_ATIVIDADE', [fn('SUM', col('SCD_VALOR')), 'total']],
    where: {
      SCD_FK_ATIVIDADE: atividades.map((atividade) => atividade.ID_ATIVIDADE),
      SCD_SITUACAO: { [Op.notIn]: ['CANCELADA', 'REJEITADA'] },
    },
    include: chefiaDaSecao(secaoId),
    group: ['SCD_FK_ATIVIDADE'],
    raw: true,
  }) : [];
  const totaisPorAtividade = new Map(totais.map((row) => [row.SCD_FK_ATIVIDADE, row.total]));
  return atividades.map((atividade) => ({
    id: atividade.ID_ATIVIDADE,
    descricao: atividade.ATI_DESCRICAO,
    dataInicio: dateOnly(atividade.ATI_DATA_INI),
    dataFim: dateOnly(atividade.ATI_DATA_FIN),
    custoIndividual: atividade.ATI_CUSTO_INDIV,
    ...(incluirTotais && { totalSolicitado: totaisPorAtividade.get(atividade.ID_ATIVIDADE) ?? '0' }),
    ...(gestor && { sessaoNome: atividade.Sessao?.SES_NOME ?? '' }),
  }));
}

async function contarSolicitacoes(escopo, secaoId) {
  const rows = await SolCreditoDoc.findAll({
    attributes: ['SCD_SITUACAO', [fn('COUNT', col('ID_SOLCREDITO_DOC')), 'quantidade']],
    where: { SCD_SITUACAO: situacoes },
    include: secaoId ? [{ model: Atividade, attributes: [], where: escopo, required: true }, ...chefiaDaSecao(secaoId)] : [],
    group: ['SCD_SITUACAO'],
    raw: true,
  });
  return Object.fromEntries(rows.map((row) => [row.SCD_SITUACAO, Number(row.quantidade)]));
}

async function resumoInicio(user, agora = new Date()) {
  const solicitacoes = Object.fromEntries(situacoes.map((situacao) => [situacao, 0]));
  const dirigente = isDirigente(user);
  const atividadesPermitidas = !dirigente || hasMenu(user, 'atividades');
  const solicitacoesPermitidas = !dirigente || hasMenu(user, 'solicitacoes', 'solicitacoes-ramo');
  const gestor = isAdmin(user) || dirigente;
  if (!gestor && !user?.sessaoId) return { atividades: [], solicitacoes };

  const secaoId = gestor ? null : user.sessaoId;
  const escopo = secaoId ? filtro(secaoId) : {};
  const [atividades, contagens] = await Promise.all([
    atividadesPermitidas ? resumirAtividades(escopo, gestor, dataLocal.format(agora), solicitacoesPermitidas, secaoId) : [],
    solicitacoesPermitidas ? contarSolicitacoes(escopo, secaoId) : {},
  ]);
  return { atividades, solicitacoes: { ...solicitacoes, ...contagens } };
}

module.exports = { resumoInicio };
