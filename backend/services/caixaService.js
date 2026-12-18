const { randomUUID } = require('node:crypto');
const sequelize = require('../database');
const { FATOS, LIMITE_CENTAVOS } = require('../constants/caixas');
const { fail } = require('./httpError');
const { linhas, saldos, centavos, decimal } = require('./caixaDados');
const { data, hoje, texto } = require('./prestacaoContasCalculo');
const { idDoFiltro } = require('./userAccessScope');
const { isAdmin } = require('./accessPolicy');
const { recordAudit } = require('./auditService');
const { inteiroDecimal } = require('../../frontend/src/shared/utils/prestacaoCalculos');

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function valorValido(valor) {
  if (!Number.isSafeInteger(valor) || valor <= 0 || valor > LIMITE_CENTAVOS) {
    fail(400, 'Informe um valor positivo em centavos dentro do limite monetário.');
  }
}

function validarDisponivel(disponivel, valor, caixaId) {
  if (valor > disponivel) {
    fail(409, 'Saldo disponível insuficiente para esta finalidade.', { caixaId, saldoDisponivel: disponivel });
  }
}

async function executar(comando, aplicar, transaction) {
  if (typeof comando.chave !== 'string' || !uuid.test(comando.chave)) fail(400, 'Informe uma chave de idempotência válida.');
  const ids = [...new Set(comando.caixas)].sort((a, b) => a - b);
  if (!ids.length || ids.some((id) => idDoFiltro(id, 'Caixa') !== id)) fail(400, 'Informe os caixas da operação.');
  const competencia = data(comando.competencia, 'Data de competência', true);
  if (competencia > hoje()) fail(400, 'A data de competência deve ser igual ou anterior a hoje.');
  const bind = {
    id: randomUUID(), chave: comando.chave.toLowerCase(), usuario: comando.usuarioId, tipo: comando.tipo,
    competencia, descricao: texto(comando.descricao, 'descrição', 1000, true),
    documento: texto(comando.documento, 'documento', 240) || null,
    observacoes: texto(comando.observacoes, 'observações', 2000) || null,
    atividade: comando.atividadeId ?? null, evento: comando.eventoId ?? null,
    prestacao: comando.prestacaoId ?? null, prestacaoEvento: comando.prestacaoEventoId ?? null, estorno: comando.estornoDe ?? null,
    dados: JSON.stringify({ ...comando.dados, caixas: ids }),
  };
  const op = async (trx) => {
    const [nova] = await linhas(`
      INSERT INTO "CAIXAOPERACAO"
        (id, chave, usuario_id, tipo, dados, competencia, descricao, documento, observacoes, atividade_id, evento_id, prestacao_id, prestacao_evento_id, estorno_de)
      VALUES ($id, $chave, $usuario, $tipo, $dados::jsonb, $competencia, $descricao, $documento, $observacoes,
        $atividade, $evento, $prestacao, $prestacaoEvento, $estorno)
      ON CONFLICT (usuario_id, tipo, chave) DO NOTHING RETURNING id
    `, bind, trx);
    if (!nova) {
      const [anterior] = await linhas(`
        SELECT id, (dados = $dados::jsonb AND competencia = $competencia AND descricao = $descricao
          AND documento IS NOT DISTINCT FROM $documento AND observacoes IS NOT DISTINCT FROM $observacoes
          AND atividade_id IS NOT DISTINCT FROM $atividade
          AND evento_id IS NOT DISTINCT FROM $evento AND prestacao_id IS NOT DISTINCT FROM $prestacao
          AND prestacao_evento_id IS NOT DISTINCT FROM $prestacaoEvento
          AND estorno_de IS NOT DISTINCT FROM $estorno) AS igual
        FROM "CAIXAOPERACAO" WHERE usuario_id = $usuario AND tipo = $tipo AND chave = $chave
      `, bind, trx);
      if (!anterior?.igual) fail(409, 'Esta chave já foi utilizada com outros dados.');
      return { id: anterior.id, repetida: true };
    }
    const caixas = await linhas('SELECT id FROM "CAIXA" WHERE id = ANY($ids::integer[]) ORDER BY id FOR UPDATE', { ids }, trx);
    if (caixas.length !== ids.length) fail(404, 'Caixa não encontrado.');
    const contexto = { id: nova.id, competencia, ids: new Set(ids), transaction: trx };
    await aplicar(contexto);
    await require('./caixaNotificacoes').operacao(contexto, comando.tipo);
    return { id: nova.id, repetida: false };
  };
  return transaction ? op(transaction) : sequelize.transaction(op);
}

