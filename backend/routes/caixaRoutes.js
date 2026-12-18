const express = require('express');
const { asyncRoute } = require('../services/httpError');
const { requireAdmin, requireMenu } = require('../middleware/requireAuth');
const { MENUS_CAIXAS } = require('../constants/caixas');
const consulta = require('../services/caixaConsulta');
const financeiro = require('../services/caixaService');
const relatorios = require('../services/caixaRelatorios');

const router = express.Router();
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
router.use(require('./caixaDocumentosRoutes'));
router.get('/', requireMenu(MENUS_CAIXAS.POSICAO), asyncRoute(async (req, res) => {
  res.json(await consulta.posicao(req.user, req.query));
}));
router.get('/opcoes', requireMenu(MENUS_CAIXAS.EXTRATO), asyncRoute(async (req, res) => {
  res.json(await consulta.opcoes(req.user));
}));
router.get('/indicadores', requireMenu(MENUS_CAIXAS.POSICAO), asyncRoute(async (req, res) => {
  res.json(await require('../services/caixaIndicadores').indicadores(req.user, req.query));
}));
router.get('/:id/extrato', requireMenu(MENUS_CAIXAS.EXTRATO), asyncRoute(async (req, res) => {
  res.json(await consulta.extrato(req.user, req.params.id, req.query));
}));
router.get('/:id/operacoes/:operacaoId', requireMenu(MENUS_CAIXAS.EXTRATO), asyncRoute(async (req, res) => {
  res.json(await consulta.operacao(req.user, req.params.id, req.params.operacaoId));
}));
router.get('/:id/operacoes/:operacaoId/recibo', requireMenu(MENUS_CAIXAS.EXTRATO), asyncRoute(async (req, res) => {
  relatorios.enviar(res, await relatorios.recibo({ user: req.user, caixaId: req.params.id, operacao: req.params.operacaoId }));
}));
router.post('/:id/saldo-inicial', requireMenu(MENUS_CAIXAS.POSICAO), requireAdmin, asyncRoute(async (req, res) => {
  const op = await financeiro.saldoInicial({
    user: req.user, caixaId: req.params.id, chave: req.get('Idempotency-Key'), body: req.body, req,
  });
  res.status(op.repetida ? 200 : 201).json(op);
}));

module.exports = router;
