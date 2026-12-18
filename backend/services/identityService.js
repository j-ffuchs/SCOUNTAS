const { Associado, Categoria, Usuario } = require('../models');
const { PERFIS_EQUIPE } = require('./creditoService');
const { fail } = require('./httpError');
const { criarEscopo, incluirSecaoComRamo, SEM_VINCULO } = require('./userAccessScope');

const inclusoesDoAssociado = [Categoria, incluirSecaoComRamo];
const categoriaDeEquipe = (associado) => associado.Categoria?.CAT_DIRIGENTE === true
  || PERFIS_EQUIPE.includes(associado.Categoria?.CAT_NOME);

async function publishUser(user, associado = null, transaction) {
  const publicUser = {
    id: user.ID_USUARIO,
    nome: user.USU_NOME,
    login: user.USU_LOGIN,
    perfil: user.USU_PERFIL,
    associadoId: user.USU_FK_ASSOCIADO,
    categoria: associado?.Categoria?.CAT_NOME ?? null,
    categoriaId: associado?.ASS_FK_CATEGORIA ?? null,
    dirigente: associado?.Categoria?.CAT_DIRIGENTE === true,
    sessaoId: associado?.ASS_FK_SESSAO ?? null,
  };
  publicUser.escopoAcesso = criarEscopo(publicUser, associado?.Sessao);
  const { menusDoUsuario } = require('./menuAcessoService');
  publicUser.menus = await menusDoUsuario(publicUser, transaction);
  return publicUser;
}

async function resolveIdentity(inscricao) {
  if (inscricao === 'ADMIN') {
    const user = await Usuario.findOne({ where: { USU_LOGIN: 'ADMIN', USU_PERFIL: 'ADMIN', USU_ATIVO: true } });
    return user ? { kind: 'ADMIN', user } : null;
  }

  const associado = await Associado.findOne({
    where: { ASS_INSCRICAO_UEB: inscricao },
    include: inclusoesDoAssociado,
  });
  if (!associado) return null;

  if (!associado.ASS_ATIVO) {
    return { kind: 'BLOQUEADO', motivo: 'inativo' };
  }
  if (!categoriaDeEquipe(associado)) {
    return { kind: 'BLOQUEADO', motivo: 'beneficiario' };
  }

  const user = await Usuario.findOne({ where: { USU_LOGIN: inscricao } });
  if (user?.USU_PERFIL === 'ADMIN') return null;
  return {
    kind: 'ASSOCIADO',
    user,
    associado,
    needsPassword: !user || !user.USU_SENHA_HASH,
  };
}

async function upsertUser({ login, nome, perfil, associadoId }) {
  let user = await Usuario.findOne({ where: { USU_LOGIN: login } });
  if (!user) {
    user = await Usuario.create({
      USU_LOGIN: login,
      USU_NOME: nome,
      USU_SENHA_HASH: null,
      USU_PERFIL: perfil,
      USU_FK_ASSOCIADO: associadoId,
      USU_ATIVO: true,
    });
    return user;
  }
  if (user.USU_PERFIL === 'ADMIN') {
    fail(409, 'Esta inscrição não pode ser usada.');
  }
  await user.update({
    USU_NOME: nome,
    USU_PERFIL: perfil,
    USU_FK_ASSOCIADO: associadoId,
    USU_ATIVO: true,
  });
  return user;
}

async function assertUserStillAllowed(user) {
  if (!user || !user.USU_ATIVO) return null;
  if (user.USU_PERFIL === 'ADMIN') return publishUser(user);
  if (user.USU_PERFIL === 'ASSOCIADO') {
    const associado = await Associado.findByPk(user.USU_FK_ASSOCIADO, { include: inclusoesDoAssociado });
    if (!associado || associado.ASS_INSCRICAO_UEB !== user.USU_LOGIN) {
      fail(401, SEM_VINCULO, { codigo: 'SEM_VINCULO' });
    }
    if (!associado.ASS_ATIVO || !categoriaDeEquipe(associado)) return null;
    if (user.USU_NOME !== associado.ASS_NOME) {
      await user.update({ USU_NOME: associado.ASS_NOME });
    }
    return publishUser(user, associado);
  }
  return null;
}

module.exports = {
  publishUser,
  categoriaDeEquipe,
  resolveIdentity,
  upsertUser,
  assertUserStillAllowed,
};
