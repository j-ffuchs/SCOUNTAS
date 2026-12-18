const { Sessao, Ramo } = require('../models');
const { isAdmin, isDirigente } = require('./accessPolicy');
const { fail } = require('./httpError');

const SEM_VINCULO = 'Seu usuário não possui vínculo válido com um ramo ou seção. Entre em contato com a administração do sistema.';
const FORA_DO_ESCOPO = 'O ramo ou a seção informada está fora do seu escopo de acesso.';

function criarEscopo(user, secao) {
  const podeSelecionar = isAdmin(user) || isDirigente(user);
  const vinculada = Boolean(user?.associadoId && secao?.ID_SESSAO && secao.Ramo?.ID_RAMO === secao.SES_FK_RAMO);
  return {
    valido: podeSelecionar || vinculada,
    podeSelecionar,
    ramoId: vinculada ? secao.Ramo.ID_RAMO : null,
    ramoNome: vinculada ? secao.Ramo.RAM_NOME : null,
    secaoId: vinculada ? secao.ID_SESSAO : null,
    secaoNome: vinculada ? secao.SES_NOME : null,
  };
}

function resolverEscopo(user) {
  return user?.escopoAcesso ?? criarEscopo(user);
}

function podeAcessarVinculo(user, { ramoId, secaoId }) {
  const escopo = resolverEscopo(user);
  return escopo.valido && (escopo.podeSelecionar || (escopo.ramoId === ramoId && escopo.secaoId === secaoId));
}

function validarVinculo(user, vinculo, status = 403, mensagem = FORA_DO_ESCOPO) {
  if (!resolverEscopo(user).valido) fail(403, SEM_VINCULO);
  if (!podeAcessarVinculo(user, vinculo)) fail(status, mensagem);
}

function idDoFiltro(valor, nome) {
  if (valor === undefined || valor === null || valor === '') return null;
  const id = Number(valor);
  if (typeof valor !== 'number' && (typeof valor !== 'string' || !/^\d+$/.test(valor))
    || !Number.isInteger(id) || id < 1 || id > 2147483647) fail(400, `${nome} inválido.`);
  return id;
}

function filtrosDoEscopo(user, filtros = {}) {
  const escopo = resolverEscopo(user);
  if (!escopo.valido) fail(403, SEM_VINCULO);
  const ramoId = idDoFiltro(filtros.ramoId, 'Ramo');
  const secaoId = idDoFiltro(filtros.secaoId, 'Seção');
  if (escopo.podeSelecionar) return { ramoId, secaoId };
  if ((ramoId !== null && ramoId !== escopo.ramoId) || (secaoId !== null && secaoId !== escopo.secaoId)) {
    fail(403, FORA_DO_ESCOPO);
  }
  return { ramoId: escopo.ramoId, secaoId: escopo.secaoId };
}

function whereDoEscopo(user, filtros, colunas) {
  const { ramoId, secaoId } = filtrosDoEscopo(user, filtros);
  return {
    ...(ramoId !== null && { [colunas.ramoId]: ramoId }),
    ...(secaoId !== null && { [colunas.secaoId]: secaoId }),
  };
}

const incluirSecaoComRamo = { model: Sessao, include: [Ramo] };
const vinculoDaSecao = (secao) => ({ ramoId: secao?.SES_FK_RAMO, secaoId: secao?.ID_SESSAO });

async function listarVinculos(user) {
  const escopo = resolverEscopo(user);
  if (!escopo.valido) fail(403, SEM_VINCULO);
  if (!escopo.podeSelecionar) return {
    ramos: [{ id: escopo.ramoId, nome: escopo.ramoNome }],
    secoes: [{ id: escopo.secaoId, nome: escopo.secaoNome, ramoId: escopo.ramoId, ramoNome: escopo.ramoNome }],
  };
  const [ramos, secoes] = await Promise.all([
    Ramo.findAll({ order: [['RAM_NOME', 'ASC']] }),
    Sessao.findAll({ include: [{ model: Ramo, required: true }], order: [['SES_NOME', 'ASC']] }),
  ]);
  return {
    ramos: ramos.map((ramo) => ({ id: ramo.ID_RAMO, nome: ramo.RAM_NOME })),
    secoes: secoes.map((secao) => ({
      id: secao.ID_SESSAO, nome: secao.SES_NOME, ramoId: secao.SES_FK_RAMO, ramoNome: secao.Ramo.RAM_NOME,
    })),
  };
}

module.exports = {
  SEM_VINCULO, criarEscopo, resolverEscopo, podeAcessarVinculo, validarVinculo,
  idDoFiltro, filtrosDoEscopo, whereDoEscopo, listarVinculos, incluirSecaoComRamo, vinculoDaSecao,
};