function exigirCaixa(ctx, caixaId) {
  if (!ctx.ids.has(caixaId)) throw new Error('O caixa precisa ser bloqueado na operação antes da movimentação.');
}

async function consultarSaldo(caixaId, transaction) {
  const saldo = (await saldos([caixaId], {}, transaction)).get(caixaId);
  if (!saldo) fail(404, 'Caixa não encontrado.');
  return saldo;
}

async function saldoDaFinalidade(caixaId, restricaoId, transaction) {
  const [row] = await linhas(`
    SELECT (
      COALESCE((SELECT sum(CASE natureza WHEN 'ENTRADA' THEN valor ELSE -valor END) FROM "CAIXAMOVIMENTACAO"
        WHERE caixa_id = $caixaId AND restricao_id = $restricaoId), 0)
      - COALESCE((SELECT sum(r.valor - COALESCE((SELECT sum(e.valor) FROM "CAIXARESERVAEVENTO" e WHERE e.reserva_id = r.id), 0))
        FROM "CAIXARESERVA" r WHERE r.caixa_id = $caixaId AND r.restricao_id = $restricaoId), 0)
    )::text AS disponivel
  `, { caixaId, restricaoId }, transaction);
  return centavos(row.disponivel);
}

async function gravarMovimento(ctx, { caixaId, natureza, fato, valor, estornoDe = null, restricaoId = null }, consumir = 0) {
  exigirCaixa(ctx, caixaId);
  valorValido(valor);
  if (!['ENTRADA', 'SAIDA'].includes(natureza) || !Object.hasOwn(FATOS, fato)) fail(400, 'Movimentação inválida.');
  const saldo = await consultarSaldo(caixaId, ctx.transaction);
  if (fato === FATOS.SALDO_INICIAL) {
    const [anterior] = await linhas(`
      SELECT 1 FROM "CAIXAMOVIMENTACAO" WHERE caixa_id = $caixaId AND fato = 'SALDO_INICIAL'
    `, { caixaId }, ctx.transaction);
    if (anterior) fail(409, 'Este caixa já tem um lançamento de saldo inicial.');
  }
  const saida = natureza === 'SAIDA';
  if (saida) {
    const disponivel = restricaoId ? await saldoDaFinalidade(caixaId, restricaoId, ctx.transaction) : saldo.saldoLivre;
    validarDisponivel(disponivel, valor - consumir, caixaId);
  }
  const posterior = saldo.saldoTotal + (saida ? -valor : valor);
  if (posterior < 0 || posterior > LIMITE_CENTAVOS) fail(409, 'A operação excede o limite de saldo do caixa.');
  const [movimento] = await linhas(`
    INSERT INTO "CAIXAMOVIMENTACAO"
      (caixa_id, operacao_id, competencia, natureza, fato, valor, saldo_anterior, saldo_posterior, estorno_de, restricao_id)
    VALUES ($caixaId, $operacao, $competencia, $natureza, $fato, $valor, $anterior, $posterior, $estornoDe, $restricaoId)
    RETURNING id
  `, {
    caixaId, operacao: ctx.id, competencia: ctx.competencia, natureza, fato, valor: decimal(valor),
    anterior: decimal(saldo.saldoTotal), posterior: decimal(posterior), estornoDe, restricaoId,
  }, ctx.transaction);
  return movimento.id;
}

