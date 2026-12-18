const { Op } = require('sequelize');
const { sequelize, PrestacaoContas, PrestacaoHistorico, NotificacaoCredito, Usuario, Associado, Categoria } = require('../models');
const { publishUser, categoriaDeEquipe } = require('./identityService');
const { incluirSecaoComRamo, podeAcessarVinculo } = require('./userAccessScope');
const { hasMenu } = require('./accessPolicy');
const { MENU, ABERTA, APROVADA, CANCELADA, podeRevisar } = require('./prestacaoContasPolitica');
const { fail } = require('./httpError');

async function registrar(doc, user, evento, descricao, transaction, anterior = doc.PCO_SITUACAO, motivo = null) {
  const autor = user.nome || (await Usuario.findByPk(user.id, { transaction }))?.USU_NOME;
  return PrestacaoHistorico.create({
    PCH_FK_PRESTACAO: doc.ID_PRESTACAOCONTAS, PCH_FK_USUARIO: user.id, PCH_AUTOR: autor,
    PCH_DATA: new Date(), PCH_EVENTO: evento, PCH_ANTES: anterior,
    PCH_DEPOIS: doc.PCO_SITUACAO, PCH_DESCRICAO: descricao, PCH_MOTIVO: motivo || null,
  }, { transaction });
}

async function notificar(doc, evento, transaction, motivo = null, impedirAutoaprovacao = false) {
  const contas = await Usuario.findAll({
    where: {
      USU_ATIVO: true, USU_PERFIL: ['ADMIN', 'ASSOCIADO'],
      ...(evento !== ABERTA && { ID_USUARIO: doc.PCO_FK_RESPONSAVEL }),
      ...(evento === ABERTA && impedirAutoaprovacao && { ID_USUARIO: { [Op.ne]: doc.PCO_FK_RESPONSAVEL } }),
    },
    include: [{ model: Associado, include: [Categoria, incluirSecaoComRamo] }], transaction,
  });
  const destinatarios = [];
  for (const conta of contas) {
    const pessoa = conta.Associado;
    if (conta.USU_PERFIL !== 'ADMIN' && (!pessoa?.ASS_ATIVO || pessoa.ASS_INSCRICAO_UEB !== conta.USU_LOGIN
        || !categoriaDeEquipe(pessoa))) continue;
    const user = await publishUser(conta, pessoa, transaction);
    if (hasMenu(user, MENU) && (evento !== ABERTA || podeRevisar(user))
      && podeAcessarVinculo(user, { ramoId: doc.PCO_CABECALHO.ramoId, secaoId: doc.PCO_FK_SESSAO })) {
      destinatarios.push(user.id);
    }
  }
  await NotificacaoCredito.bulkCreate(destinatarios.map((id) => ({
    NTC_FK_USUARIO: id,
    NTC_DADOS: {
      tipo: 'PRESTACAO_CONTAS', prestacaoId: doc.ID_PRESTACAOCONTAS,
      situacao: evento, atividadeDescricao: doc.PCO_CABECALHO.atividade,
      secao: doc.PCO_CABECALHO.secao, motivo,
      ...(evento === ABERTA && { finalizadaPor: doc.PCO_FINALIZACAO.usuario, ciclo: doc.PCO_VERSAO }),
    },
  })), { transaction });
}

async function encerrarAnalise(doc, transaction) {
  await NotificacaoCredito.update({
    NTC_DADOS: sequelize.literal(`"NTC_DADOS" || '{"situacao":"ANALISE_ENCERRADA"}'::jsonb`),
    NTC_LIDA_EM: sequelize.literal('COALESCE("NTC_LIDA_EM", CURRENT_TIMESTAMP)'),
  }, {
    where: { NTC_DADOS: { [Op.contains]: { tipo: 'PRESTACAO_CONTAS', prestacaoId: doc.ID_PRESTACAOCONTAS, situacao: ABERTA } } },
    transaction,
  });
}

async function apontarDivergencia(doc, user, motivo, transaction) {
  const atual = doc.PCO_REGULARIZACAO;
  await doc.update({
    PCO_REGULARIZACAO: { ...atual, divergencia: 'PENDENTE', ultimaDivergencia: motivo, cancelamentoAtividade: null },
    PCO_ALTERADA_EM: new Date(), PCO_VERSAO: doc.PCO_VERSAO + 1,
  }, { transaction });
  await registrar(doc, user, 'DIVERGENCIA_FINANCEIRA', motivo, transaction);
  await notificar(doc, 'DIVERGENCIA', transaction, motivo);
  if (await require('./atividadeFinanceiro').buscar(doc.ID_PRESTACAOCONTAS, transaction)) {
    await require('./caixaNotificacoes').atividade(doc, 'DIVERGENCIA_CAIXA', [], transaction, { revisores: true });
  }
}

async function depoisDoCredito(docs, usuarioId, evento, operacaoId, transaction) {
  const ids = [...new Set(docs.map((doc) => doc.SCD_FK_ATIVIDADE))];
  if (!ids.length) return;
  const prestacoes = await PrestacaoContas.findAll({
    where: { PCO_FK_ATIVIDADE: ids, PCO_SITUACAO: APROVADA }, transaction,
  });
  for (const prestacao of prestacoes) {
    const vinculados = docs.filter((doc) => doc.SCD_FK_ATIVIDADE === prestacao.PCO_FK_ATIVIDADE)
      .map((doc) => doc.ID_SOLCREDITO_DOC);
    const texto = `${evento} nº ${operacaoId} após a aprovação. Solicitações vinculadas: ${vinculados.join(', ')}.`;
    await apontarDivergencia(prestacao, { id: usuarioId }, texto, transaction);
  }
}

async function antesDeCancelarAtividade(atividadeId, transaction) {
  const docs = await PrestacaoContas.findAll({
    where: { PCO_FK_ATIVIDADE: atividadeId, PCO_SITUACAO: { [Op.ne]: CANCELADA } }, transaction,
  });
  if (docs.some((doc) => doc.PCO_SITUACAO === APROVADA && !doc.PCO_REGULARIZACAO.cancelamentoAtividade)) {
    for (const doc of docs.filter((item) => item.PCO_SITUACAO === APROVADA)) {
      if (await require('./atividadeFinanceiro').buscar(doc.ID_PRESTACAOCONTAS, transaction)) {
        fail(409, 'Estorne a prestação financeira antes de cancelar a atividade.');
      }
    }
    fail(409, 'A atividade tem prestação aprovada. Regularize a situação e registre a autorização financeira na prestação.');
  }
  return docs;
}

async function depoisDeCancelarAtividade(docs, usuario, motivo, transaction) {
  for (const doc of docs) {
    if (doc.PCO_SITUACAO === ABERTA) await encerrarAnalise(doc, transaction);
    await apontarDivergencia(doc, usuario, `Atividade cancelada. Motivo: ${motivo}`, transaction);
  }
}

module.exports = { registrar, notificar, encerrarAnalise, depoisDoCredito, antesDeCancelarAtividade, depoisDeCancelarAtividade };
