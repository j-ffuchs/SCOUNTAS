const { Op, col, where: condicao, cast, fn, Transaction } = require('sequelize');
const { Associado, Categoria, HistAssociado, Sessao, Ramo, sequelize } = require('../models');
const { FATOS } = require('../constants/historicoAssociado');
const { mapaSaldos, resumoFinanceiroAssociado } = require('./creditoService');
const { hasManagementScope } = require('./accessPolicy');
const { idOf } = require('./solicitacaoService');
const { fail } = require('./httpError');

const FUSO = 'America/Sao_Paulo';
const LIMITE_EXPORTACAO = 1000;
const categoriaBeneficiario = {
  model: Categoria, attributes: ['CAT_NOME'], required: true, where: { CAT_NOME: 'Beneficiário' },
};
const dadosCadastrais = [
  categoriaBeneficiario,
  { model: Sessao, attributes: ['SES_NOME'], include: [{ model: Ramo, attributes: ['RAM_NOME'] }] },
];
const camposAssociado = ['ID_ASSOCIADO', 'ASS_NOME', 'ASS_INSCRICAO_UEB', 'ASS_ATIVO'];
const ordenacaoAssociados = new Map([
  ['nome', 'ASS_NOME'], ['ativo', 'ASS_ATIVO'], ['sessao', col('Sessao.SES_NOME')],
  ['ramo', col('Sessao.Ramo.RAM_NOME')],
]);
const ordenacaoHistorico = new Map([
  ['dataHora', 'HAS_DATA_HORA'], ['fato', 'HAS_FATO_GERADOR'], ['usuario', 'HAS_USUARIO_NOME'],
]);

function paginacao(query) {
  const pagina = query.pagina === undefined ? 1 : Number(query.pagina);
  const limit = query.tamanho === undefined ? 25 : Number(query.tamanho);
  if (!Number.isInteger(pagina) || pagina < 1 || pagina > 1000000
    || !Number.isInteger(limit) || limit < 1 || limit > 200) fail(400, 'Paginação inválida.');
  return { limit, offset: (pagina - 1) * limit };
}

function escopo(user) {
  if (hasManagementScope(user, 'historico-associado')) return {};
  if (!user.sessaoId) fail(403, 'A consulta exige uma seção vinculada.');
  return { ASS_FK_SESSAO: user.sessaoId };
}

function buscaPorNome(valor, negativa) {
  const termo = valor.replace(/[\\%_]/g, '\\$&');
  return condicao(col('Associado.ASS_NOME'), negativa ? Op.notILike : Op.iLike, `%${termo}%`);
}

function criteriosNome(query) {
  if (!query.busca) return [];
  let termos;
  try { termos = JSON.parse(query.busca); } catch { fail(400, 'Pesquisa por nome inválida.'); }
  if (!Array.isArray(termos) || termos.length > 20 || termos.some((tag) =>
    !tag || typeof tag.valor !== 'string' || tag.valor.length > 120 || typeof tag.negativa !== 'boolean')) {
    fail(400, 'Pesquisa por nome inválida.');
  }
  return termos.filter((tag) => tag.valor.trim()).map((tag) => buscaPorNome(tag.valor.trim(), tag.negativa));
}

async function listarAssociados(query, user) {
  const where = { ...escopo(user), [Op.and]: criteriosNome(query) };
  if (query.sessaoId) where[Op.and].push({ ASS_FK_SESSAO: idOf(query.sessaoId, 'Seção') });
  if (query.ativo) {
    if (!['sim', 'nao'].includes(query.ativo)) fail(400, 'Situação do associado inválida.');
    where.ASS_ATIVO = query.ativo === 'sim';
  }
  const ordem = ordenacaoAssociados.get(query.ordenar) || 'ASS_NOME';
  const opcoes = {
    where,
    attributes: camposAssociado,
    include: dadosCadastrais,
    order: [[ordem, query.direcao === 'desc' ? 'DESC' : 'ASC'], ['ID_ASSOCIADO', 'ASC']],
    ...paginacao(query),
  };
  return sequelize.transaction({ isolationLevel: Transaction.ISOLATION_LEVELS.REPEATABLE_READ, readOnly: true },
    async (transaction) => {
      const { rows, count } = await Associado.findAndCountAll({ ...opcoes, transaction });
      const saldos = await mapaSaldos(rows.map((row) => row.ID_ASSOCIADO), transaction);
      return { total: count, linhas: rows.map((row) => ({
        ...mapAssociado(row), saldoDisponivel: saldos.get(row.ID_ASSOCIADO),
      })) };
    });
}

async function listarSessoes(user) {
  const { ASS_FK_SESSAO: sessaoId } = escopo(user);
  const rows = await Sessao.findAll({
    where: sessaoId === undefined ? {} : { ID_SESSAO: sessaoId },
    attributes: ['ID_SESSAO', 'SES_NOME'],
    include: [{ model: Ramo, attributes: ['RAM_NOME'] }],
    order: [[Ramo, 'RAM_NOME', 'ASC'], ['SES_NOME', 'ASC']],
  });
  return rows.map((row) => ({ id: row.ID_SESSAO, nome: row.SES_NOME, ramoNome: row.Ramo?.RAM_NOME || '' }));
}

