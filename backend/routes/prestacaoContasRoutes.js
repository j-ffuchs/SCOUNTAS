const express = require('express');
const { requireMenu } = require('../middleware/requireAuth');
const { asyncRoute, fail } = require('../services/httpError');
const docs = require('../services/prestacaoContasService');
const anexos = require('../services/prestacaoContasAnexos');
const pdf = require('../services/prestacaoContasPdf');
const { MENU } = require('../services/prestacaoContasPolitica');
const relatorios = require('../services/caixaRelatorios');

const router = express.Router();
router.use(requireMenu(MENU), (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

function arquivo(res, { nome, tipo, conteudo }, inline = false) {
  res.attachment(nome);
  if (inline) res.set('Content-Disposition', res.get('Content-Disposition').replace(/^attachment/, 'inline'));
  res.set({ 'Content-Type': tipo, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'" });
  res.send(conteudo);
}

router.get('/', asyncRoute(async (req, res) => res.json(await docs.listar(req.user, req.query))));
router.get('/opcoes', asyncRoute(async (req, res) => res.json(await docs.opcoes(req.user))));
router.get('/indicadores', asyncRoute(async (req, res) => res.json(await docs.indicadores(req.user))));
router.get('/atividades/:id/participantes', asyncRoute(async (req, res) => res.json(await docs.novo(req.params.id, req.user))));
router.get('/atividades/:id/convidados', asyncRoute(async (req, res) => res.json(await docs.convidados(req.params.id, req.user, req.query.busca))));
router.post('/atividades/:id/prever-rateio', asyncRoute(async (req, res) => res.json(await docs.preverRateio(null, req.body ?? {}, req.user, req.params.id))));
router.post('/categorias', asyncRoute(async (req, res) => {
  await docs.categoria(null, req.body, req.user);
  res.sendStatus(201);
}));
router.put('/categorias/:id', asyncRoute(async (req, res) => {
  await docs.categoria(req.params.id, req.body, req.user);
  res.sendStatus(204);
}));
router.post('/', asyncRoute(async (req, res) => res.status(201).json(await docs.gravar(null, req.body, req.user))));
router.get('/:id', asyncRoute(async (req, res) => res.json(await docs.detalhar(req.params.id, req.user, { modo: req.query.modo }))));
router.put('/:id', asyncRoute(async (req, res) => res.json(await docs.gravar(req.params.id, req.body, req.user))));
router.get('/:id/historico', asyncRoute(async (req, res) => res.json(await docs.historico(req.params.id, req.user))));
router.post('/:id/prever-rateio', asyncRoute(async (req, res) => res.json(await docs.preverRateio(req.params.id, req.body ?? {}, req.user))));
router.get('/:id/pdf', asyncRoute(async (req, res) => arquivo(res, await pdf.gerar(req.params.id, req.user))));
router.get('/:id/demonstrativo', asyncRoute(async (req, res) => relatorios.enviar(res,
  await relatorios.relatorioPrestacao('atividade', req.params.id, req.user, req.query.secaoId))));
router.get('/:id/recibos/:operacaoId', asyncRoute(async (req, res) => relatorios.enviar(res,
  await relatorios.relatorioPrestacao('atividade', req.params.id, req.user, req.query.secaoId, req.params.operacaoId))));
router.get('/:id/anexos/:anexoId', asyncRoute(async (req, res) => {
  arquivo(res, await anexos.baixar(req.params.id, req.params.anexoId, req.user), req.query.visualizar === '1');
}));
router.post('/:id/anexos', express.raw({ type: ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'], limit: anexos.LIMITE, inflate: false }),
  asyncRoute(async (req, res) => {
    let nome;
    try {
      nome = decodeURIComponent(req.get('X-Nome-Arquivo') || '');
    } catch {
      fail(400, 'Nome de arquivo inválido.');
    }
    res.status(201).json(await anexos.alterar(req.params.id, null, {
      ...req.query, nome, tipo: req.get('Content-Type'), conteudo: req.body,
    }, req.user));
  }));
router.delete('/:id/anexos/:anexoId', asyncRoute(async (req, res) => {
  res.json(await anexos.alterar(req.params.id, req.params.anexoId, req.query, req.user));
}));
router.post('/:id/acoes/:acao', asyncRoute(async (req, res) => res.json(
  await docs.mudarSituacao(req.params.id, req.params.acao,
    { ...req.body, chave: req.get('Idempotency-Key') ?? req.body?.chave }, req.user),
)));
router.use((err, req, res, next) => {
  if (!err.status) return next(err);
  return res.status(err.status).json({ message: err.status === 413 ? 'Cada comprovante pode ter até 8 MB.' : 'Não foi possível ler o arquivo enviado.' });
});

module.exports = router;
