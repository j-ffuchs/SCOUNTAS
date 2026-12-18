const express = require('express');
const { UsuarioPreferenciaGrid } = require('../models');
const { asyncRoute, fail } = require('../services/httpError');
const { createGridPreferencesService, validateGridId, validatePayload } = require('../services/gridPreferences');

const router = express.Router();
const preferences = createGridPreferencesService(UsuarioPreferenciaGrid);

router.use('/:gridId', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  // A sessão determina o proprietário. O cabeçalho detecta troca de conta
  // enquanto uma requisição de uma tela anterior ainda estava na fila.
  if (req.get('X-Grid-User') !== undefined && req.get('X-Grid-User') !== String(req.user.id)) {
    return res.status(403).json({ message: 'O usuário da sessão mudou.' });
  }
  return next();
});

router.get('/:gridId', asyncRoute(async (req, res) => {
  validateGridId(req.params.gridId);
  res.json(await preferences.load(req.user.id, req.params.gridId));
}));

router.put('/:gridId', express.json({ limit: '64kb' }), asyncRoute(async (req, res) => {
  validateGridId(req.params.gridId);
  if (!req.is('application/json')) fail(415, 'Envie as preferências em JSON.');
  validatePayload(req.body);
  res.json(await preferences.save(req.user.id, req.params.gridId, req.body));
}));

router.use((error, req, res, next) => {
  if (error.type === 'entity.too.large') return res.status(413).json({ message: 'Preferências da grade excedem 64 KiB.' });
  if (error.type === 'entity.parse.failed') return res.status(400).json({ message: 'JSON inválido.' });
  return next(error);
});

module.exports = router;
