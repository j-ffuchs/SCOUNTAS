const { randomUUID } = require('node:crypto');
const caixa = require('./caixaService');
const { FATOS } = require('../constants/caixas');
const { linhas } = require('./caixaDados');
const { dividir } = require('./eventoContasCalculo');
const { reservas } = require('./eventoContasDados');
const { fail } = require('./httpError');

function recebimento(apuracao, receita, novo) {
  const linha = apuracao.receitas.find((item) => item.chave === receita.chave);
  const pendente = linha.liquido - novo;
  linha.pendente = pendente;
  if (linha.separado) return;
  const novaDivisao = new Map(dividir(pendente, { criterio: 'CONTRIBUICAO', destinos: [] }, linha.rateio.map((item) => ({
    id: item.caixaId, contribuicao: item.bruto - item.taxas,
  }))).map(({ id, valor }) => [id, valor]));
  for (const parte of linha.rateio) {
    const valorPendente = novaDivisao.get(parte.caixaId) || 0;
    const delta = parte.pendente - valorPendente;
    parte.pendente = valorPendente;
    parte.recebido += delta;
    const totais = [apuracao.resumo, apuracao.caixas.find((item) => item.id === parte.caixaId),
      apuracao.operacoes.find((item) => item.id === receita.operacao)];
    for (const total of totais) {
      total.pendente -= delta;
      total.recebido += delta;
    }
  }
}

function caixasDoResultado(apuracao, conteudo) {
  return [...new Set([
    ...apuracao.caixas.map(({ id }) => id),
    ...conteudo.coberturas.flatMap(({ caixaId, origemId }) => origemId ? [caixaId, origemId] : [caixaId]),
    ...(apuracao.distribuicao?.destinos || []).map(({ caixaId }) => caixaId),
  ])];
}

async function efetivar(doc, apuracao, conteudo, comando, transaction) {
  const op = await caixa.executar({
    ...comando, tipo: 'EVENTO_EFETIVAR', caixas: caixasDoResultado(apuracao, conteudo),
    eventoId: doc.eventoId, prestacaoEventoId: doc.id,
  }, async (ctx) => {
    const saldos = apuracao.caixas.map((item) => ({ caixaId: item.id, valor: item.resultado + item.reembolsos }));
    for (const { caixaId, valor } of saldos.filter((item) => item.valor > 0)) {
      // O caixa recebe o valor em tesouraria; os reembolsos ainda devidos ficam reservados na mesma transação.
      await caixa.movimentar(ctx, { caixaId, valor, natureza: 'ENTRADA', fato: FATOS.RESULTADO_EVENTO });
    }
    for (const { origemId, caixaId, valor } of conteudo.coberturas) {
      if (origemId === caixaId) continue;
      if (origemId) await caixa.transferir(ctx, { origemId, destinos: [{ caixaId, valor }] });
      else await caixa.movimentar(ctx, { caixaId, valor, natureza: 'ENTRADA', fato: FATOS.COBERTURA_DEFICIT });
    }
    for (const { caixaId, valor } of saldos.filter((item) => item.valor < 0)) {
      await caixa.movimentar(ctx, { caixaId, valor: -valor, natureza: 'SAIDA', fato: FATOS.COBERTURA_DEFICIT });
    }
    const reembolsos = new Set(conteudo.despesas.filter((d) => d.reembolsar).map((d) => d.chave));
    for (const linha of apuracao.despesas.filter((d) => reembolsos.has(d.chave))) {
      const porCaixa = new Map();
      for (const { caixaId, valor } of linha.rateio) porCaixa.set(caixaId, (porCaixa.get(caixaId) || 0) + valor);
      for (const [caixaId, valor] of porCaixa) {
        if (!valor) continue;
        const reservaId = await caixa.reservar(ctx, { caixaId, valor });
        await linhas(`INSERT INTO "PRESTACAOEVENTOREEMBOLSO" (prestacao_id, despesa, caixa_id, reserva_id)
          VALUES ($prestacao, $despesa, $caixaId, $reservaId)`,
        { prestacao: doc.id, despesa: linha.chave, caixaId, reservaId }, transaction);
      }
    }
    if (apuracao.distribuicao) {
      const { origemId, destinos, valor } = apuracao.distribuicao;
      const saldo = await caixa.consultarSaldo(origemId, transaction);
      await caixa.transferir(ctx, { origemId, destinos: destinos.filter((d) => d.valor > 0) });
      apuracao.distribuicao.saldoAnterior = saldo.saldoTotal;
      apuracao.distribuicao.saldoResultante = saldo.saldoTotal - valor;
    }
  }, transaction);
  return op.id;
}

