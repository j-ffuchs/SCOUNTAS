const express = require('express');
const sequelize = require('../database');
const { requireMenu } = require('../middleware/requireAuth');
const { MENUS_CAIXAS } = require('../constants/caixas');
const { asyncRoute, fail } = require('../services/httpError');
const { linhas } = require('../services/caixaDados');
const { idObrigatorio } = require('../services/caixaDocumentos');
const { LIMITE, validarArquivo } = require('../services/prestacaoContasAnexos');
const service = require('../services/eventoContasService');
const dados = require('../services/eventoContasDados');
const relatorios = require('../services/caixaRelatorios');

const router = express.Router();
router.use(requireMenu(MENUS_CAIXAS.EVENTOS), (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
const ctx = (req) => service.acesso(req.user);
const id = (req) => idObrigatorio(req.params.id, 'a prestação');
const chave = (req) => req.get('Idempotency-Key');

router.get('/', asyncRoute(async (req, res) => res.json(await service.listar(ctx(req)))));
router.get('/opcoes', asyncRoute(async (req, res) => res.json(await service.opcoes(ctx(req)))));
router.get('/eventos/:eventoId/creditos', asyncRoute(async (req, res) => {
  res.json(await service.opcoesCreditos(ctx(req), idObrigatorio(req.params.eventoId, 'o evento')));
}));
router.post('/prever', asyncRoute(async (req, res) => res.json(await service.prever(ctx(req), req.body ?? {}))));
router.post('/', asyncRoute(async (req, res) => res.status(201).json(await service.gravar(ctx(req), null, req.body ?? {}, chave(req)))));
router.get('/:id', asyncRoute(async (req, res) => res.json(await service.detalhar(ctx(req), id(req)))));
router.get('/:id/demonstrativo', asyncRoute(async (req, res) => relatorios.enviar(res,
  await relatorios.relatorioPrestacao('evento', id(req), req.user, req.query.secaoId))));
router.get('/:id/recibos/:operacaoId', asyncRoute(async (req, res) => relatorios.enviar(res,
  await relatorios.relatorioPrestacao('evento', id(req), req.user, req.query.secaoId, req.params.operacaoId))));
router.put('/:id', asyncRoute(async (req, res) => res.json(await service.gravar(ctx(req), id(req), req.body ?? {}))));
router.post('/:id/acoes/:acao', asyncRoute(async (req, res) => {
  res.json(await service.agir(ctx(req), id(req), req.params.acao, req.body ?? {}, chave(req)));
}));

async function autorizarAnexos(scope, prestacaoId, transaction, editar = false) {
  const doc = await dados.buscar(scope, prestacaoId, transaction, editar);
  if (editar && ['CANCELADA', 'REJEITADA', 'ESTORNADA'].includes(doc.situacao)) fail(409, 'A situação impede a inclusão de comprovantes.');
  if (scope.financeiro) return;
  const conteudo = await dados.carregar(doc, transaction);
  if (!service.podeEditar(scope, doc, conteudo, await dados.catalogoCaixas(transaction))
    || (editar && doc.situacao !== 'RASCUNHO')) fail(403, 'Comprovantes disponíveis ao responsável autorizado ou à diretoria.');
}

router.post('/:id/anexos', express.raw({ type: ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'], limit: LIMITE, inflate: false }),
  asyncRoute(async (req, res) => {
    let nome;
    try { nome = decodeURIComponent(req.get('X-Nome-Arquivo') || ''); }
    catch { fail(400, 'Nome de arquivo inválido.'); }
    const tipo = req.get('Content-Type');
    const conteudo = req.body;
    nome = validarArquivo(nome, tipo, conteudo);
    const prestacao = id(req);
    const anexo = await sequelize.transaction(async (transaction) => {
      await autorizarAnexos(ctx(req), prestacao, transaction, true);
      const bind = { prestacao, usuario: req.user.id, nome, tipo, conteudo };
      const [repetido] = await linhas(`SELECT id, nome FROM "PRESTACAOEVENTOANEXO"
        WHERE prestacao_id = $prestacao AND nome = $nome AND tipo = $tipo AND conteudo = $conteudo`, bind, transaction);
      if (repetido) return repetido;
      const [tamanho] = await linhas(`SELECT COALESCE(sum(octet_length(conteudo)), 0)::int AS total
        FROM "PRESTACAOEVENTOANEXO" WHERE prestacao_id = $prestacao`, bind, transaction);
      if (tamanho.total + conteudo.length > 4 * LIMITE) fail(413, 'Limite de 32 MB em comprovantes por prestação.');
      const [gravado] = await linhas(`INSERT INTO "PRESTACAOEVENTOANEXO" (prestacao_id, usuario_id, nome, tipo, conteudo)
        VALUES ($prestacao, $usuario, $nome, $tipo, $conteudo) RETURNING id, nome`, bind, transaction);
      return gravado;
    });
    res.status(201).json(anexo);
  }));
router.get('/:id/anexos/:anexoId', asyncRoute(async (req, res) => {
  const prestacao = id(req);
  await autorizarAnexos(ctx(req), prestacao);
  const anexoId = idObrigatorio(req.params.anexoId, 'o comprovante');
  const [anexo] = await linhas(`SELECT nome, tipo, conteudo FROM "PRESTACAOEVENTOANEXO"
    WHERE id = $anexoId AND prestacao_id = $prestacao`, { anexoId, prestacao });
  if (!anexo) fail(404, 'Comprovante não encontrado.');
  res.attachment(anexo.nome).type(anexo.tipo).set('X-Content-Type-Options', 'nosniff').send(anexo.conteudo);
}));
router.use((err, req, res, next) => {
  if (!err.status) return next(err);
  return res.status(err.status).json({ message: err.status === 413 ? 'Cada comprovante pode ter até 8 MB.' : 'Não foi possível ler o arquivo.' });
});

module.exports = router;
