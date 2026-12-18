const { randomUUID } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const { LanCredito, UsoCredito } = require('../models');
const { FATOS } = require('../constants/caixas');
const caixa = require('./caixaService');
const { linhas, centavos, decimal } = require('./caixaDados');
const { bloquearLancamentos, mapaSaldos, paraCentavos } = require('./creditoService');
const { dividir } = require('./eventoContasCalculo');
const rateio = require('./atividadeRateio');
const documentos = require('./caixaDocumentos');
const { documentoId, confirmacao, meioPagamento } = documentos;
const { hoje, texto } = require('./prestacaoContasCalculo');
const { inteiro } = require('./eventoContasEntrada');
const { fail } = require('./httpError');

const representa = (secao, user) => secao.id === user.sessaoId && secao.financeira
  && (secao.responsavelId ? secao.responsavelId === user.id : user.categoria === 'Chefe de Seção');

async function buscar(id, transaction) {
  const [row] = await linhas(`SELECT plano, apuracao, finalizacao, efetivacao_id AS "efetivacaoId", estorno_id AS "estornoId"
    FROM "PRESTACAOATIVIDADEFINANCEIRO" WHERE prestacao_id = $id`, { id }, transaction);
  return row;
}

async function salvar(id, plano, transaction, apuracao = null, finalizacao = null) {
  await linhas(`INSERT INTO "PRESTACAOATIVIDADEFINANCEIRO" (prestacao_id, plano, apuracao, finalizacao)
    VALUES ($id, $plano::jsonb, $apuracao::jsonb, $finalizacao)
    ON CONFLICT (prestacao_id) DO UPDATE SET plano = EXCLUDED.plano, apuracao = EXCLUDED.apuracao, finalizacao = EXCLUDED.finalizacao`,
  { id, plano: JSON.stringify(plano), apuracao: JSON.stringify(apuracao), finalizacao }, transaction);
}

async function calcular(atividade, estado, plano, transaction) {
  const caixas = await rateio.catalogo(atividade, transaction);
  const adiantamentos = await rateio.adiantamentos(atividade.ID_ATIVIDADE, transaction);
  return rateio.calcular(plano, estado, caixas, adiantamentos);
}

async function ciencias(id, finalizacao, transaction) {
  return linhas(`SELECT DISTINCT ON (c.secao_id) c.secao_id AS "secaoId", c.decisao, c.motivo,
    u."USU_NOME" AS usuario, c.criado_em AS "dataHora" FROM "PRESTACAOATIVIDADECIENCIA" c
    JOIN "USUARIO" u ON u."ID_USUARIO" = c.usuario_id
    WHERE c.prestacao_id = $id AND c.finalizacao = $finalizacao ORDER BY c.secao_id, c.id DESC`,
  { id, finalizacao }, transaction);
}

async function reembolsos(id, transaction) {
  const rows = await linhas(`SELECT p.despesa_id AS "despesaId", p.caixa_id AS "caixaId", p.reserva_id AS "reservaId",
    d."PCD_DESCRICAO" AS despesa, d."PCD_DADOS"->>'responsavelPagamento' AS favorecido, r.valor::text AS devido,
    COALESCE(sum(e.valor) FILTER (WHERE e.tipo = 'BAIXA'), 0)::text AS pago,
    (r.valor - COALESCE(sum(e.valor), 0))::text AS pendente
    FROM "PRESTACAOATIVIDADEREEMBOLSO" p JOIN "CAIXARESERVA" r ON r.id = p.reserva_id
    JOIN "PRESTACAOCONTASDESPESA" d ON d."ID_PCD" = p.despesa_id
    LEFT JOIN "CAIXARESERVAEVENTO" e ON e.reserva_id = r.id
    WHERE p.prestacao_id = $id GROUP BY p.despesa_id, p.caixa_id, p.reserva_id, r.id, d."ID_PCD" ORDER BY p.caixa_id`,
  { id }, transaction);
  return rows.map(({ devido, pago, pendente, ...r }) => ({ ...r, devido: centavos(devido), pago: centavos(pago), pendente: centavos(pendente) }));
}

