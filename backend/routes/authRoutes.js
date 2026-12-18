const express = require('express');
const { Op } = require('sequelize');
const { SessaoAcesso } = require('../models');
const { hashPassword, verifyPassword, getDummyHash } = require('../services/passwordService');
const { validateInscricao, validatePassword } = require('../services/authValidators');
const { recordAudit } = require('../services/auditService');
const { loginLimiter } = require('../middleware/rateLimit');
const { requireAuth, requireAuthPassivo, requireMenu } = require('../middleware/requireAuth');
const { resolveIdentity, publishUser, upsertUser } = require('../services/identityService');
const {
  createSession,
  setSessionCookie,
  clearSessionCookie,
  revokeSession,
  revokeAllSessions,
  describeAgent,
} = require('../services/sessionService');
const { asyncRoute } = require('../services/httpError');

const router = express.Router();

async function openSession(user, req, res) {
  const { token } = await createSession(user, req);
  setSessionCookie(res, token);
  await user.update({ USU_ULTIMO_LOGIN: new Date() });
}

router.post('/login', loginLimiter, asyncRoute(async (req, res) => {
  const inscricaoResult = validateInscricao(req.body.inscricao);
  const senha = String(req.body.senha || '');
  if (inscricaoResult.error) {
    return res.status(401).json({ message: 'Inscrição ou senha inválida.' });
  }

  const identity = await resolveIdentity(inscricaoResult.inscricao);
  if (!identity) {
    await verifyPassword(senha || 'x', await getDummyHash());
    await recordAudit('login_failed', req, null);
    return res.status(401).json({ message: 'Inscrição ou senha inválida.' });
  }
  if (identity.kind === 'BLOQUEADO') {
    await recordAudit('login_denied', req, null);
    const message = identity.motivo === 'inativo'
      ? 'Este associado está inativo e não acessa o sistema.'
      : 'Beneficiários não acessam o sistema.';
    return res.status(403).json({ message });
  }

  const user = identity.user;
  if (identity.needsPassword || !user || !user.USU_SENHA_HASH) {
    return res.json({
      needsPassword: true,
      inscricao: identity.associado.ASS_INSCRICAO_UEB,
      nome: identity.associado.ASS_NOME,
    });
  }

  const passwordOk = await verifyPassword(senha, user.USU_SENHA_HASH);
  if (!senha || !passwordOk) {
    await recordAudit('login_failed', req, user.ID_USUARIO);
    return res.status(401).json({ message: 'Inscrição ou senha inválida.' });
  }

  if (identity.kind === 'ASSOCIADO') {
    await user.update({
      USU_LOGIN: identity.associado.ASS_INSCRICAO_UEB,
      USU_NOME: identity.associado.ASS_NOME,
      USU_PERFIL: 'ASSOCIADO',
      USU_FK_ASSOCIADO: identity.associado.ID_ASSOCIADO,
      USU_ATIVO: true,
    });
  }

  await openSession(user, req, res);
  await recordAudit('login_success', req, user.ID_USUARIO);
  return res.json({
    authenticated: true,
    user: await publishUser(user, identity.associado),
  });
}));

router.post('/definir-senha', loginLimiter, asyncRoute(async (req, res) => {
  const inscricaoResult = validateInscricao(req.body.inscricao);
  const passwordResult = validatePassword(req.body.senha);
  if (inscricaoResult.error || passwordResult.error) {
    return res.status(400).json({ message: passwordResult.error || inscricaoResult.error });
  }
  if (inscricaoResult.inscricao === 'ADMIN') {
    return res.status(400).json({ message: 'O administrador já possui senha.' });
  }

  const identity = await resolveIdentity(inscricaoResult.inscricao);
  if (!identity || identity.kind !== 'ASSOCIADO' || !identity.associado) {
    return res.status(400).json({ message: 'Não foi possível definir a senha.' });
  }
  if (identity.user && identity.user.USU_SENHA_HASH) {
    return res.status(400).json({ message: 'Esta conta já possui senha. Entre com ela ou peça a alteração.' });
  }

  const user = identity.user || await upsertUser({
    login: identity.associado.ASS_INSCRICAO_UEB,
    nome: identity.associado.ASS_NOME,
    perfil: 'ASSOCIADO',
    associadoId: identity.associado.ID_ASSOCIADO,
  });
  await user.update({
    USU_LOGIN: identity.associado.ASS_INSCRICAO_UEB,
    USU_NOME: identity.associado.ASS_NOME,
    USU_PERFIL: 'ASSOCIADO',
    USU_FK_ASSOCIADO: identity.associado.ID_ASSOCIADO,
    USU_SENHA_HASH: await hashPassword(passwordResult.password),
    USU_ATIVO: true,
  });
  await openSession(user, req, res);
  await recordAudit('password_defined', req, user.ID_USUARIO);
  return res.status(201).json({
    authenticated: true,
    user: await publishUser(user, identity.associado),
  });
}));

