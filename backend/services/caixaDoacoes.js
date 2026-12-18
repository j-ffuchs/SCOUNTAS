const sequelize = require('../database');
const financeiro = require('./caixaService');
const docs = require('./caixaDocumentos');
const { FATOS } = require('../constants/caixas');
const { texto } = require('./prestacaoContasCalculo');
const { fail } = require('./httpError');

const TIPO = 'DOACAO';
const destinos = { confirmar: 'CONFIRMADA', rejeitar: 'REJEITADA', cancelar: 'CANCELADA', estornar: 'ESTORNADA' };

async function criar(scope, chave, body) {
  const caixaId = docs.idObrigatorio(body.caixaId, 'o caixa beneficiado');
  const finalidade = texto(body.finalidade, 'finalidade', 240) || 'Doação geral';
  const dados = {
    anonima: body.anonima === true,
    doador: body.anonima === true ? '' : texto(body.doador, 'doador', 160),
    restrita: body.restrita === true,
    meio: docs.meioPagamento(body.meio),
  };
  if (dados.restrita && !texto(body.finalidade, 'finalidade específica', 240)) fail(400, 'Identifique a finalidade específica.');
  const valor = docs.valorEmCentavos(body.valor);
  const op = await financeiro.executar({
    ...docs.cabecalho(scope.user, chave, body), tipo: 'DOACAO_REGISTRAR', caixas: [caixaId],
    descricao: finalidade, dados: { ...dados, valor },
  }, async (ctx) => {
    const [caixa] = await docs.checarCaixas([caixaId], ctx.transaction);
    if (!scope.gestor && caixa.secaoId !== scope.secaoId) fail(403, 'Registre doações somente para a sua seção.');
    await docs.criar(ctx, { tipo: TIPO, situacao: 'ABERTA', finalidade, valor, dados, itens: [{ caixaId, valor }] });
  });
  return { id: op.id, repetida: op.repetida };
}

async function decidir(scope, id, acao, chave, body) {
  if (!Object.hasOwn(destinos, acao)) fail(404, 'Ação desconhecida.');
  if (acao !== 'cancelar' && !scope.gestor) fail(403, 'Ação reservada à diretoria financeira.');
  const cmd = {
    ...docs.cabecalho(scope.user, chave, body),
    descricao: texto(body.justificativa, 'justificativa', 1000, acao !== 'confirmar') || 'Recebimento confirmado',
    dados: { id },
  };
  if (['confirmar', 'estornar'].includes(acao)) cmd.documento = docs.confirmacao(body);
  return sequelize.transaction(async (transaction) => {
    const doc = await docs.buscar(scope, TIPO, id, transaction, true);
    const [item] = await docs.itens(doc.id, transaction);
    if (acao === 'estornar') {
      if (!doc.baixaId) fail(409, 'Confirme o recebimento antes de estornar.');
      await financeiro.estornar(cmd, doc.baixaId, transaction, {
        aoGravar: async (ctx) => {
          if (doc.situacao !== 'CONFIRMADA') fail(409, 'Doação indisponível para estorno.');
          await docs.mudar(ctx, doc, destinos[acao]);
        },
      });
    } else {
      await financeiro.executar({ ...cmd, tipo: 'DOACAO_' + acao.toUpperCase(), caixas: [item.caixaId] }, async (ctx) => {
        if (doc.situacao !== 'ABERTA') fail(409, 'Esta doação já foi decidida.');
        if (acao === 'confirmar') {
          await docs.exigirOutroAprovador(scope, doc, transaction);
          await financeiro.movimentar(ctx, {
            caixaId: item.caixaId, natureza: 'ENTRADA', fato: FATOS.DOACAO, valor: doc.valor,
            restricaoId: doc.dados.restrita ? doc.id : null,
          });
        }
        await docs.mudar(ctx, doc, destinos[acao], acao === 'confirmar' ? ctx.id : null);
        await require('./caixaNotificacoes').encerrar('doacao', doc.id, ['DOACAO_AGUARDANDO_CONFERENCIA'], transaction);
      }, transaction);
    }
    return { id: doc.id };
  });
}

module.exports = { criar, decidir };