async function detalhe(doc, atividade, estado, user, financeiro, transaction, previa) {
  const id = doc?.ID_PRESTACAOCONTAS;
  const vinculos = atividade.secoes ?? [];
  const registro = previa ?? (id ? await buscar(id, transaction) : null);
  const recursos = (await documentos.listar({ gestor: financeiro, user, secaoId: user.sessaoId }, 'SOLICITACAO', atividade.ID_ATIVIDADE, transaction))
    .map(({ id, numero, secao, finalidade, dados, situacao, valor, autorizado, liberado, utilizado, comprovado, devolvido, pendente, reservado }) => ({
      id, numero, secao, finalidade, modalidade: dados.modalidade, situacao, valor, autorizado, liberado, utilizado, comprovado, devolvido, pendente, reservado,
    }));
  if (!registro && id && doc.PCO_SITUACAO !== 'RASCUNHO' && !recursos.length) return null;
  const plano = registro?.plano ?? rateio.plano();
  const caixas = await rateio.catalogo(atividade, transaction);
  const apuracao = registro?.apuracao;
  const cienciasAtuais = registro?.finalizacao ? await ciencias(id, registro.finalizacao, transaction) : [];
  const reembolsosAtuais = id && registro?.efetivacaoId ? await reembolsos(id, transaction) : [];
  const proprios = new Set(caixas.filter((c) => c.secaoId === user.sessaoId).map((c) => c.id));
  const fontesCaixa = !recursos.length ? [] : (await rateio.adiantamentos(atividade.ID_ATIVIDADE, transaction))
    .filter((a) => a.situacao === 'BAIXADA' && a.valor > 0 && (financeiro || proprios.has(a.caixaId)))
    .map((a) => ({ id: a.itemId, nome: `Nº ${a.numero} · ${caixas.find((c) => c.id === a.caixaId)?.nome ?? 'Caixa'}`,
      comprovado: Math.max(a.utilizado, a.comprovado ?? 0) }));
  const projetados = [];
  const efetivado = !!registro?.efetivacaoId;
  const estornado = !!registro?.estornoId;
  for (const item of apuracao?.caixas ?? []) {
    if (!financeiro && !proprios.has(item.caixaId)) continue;
    const saldo = await caixa.consultarSaldo(item.caixaId, transaction);
    const coberturasRecebidas = plano.coberturas.filter((c) => c.caixaId === item.caixaId && c.origemId !== item.caixaId).reduce((s, c) => s + c.valor, 0);
    const coberturasCedidas = plano.coberturas.filter((c) => c.origemId === item.caixaId && c.caixaId !== item.caixaId).reduce((s, c) => s + c.valor, 0);
    const liberar = plano.reaproveitarReservas ? apuracao.adiantamentos.filter((a) => a.caixaId === item.caixaId
      && a.situacao === 'AUTORIZADA' && !a.parcial && !a.restricaoId).reduce((s, a) => s + a.valor, 0) : 0;
    projetados.push({ caixaId: item.caixaId, saldoTotal: saldo.saldoTotal, saldoReservado: saldo.saldoReservado,
      saldoLivre: saldo.saldoLivre, saldoProjetado: efetivado || estornado ? saldo.saldoLivre
        : saldo.saldoLivre + item.liquidar - item.paraCreditos + coberturasRecebidas - coberturasCedidas + liberar });
  }
  const creditosVisiveis = (apuracao?.creditos || []).filter((c) => financeiro
    || estado.participantes.find((p) => p.associadoId === c.associadoId)?.secaoId === user.sessaoId);
  const carteira = await mapaSaldos(creditosVisiveis.map((c) => c.associadoId), transaction);
  const porPessoa = new Map();
  for (const { associadoId, valor } of creditosVisiveis) porPessoa.set(associadoId, (porPessoa.get(associadoId) || 0) + valor);
  const recibos = registro?.efetivacaoId ? await linhas(`SELECT DISTINCT o.id, o.tipo, o.criado_em AS "dataHora"
    FROM "CAIXAOPERACAO" o WHERE o.prestacao_id = $id AND o.tipo IN ('ATIVIDADE_EFETIVAR','ATIVIDADE_REEMBOLSAR')
      AND (EXISTS (SELECT 1 FROM "CAIXAMOVIMENTACAO" m WHERE m.operacao_id = o.id AND ($financeiro OR m.caixa_id = ANY($ids::int[])))
        OR (o.id = $op AND $creditos::boolean)) ORDER BY "dataHora", o.id`,
  { id, op: registro.efetivacaoId, financeiro, ids: [...proprios], creditos: creditosVisiveis.length > 0 }, transaction) : [];
  return {
    ativo: !!registro || vinculos.length > 1 || recursos.some((r) => ['ABERTA', 'AUTORIZADA', 'BAIXADA'].includes(r.situacao)),
    plano, caixas, recursos, fontesCaixa, financeiro, categorias: rateio.categorias,
    apuracao: apuracao && { ...apuracao, creditos: creditosVisiveis.map((c) => ({
      ...c, saldoAtual: paraCentavos(carteira.get(c.associadoId) ?? 0),
      saldoProjetado: paraCentavos(carteira.get(c.associadoId) ?? 0) + (efetivado ? 0 : porPessoa.get(c.associadoId)),
    })), adiantamentos: apuracao.adiantamentos.filter((a) => financeiro || proprios.has(a.caixaId)) },
    projecoes: projetados, ciencias: cienciasAtuais, recibos,
    reembolsos: reembolsosAtuais.filter((r) => financeiro || proprios.has(r.caixaId)),
    podeCiencia: doc?.PCO_SITUACAO === 'ABERTA' && vinculos.some((s) => representa(s, user)),
    podePagar: financeiro && doc?.PCO_SITUACAO === 'APROVADA' && reembolsosAtuais.some((r) => r.pendente),
  };
}