router.post('/logout', requireAuth, asyncRoute(async (req, res) => {
  await revokeSession(req.sessionRecord);
  clearSessionCookie(res);
  await recordAudit('logout', req, req.user.id);
  return res.status(204).send();
}));

router.get('/me', requireAuthPassivo, (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ authenticated: true, user: req.user });
});

router.post('/change-password', requireAuth, requireMenu('conta-senha'), asyncRoute(async (req, res) => {
  const currentPassword = String(req.body.currentPassword || '');
  const passwordResult = validatePassword(req.body.newPassword);
  if (!currentPassword || passwordResult.error) {
    return res.status(400).json({ message: passwordResult.error || 'Dados inválidos.' });
  }
  const user = req.authUser;
  const currentOk = await verifyPassword(currentPassword, user.USU_SENHA_HASH || '');
  if (!currentOk) {
    return res.status(400).json({ message: 'Não foi possível alterar a senha.' });
  }
  await user.update({ USU_SENHA_HASH: await hashPassword(passwordResult.password) });
  await revokeAllSessions(user.ID_USUARIO, req.sessionRecord.ID_SESSAO_ACESSO);
  await recordAudit('password_changed', req, user.ID_USUARIO);
  return res.json({ message: 'Senha alterada.' });
}));

router.get('/sessions', requireAuth, requireMenu('conta-acessos'), asyncRoute(async (req, res) => {
  const sessions = await SessaoAcesso.findAll({
    where: {
      SEA_FK_USUARIO: req.user.id,
      SEA_REVOGADA_EM: null,
      SEA_EXPIRA_EM: { [Op.gt]: new Date() },
    },
    order: [['SEA_ULTIMA_ATIVIDADE', 'DESC']],
  });
  res.json(sessions.map((session) => ({
    id: session.ID_SESSAO_ACESSO,
    device: describeAgent(session.SEA_AGENTE),
    createdAt: session.createdAt,
    lastActivityAt: session.SEA_ULTIMA_ATIVIDADE,
    current: session.ID_SESSAO_ACESSO === req.sessionRecord.ID_SESSAO_ACESSO,
  })));
}));

router.delete('/sessions/:id', requireAuth, requireMenu('conta-acessos'), asyncRoute(async (req, res) => {
  const session = await SessaoAcesso.findOne({
    where: {
      ID_SESSAO_ACESSO: req.params.id,
      SEA_FK_USUARIO: req.user.id,
      SEA_REVOGADA_EM: null,
    },
  });
  if (!session) {
    return res.status(404).json({ message: 'Seção não encontrada.' });
  }
  await revokeSession(session);
  if (session.ID_SESSAO_ACESSO === req.sessionRecord.ID_SESSAO_ACESSO) {
    clearSessionCookie(res);
  }
  await recordAudit('session_revoked', req, req.user.id);
  return res.status(204).send();
}));

router.delete('/sessions', requireAuth, requireMenu('conta-acessos'), asyncRoute(async (req, res) => {
  await revokeAllSessions(req.user.id, req.sessionRecord.ID_SESSAO_ACESSO);
  await recordAudit('sessions_revoked', req, req.user.id);
  return res.status(204).send();
}));

module.exports = router;
