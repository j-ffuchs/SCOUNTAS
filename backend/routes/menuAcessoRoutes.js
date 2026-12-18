const express = require('express');
const { asyncRoute } = require('../services/httpError');
const { requireAdmin } = require('../middleware/requireAuth');
const {
  listarAlvos,
  lerAcesso,
  alterarAcesso,
} = require('../services/menuAcessoService');

const router = express.Router();
router.use('/menus', requireAdmin, (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

function alvo(body) {
  return {
    escopo: body.escopo,
    categoriaId: Number(body.categoriaId),
    associadoId: Number(body.associadoId),
    usuarioId: Number(body.usuarioId),
    menus: body.menus,
  };
}

router.get('/menus/alvos', asyncRoute(async (req, res) => {
  res.json(await listarAlvos());
}));

router.get('/menus/acesso', asyncRoute(async (req, res) => {
  res.json(await lerAcesso(alvo(req.query)));
}));

router.put('/menus/acesso', asyncRoute(async (req, res) => {
  res.json(await alterarAcesso(alvo(req.body), req, false));
}));

router.post('/menus/acesso/restaurar', asyncRoute(async (req, res) => {
  res.json(await alterarAcesso(alvo(req.body), req, true));
}));

module.exports = router;