async function registrarCiencia(doc, atividade, user, body, transaction) {
  const id = doc.ID_PRESTACAOCONTAS;
  const reg = await buscar(id, transaction);
  const secao = atividade.secoes.find((s) => representa(s, user));
  if (!reg?.finalizacao || doc.PCO_SITUACAO !== 'ABERTA' || !secao) fail(403, 'A manifestação é exclusiva do responsável pela seção.');
  if (!['CIENTE', 'CONCORDO', 'CONTESTO'].includes(body.decisao)) fail(400, 'Selecione a manifestação.');
  const motivo = texto(body.motivo, 'motivo', 1000, body.decisao === 'CONTESTO');
  const [anterior] = await linhas(`SELECT decisao FROM "PRESTACAOATIVIDADECIENCIA"
    WHERE prestacao_id = $id AND finalizacao = $finalizacao AND secao_id = $secaoId ORDER BY id DESC LIMIT 1`,
  { id, finalizacao: reg.finalizacao, secaoId: secao.id }, transaction);
  if (anterior?.decisao === 'CONTESTO') fail(409, 'A contestação aguarda devolução para correção.');
  await linhas(`INSERT INTO "PRESTACAOATIVIDADECIENCIA"
    (prestacao_id, finalizacao, secao_id, usuario_id, decisao, motivo)
    VALUES ($id, $finalizacao, $secaoId, $userId, $decisao, $motivo)
    ON CONFLICT (prestacao_id, finalizacao, secao_id, decisao) DO NOTHING`,
  { id, finalizacao: reg.finalizacao, secaoId: secao.id, userId: user.id, decisao: body.decisao, motivo }, transaction);
}

function comando(doc, user, body, acao) {
  return {
    usuarioId: user.id, chave: body.chave ? documentoId(body.chave) : randomUUID(), competencia: body.competencia || hoje(),
    atividadeId: doc.PCO_FK_ATIVIDADE, prestacaoId: doc.ID_PRESTACAOCONTAS, tipo: acao,
    descricao: body.motivo || 'Prestação de contas de atividade', documento: body.documento || `Prestação nº ${doc.ID_PRESTACAOCONTAS}`,
    dados: { prestacaoId: doc.ID_PRESTACAOCONTAS, ...body.dados },
  };
}

