const { QueryTypes } = require('sequelize');
const sequelize = require('../database');

const linhas = (sql, bind = {}, transaction) => sequelize.query(sql, {
  bind, transaction, type: QueryTypes.SELECT,
});

const saldoSql = `
  SELECT c.id,
    COALESCE(m.anterior, 0)::text AS "saldoAnterior",
    COALESCE(m.entradas, 0)::text AS entradas,
    COALESCE(m.saidas, 0)::text AS saidas,
    COALESCE(m.total, 0)::text AS "saldoTotal",
    COALESCE(r.reservado, 0)::text AS "saldoReservado",
    (COALESCE(m.vinculado, 0) - COALESCE(r.vinculado, 0))::text AS "saldoVinculado"
  FROM "CAIXA" c
  LEFT JOIN LATERAL (
    SELECT
      sum(CASE WHEN natureza = 'ENTRADA' THEN valor ELSE -valor END)
        FILTER (WHERE competencia < $de::date) AS anterior,
      sum(valor) FILTER (WHERE natureza = 'ENTRADA'
        AND ($de::date IS NULL OR competencia >= $de) AND ($ate::date IS NULL OR competencia <= $ate)) AS entradas,
      sum(valor) FILTER (WHERE natureza = 'SAIDA'
        AND ($de::date IS NULL OR competencia >= $de) AND ($ate::date IS NULL OR competencia <= $ate)) AS saidas,
      sum(CASE WHEN natureza = 'ENTRADA' THEN valor ELSE -valor END) AS total,
      sum(CASE WHEN natureza = 'ENTRADA' THEN valor ELSE -valor END)
        FILTER (WHERE restricao_id IS NOT NULL) AS vinculado
    FROM "CAIXAMOVIMENTACAO" m WHERE m.caixa_id = c.id
  ) m ON true
  LEFT JOIN LATERAL (
    SELECT sum(cr.valor - COALESCE(e.total, 0)) AS reservado,
      sum(cr.valor - COALESCE(e.total, 0)) FILTER (WHERE cr.restricao_id IS NOT NULL) AS vinculado
    FROM "CAIXARESERVA" cr
    LEFT JOIN LATERAL (
      SELECT sum(valor) AS total FROM "CAIXARESERVAEVENTO" WHERE reserva_id = cr.id
    ) e ON true
    WHERE cr.caixa_id = c.id
  ) r ON true
  WHERE c.id = ANY($ids::integer[])
`;

function centavos(decimal) {
  const valor = BigInt(String(decimal).replace(/^(-?\d+)(?:\.(\d{1,2}))?$/, (_, inteiro, fracao = '') => inteiro + fracao.padEnd(2, '0')));
  const inteiro = Number(valor);
  if (!Number.isSafeInteger(inteiro)) throw new Error('Valor do caixa fora do intervalo de centavos suportado.');
  return inteiro;
}

function decimal(centavosInteiros) {
  const valor = BigInt(centavosInteiros);
  return `${valor / 100n}.${String(valor % 100n).padStart(2, '0')}`;
}

async function saldos(ids, { de = null, ate = null } = {}, transaction) {
  const rows = await linhas(saldoSql, { ids, de, ate }, transaction);
  return new Map(rows.map((row) => {
    const { id, ...monetarios } = row;
    const saldo = Object.fromEntries(Object.entries(monetarios).map(([nome, valor]) => [nome, centavos(valor)]));
    saldo.saldoFinal = saldo.saldoAnterior + saldo.entradas - saldo.saidas;
    saldo.saldoDisponivel = saldo.saldoTotal - saldo.saldoReservado;
    saldo.saldoLivre = saldo.saldoDisponivel - saldo.saldoVinculado;
    return [id, saldo];
  }));
}

module.exports = { linhas, saldos, centavos, decimal };
