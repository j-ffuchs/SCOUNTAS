const { Usuario } = require('../models');
const { readSessionToken, findActiveSession, sessionDurationMs } = require('../services/sessionService');
const { assertUserStillAllowed } = require('../services/identityService');
const { isAdmin, hasMenu, isDirigente } = require('../services/accessPolicy');

async function authenticate(req, res, next, renovarSessao) {
  try {
    if (req.authUser && req.sessionRecord) return next();
    const token = readSessionToken(req);
    const session = await findActiveSession(token);
    if (!session) {
      return res.status(401).json({ message: 'Não autenticado.' });
    }

    const user = await Usuario.findOne({
      where: { ID_USUARIO: session.SEA_FK_USUARIO, USU_ATIVO: true },
    });
    const publicUser = await assertUserStillAllowed(user);
    if (!publicUser) {
      return res.status(401).json({ message: 'Não autenticado.' });
    }

    if (renovarSessao) {
      session.SEA_ULTIMA_ATIVIDADE = new Date();
      session.SEA_EXPIRA_EM = new Date(Date.now() + sessionDurationMs());
      await session.save();
    }

    req.user = publicUser;
    req.authUser = user;
    req.sessionRecord = session;
    return next();
  } catch (err) {
    if (err.dadosPublicos?.codigo === 'SEM_VINCULO') {
      return res.status(401).json({ ...err.dadosPublicos, message: err.message });
    }
    return res.status(401).json({ message: 'Não autenticado.' });
  }
}

const requireAuth = (req, res, next) => authenticate(req, res, next, true);
const requireAuthPassivo = (req, res, next) => authenticate(req, res, next, false);

function requireStaff(req, res, next) {
  if (!req.user || req.user.perfil === 'RESPONSAVEL') {
    return res.status(403).json({ message: 'Acesso restrito à equipe.' });
  }
  return next();
}

function requireAdmin(req, res, next) {
  if (!isAdmin(req.user)) {
    return res.status(403).json({ message: 'Acesso restrito ao administrador.' });
  }
  return next();
}

function requireMenu(...ids) {
  return function menuGuard(req, res, next) {
    if (hasMenu(req.user, ...ids)) return next();
    return res.status(403).json({ message: 'Acesso restrito a este menu.' });
  };
}

function requireMenuForDirigente(...ids) {
  const guard = requireMenu(...ids);
  return (req, res, next) => isDirigente(req.user) ? guard(req, res, next) : next();
}

function authorizationPath(req) {
  return req.path.toLowerCase().replace(/^\/api(?=\/)/, '').replace(/\/+$/, '');
}

module.exports = {
  requireAuth,
  requireAuthPassivo,
  requireStaff,
  requireAdmin,
  requireMenu,
  requireMenuForDirigente,
  authorizationPath,
};
