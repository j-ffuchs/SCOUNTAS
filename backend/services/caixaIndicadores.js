const { linhas, saldos, centavos } = require('./caixaDados');
const { caixas, escopoDe, ler, periodo } = require('./caixaConsulta');
const { hoje } = require('./prestacaoContasCalculo');
const { idDoFiltro } = require('./userAccessScope');
const { fail } = require('./httpError');

async function indicadores(user, query = {}) {
  const escopo = escopoDe(user);
  const intervalo = periodo(query);
  const ate = intervalo.ate ?? hoje();
  const inicio = new Date(ate.slice(0, 7) + '-01T00:00:00Z');
  inicio.setUTCMonth(inicio.getUTCMonth() - 11);
  const de = intervalo.de ?? inicio.toISOString().slice(0, 10);
  if (ate < de || Number(ate.slice(0, 4)) - Number(de.slice(0, 4)) > 10) {
    fail(400, 'Selecione um período válido de até dez anos.');
  }
  const secao = idDoFiltro(query.secaoId, 'Seção');
  if (escopo !== null && secao && escopo !== secao) fail(403, 'Seção fora do seu escopo.');
  return ler(async (transaction) => {
    const catalogo = await caixas(escopo, transaction);
    const selecionados = catalogo.filter((c) => !secao || c.secaoId === secao);
    if (secao && !selecionados.length) fail(404, 'Caixa não encontrado.');
    const ids = selecionados.map((c) => c.id);
    const bind = { ids, de, ate, secao: secao ?? escopo };
    const saldosAtuais = await saldos(ids, {}, transaction);
    const fluxo = await linhas(`SELECT m.natureza, m.fato,
        CASE WHEN m.natureza = 'SAIDA' THEN COALESCE(d.finalidade, o.descricao) ELSE NULL END AS finalidade,
        sum(m.valor)::text AS valor
        FROM "CAIXAMOVIMENTACAO" m JOIN "CAIXAOPERACAO" o ON o.id = m.operacao_id
        LEFT JOIN "CAIXADOCUMENTOHISTORICO" h ON h.operacao_id = o.id
        LEFT JOIN "CAIXADOCUMENTO" d ON d.id = h.documento_id
        WHERE m.caixa_id = ANY($ids::int[]) AND m.competencia BETWEEN $de AND $ate
        GROUP BY 1, 2, 3 ORDER BY 1, sum(m.valor) DESC, 2, 3`, bind, transaction);
    const evolucao = await linhas(`WITH meses AS (
        SELECT mes::date AS mes
        FROM generate_series(date_trunc('month', $de::date), date_trunc('month', $ate::date), interval '1 month') AS mes
      ), movimentos AS (
        SELECT date_trunc('month', greatest(competencia, $de::date))::date AS mes,
          sum(CASE natureza WHEN 'ENTRADA' THEN valor ELSE -valor END) AS valor
        FROM "CAIXAMOVIMENTACAO" WHERE caixa_id = ANY($ids::int[]) AND competencia <= $ate GROUP BY 1
      )
      SELECT to_char(m.mes, 'YYYY-MM') AS mes, sum(COALESCE(v.valor, 0)) OVER (ORDER BY m.mes)::text AS saldo
      FROM meses m LEFT JOIN movimentos v USING (mes) ORDER BY m.mes`, bind, transaction);
    const eventos = await linhas(`SELECT p.id, e."EVE_DESCRICAO" AS evento, e."EVE_DATA_REAL" AS data,
        sum(r.resultado)::text AS resultado
        FROM "PRESTACAOEVENTO" p JOIN "EVENTO" e ON e."ID_EVENTO" = p.evento_id
        CROSS JOIN LATERAL jsonb_to_recordset(p.apuracao->'caixas') AS r(id int, resultado bigint)
        WHERE p.situacao = 'APROVADA' AND p.efetivacao_id IS NOT NULL AND r.id = ANY($ids::int[])
          AND e."EVE_DATA_REAL" BETWEEN $de AND $ate GROUP BY p.id, e."ID_EVENTO" ORDER BY data DESC, p.id DESC`, bind, transaction);
    const [pendencias] = await linhas(`WITH contas AS (
        SELECT a.prestacao_id, a.reserva_id FROM "PRESTACAOATIVIDADEREEMBOLSO" a
        JOIN "PRESTACAOCONTAS" p ON p."ID_PRESTACAOCONTAS" = a.prestacao_id AND p."PCO_SITUACAO" = 'APROVADA'
        UNION ALL
        SELECT e.prestacao_id, e.reserva_id FROM "PRESTACAOEVENTOREEMBOLSO" e
        JOIN "PRESTACAOEVENTO" p ON p.id = e.prestacao_id AND p.situacao = 'APROVADA'
      ), reembolsos AS (
        SELECT r.valor - COALESCE((SELECT sum(valor) FROM "CAIXARESERVAEVENTO" x WHERE x.reserva_id = r.id), 0) AS restante
        FROM contas a JOIN "CAIXARESERVA" r ON r.id = a.reserva_id WHERE r.caixa_id = ANY($ids::int[])
      )
      SELECT
        (SELECT count(*)::int FROM "CAIXADOCUMENTO" d WHERE d.tipo = 'SOLICITACAO' AND d.situacao IN ('ABERTA','AUTORIZADA')
          AND ($secao::int IS NULL OR d.secao_id = $secao OR EXISTS (
            SELECT 1 FROM "CAIXADOCUMENTOITEM" i WHERE i.documento_id = d.id AND i.caixa_id = ANY($ids::int[])
          ))) AS solicitacoes,
        (SELECT count(*)::int FROM "PRESTACAOCONTAS" p WHERE p."PCO_SITUACAO" = 'ABERTA'
          AND ($secao::int IS NULL OR EXISTS (SELECT 1 FROM "ATIVIDADESECAO" v
            WHERE v.atividade_id = p."PCO_FK_ATIVIDADE" AND v.secao_id = $secao))) AS atividades,
        (SELECT count(*)::int FROM "PRESTACAOEVENTO" p WHERE (p.situacao = 'ABERTA' OR (p.situacao = 'APROVADA' AND p.efetivacao_id IS NULL))
          AND ($secao::int IS NULL OR EXISTS (SELECT 1 FROM "PRESTACAOEVENTOCAIXA" v
            WHERE v.prestacao_id = p.id AND v.caixa_id = ANY($ids::int[])))) AS eventos,
        (SELECT COALESCE(sum(restante),0)::text FROM reembolsos WHERE restante > 0) AS reembolsos`, bind, transaction);
    const saldo = { saldoTotal: 0, saldoReservado: 0, saldoDisponivel: 0, saldoLivre: 0, saldoGeral: 0, saldoSecoes: 0 };
    for (const conta of selecionados) {
      const v = saldosAtuais.get(conta.id);
      for (const key of ['saldoTotal', 'saldoReservado', 'saldoDisponivel', 'saldoLivre']) saldo[key] += v[key];
      saldo[conta.tipo === 'GERAL' ? 'saldoGeral' : 'saldoSecoes'] += v.saldoTotal;
    }
    if (escopo !== null || secao) delete saldo.saldoGeral;
    return { periodo: { de, ate }, saldo, secoes: catalogo.filter((c) => c.secaoId).map((c) => ({ id: c.secaoId, nome: c.nome })),
      fluxo: fluxo.map((f) => ({ ...f, valor: centavos(f.valor) })),
      evolucao: evolucao.map((e) => ({ ...e, saldo: centavos(e.saldo) })),
      eventos: eventos.map((e) => ({ ...e, resultado: Number(e.resultado) })),
      pendencias: { ...pendencias, reembolsos: centavos(pendencias.reembolsos) },
    };
  });
}

module.exports = { indicadores };
