const express = require('express');
const { requireAuth, requireAuthPassivo, requireMenu } = require('../middleware/requireAuth');
const { isDirigente, hasMenu } = require('../services/accessPolicy');
const { asyncRoute } = require('../services/httpError');
const notificacoes = require('../services/notificacaoCreditoService');
const autorizacoes = require('../services/autorizacaoNotificacoes');

const router = express.Router();
const chefeId = ({ user }) => (!isDirigente(user) || hasMenu(user, 'solicitacoes', 'solicitacoes-ramo')) ? user.associadoId : null;
const contaId = ({ user }) => hasMenu(user, 'prestacao-contas', 'caixas-solicitacoes', 'caixas-autorizacao',
  'atividades', 'caixas-extrato', 'caixas-doacoes', 'caixas-prestacao-eventos', 'autorizacoes-atividades') ? user.id : null;
function requireHistorico(req, res, next) {
  if (!isDirigente(req.user) || chefeId(req) || contaId(req)) return next();
  return res.status(403).json({ message: 'Acesso restrito a este menu.' });
}

router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

router.get('/pendencias', requireAuthPassivo, requireMenu('baixas'), asyncRoute(async (req, res) => {
  res.json(await notificacoes.pendencias(req.user));
}));

router.get('/nao-lidas', requireAuthPassivo, requireHistorico, asyncRoute(async (req, res) => {
  await notificacoes.notificarVencimentosCaixa(req.user);
  await autorizacoes.notificarPrazos(req.user);
  res.json({ total: await notificacoes.contarNaoLidas(chefeId(req), contaId(req), req.user) });
}));

router.get('/', requireAuth, requireHistorico, asyncRoute(async (req, res) => {
  res.json(await notificacoes.listar(chefeId(req), req.query.antesDe, contaId(req), req.user));
}));

router.put('/lidas', requireAuth, requireHistorico, asyncRoute(async (req, res) => {
  await notificacoes.marcarTodasLidas(chefeId(req), contaId(req), req.user);
  res.sendStatus(204);
}));

router.put('/:id/lida', requireAuth, requireHistorico, asyncRoute(async (req, res) => {
  await notificacoes.marcarLida(chefeId(req), req.params.id, contaId(req), req.user);
  res.sendStatus(204);
}));

module.exports = router;
