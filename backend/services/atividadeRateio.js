const { linhas, centavos } = require('./caixaDados');
const { dividir } = require('./eventoContasCalculo');
const { idDoFiltro } = require('./userAccessScope');
const { texto, lista } = require('./prestacaoContasCalculo');
const { inteiro } = require('./eventoContasEntrada');
const { fail } = require('./httpError');
const docs = require('./caixaDocumentos');

const criterios = new Set(['IGUALITARIO', 'PARTICIPANTES', 'CONVIDADOS', 'PARTICIPANTES_E_CONVIDADOS',
  'ASSOCIADOS_ATIVOS', 'RECEITAS', 'PERCENTUAL', 'VALOR', 'EXCLUSIVO']);
const categorias = ['Beneficiário', 'Chefe de Seção', 'Assistente', 'Chefe Assistente', 'Dirigente', 'Pais', 'Convidado', 'Outros'];
const id = (valor, campo) => {
  const resultado = idDoFiltro(valor, campo);
  if (!resultado) fail(400, `Informe ${campo}.`);
  return resultado;
};
const opcional = (dados, campo) => lista(dados ?? [], campo);

function regra(body, permitidos = criterios) {
  if (body == null) return null;
  if (!permitidos.has(body.criterio)) fail(400, 'Confira o critério do rateio.');
  const destinos = opcional(body.destinos, 'destinos').map((d) => ({
    id: id(d.id, 'o destino do rateio'),
    ...(['VALOR', 'PERCENTUAL'].includes(body.criterio) && { base: inteiro(d.base, 'o valor ou percentual') }),
  }));
  if (new Set(destinos.map((d) => d.id)).size !== destinos.length) fail(400, 'Um destino só pode participar uma vez.');
  return { criterio: body.criterio, destinos };
}

function plano(body = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail(400, 'Confira a destinação financeira.');
  const classes = body.categorias ?? ['Beneficiário'];
  if (!Array.isArray(classes) || classes.some((item) => !categorias.includes(item))) fail(400, 'Confira as categorias consideradas.');
  return {
    receita: regra(body.receita), despesa: regra(body.despesa), categorias: [...new Set(classes)],
    diretoria: body.diretoria === true, exigeConcordancia: body.exigeConcordancia === true,
    reaproveitarReservas: body.reaproveitarReservas === true,
    bases: opcional(body.bases, 'bases de rateio').map((b) => ({
      caixaId: id(b.caixaId, 'o caixa'), participantes: inteiro(b.participantes ?? 0, 'o número de participantes', 0, 1000000),
      convidados: inteiro(b.convidados ?? 0, 'o número de convidados', 0, 1000000),
      motivo: texto(b.motivo, 'justificativa da base', 1000, true),
    })),
    coberturas: opcional(body.coberturas, 'coberturas').map((c) => ({
      caixaId: id(c.caixaId, 'o caixa com déficit'), origemId: idDoFiltro(c.origemId, 'Caixa de cobertura'),
      valor: inteiro(c.valor, 'o valor da cobertura', 1), motivo: texto(c.motivo, 'justificativa', 1000, true),
      confirmada: c.confirmada === true,
    })),
    creditos: opcional(body.creditos, 'destinações aos participantes').map((c) => ({
      caixaId: id(c.caixaId, 'o caixa'), valor: inteiro(c.valor, 'a parcela dos participantes', 1),
      rateio: regra(c.rateio, new Set(['IGUALITARIO', 'VALOR', 'CONTRIBUICAO'])),
      acordo: texto(c.acordo, 'acordo entre seções', 1000),
      exclusoes: opcional(c.exclusoes, 'exclusões de participantes').map((e) => ({
        associadoId: id(e.associadoId, 'o participante'), motivo: texto(e.motivo, 'justificativa', 1000, true),
      })),
    })),
    caixasPositivos: opcional(body.caixasPositivos, 'destinações aos caixas').map((c) => ({
      caixaId: id(c.caixaId, 'o caixa'), valor: inteiro(c.valor, 'a parcela destinada ao caixa', 1),
    })),
  };
}

