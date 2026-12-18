const { Transaction } = require('sequelize');
const sequelize = require('../database');
const { isAdmin, isDirigente } = require('./accessPolicy');
const { idDoFiltro } = require('./userAccessScope');
const { data, texto } = require('./prestacaoContasCalculo');
const { mapaSaldos, paraCentavos } = require('./creditoService');
const { UsoCredito } = require('../models');
const { FATOS } = require('../constants/caixas');
const { linhas, saldos, centavos } = require('./caixaDados');
const { fail } = require('./httpError');

const equipeDeSecao = new Set(['Chefe de Seção', 'Assistente', 'Chefe Assistente']);
const ler = (fn) => sequelize.transaction({
  isolationLevel: Transaction.ISOLATION_LEVELS.REPEATABLE_READ,
}, fn);

function escopoDe(user) {
  if (isAdmin(user) || isDirigente(user)) return null;
  if (user?.perfil === 'ASSOCIADO' && equipeDeSecao.has(user.categoria) && Number.isInteger(user.sessaoId) && user.sessaoId > 0) {
    return user.sessaoId;
  }
  fail(403, 'A consulta exige autorização financeira ou vínculo de equipe com a seção.');
}

function periodo(query) {
  const de = data(query.de, 'Data inicial');
  const ate = data(query.ate, 'Data final');
  if (de && ate && de > ate) fail(400, 'A data final deve ser igual ou posterior à inicial.');
  return { de, ate };
}

function opcao(valor, campo, opcoes) {
  if (valor == null || valor === '') return null;
  if (!opcoes.includes(valor)) fail(400, `Confira ${campo}.`);
  return valor;
}

function caixas(escopo, transaction) {
  return linhas(`
    SELECT c.id, c.tipo, c.secao_id AS "secaoId", s."SES_FK_RAMO" AS "ramoId",
      COALESCE(s."SES_NOME", 'Caixa Geral') AS nome, r."RAM_NOME" AS ramo, s."SES_ATIVO" AS ativo
    FROM "CAIXA" c
    LEFT JOIN "SESSAO" s ON s."ID_SESSAO" = c.secao_id
    LEFT JOIN "RAMO" r ON r."ID_RAMO" = s."SES_FK_RAMO"
    WHERE ($escopo::integer IS NULL OR c.secao_id = $escopo)
    ORDER BY c.tipo, r."RAM_NOME", nome, c.id
  `, { escopo }, transaction);
}

async function posicao(user, query = {}) {
  const escopo = escopoDe(user);
  const intervalo = periodo(query);
  const ramoId = idDoFiltro(query.ramoId, 'Ramo');
  const secaoId = idDoFiltro(query.secaoId, 'Seção');
  const tipo = opcao(query.tipo, 'o tipo de caixa', ['GERAL', 'SECAO']);
  const situacao = opcao(query.situacao, 'a situação da seção', ['ATIVA', 'INATIVA']);
  return ler(async (transaction) => {
    const catalogo = await caixas(escopo, transaction);
    const selecionados = catalogo.filter((c) => (!ramoId || c.ramoId === ramoId) && (!secaoId || c.secaoId === secaoId)
      && (!tipo || c.tipo === tipo) && (!situacao || c.ativo === (situacao === 'ATIVA')));
    const ids = (escopo === null ? catalogo : selecionados).map(({ id }) => id);
    const porId = await saldos(ids, intervalo, transaction);
    const registros = selecionados.map((caixa) => ({ ...caixa, ...porId.get(caixa.id) }));
    let consolidado = null;
    if (escopo === null) {
      const geral = catalogo.find((caixa) => caixa.tipo === 'GERAL');
      const secoes = catalogo.filter((caixa) => caixa.tipo === 'SECAO');
      const saldoGeral = porId.get(geral.id).saldoTotal;
      const saldoSecoes = secoes.reduce((total, caixa) => total + porId.get(caixa.id).saldoTotal, 0);
      const carteiras = await mapaSaldos(null, transaction);
      const individuaisReservados = await UsoCredito.sum('UCS_VALOR', { where: { UCS_SITUACAO: 'RESERVADO' }, transaction });
      const creditosIndividuais = [...carteiras.values()].reduce((total, saldo) => total + paraCentavos(saldo),
        paraCentavos(individuaisReservados));
      consolidado = { saldoGeral, saldoSecoes, saldoColetivo: saldoGeral + saldoSecoes, creditosIndividuais };
    }
    const iniciais = isAdmin(user) ? await linhas(`
      SELECT caixa_id FROM "CAIXAMOVIMENTACAO" WHERE fato = 'SALDO_INICIAL'
    `, {}, transaction) : [];
    const implantados = new Set(iniciais.map((item) => item.caixa_id));
    return {
      registros, consolidado,
      opcoes: catalogo.map((c) => ({ ...c, podeImplantar: isAdmin(user) && !implantados.has(c.id) })),
    };
  });
}

async function caixaVisivel(escopo, id, transaction) {
  const caixa = (await caixas(escopo, transaction)).find((c) => c.id === id);
  if (!caixa) fail(404, 'Caixa não encontrado.');
  return caixa;
}