async function aprovar(doc, atividade, estado, user, transaction) {
  const id = doc.ID_PRESTACAOCONTAS;
  const registro = await buscar(id, transaction);
  if (!registro) {
    if ((await rateio.adiantamentos(atividade.ID_ATIVIDADE, transaction)).length) {
      fail(409, 'Retire a prestação da análise e finalize novamente para conciliar os recursos vinculados.');
    }
    return false;
  }
  const { plano, apuracao } = registro;
  if (!apuracao || !isDeepStrictEqual(apuracao, await calcular(atividade, estado, plano, transaction))) {
    fail(409, 'A apuração financeira mudou. Retire da análise, confira os valores e finalize novamente.');
  }
  if (apuracao.problemas.length) fail(409, apuracao.problemas[0]);
  if (plano.coberturas.some((c) => !c.origemId && !c.confirmada)) fail(409, 'Comprove o recebimento das fontes externas.');
  const respostas = await ciencias(id, registro.finalizacao, transaction);
  if (respostas.some((c) => c.decisao === 'CONTESTO')) fail(409, 'Há contestação. Devolva a prestação para revisão.');
  if (plano.exigeConcordancia && atividade.secoes.filter((s) => s.financeira)
    .some((s) => !respostas.some((r) => r.secaoId === s.id && r.decisao === 'CONCORDO'))) {
    fail(409, 'Aguarde a concordância das seções responsáveis.');
  }
  const reservas = apuracao.adiantamentos.filter((a) => a.situacao === 'AUTORIZADA');
  const permitidos = new Set(apuracao.caixas.map((c) => c.caixaId));
  const pendentes = apuracao.adiantamentos.filter((a) => a.situacao !== 'BAIXADA'
    && (!plano.reaproveitarReservas || a.situacao !== 'AUTORIZADA' || !a.reservaId || a.restricaoId || !permitidos.has(a.caixaId)));
  if (pendentes.length) fail(409, 'Decida as solicitações de recursos pendentes antes da aprovação.', {
    solicitacoes: [...new Set(pendentes.map((a) => a.numero))],
  });
  const ids = [...new Set([...apuracao.caixas.map((c) => c.caixaId), ...plano.coberturas.map((c) => c.origemId).filter(Boolean)])];
  if (!ids.length) return true;
  if (reservas.length) {
    await linhas('SELECT id FROM "CAIXA" WHERE id = ANY($ids::integer[]) ORDER BY id FOR UPDATE', { ids }, transaction);
    for (const idReserva of new Set(reservas.map((a) => a.id))) {
      const solicitacao = await documentos.buscar({ gestor: true, user }, 'SOLICITACAO', idReserva, transaction, true);
      const parcelas = reservas.filter((a) => a.id === idReserva);
      await caixa.executar({ ...comando(doc, user, { motivo: 'Reserva substituída pela prestação aprovada', dados: { solicitacao: idReserva } },
        'ATIVIDADE_SUBSTITUIR_RESERVA'), caixas: parcelas.map((a) => a.caixaId) }, async (ctx) => {
        for (const a of parcelas.filter((a) => a.valor)) await caixa.liberar(ctx, { reservaId: a.reservaId, valor: a.valor });
        await documentos.mudar(ctx, solicitacao, 'CANCELADA');
      }, transaction);
    }
  }
  const op = await caixa.executar({ ...comando(doc, user, {}, 'ATIVIDADE_EFETIVAR'), caixas: ids }, async (ctx) => {
    const operacionais = apuracao.caixas.map((item) => ({ ...item, valor: item.liquidar - item.paraCreditos + item.reembolsos }));
    for (const c of operacionais.filter((r) => r.valor > 0)) {
      await caixa.movimentar(ctx, { caixaId: c.caixaId, valor: c.valor, natureza: 'ENTRADA', fato: FATOS.RESULTADO_ATIVIDADE });
    }
    for (const c of plano.coberturas) {
      if (c.origemId === c.caixaId) continue;
      if (c.origemId) await caixa.transferir(ctx, { origemId: c.origemId, destinos: [{ caixaId: c.caixaId, valor: c.valor }] });
      else await caixa.movimentar(ctx, { caixaId: c.caixaId, valor: c.valor, natureza: 'ENTRADA', fato: FATOS.COBERTURA_DEFICIT });
    }
    for (const c of operacionais.filter((r) => r.valor < 0)) {
      await caixa.movimentar(ctx, { caixaId: c.caixaId, valor: -c.valor, natureza: 'SAIDA', fato: FATOS.COBERTURA_DEFICIT });
    }
    for (const d of apuracao.despesas.filter((item) => item.favorecido)) {
      for (const item of d.rateio.filter((parte) => parte.valor > 0)) {
        const reserva = await caixa.reservar(ctx, { caixaId: item.id, valor: item.valor });
        await linhas(`INSERT INTO "PRESTACAOATIVIDADEREEMBOLSO" VALUES ($id, $despesa, $caixaId, $reserva)`,
          { id, despesa: d.id, caixaId: item.id, reserva }, transaction);
      }
    }
    const porPessoa = new Map();
    for (const { associadoId, valor } of apuracao.creditos) porPessoa.set(associadoId, (porPessoa.get(associadoId) || 0) + valor);
    await bloquearLancamentos([...porPessoa.keys()], transaction);
    const crit = await LanCredito.bulkCreate([...porPessoa].map(([associadoId, valor]) => ({
      LCR_FK_ASSOCIADO: associadoId, LCR_FK_PRESTACAO_ATIVIDADE: id, LCR_FK_EVENTO: null,
      LCR_DATA: hoje(), LCR_VALOR: decimal(valor), LCR_VALOR_TOTAL: decimal(valor), LCR_PERCENTUAL: 100,
    })), { transaction });
    await require('./historicoAssociadoService').registrarResultadoAtividade(crit, doc, user.id, transaction);
  }, transaction).catch(async (error) => {
    if (error.status !== 409 || error.dadosPublicos?.saldoDisponivel == null) throw error;
    const caixas = await rateio.catalogo(atividade, transaction);
    const origem = caixas.find((c) => c.id === error.dadosPublicos.caixaId);
    if (!origem) throw error;
    fail(409, `Saldo disponível insuficiente em ${origem.nome}.`, error.dadosPublicos);
  });
  await linhas('UPDATE "PRESTACAOATIVIDADEFINANCEIRO" SET efetivacao_id = $op WHERE prestacao_id = $id', { op: op.id, id }, transaction);
  return true;
}