async function catalogo(atividade, transaction) {
  const secoes = atividade.secoes ?? await require('./atividadeSecoes').listar([atividade.ID_ATIVIDADE], transaction);
  const ids = secoes.map((s) => s.id);
  const caixas = await linhas(`
    SELECT c.id, c.tipo, c.secao_id AS "secaoId", COALESCE(s."SES_NOME", 'Caixa Geral') AS nome, r."RAM_NOME" AS ramo,
      COALESCE(s."SES_ATIVO", true) AS ativo,
      (SELECT count(*)::int FROM "ASSOCIADO" a WHERE a."ASS_FK_SESSAO" = c.secao_id AND a."ASS_ATIVO") AS ativos
    FROM "CAIXA" c LEFT JOIN "SESSAO" s ON s."ID_SESSAO" = c.secao_id LEFT JOIN "RAMO" r ON r."ID_RAMO" = s."SES_FK_RAMO"
    WHERE c.tipo = 'GERAL' OR (s."SES_ATIVO" AND c.secao_id = ANY($ids::integer[])) ORDER BY c.id
  `, { ids }, transaction);
  return caixas.map((caixa) => {
    const vinculo = secoes.find((s) => s.id === caixa.secaoId);
    return vinculo ? { ...vinculo, ...caixa } : caixa;
  });
}

async function adiantamentos(atividadeId, transaction) {
  const rows = await linhas(`SELECT d.id, d.numero, d.situacao, i.id AS "itemId", i.caixa_id AS "caixaId",
    i.reserva_id AS "reservaId",
    CASE d.situacao WHEN 'BAIXADA' THEN eventos.liberado WHEN 'AUTORIZADA' THEN reserva.valor - eventos.consumido ELSE i.valor END::text AS valor,
    i.utilizado::text, i.devolvido::text, i.restricao_id AS "restricaoId",
    CASE WHEN d.situacao = 'AUTORIZADA' THEN eventos.liberado::text ELSE '0' END AS parcial,
    CASE WHEN d.dados->>'modalidade' = 'ADIANTAMENTO' THEN (
      SELECT COALESCE(sum(f.centavos), 0)::text FROM (${docs.comprovacoesAprovadas}) f WHERE f.item_id = i.id
    ) END AS comprovado
    FROM "CAIXADOCUMENTO" d JOIN "CAIXAOPERACAO" o ON o.id = d.id
    JOIN "CAIXADOCUMENTOITEM" i ON i.documento_id = d.id
    ${docs.movimentosDaParcela}
    WHERE o.atividade_id = $atividadeId AND d.tipo = 'SOLICITACAO'
      AND d.situacao IN ('ABERTA', 'AUTORIZADA', 'BAIXADA')
      AND (d.situacao <> 'AUTORIZADA' OR i.reserva_id IS NOT NULL) ORDER BY d.numero, i.id`, { atividadeId }, transaction);
  return rows.map(({ valor, utilizado, devolvido, parcial, comprovado, ...row }) => ({
    ...row, valor: centavos(valor), utilizado: centavos(utilizado), devolvido: centavos(devolvido),
    ...(centavos(parcial) > 0 && { parcial: centavos(parcial) }),
    ...(comprovado != null && { comprovado: Number(comprovado) }),
  }));
}