function movimentar(ctx, input) {
  if (input.fato === FATOS.ESTORNO || input.estornoDe != null) fail(400, 'Use o comando de estorno da operação original.');
  return gravarMovimento(ctx, input);
}

async function reservar(ctx, { caixaId, valor, restricaoId = null }) {
  exigirCaixa(ctx, caixaId);
  valorValido(valor);
  const disponivel = restricaoId ? await saldoDaFinalidade(caixaId, restricaoId, ctx.transaction)
    : (await consultarSaldo(caixaId, ctx.transaction)).saldoLivre;
  validarDisponivel(disponivel, valor, caixaId);
  const [reserva] = await linhas(`
    INSERT INTO "CAIXARESERVA" (caixa_id, operacao_id, valor, restricao_id)
    VALUES ($caixaId, $operacao, $valor, $restricaoId) RETURNING id
  `, { caixaId, operacao: ctx.id, valor: decimal(valor), restricaoId }, ctx.transaction);
  return reserva.id;
}

async function registrarEventoReserva(ctx, { reservaId, valor }, tipo) {
  valorValido(valor);
  const [reserva] = await linhas(`
    SELECT r.caixa_id, r.restricao_id, (r.valor - COALESCE(sum(e.valor), 0))::text AS restante
    FROM "CAIXARESERVA" r LEFT JOIN "CAIXARESERVAEVENTO" e ON e.reserva_id = r.id
    WHERE r.id = $reservaId GROUP BY r.id
  `, { reservaId }, ctx.transaction);
  if (!reserva) fail(404, 'Reserva não encontrada.');
  exigirCaixa(ctx, reserva.caixa_id);
  if (valor > centavos(reserva.restante)) fail(409, 'O valor excede a reserva vigente.');
  const movimentoId = tipo === 'BAIXA' ? await gravarMovimento(ctx, {
    caixaId: reserva.caixa_id, natureza: 'SAIDA', fato: FATOS.UTILIZACAO, valor, restricaoId: reserva.restricao_id,
  }, valor) : null;
  await linhas(`
    INSERT INTO "CAIXARESERVAEVENTO" (reserva_id, operacao_id, tipo, valor, movimento_id)
    VALUES ($reservaId, $operacao, $tipo, $valor, $movimentoId)
  `, { reservaId, operacao: ctx.id, tipo, valor: decimal(valor), movimentoId }, ctx.transaction);
  return movimentoId;
}

const liberar = (ctx, input) => registrarEventoReserva(ctx, input, 'LIBERACAO');
const efetivar = (ctx, input) => registrarEventoReserva(ctx, input, 'BAIXA');

async function transferir(ctx, { origemId, destinos }) {
  if (!Array.isArray(destinos) || !destinos.length) fail(400, 'Selecione os caixas de destino.');
  const vistos = new Set([origemId]);
  let total = 0;
  for (const { caixaId, valor } of destinos) {
    exigirCaixa(ctx, caixaId);
    if (vistos.has(caixaId)) fail(400, 'Origem e destinos da transferência devem ser distintos.');
    vistos.add(caixaId);
    valorValido(valor);
    total += valor;
    valorValido(total);
  }
  await movimentar(ctx, { caixaId: origemId, valor: total, natureza: 'SAIDA', fato: FATOS.TRANSFERENCIA_ENVIADA });
  for (const { caixaId, valor } of destinos) {
    await movimentar(ctx, { caixaId, valor, natureza: 'ENTRADA', fato: FATOS.TRANSFERENCIA_RECEBIDA });
  }
}

