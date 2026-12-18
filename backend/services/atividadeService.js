const { Atividade, PrestacaoContas, SolCredito, sequelize } = require('../models');
const { fail } = require('./httpError');
const { hasManagementScope } = require('./accessPolicy');
const { idOf, observacaoDe } = require('./solicitacaoService');
const { transacaoDeSolicitacoes } = require('./creditoService');
const { tratarCancelamentoAtividade } = require('./baixaService');
const prestacao = require('./prestacaoContasEventos');
const { listar } = require('./caixaDocumentos');
const { encerrarPorCancelamento } = require('./caixaSolicitacoes');
const { linhas } = require('./caixaDados');

function exigirCancelamento(atividade, usuario) {
  if (!atividade) fail(404, 'Atividade não encontrada.');
  if (!hasManagementScope(usuario, 'atividades') && atividade.ATI_FK_SESSAO !== usuario.sessaoId) {
    fail(403, 'Você só pode cancelar atividades da sua seção.');
  }
  if (atividade.ATI_SITUACAO !== 'ABERTA') fail(409, 'Esta atividade já foi cancelada.');
}

async function impactoCancelamento(id, usuario) {
  const atividadeId = idOf(id, 'Atividade');
  return sequelize.transaction({ isolationLevel: 'REPEATABLE READ', readOnly: true }, async (transaction) => {
    exigirCancelamento(await Atividade.findByPk(atividadeId, { transaction }), usuario);
    const autorizacoes = await linhas(`SELECT a.id, a.numero, a.dados->>'secao' AS secao, a.situacao,
        (SELECT count(*)::int FROM "AUTORIZACAOATIVIDADEDOCUMENTO" p WHERE p.autorizacao_id = a.id AND p.retirado_em IS NULL) AS documentos,
        (SELECT count(*)::int FROM "AUTORIZACAOATIVIDADESIGNATARIO" s WHERE s.autorizacao_id = a.id AND s.conferido_em IS NOT NULL) AS assinaturas
        FROM "AUTORIZACAOATIVIDADE" a WHERE a.atividade_id = $atividadeId AND a.situacao <> 'CANCELADA' ORDER BY a.id`, { atividadeId }, transaction);
    const recursos = await listar({ gestor: true, user: usuario }, 'SOLICITACAO', atividadeId, transaction);
    const creditos = await SolCredito.count({ where: { SCR_FK_ATIVIDADE: atividadeId }, transaction });
    const prestacoes = await PrestacaoContas.count({ where: { PCO_FK_ATIVIDADE: atividadeId }, transaction });
    const [financeiro] = await linhas('SELECT count(*)::int AS movimentos FROM "CAIXAOPERACAO" WHERE atividade_id = $atividadeId',
      { atividadeId }, transaction);
    return { autorizacoes, creditos, prestacoes, ...financeiro, solicitacoesCaixa: recursos.length,
      reservasCaixa: recursos.filter((r) => r.reservado > 0).length,
      pendencias: recursos.filter((r) => r.liberado > r.devolvido).map(({ numero }) => numero) };
  });
}

async function cancelar(id, motivo, usuario, req = { user: usuario, get: () => null }) {
  const atividadeId = idOf(id, 'Atividade');
  const texto = observacaoDe(motivo);
  if (typeof motivo !== 'string' || !texto) fail(400, 'Informe o motivo do cancelamento.');
  const usuarioId = idOf(usuario?.id, 'Usuário da operação');

  return transacaoDeSolicitacoes(async (transaction) => {
    const atividade = await Atividade.findByPk(atividadeId, { transaction, lock: transaction.LOCK.UPDATE });
    exigirCancelamento(atividade, usuario);
    const recursos = await listar({ gestor: true, user: usuario }, 'SOLICITACAO', atividadeId, transaction);
    const dependencias = recursos.filter((d) => d.liberado > d.devolvido).map(({ numero, situacao }) => ({ numero, situacao }));
    if (dependencias.length) fail(409, 'Regularize as solicitações de caixa vinculadas antes de cancelar a atividade.', { dependencias });
    const agora = new Date();
    const documentos = await prestacao.antesDeCancelarAtividade(atividadeId, transaction);
    await encerrarPorCancelamento(atividadeId, recursos, usuario, texto, transaction);
    await tratarCancelamentoAtividade(atividade, usuarioId, agora, transaction);
    await atividade.update({
      ATI_SITUACAO: 'CANCELADA',
      ATI_CANCELADA_EM: agora,
      ATI_FK_CANCELADOR: usuarioId,
      ATI_MOTIVO_CANCELAMENTO: texto,
    }, { transaction });
    await prestacao.depoisDeCancelarAtividade(documentos, usuario, texto, transaction);
    await require('./autorizacaoDocumentos').cancelarDaAtividade(atividadeId, texto, req, transaction);
    return atividade;
  });
}

module.exports = { cancelar, impactoCancelamento };