async function pagar(doc, entrada, comando, transaction) {
  const pendentes = (await reservas(doc.id, transaction)).filter((row) => row.despesa === entrada.despesa && row.pendente > 0);
  if (entrada.valor > pendentes.reduce((total, item) => total + item.pendente, 0)) fail(409, 'O valor excede o reembolso pendente.');
  const partes = dividir(entrada.valor, { criterio: 'CONTRIBUICAO', destinos: [] }, pendentes.map((item) => ({
    id: item.caixaId, contribuicao: item.pendente,
  })));
  const op = await caixa.executar({
    ...comando, tipo: 'EVENTO_REEMBOLSAR', caixas: pendentes.map((item) => item.caixaId),
    eventoId: doc.eventoId, prestacaoEventoId: doc.id,
  }, async (ctx) => {
    const porCaixa = new Map(pendentes.map((item) => [item.caixaId, item.reservaId]));
    for (const { id, valor } of partes) {
      if (valor > 0) await caixa.efetivar(ctx, { reservaId: porCaixa.get(id), valor });
    }
  }, transaction);
  return op.id;
}

async function estornar(doc, comando, transaction) {
  const [credito] = await linhas(`
    SELECT count(*)::integer AS quantidade
    FROM "PRESTACAOEVENTOCREDITO" c JOIN "USOCREDITO" u ON u."UCS_FK_LANCREDITO" = c.credito_id
    WHERE c.prestacao_id = $id AND u."UCS_SITUACAO" IN ('RESERVADO', 'CONSUMIDO')
      AND NOT EXISTS (SELECT 1 FROM "USOCREDITO" e WHERE e."UCS_FK_USO_ORIGEM" = u."ID_USOCREDITO" AND e."UCS_SITUACAO" = 'ESTORNO')
  `, { id: doc.id }, transaction);
  if (credito.quantidade) fail(409, 'Regularize os créditos individuais reservados ou utilizados antes do estorno.');
  if (!doc.efetivacaoId) return null;
  const compromissos = await reservas(doc.id, transaction);
  if (compromissos.some(({ pago }) => pago > 0)) {
    if (!comando.dados.reembolsosDevolvidos) fail(409, 'Confirme a devolução de todos os reembolsos pagos antes do estorno.', {
      reembolsos: compromissos.filter(({ pago }) => pago > 0),
    });
    const pagamentos = await linhas(`SELECT operacao_id AS id FROM "PRESTACAOEVENTOACAO"
      WHERE prestacao_id = $id AND acao = 'reembolsar' ORDER BY id DESC`, { id: doc.id }, transaction);
    await linhas(`SELECT id FROM "CAIXA" WHERE id IN (
      SELECT caixa_id FROM "CAIXAMOVIMENTACAO" WHERE operacao_id = $original
      UNION SELECT caixa_id FROM "PRESTACAOEVENTOREEMBOLSO" WHERE prestacao_id = $id
    ) ORDER BY id FOR UPDATE`, { original: doc.efetivacaoId, id: doc.id }, transaction);
    for (const pagamento of pagamentos) {
      await caixa.estornar({ ...comando, chave: randomUUID() }, pagamento.id, transaction, { reembolsoEvento: true });
    }
  }
  const caixas = [...doc.apuracao.caixas.map(({ id }) => id), ...compromissos.map(({ caixaId }) => caixaId)];
  const op = await caixa.estornar({ ...comando, caixas }, doc.efetivacaoId, transaction, {
    antesDeGravar: async (ctx) => {
      for (const { reservaId, pendente } of compromissos) {
        if (pendente > 0) await caixa.liberar(ctx, { reservaId, valor: pendente });
      }
    },
  });
  return op.id;
}

module.exports = { recebimento, efetivar, pagar, estornar };
