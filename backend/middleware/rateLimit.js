const rateLimit = require('express-rate-limit');
const { ipKeyGenerator } = require('express-rate-limit');

function clientKey(req) {
  const ip = ipKeyGenerator(req.ip || '');
  const inscricao = String((req.body && req.body.inscricao) || '').trim().toUpperCase();
  return `${ip}|${inscricao}`;
}

const loginLimiter = rateLimit({
  windowMs: Number(process.env.LOGIN_WINDOW_MS || 15 * 60 * 1000),
  limit: Number(process.env.LOGIN_RATE_MAX || 8),
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  keyGenerator: clientKey,
  message: { message: 'Muitas tentativas. Tente novamente mais tarde.' },
});

module.exports = {
  loginLimiter,
};
