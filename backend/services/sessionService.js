const { Op } = require('sequelize');
const { SessaoAcesso } = require('../models');
const { generateToken, hashToken } = require('./tokenService');
const { clientIp, clientAgent } = require('./auditService');

function sessionDurationMs() {
  const hours = Number(process.env.SESSION_DURATION_HOURS || 168);
  return hours * 60 * 60 * 1000;
}

function cookieSecure() {
  return process.env.COOKIE_SECURE === 'true' || process.env.NODE_ENV === 'production';
}

function cookieName() {
  return cookieSecure() ? '__Host-sid' : 'sid';
}

function cookieOptions() {
  return {
    httpOnly: true,
    secure: cookieSecure(),
    sameSite: 'lax',
    path: '/',
    maxAge: sessionDurationMs(),
  };
}

function readSessionToken(req) {
  const cookies = req.cookies || {};
  return cookies[cookieName()] || cookies.sid || cookies['__Host-sid'] || null;
}

function setSessionCookie(res, token) {
  res.cookie(cookieName(), token, cookieOptions());
}

function clearSessionCookie(res) {
  res.clearCookie(cookieName(), {
    httpOnly: true,
    secure: cookieSecure(),
    sameSite: 'lax',
    path: '/',
  });
}

async function createSession(user, req) {
  const token = generateToken();
  const expiresAt = new Date(Date.now() + sessionDurationMs());
  const session = await SessaoAcesso.create({
    SEA_FK_USUARIO: user.ID_USUARIO,
    SEA_TOKEN_HASH: hashToken(token),
    SEA_EXPIRA_EM: expiresAt,
    SEA_ULTIMA_ATIVIDADE: new Date(),
    SEA_IP: clientIp(req),
    SEA_AGENTE: clientAgent(req),
  });
  return { token, session };
}

async function findActiveSession(token) {
  if (!token) return null;
  return SessaoAcesso.findOne({
    where: {
      SEA_TOKEN_HASH: hashToken(token),
      SEA_REVOGADA_EM: null,
      SEA_EXPIRA_EM: { [Op.gt]: new Date() },
    },
  });
}

async function revokeSession(session) {
  if (!session || session.SEA_REVOGADA_EM) return;
  await session.update({ SEA_REVOGADA_EM: new Date() });
}

async function revokeAllSessions(userId, exceptSessionId = null) {
  const where = { SEA_FK_USUARIO: userId, SEA_REVOGADA_EM: null };
  if (exceptSessionId) {
    where.ID_SESSAO_ACESSO = { [Op.ne]: exceptSessionId };
  }
  await SessaoAcesso.update({ SEA_REVOGADA_EM: new Date() }, { where });
}

function describeAgent(userAgent) {
  const ua = userAgent || '';
  let browser = 'Navegador';
  if (/Edg\//.test(ua)) browser = 'Edge';
  else if (/Chrome\//.test(ua)) browser = 'Chrome';
  else if (/Firefox\//.test(ua)) browser = 'Firefox';
  else if (/Safari\//.test(ua) && !/Chrome\//.test(ua)) browser = 'Safari';

  let os = 'Dispositivo';
  if (/Windows/.test(ua)) os = 'Windows';
  else if (/Android/.test(ua)) os = 'Android';
  else if (/iPhone|iPad/.test(ua)) os = 'iOS';
  else if (/Mac OS/.test(ua)) os = 'macOS';
  else if (/Linux/.test(ua)) os = 'Linux';

  return `${browser} / ${os}`;
}

module.exports = {
  cookieName,
  readSessionToken,
  setSessionCookie,
  clearSessionCookie,
  createSession,
  findActiveSession,
  revokeSession,
  revokeAllSessions,
  describeAgent,
  sessionDurationMs,
};
