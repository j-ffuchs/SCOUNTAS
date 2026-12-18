const express = require('express');
const { requireStaff, requireMenu } = require('../middleware/requireAuth');
const { asyncRoute } = require('../services/httpError');
const consulta = require('../services/consultaHistoricoAssociado');

const router = express.Router();
router.use(requireStaff, requireMenu('historico-associado'), (req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});

router.get('/associados', asyncRoute(async (req, res) => {
  res.json(await consulta.listarAssociados(req.query, req.user));
}));
router.get('/sessoes', asyncRoute(async (req, res) => {
  res.json(await consulta.listarSessoes(req.user));
}));
router.get('/associados/:id/resumo', asyncRoute(async (req, res) => {
  res.json(await consulta.consultarResumo(req.params.id, req.user));
}));
router.get('/associados/:id/ocorrencias', asyncRoute(async (req, res) => {
  res.json(await consulta.listarOcorrencias(req.params.id, req.query, req.user));
}));
router.get('/associados/:id/operadores', asyncRoute(async (req, res) => {
  res.json(await consulta.listarOperadores(req.params.id, req.user));
}));
router.get('/associados/:id/exportacao', asyncRoute(async (req, res) => {
  res.json(await consulta.consultarExportacao(req.params.id, req.query, req.user));
}));

module.exports = router;