async function estornar(comando, originalId, transaction, { baixaSolicitacao = false, reembolsoEvento = false,
  reembolsoAtividade = false, antesDeGravar, aoGravar } = {}) {
  if (typeof originalId !== 'string' || !uuid.test(originalId)) fail(400, 'Operação original inválida.');
  const [original] = await linhas(`
    SELECT tipo, atividade_id, evento_id, prestacao_id, prestacao_evento_id, estorno_de, EXISTS (
      SELECT 1 FROM "CAIXARESERVA" WHERE operacao_id = $originalId
      UNION ALL
      SELECT 1 FROM "CAIXARESERVAEVENTO" WHERE operacao_id = $originalId
    ) AS envolve_reserva FROM "CAIXAOPERACAO" WHERE id = $originalId
  `, { originalId }, transaction);
  if (!original) fail(404, 'Operação original não encontrada.');
  const conciliacaoEvento = antesDeGravar && ['EVENTO_EFETIVAR', 'ATIVIDADE_EFETIVAR'].includes(original.tipo);
  const reversaoBaixa = (baixaSolicitacao && original.tipo === 'SOLICITACAO_BAIXAR')
    || (reembolsoEvento && original.tipo === 'EVENTO_REEMBOLSAR')
    || (reembolsoAtividade && original.tipo === 'ATIVIDADE_REEMBOLSAR');
  if (original.estorno_de || (original.envolve_reserva && !conciliacaoEvento && !reversaoBaixa)) {
    fail(409, 'A operação exige regularização no documento de origem.');
  }
  const movimentos = await linhas(`
    SELECT id, caixa_id, natureza, restricao_id, valor::text FROM "CAIXAMOVIMENTACAO" WHERE operacao_id = $originalId
    ORDER BY id DESC
  `, { originalId }, transaction);
  if (!movimentos.length && !conciliacaoEvento) fail(409, 'A operação original não possui movimentação.');
  const documento = texto(comando.documento, 'comprovante ou referência do estorno', 240, true);
  return executar({
    ...comando, documento, tipo: FATOS.ESTORNO, estornoDe: originalId,
    atividadeId: original.atividade_id, eventoId: original.evento_id, prestacaoId: original.prestacao_id,
    prestacaoEventoId: original.prestacao_evento_id,
    caixas: [...movimentos.map((movimento) => movimento.caixa_id), ...(conciliacaoEvento ? comando.caixas : [])],
  }, async (ctx) => {
    if (conciliacaoEvento) await antesDeGravar(ctx);
    for (const movimento of movimentos) {
      await gravarMovimento(ctx, {
        caixaId: movimento.caixa_id, fato: FATOS.ESTORNO, valor: centavos(movimento.valor),
        estornoDe: movimento.id, restricaoId: movimento.restricao_id,
        natureza: movimento.natureza === 'ENTRADA' ? 'SAIDA' : 'ENTRADA',
      });
    }
    if (aoGravar) await aoGravar(ctx);
  }, transaction);
}

async function saldoInicial({ user, caixaId, chave, body, req }) {
  if (!isAdmin(user)) fail(403, 'A implantação de saldo inicial exige acesso administrativo.');
  const id = idDoFiltro(caixaId, 'Caixa');
  const valor = inteiroDecimal(body?.valor, 2, LIMITE_CENTAVOS);
  if (!valor) fail(400, 'Informe um valor em reais maior que zero, com até duas casas decimais.');
  const documento = texto(body?.documento, 'comprovante ou referência', 240, true);
  const competencia = body?.competencia;
  const op = await executar({
    usuarioId: user.id, chave, caixas: [id], tipo: FATOS.SALDO_INICIAL, competencia,
    descricao: body?.justificativa, documento, dados: { valor },
  }, async (ctx) => {
    await movimentar(ctx, { caixaId: id, natureza: 'ENTRADA', fato: FATOS.SALDO_INICIAL, valor });
    await recordAudit('CAIXA_SALDO_INICIAL', req, user.id, {
      transaction: ctx.transaction, dados: { caixaId: id, operacaoId: ctx.id, valor, competencia },
    });
  });
  return { ...op, caixaId: id };
}

module.exports = { executar, consultarSaldo, saldoDaFinalidade, movimentar, reservar, liberar, efetivar, transferir, estornar, saldoInicial };
