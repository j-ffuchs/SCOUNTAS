const express = require('express');
const { asyncRoute } = require('../services/httpError');
const { requireMenu, authorizationPath } = require('../middleware/requireAuth');
const { recordAudit } = require('../services/auditService');
const baixa = require('../services/baixaService');
const documentos = require('../services/solicitacaoService');
const downloadRecibosCredito = require('./downloadRecibosCredito');

const decisao = (req) => ({
  unitario: req.body?.formato !== 'documento', usuarioId: req.user.id, motivo: req.body?.motivo, user: req.user,
});

const router = express.Router();

router.use((req, res, next) => {
  const path = authorizationPath(req);
  if (path === '/baixas' || path.startsWith('/baixas/')) return requireMenu('baixas')(req, res, next);
  return next();
});

router.get('/baixas/solicitacoes', asyncRoute(async (req, res) => {
  if (req.query.formato === 'documento') return res.json(await documentos.listar(req.query, req.user, { financeiro: true }));
  res.json(await baixa.listarSolicitacoes(req.query, req.user));
}));

router.get('/baixas/solicitacoes/:id', asyncRoute(async (req, res) => {
  res.json(await documentos.detalhar(req.params.id, req.user, true));
}));

router.get('/baixas/solicitacoes/:id/recibos', downloadRecibosCredito({ financeiro: true }));
router.get('/baixas/solicitacoes/:id/recibos/:associadoId', downloadRecibosCredito({ financeiro: true }));

router.get('/baixas', asyncRoute(async (req, res) => {
  res.json(await baixa.listarBaixas(req.query, req.user));
}));

router.get('/baixas/:id', asyncRoute(async (req, res) => {
  res.json(await baixa.detalhar(Number(req.params.id), req.user));
}));

router.post('/baixas/autorizar', asyncRoute(async (req, res) => {
  const total = await baixa.autorizar(req.body?.ids, decisao(req));
  await recordAudit(`BAIXA_AUTORIZAR ${total}`, req, req.user.id);
  res.json({ total });
}));

router.post('/baixas/rejeitar', asyncRoute(async (req, res) => {
  const total = await baixa.rejeitar(req.body?.ids, decisao(req));
  await recordAudit(`BAIXA_REJEITAR ${total}`, req, req.user.id);
  res.json({ total });
}));

router.post('/baixas/reabrir', asyncRoute(async (req, res) => {
  const total = await baixa.reabrir(req.body?.ids, decisao(req));
  await recordAudit(`BAIXA_REABRIR ${total}`, req, req.user.id);
  res.json({ total });
}));

router.post('/baixas/cancelar', asyncRoute(async (req, res) => {
  const total = await baixa.cancelar(req.body?.ids, decisao(req));
  await recordAudit(`BAIXA_CANCELAR ${total}`, req, req.user.id);
  res.json({ total });
}));

router.post('/baixas', asyncRoute(async (req, res) => {
  const detalhe = await baixa.baixar({
    unitario: req.body.formato !== 'documento',
    solicitacaoIds: req.body.solicitacaoIds,
    data: req.body.data,
    observacao: req.body.observacao,
    usuarioId: req.user.id,
    user: req.user,
  });
  await recordAudit(`BAIXA ${detalhe.id}`, req, req.user.id);
  res.status(201).json(detalhe);
}));

router.post('/baixas/:id/estornar', asyncRoute(async (req, res) => {
  const detalhe = await baixa.estornar({
    baixaId: Number(req.params.id),
    observacao: req.body.observacao,
    usuarioId: req.user.id,
    user: req.user,
  });
  await recordAudit(`BAIXA_ESTORNO ${detalhe.id}`, req, req.user.id);
  res.status(201).json(detalhe);
}));

module.exports = router;
