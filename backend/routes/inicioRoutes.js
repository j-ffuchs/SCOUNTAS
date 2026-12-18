const express = require('express');
const { asyncRoute } = require('../services/httpError');
const { resumoInicio } = require('../services/inicioService');

const router = express.Router();

router.get('/resumo', asyncRoute(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(await resumoInicio(req.user));
}));

module.exports = router;
