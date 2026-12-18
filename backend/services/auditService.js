const { Auditoria } = require('../models');

function clientIp(req) {
  return String(req.ip || '').slice(0, 64) || null;
}

function clientAgent(req) {
  return String(req.get('user-agent') || '').slice(0, 255) || null;
}

async function recordAudit(action, req, userId = null, { transaction, dados } = {}) {
  try {
    await Auditoria.create({
      AUD_ACAO: action,
      AUD_FK_USUARIO: userId,
      AUD_IP: clientIp(req),
      AUD_AGENTE: clientAgent(req),
      AUD_DADOS: dados,
    }, { transaction });
  } catch (err) {
    if (transaction) throw err;
    console.error('Falha ao registrar auditoria:', action);
  }
}

module.exports = {
  clientIp,
  clientAgent,
  recordAudit,
};