function mapAssociado(row) {
  return {
    id: row.ID_ASSOCIADO, nome: row.ASS_NOME, inscricao: row.ASS_INSCRICAO_UEB,
    ativo: row.ASS_ATIVO, categoria: row.Categoria.CAT_NOME,
    sessao: row.Sessao?.SES_NOME, ramo: row.Sessao?.Ramo?.RAM_NOME,
  };
}

async function consultarAssociado(id, user, cadastro = false, transaction) {
  const associadoId = idOf(id, 'Associado');
  const row = await Associado.findOne({
    where: { ID_ASSOCIADO: associadoId, ...escopo(user) },
    attributes: cadastro ? camposAssociado : ['ID_ASSOCIADO'],
    include: cadastro ? dadosCadastrais : [categoriaBeneficiario],
    transaction,
  });
  if (!row) fail(404, 'Associado não encontrado.');
  return row;
}

async function consultarResumo(id, user) {
  return sequelize.transaction({ isolationLevel: Transaction.ISOLATION_LEVELS.REPEATABLE_READ, readOnly: true },
    async (transaction) => {
      const associado = mapAssociado(await consultarAssociado(id, user, true, transaction));
      return { associado, financeiro: await resumoFinanceiroAssociado(associado.id, transaction) };
    });
}

function dataConsulta(value, diaSeguinte = false) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) {
    fail(400, 'Data do período inválida.');
  }
  const dia = new Date(value + 'T00:00:00Z');
  if (!Number.isFinite(+dia) || dia.toISOString().slice(0, 10) !== value) fail(400, 'Data do período inválida.');
  if (diaSeguinte) dia.setUTCDate(dia.getUTCDate() + 1);
  return fn('timezone', FUSO, cast(dia.toISOString().split('T')[0], 'timestamp without time zone'));
}

function filtrosOcorrencias(associadoId, query) {
  const where = { HAS_FK_ASSOCIADO: associadoId };
  if (query.fato) {
    if (!Object.values(FATOS).includes(query.fato)) fail(400, 'Fato gerador inválido.');
    where.HAS_FATO_GERADOR = query.fato;
  }
  if (query.contaId) where.HAS_FK_CONTA = idOf(query.contaId, 'Usuário responsável');
  if (query.de || query.ate) {
    if (query.de && query.ate && query.de > query.ate) fail(400, 'A data inicial deve anteceder a data final.');
    where.HAS_DATA_HORA = {};
    if (query.de) where.HAS_DATA_HORA[Op.gte] = dataConsulta(query.de);
    if (query.ate) where.HAS_DATA_HORA[Op.lt] = dataConsulta(query.ate, true);
  }
  return where;
}

function mapOcorrencia(row) {
  return {
    id: row.ID, dataHora: row.HAS_DATA_HORA, fato: row.HAS_FATO_GERADOR,
    usuario: row.HAS_USUARIO_NOME, usuarioAssociadoId: row.HAS_FK_USUARIO,
    texto: row.HAS_TEXTO, origem: { tipo: row.HAS_TIPO_ORIGEM, id: row.HAS_FK_ORIGEM },
    dados: row.HAS_DADOS,
  };
}

async function listarOcorrencias(id, query, user) {
  const associado = await consultarAssociado(id, user);
  const where = filtrosOcorrencias(associado.ID_ASSOCIADO, query);
  const ordem = ordenacaoHistorico.get(query.ordenar) || 'HAS_DATA_HORA';
  const direcao = query.direcao === 'asc' ? 'ASC' : 'DESC';
  const { rows, count } = await HistAssociado.findAndCountAll({
    where, order: [[ordem, direcao], ['ID', direcao]], ...paginacao(query),
  });
  return { total: count, linhas: rows.map(mapOcorrencia) };
}

async function consultarExportacao(id, query, user) {
  const associado = mapAssociado(await consultarAssociado(id, user, true));
  const rows = await HistAssociado.findAll({
    where: filtrosOcorrencias(associado.id, query),
    order: [['HAS_DATA_HORA', 'DESC'], ['ID', 'DESC']],
    limit: LIMITE_EXPORTACAO + 1,
    attributes: ['HAS_DATA_HORA', 'HAS_FATO_GERADOR', 'HAS_USUARIO_NOME', 'HAS_TEXTO', 'HAS_DADOS'],
  });
  if (rows.length > LIMITE_EXPORTACAO) fail(422, 'A exportação aceita até 1.000 ocorrências. Restrinja os filtros.');
  return { associado: associado.nome, linhas: rows.map((row) => ({
    dataHora: row.HAS_DATA_HORA, fato: row.HAS_FATO_GERADOR, usuario: row.HAS_USUARIO_NOME,
    texto: row.HAS_TEXTO, valor: row.HAS_DADOS?.valor,
  })) };
}

async function listarOperadores(id, user) {
  const { ID_ASSOCIADO: associadoId } = await consultarAssociado(id, user);
  const [rows] = await sequelize.query(`
    SELECT id, nome FROM (
      SELECT DISTINCT ON ("HAS_FK_CONTA") "HAS_FK_CONTA" AS id, "HAS_USUARIO_NOME" AS nome
      FROM "HISTASSOCIADO"
      WHERE "HAS_FK_ASSOCIADO" = :associadoId
      ORDER BY "HAS_FK_CONTA", "HAS_DATA_HORA" DESC, "ID" DESC
    ) operadores
    ORDER BY nome, id
  `, { replacements: { associadoId } });
  return rows;
}

module.exports = { listarAssociados, listarSessoes, consultarResumo, listarOcorrencias, listarOperadores, consultarExportacao };