async function acaoFinanceira(doc, user, acao, body, transaction) {
  const id = doc.ID_PRESTACAOCONTAS;
  const registro = await buscar(id, transaction);
  if (!registro?.efetivacaoId && acao === 'pagarReembolso') fail(409, 'A prestação ainda não foi efetivada.');
  if (!registro) fail(409, 'Esta prestação usa o fluxo anterior de regularização.');
  const documento = confirmacao(body);
  const motivo = texto(body.motivo, 'justificativa', 1000, acao === 'estornarFinanceiro');
  const cmd = comando(doc, user, { ...body, documento, motivo, chave: documentoId(body.chave) }, 'ATIVIDADE_REEMBOLSAR');
  const itens = await reembolsos(id, transaction);
  if (acao === 'pagarReembolso') {
    const despesa = inteiro(body.despesaId, 'a despesa', 1);
    const valor = inteiro(body.valor, 'o valor pago', 1);
    const pendentes = itens.filter((r) => r.despesaId === despesa && r.pendente);
    if (valor > pendentes.reduce((s, r) => s + r.pendente, 0)) fail(409, 'O pagamento excede o reembolso pendente.');
    cmd.dados = { ...cmd.dados, despesa, valor, favorecido: pendentes[0].favorecido, meio: meioPagamento(body.meio) };
    const partes = dividir(valor, { criterio: 'CONTRIBUICAO', destinos: [] }, pendentes.map((r) => ({ id: r.caixaId, contribuicao: r.pendente })));
    const op = await caixa.executar({ ...cmd, caixas: pendentes.map((r) => r.caixaId) }, async (ctx) => {
      for (const parte of partes.filter((r) => r.valor > 0)) {
        await caixa.efetivar(ctx, { reservaId: pendentes.find((r) => r.caixaId === parte.id).reservaId, valor: parte.valor });
      }
    }, transaction);
    if (op.repetida) return;
    await linhas('INSERT INTO "PRESTACAOATIVIDADEACAO" VALUES ($id, $userId, $chave, $acao, $dados::jsonb, $op)',
      { id, userId: user.id, chave: cmd.chave, acao, dados: JSON.stringify(cmd.dados), op: op.id }, transaction);
    return;
  }
  const creditos = await LanCredito.findAll({
    where: { LCR_FK_PRESTACAO_ATIVIDADE: id }, transaction, order: [['ID_LANCREDITO', 'ASC']], lock: transaction.LOCK.UPDATE,
  });
  for (const credito of creditos) {
    const usos = await UsoCredito.findAll({ where: { UCS_FK_LANCREDITO: credito.ID_LANCREDITO }, transaction });
    const comprometido = usos.filter((u) => ['RESERVADO', 'CONSUMIDO', 'ESTORNO'].includes(u.UCS_SITUACAO))
      .reduce((s, u) => s + paraCentavos(u.UCS_VALOR), 0);
    if (comprometido) fail(409, 'Regularize os créditos individuais reservados ou utilizados antes de estornar.');
  }
  let estornoId = null;
  if (registro.efetivacaoId) {
    const adiantamentos = await rateio.adiantamentos(doc.PCO_FK_ATIVIDADE, transaction);
    if (adiantamentos.some((a) => a.situacao === 'BAIXADA' && a.devolvido < a.valor)) {
      fail(409, 'Registre a devolução dos adiantamentos na solicitação de recursos antes de estornar.');
    }
    if (itens.some((r) => r.pago > 0) && body.reembolsosDevolvidos !== true) fail(409, 'Comprove a devolução dos reembolsos pagos.');
    const caixas = registro.apuracao.caixas.map(({ caixaId }) => caixaId);
    await linhas(`SELECT id FROM "CAIXA" WHERE id = ANY($ids::int[]) OR id IN (
      SELECT caixa_id FROM "CAIXAMOVIMENTACAO" WHERE operacao_id = $original
    ) ORDER BY id FOR UPDATE`, { ids: caixas, original: registro.efetivacaoId }, transaction);
    const pagamentos = await linhas(`SELECT operacao_id AS id FROM "PRESTACAOATIVIDADEACAO"
      WHERE prestacao_id = $id AND acao = 'pagarReembolso'`, { id }, transaction);
    for (const p of pagamentos) await caixa.estornar({ ...cmd, chave: randomUUID() }, p.id, transaction, { reembolsoAtividade: true });
    const estorno = await caixa.estornar({ ...cmd, caixas }, registro.efetivacaoId, transaction, {
      antesDeGravar: async (ctx) => {
        for (const r of itens.filter((item) => item.pendente)) await caixa.liberar(ctx, { reservaId: r.reservaId, valor: r.pendente });
      },
    });
    estornoId = estorno.id;
  }
  for (const credito of creditos) await credito.update({ LCR_ESTORNADO_EM: new Date() }, { transaction });
  await require('./historicoAssociadoService').registrarResultadoAtividade(creditos, doc, user.id, transaction, true);
  await linhas('UPDATE "PRESTACAOATIVIDADEFINANCEIRO" SET estorno_id = $estornoId WHERE prestacao_id = $id', { estornoId, id }, transaction);
}

module.exports = { buscar, salvar, calcular, detalhe, registrarCiencia, aprovar, acaoFinanceira, reembolsos };