function calcular(config, estado, caixas, adiantamentos) {
  const ativos = caixas.filter((c) => c.financeira === true || (c.tipo === 'GERAL' && config.diretoria));
  const presentes = estado.participantes.filter((p) => p.participou);
  const totais = new Map(ativos.map((c) => [c.id, { caixaId: c.id, secaoId: c.secaoId, nome: c.nome, ramo: c.ramo,
    receitas: 0, despesas: 0, adiantado: 0, utilizado: 0, devolvido: 0, reembolsos: 0 }]));
  const ids = new Set(totais.keys());
  if (config.bases.some((b) => !ids.has(b.caixaId)) || new Set(config.bases.map((b) => b.caixaId)).size !== config.bases.length) {
    fail(400, 'Informe uma base por caixa financeiro participante.');
  }
  const candidatos = ativos.map((c) => {
    const informada = config.bases.find((r) => r.caixaId === c.id);
    const pessoas = presentes.filter((p) => p.secaoId === c.secaoId);
    const participantes = pessoas.filter((p) => !p.convidado && config.categorias.includes(p.categoria || 'Beneficiário')).length;
    const convidados = pessoas.filter((p) => p.convidado && config.categorias.includes('Convidado')).length;
    return { id: c.id, ativos: c.ativos, participantes: informada?.participantes ?? c.participantes ?? participantes,
      convidados: informada?.convidados ?? c.convidados ?? convidados, motivo: informada?.motivo ?? c.observacoes,
      receitas: 0 };
  });
  function distribuir(valor, def, campo, selecionar) {
    const partes = dividir(valor, def, selecionar || candidatos);
    for (const parte of partes) totais.get(parte.id)[campo] += parte.valor;
    return partes;
  }
  for (const pessoa of presentes) {
    const valor = pessoa.creditoUtilizado + (pessoa.pagamentoConfirmado ? pessoa.valorPago : 0);
    const proprio = ativos.find((c) => c.secaoId === pessoa.secaoId);
    if (proprio) totais.get(proprio.id).receitas += valor;
    else distribuir(valor, config.receita, 'receitas');
  }
  const receitas = estado.receitas.map((r) => {
    const def = r.rateio ?? config.receita;
    if (def?.criterio === 'RECEITAS') fail(400, 'Escolha uma base independente para ratear receitas.');
    return { id: r.id, descricao: r.descricao, criterio: def?.criterio ?? 'IGUALITARIO', pendente: r.recebida === false ? r.valor : 0,
      rateio: r.recebida === false ? [] : distribuir(r.valor, def, 'receitas') };
  });
  candidatos.forEach((c) => { c.receitas = totais.get(c.id).receitas; });
  const problemas = [];
  const fontes = new Map(adiantamentos.map((a) => [a.itemId, a]));
  const valorPorFonte = new Map();
  const despesas = estado.despesas.map((d) => {
    const def = d.rateio ?? config.despesa;
    const rateio = distribuir(d.total, def, 'despesas');
    const financiamento = new Map();
    for (const { itemId, valor } of d.fontesCaixa ?? []) {
      const fonte = fontes.get(itemId);
      if (!fonte || d.reembolsar || fonte.situacao !== 'BAIXADA') {
        problemas.push(`Confira a fonte do caixa em “${d.descricao}”. Use recursos liberados desta atividade em despesas sem reembolso.`);
        continue;
      }
      const valorCaixa = (financiamento.get(fonte.caixaId) || 0) + valor;
      financiamento.set(fonte.caixaId, valorCaixa);
      if (valorCaixa > (rateio.find((p) => p.id === fonte.caixaId)?.valor ?? 0)) {
        problemas.push(`Os recursos do caixa em “${d.descricao}” excedem a parcela rateada.`);
      }
      valorPorFonte.set(itemId, (valorPorFonte.get(itemId) || 0) + valor);
      if (valorPorFonte.get(itemId) > Math.max(fonte.utilizado, fonte.comprovado ?? 0)) {
        problemas.push(`O valor das despesas vinculadas à solicitação nº ${fonte.numero} excede o comprovado.`);
      }
    }
    if (d.reembolsar) for (const item of rateio) totais.get(item.id).reembolsos += item.valor;
    return { id: d.id, descricao: d.descricao, criterio: def?.criterio ?? 'IGUALITARIO',
      favorecido: d.reembolsar ? d.responsavelPagamento : '', rateio, ...(d.fontesCaixa?.length && { fontesCaixa: d.fontesCaixa }) };
  });
  if (adiantamentos.some((a) => a.parcial)) problemas.push('Conclua a liberação ou libere o saldo reservado das solicitações parcialmente pagas.');
  for (const a of adiantamentos.filter((item) => item.situacao === 'BAIXADA')) {
    if (a.valor !== a.utilizado + a.devolvido) problemas.push(`Comprove a utilização ou devolução do adiantamento nº ${a.numero}.`);
    const total = totais.get(a.caixaId);
    if (!total) {
      if (a.utilizado) problemas.push(`Inclua o caixa do adiantamento nº ${a.numero} na responsabilidade financeira.`);
      continue;
    }
    total.adiantado += a.valor;
    total.utilizado += a.utilizado;
    total.devolvido += a.devolvido;
  }
  const creditos = [];
  const porCaixa = [...totais.values()].map((v) => {
    if (v.utilizado > v.despesas - v.reembolsos) problemas.push(`Os adiantamentos de ${v.nome} excedem as despesas pagas.`);
    return { ...v, resultado: v.receitas - v.despesas, liquidar: v.receitas - v.despesas + v.utilizado };
  });
  const pendente = receitas.reduce((s, r) => s + r.pendente, 0)
    + presentes.filter((p) => !p.pagamentoConfirmado).reduce((s, p) => s + p.valorPago, 0);
  if (pendente) problemas.push('Concilie os recebimentos pendentes antes de finalizar.');
  if ([...config.caixasPositivos, ...config.creditos, ...config.coberturas].some((item) => !ids.has(item.caixaId))) {
    fail(400, 'Selecione um caixa com participação financeira.');
  }
  for (const v of porCaixa) {
    const destinos = config.creditos.filter((c) => c.caixaId === v.caixaId);
    const paraCaixa = config.caixasPositivos.filter((c) => c.caixaId === v.caixaId).reduce((s, c) => s + c.valor, 0);
    const cobertura = config.coberturas.filter((c) => c.caixaId === v.caixaId).reduce((s, c) => s + c.valor, 0);
    const valorCredito = destinos.reduce((s, c) => s + c.valor, 0);
    if (cobertura !== Math.max(0, -v.liquidar)) problemas.push(`Defina a cobertura integral de ${v.nome}.`);
    if (paraCaixa + valorCredito !== Math.max(0, v.liquidar)) problemas.push(`Defina a destinação integral de ${v.nome}.`);
    for (const c of destinos) {
      if (c.valor > Math.max(0, v.resultado) || v.secaoId == null) fail(400, 'O rateio individual exige resultado próprio positivo de uma seção.');
      const excluidos = new Set(c.exclusoes.map((e) => e.associadoId));
      const elegiveis = presentes.filter((p) => (p.secaoId === v.secaoId || c.acordo)
        && (p.creditoUtilizado || (p.pagamentoConfirmado && p.valorPago)) && !excluidos.has(p.associadoId));
      const regra = c.rateio || { criterio: 'IGUALITARIO', destinos: [] };
      for (const item of dividir(c.valor, regra, elegiveis.map((p) => ({
        id: p.associadoId, contribuicao: p.creditoUtilizado + (p.pagamentoConfirmado ? p.valorPago : 0),
      })))) {
        if (!item.valor) continue;
        const pessoa = elegiveis.find((p) => p.associadoId === item.id);
        creditos.push({ associadoId: item.id, nome: pessoa.nome, caixaId: v.caixaId, valor: item.valor, base: item.base,
          valorPago: pessoa.pagamentoConfirmado ? pessoa.valorPago : 0, creditoUtilizado: pessoa.creditoUtilizado });
      }
    }
    if (valorCredito > Math.max(0, v.resultado)) fail(400, 'Créditos destinados excedem o resultado próprio da seção.');
    v.paraCaixa = paraCaixa;
    v.paraCreditos = valorCredito;
  }
  if (config.coberturas.some((c) => c.origemId != null && !caixas.some((o) => o.id === c.origemId))) fail(400, 'Fonte de cobertura inválida.');
  return {
    caixas: porCaixa, receitas, despesas, creditos, problemas: [...new Set(problemas)], bases: candidatos,
    receitasTotal: porCaixa.reduce((s, c) => s + c.receitas, 0), despesasTotal: porCaixa.reduce((s, c) => s + c.despesas, 0),
    resultado: porCaixa.reduce((s, c) => s + c.resultado, 0), adiantamentos, pendente,
  };
}

module.exports = { regra, plano, catalogo, adiantamentos, calcular, categorias };
