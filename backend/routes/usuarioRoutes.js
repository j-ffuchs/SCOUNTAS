const express = require('express');
const { Associado, Categoria, Usuario } = require('../models');
const { asyncRoute, fail } = require('../services/httpError');
const { requireMenu, authorizationPath } = require('../middleware/requireAuth');
const { isAdmin, isDirigente } = require('../services/accessPolicy');
const { hashPassword } = require('../services/passwordService');
const { validatePassword } = require('../services/authValidators');
const { recordAudit } = require('../services/auditService');
const { revokeAllSessions } = require('../services/sessionService');

const router = express.Router();

router.use((req, res, next) => {
  const path = authorizationPath(req);
  if (path === '/usuarios' || path.startsWith('/usuarios/')) return requireMenu('usuarios')(req, res, next);
  return next();
});

const PERFIL_LABEL = {
  ADMIN: 'Administrador',
  ASSOCIADO: 'Associado',
  RESPONSAVEL: 'Responsável',
};

function mapUsuario(row) {
  const associado = row.Associado;
  const categoria = associado && associado.Categoria ? associado.Categoria.CAT_NOME : '';
  return {
    id: row.ID_USUARIO,
    login: row.USU_LOGIN,
    nome: row.USU_NOME,
    perfil: row.USU_PERFIL,
    perfilLabel: PERFIL_LABEL[row.USU_PERFIL] || row.USU_PERFIL,
    categoria,
    senhaDefinida: !!row.USU_SENHA_HASH,
    ultimoLogin: row.USU_ULTIMO_LOGIN,
    ativo: !!row.USU_ATIVO,
  };
}

function podeRedefinirSenha(user, alvo) {
  const dirigente = alvo.Associado?.Categoria?.CAT_DIRIGENTE;
  return isAdmin(user) || (!isDirigente(user) && alvo.USU_PERFIL !== 'ADMIN'
    && !isDirigente({ perfil: alvo.USU_PERFIL, dirigente }));
}

router.get('/usuarios', asyncRoute(async (req, res) => {
  const rows = await Usuario.findAll({
    include: [{
      model: Associado,
      required: false,
      include: [{ model: Categoria, required: false }],
    }],
    order: [['USU_NOME', 'ASC'], ['USU_LOGIN', 'ASC']],
  });
  res.json(rows.map((row) => ({
    ...mapUsuario(row),
    podeAlterarSenha: podeRedefinirSenha(req.user, row),
  })));
}));

router.put('/usuarios/:id/senha', asyncRoute(async (req, res) => {
  if (isDirigente(req.user)) fail(403, 'Acesso restrito ao administrador.');
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) fail(400, 'Usuário inválido.');
  const passwordResult = validatePassword(req.body.senha);
  if (passwordResult.error) fail(400, passwordResult.error);
  const user = await Usuario.findByPk(id, { include: [{ model: Associado, include: [Categoria] }] });
  if (!user) fail(404, 'Usuário não encontrado.');
  if (!podeRedefinirSenha(req.user, user)) fail(403, 'Acesso restrito ao administrador.');
  await user.update({ USU_SENHA_HASH: await hashPassword(passwordResult.password) });
  const keepCurrent = req.authUser && req.authUser.ID_USUARIO === user.ID_USUARIO
    ? req.sessionRecord.ID_SESSAO_ACESSO
    : null;
  await revokeAllSessions(user.ID_USUARIO, keepCurrent);
  await recordAudit('password_reset', req, req.user.id);
  res.json({ message: 'Senha alterada.' });
}));

module.exports = router;
