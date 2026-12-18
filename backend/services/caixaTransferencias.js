const { createHash } = require('node:crypto');
const sequelize = require('../database');
const { idDoFiltro } = require('./userAccessScope');
const { texto } = require('./prestacaoContasCalculo');
const { inteiroDecimal } = require('../../frontend/src/shared/utils/prestacaoCalculos');
const { linhas } = require('./caixaDados');
const { LIMITE_CENTAVOS } = require('../constants/caixas');
const financeiro = require('./caixaService');
const { ratear } = require('./rateioService');
const docs = require('./caixaDocumentos');
const { fail } = require('./httpError');

const TIPO = 'TRANSFERENCIA';
const criterios = ['EXCLUSIVO', 'IGUALITARIO', 'ASSOCIADOS_ATIVOS', 'RECEITAS', 'PERCENTUAL', 'VALOR'];

function entrada(body) {
  const origemId = docs.idObrigatorio(body.origemId, 'o caixa de origem');
  const criterio = body.criterio ?? 'EXCLUSIVO';
  if (!criterios.includes(criterio) || !Array.isArray(body.destinos) || !body.destinos.length || body.destinos.length > 100) {
    fail(400, 'Selecione o critério e os destinos da transferência.');
  }
  const destinos = body.destinos.map((item) => ({
    destinoId: docs.idObrigatorio(item?.caixaId, 'o caixa de destino'),
    base: criterio === 'PERCENTUAL' ? inteiroDecimal(item.percentual, 2, 10000)
      : criterio === 'VALOR' ? inteiroDecimal(item.valor, 2, LIMITE_CENTAVOS) : null,
  })).sort((a, b) => a.destinoId - b.destinoId);
  if (destinos.some(({ destinoId }) => destinoId === origemId) || new Set(destinos.map((d) => d.destinoId)).size !== destinos.length) {
    fail(400, 'Origem e destinos devem ser distintos.');
  }
  const eventoId = idDoFiltro(body.eventoId, 'Evento');
  if (criterio === 'RECEITAS' && !eventoId) fail(400, 'Selecione o evento de referência.');
  return {
    origemId, criterio, destinos, eventoId, atividadeId: idDoFiltro(body.atividadeId, 'Atividade'),
    valor: docs.valorEmCentavos(body.valor),
  };
}

async function calcular(dados, transaction) {
  const caixas = await docs.checarCaixas([dados.origemId, ...dados.destinos.map((item) => item.destinoId)], transaction);
  const origem = caixas.find(({ id }) => id === dados.origemId);
  if (dados.criterio !== 'EXCLUSIVO' && (origem.tipo !== 'GERAL' || caixas.some((c) => c.id !== origem.id && c.tipo !== 'SECAO'))) {
    fail(400, 'A distribuição por rateio parte do Caixa Geral e destina recursos às seções.');
  }
  await docs.checarAtividade(dados.atividadeId, null, transaction);
  if (dados.eventoId && !(await linhas('SELECT 1 FROM "EVENTO" WHERE "ID_EVENTO" = $id', { id: dados.eventoId }, transaction)).length) {
    fail(400, 'Evento inválido.');
  }
  let pesos = dados.destinos;
  if (dados.criterio === 'ASSOCIADOS_ATIVOS' || dados.criterio === 'RECEITAS') {
    const ids = pesos.map(({ destinoId }) => destinoId);
    const pesosCadastrados = dados.criterio === 'ASSOCIADOS_ATIVOS' ? await linhas(`
      SELECT c.id, count(a."ID_ASSOCIADO")::integer AS base
      FROM "CAIXA" c LEFT JOIN "ASSOCIADO" a ON a."ASS_FK_SESSAO" = c.secao_id AND a."ASS_ATIVO"
      WHERE c.id = ANY($ids::integer[]) GROUP BY c.id
    `, { ids }, transaction) : await linhas(`
      SELECT r.id, greatest(r.resultado, 0)::text AS base_centavos
      FROM "PRESTACAOEVENTO" p CROSS JOIN LATERAL jsonb_to_recordset(p.apuracao->'caixas') AS r(id integer, resultado bigint)
      WHERE p.evento_id = $eventoId AND p.situacao = 'APROVADA' AND p.efetivacao_id IS NOT NULL
        AND r.id = ANY($ids::integer[])
    `, { eventoId: dados.eventoId, ids }, transaction);
    const bases = new Map(pesosCadastrados.map((row) => [row.id, row.base ?? Number(row.base_centavos)]));
    pesos = pesos.map(({ destinoId }) => ({ destinoId, base: bases.get(destinoId) ?? 0 }));
  }
  const parcelas = ratear({ totalCentavos: dados.valor, criterio: dados.criterio, destinos: pesos });
  const { saldoTotal, saldoLivre } = await financeiro.consultarSaldo(dados.origemId, transaction);
  const previa = {
    origemId: dados.origemId, atividadeId: dados.atividadeId, eventoId: dados.eventoId, criterio: dados.criterio,
    saldoAnterior: saldoTotal, saldoLivre, valor: dados.valor, saldoResultante: saldoTotal - dados.valor,
    destinos: parcelas.map(({ destinoId, base, valorCentavos, percentualCentesimos }) => ({
      caixaId: destinoId, base, valor: valorCentavos, percentualCentesimos,
    })),
  };
  return {
    ...previa, podeConfirmar: saldoLivre >= dados.valor,
    revisao: createHash('sha256').update(JSON.stringify(previa)).digest('hex'),
  };
}