const colunasMovimento = `
  m.id, m.competencia, m.natureza, m.fato, m.valor::text,
  m.saldo_anterior::text AS "saldoAnterior", m.saldo_posterior::text AS "saldoPosterior",
  m.estorno_de AS "movimentoOriginalId", o.id AS "operacaoId", o.tipo, o.descricao, o.documento, o.observacoes,
  COALESCE(m.efetivado_em, o.criado_em) AS "dataHora", o.atividade_id AS "atividadeId", o.evento_id AS "eventoId",
  o.prestacao_id AS "prestacaoId", o.prestacao_evento_id AS "prestacaoEventoId", u."USU_NOME" AS usuario,
  d.id AS "documentoFluxoId", d.tipo AS "documentoFluxoTipo", d.numero AS "documentoFluxoNumero"
`;

function apresentarMovimento({ valor, saldoAnterior, saldoPosterior, saldoAcumulado, ...row }) {
  const quantia = centavos(valor);
  return {
    ...row, valor: quantia, saldoAnterior: centavos(saldoAnterior), saldoPosterior: centavos(saldoPosterior),
    entrada: row.natureza === 'ENTRADA' ? quantia : null, saida: row.natureza === 'SAIDA' ? quantia : null,
    ...(saldoAcumulado !== undefined && { saldoAcumulado: centavos(saldoAcumulado) }),
  };
}

async function extrato(user, caixaId, query = {}) {
  const escopo = escopoDe(user);
  const id = idDoFiltro(caixaId, 'Caixa');
  const intervalo = periodo(query);
  const fato = opcao(query.fato, 'o fato gerador', Object.values(FATOS));
  const atividadeId = idDoFiltro(query.atividadeId, 'Atividade');
  const eventoId = idDoFiltro(query.eventoId, 'Evento');
  const documento = texto(query.documento, 'documento', 240) || null;
  return ler(async (transaction) => {
    const caixa = await caixaVisivel(escopo, id, transaction);
    const saldo = (await saldos([id], intervalo, transaction)).get(id);
    const rows = await linhas(`
      WITH extrato AS (
        SELECT ${colunasMovimento},
          sum(CASE m.natureza WHEN 'ENTRADA' THEN m.valor ELSE -m.valor END)
            OVER (ORDER BY m.competencia, m.id ROWS UNBOUNDED PRECEDING)::text AS "saldoAcumulado"
        FROM "CAIXAMOVIMENTACAO" m
        JOIN "CAIXAOPERACAO" o ON o.id = m.operacao_id
        JOIN "USUARIO" u ON u."ID_USUARIO" = o.usuario_id
        LEFT JOIN "CAIXADOCUMENTOHISTORICO" h ON h.operacao_id = o.id
        LEFT JOIN "CAIXADOCUMENTO" d ON d.id = h.documento_id
        WHERE m.caixa_id = $id AND ($ate::date IS NULL OR m.competencia <= $ate)
      )
      SELECT * FROM extrato
      WHERE ($de::date IS NULL OR competencia >= $de)
        AND ($fato::text IS NULL OR fato = $fato)
        AND ($atividadeId::integer IS NULL OR "atividadeId" = $atividadeId)
        AND ($eventoId::integer IS NULL OR "eventoId" = $eventoId)
        AND ($documento::text IS NULL OR strpos(lower(COALESCE(documento, '')), lower($documento)) > 0
          OR "operacaoId"::text = lower($documento) OR "documentoFluxoId"::text = lower($documento))
      ORDER BY competencia, id
    `, { id, ...intervalo, fato, atividadeId, eventoId, documento }, transaction);
    const reservas = await linhas(`
      SELECT r.id, o.id AS "operacaoId", o.descricao, o.documento, COALESCE(r.reservado_em, o.criado_em) AS "dataHora",
        (r.valor - COALESCE(sum(e.valor), 0))::text AS restante
      FROM "CAIXARESERVA" r JOIN "CAIXAOPERACAO" o ON o.id = r.operacao_id
      LEFT JOIN "CAIXARESERVAEVENTO" e ON e.reserva_id = r.id
      WHERE r.caixa_id = $id GROUP BY r.id, o.id
      HAVING r.valor > COALESCE(sum(e.valor), 0) ORDER BY r.id
    `, { id }, transaction);
    return {
      caixa, saldo, movimentos: rows.map(apresentarMovimento),
      reservas: reservas.map(({ restante, ...reserva }) => ({ ...reserva, valor: centavos(restante) })),
    };
  });
}

async function operacao(user, caixaId, operacaoId) {
  const escopo = escopoDe(user);
  const id = idDoFiltro(caixaId, 'Caixa');
  return ler(async (transaction) => {
    await caixaVisivel(escopo, id, transaction);
    const rows = await linhas(`
      SELECT ${colunasMovimento}
      FROM "CAIXAMOVIMENTACAO" m JOIN "CAIXAOPERACAO" o ON o.id = m.operacao_id
      JOIN "USUARIO" u ON u."ID_USUARIO" = o.usuario_id
      LEFT JOIN "CAIXADOCUMENTOHISTORICO" h ON h.operacao_id = o.id
      LEFT JOIN "CAIXADOCUMENTO" d ON d.id = h.documento_id
      WHERE m.caixa_id = $id AND o.id::text = $operacaoId ORDER BY m.id
    `, { id, operacaoId }, transaction);
    if (!rows.length) fail(404, 'Documento financeiro não encontrado neste caixa.');
    return rows.map(apresentarMovimento);
  });
}

const opcoes = (user) => caixas(escopoDe(user));
module.exports = { posicao, opcoes, extrato, operacao, escopoDe, ler, periodo, caixas };
