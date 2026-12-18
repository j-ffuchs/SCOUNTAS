const express = require('express');
const { requireMenu } = require('../middleware/requireAuth');
const { asyncRoute } = require('../services/httpError');
const { recordAudit } = require('../services/auditService');
const dashboard = require('../services/dashboardService');
const { hasManagementScope } = require('../services/accessPolicy');

const router = express.Router();

router.use(requireMenu('dashboard'), (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
router.get('/filtros', asyncRoute(async (req, res) => res.json(await dashboard.options(req.user))));
router.get('/resumo', asyncRoute(async (req, res) => res.json(await dashboard.summary(req.user, req.query))));
function requireSettings(req, res, next) {
  if (hasManagementScope(req.user, 'configuracoes')) return next();
  return res.status(403).json({ message: 'Acesso restrito às configurações.' });
}

router.get('/limites', requireSettings, asyncRoute(async (req, res) => res.json(await dashboard.readSettings())));
router.put('/limites', requireSettings, asyncRoute(async (req, res) => {
  const config = await dashboard.updateSettings(req.user, req.body);
  await recordAudit('DASHBOARD_LIMITES', req, req.user.id);
  res.json(config);
}));
router.get('/:recurso/:id', asyncRoute(async (req, res) => {
  res.json(await dashboard.detail(req.user, req.params.recurso, req.params.id, req.query));
}));
router.get('/:recurso', asyncRoute(async (req, res) => {
  res.json(await dashboard.list(req.user, req.params.recurso, req.query));
}));

module.exports = router;