const simular = (body) => sequelize.transaction((transaction) => calcular(entrada(body), transaction));

async function criar(scope, chave, body) {
  const dados = entrada(body);
  const finalidade = texto(body.finalidade, 'motivo', 240, true);
  if (typeof body.revisao !== 'string') fail(400, 'Simule a transferência antes de confirmar.');
  const op = await financeiro.executar({
    ...docs.cabecalho(scope.user, chave, body), tipo: 'TRANSFERENCIA_EFETIVAR',
    caixas: [dados.origemId, ...dados.destinos.map((item) => item.destinoId)],
    descricao: finalidade, atividadeId: dados.atividadeId, eventoId: dados.eventoId,
    dados: { ...dados, revisao: body.revisao },
  }, async (ctx) => {
    const previa = await calcular(dados, ctx.transaction);
    if (previa.revisao !== body.revisao) fail(409, 'A simulação mudou. Calcule novamente.');
    if (!previa.podeConfirmar) fail(409, 'Saldo livre insuficiente para a transferência.');
    const destinos = previa.destinos.filter(({ valor }) => valor > 0);
    await financeiro.transferir(ctx, { origemId: dados.origemId, destinos });
    await docs.criar(ctx, {
      tipo: TIPO, situacao: 'EFETIVADA', origemId: dados.origemId, finalidade, valor: dados.valor,
      dados: previa, itens: destinos,
    });
  });
  return { id: op.id, repetida: op.repetida };
}

async function decidir(scope, id, acao, chave, body) {
  if (acao !== 'estornar') fail(404, 'Ação desconhecida.');
  const cmd = {
    ...docs.cabecalho(scope.user, chave, body), documento: docs.confirmacao(body),
    descricao: texto(body.justificativa, 'justificativa', 1000, true), dados: { id },
  };
  return sequelize.transaction(async (transaction) => {
    const doc = await docs.buscar(scope, TIPO, id, transaction, true);
    await financeiro.estornar(cmd, doc.baixaId, transaction, {
      aoGravar: async (ctx) => {
        if (doc.situacao !== 'EFETIVADA') fail(409, 'Transferência indisponível para estorno.');
        await docs.mudar(ctx, doc, 'ESTORNADA');
      },
    });
    return { id: doc.id };
  });
}

module.exports = { simular, criar, decidir };
