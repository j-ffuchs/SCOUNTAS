const express = require('express');
const sequelize = require('../database');
const { requireAdmin, requireMenu } = require('../middleware/requireAuth');
const { MENUS_CAIXAS } = require('../constants/caixas');
const { asyncRoute, fail } = require('../services/httpError');
const { recordAudit } = require('../services/auditService');
const { validarArquivo, LIMITE } = require('../services/prestacaoContasAnexos');
const { linhas } = require('../services/caixaDados');
const docs = require('../services/caixaDocumentos');
const { opcoes, contextoAtividade, lerSegregacao } = require('../services/caixaOpcoes');
const doacoes = require('../services/caixaDoacoes');
const solicitacoes = require('../services/caixaSolicitacoes');
const transferencias = require('../services/caixaTransferencias');
const relatorios = require('../services/caixaRelatorios');

const router = express.Router();
const tiposArquivo = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];

function recurso(tipo, menus, service) {
  const rotas = express.Router();
  rotas.use(requireMenu(...menus));
  const scope = (req) => docs.acesso(tipo, req.user, req.query.modo === 'financeiro');
  rotas.get('/opcoes', asyncRoute(async (req, res) => res.json(await (tipo === 'SOLICITACAO' && req.query.atividadeId
    ? contextoAtividade(scope(req), req.query) : opcoes(scope(req), tipo)))));
  rotas.get('/', asyncRoute(async (req, res) => res.json(await docs.listar(scope(req), tipo))));
  if (service.simular) rotas.post('/simular', asyncRoute(async (req, res) => {
    scope(req);
    res.json(await service.simular(req.body ?? {}));
  }));
  rotas.post('/', requireMenu(menus[0]), asyncRoute(async (req, res) => {
    const op = await service.criar(scope(req), req.get('Idempotency-Key'), req.body ?? {});
    res.status(op.repetida ? 200 : 201).json(op);
  }));
  rotas.get('/:id', asyncRoute(async (req, res) => res.json(await docs.detalhar(scope(req), tipo, req.params.id))));
  rotas.get('/:id/recibos/:operacaoId', asyncRoute(async (req, res) => {
    relatorios.enviar(res, await relatorios.recibo({ operacao: req.params.operacaoId, documento: { scope: scope(req), tipo, id: req.params.id } }));
  }));
  rotas.post('/:id/acoes/:acao', asyncRoute(async (req, res) => {
    const resultado = await service.decidir(scope(req), req.params.id, req.params.acao, req.get('Idempotency-Key'), req.body ?? {});
    res.json(resultado);
  }));
  rotas.post('/:id/anexos', express.raw({ type: tiposArquivo, limit: LIMITE, inflate: false }), asyncRoute(async (req, res) => {
    const escopo = scope(req);
    const mime = req.get('Content-Type');
    let nome;
    try {
      nome = decodeURIComponent(req.get('X-Nome-Arquivo') || '');
    } catch {
      fail(400, 'Nome de arquivo inválido.');
    }
    nome = validarArquivo(nome, mime, req.body);
    const anexo = await sequelize.transaction(async (transaction) => {
      const doc = await docs.buscar(escopo, tipo, req.params.id, transaction, true);
      if (!docs.podeAnexar(escopo, doc)) {
        fail(409, 'A situação do documento impede a inclusão de anexos.');
      }
      const bind = { id: doc.id, nome, mime, conteudo: req.body, tamanho: req.body.length, usuario: req.user.id };
      const [repetido] = await linhas(`
        SELECT id, nome, tipo, tamanho, criado_em AS "criadoEm" FROM "CAIXAANEXO_ATIVO"
        WHERE documento_id = $id AND nome = $nome AND tipo = $mime AND conteudo = $conteudo
      `, bind, transaction);
      if (repetido) return repetido;
      const [total] = await linhas('SELECT COALESCE(sum(tamanho), 0)::int AS tamanho FROM "CAIXAANEXO" WHERE documento_id = $id',
        bind, transaction);
      if (total.tamanho + bind.tamanho > 4 * LIMITE) fail(413, 'Limite de 32 MB em comprovantes por documento.');
      const [gravado] = await linhas(`
        INSERT INTO "CAIXAANEXO" (documento_id, nome, tipo, tamanho, conteudo, usuario_id)
        VALUES ($id, $nome, $mime, $tamanho, $conteudo, $usuario)
        RETURNING id, nome, tipo, tamanho, criado_em AS "criadoEm"
      `, bind, transaction);
      return gravado;
    });
    res.status(201).json(anexo);
  }));
  if (tipo === 'SOLICITACAO') rotas.delete('/:id/anexos/:anexoId', requireMenu(menus[0]), asyncRoute(async (req, res) => {
    const escopo = scope(req);
    const anexoId = docs.idObrigatorio(req.params.anexoId, 'o comprovante');
    await sequelize.transaction(async (transaction) => {
      const doc = await docs.buscar(escopo, tipo, req.params.id, transaction, true);
      if (!docs.podeExcluirAnexo(escopo, doc)) fail(409, 'A situação da solicitação impede a exclusão de anexos.');
      const [anexo] = await linhas('SELECT id FROM "CAIXAANEXO" WHERE id = $anexoId AND documento_id = $id',
        { id: doc.id, anexoId }, transaction);
      if (!anexo) fail(404, 'Comprovante não encontrado.');
      await linhas(`
        INSERT INTO "CAIXAANEXOEXCLUSAO" (anexo_id, usuario_id) VALUES ($anexoId, $usuario)
        ON CONFLICT (anexo_id) DO NOTHING
      `, { anexoId, usuario: req.user.id }, transaction);
    });
    res.sendStatus(204);
  }));
  rotas.get('/:id/anexos/:anexoId', asyncRoute(async (req, res) => {
    const doc = await docs.buscar(scope(req), tipo, req.params.id);
    const anexoId = docs.idObrigatorio(req.params.anexoId, 'o comprovante');
    const [anexo] = await linhas(`
      SELECT nome, tipo, conteudo FROM "CAIXAANEXO_ATIVO" WHERE id = $anexoId AND documento_id = $id
    `, { anexoId, id: doc.id });
    if (!anexo) fail(404, 'Comprovante não encontrado.');
    res.attachment(anexo.nome).type(anexo.tipo).set('X-Content-Type-Options', 'nosniff').send(anexo.conteudo);
  }));
  rotas.use((err, req, res, next) => {
    if (!err.status || !err.type) return next(err);
    return res.status(err.status).json({ message: err.status === 413 ? 'Cada comprovante pode ter até 8 MB.' : 'Não foi possível ler o comprovante.' });
  });
  return rotas;
}

router.use('/doacoes', recurso('DOACAO', [MENUS_CAIXAS.DOACOES], doacoes));
router.use('/solicitacoes', recurso('SOLICITACAO', [MENUS_CAIXAS.SOLICITACOES, MENUS_CAIXAS.AUTORIZACAO], solicitacoes));
router.use('/transferencias', recurso('TRANSFERENCIA', [MENUS_CAIXAS.TRANSFERENCIAS], transferencias));
router.get('/segregacao', requireAdmin, asyncRoute(async (req, res) => res.json({ ativa: await lerSegregacao() })));
router.put('/segregacao', requireAdmin, asyncRoute(async (req, res) => {
  const ativa = req.body?.ativa;
  if (typeof ativa !== 'boolean') fail(400, 'Informe se a segregação de funções está ativa.');
  await sequelize.transaction(async (transaction) => {
    await linhas('SELECT pg_advisory_xact_lock(196631, 2)', {}, transaction);
    const anterior = await lerSegregacao(transaction);
    await linhas(`
      INSERT INTO "PARAMETRO" ("PAR_CHAVE", "PAR_VALOR") VALUES ($chave, $valor)
      ON CONFLICT ("PAR_CHAVE") DO UPDATE SET "PAR_VALOR" = EXCLUDED."PAR_VALOR"
    `, { chave: docs.parametroSegregacao, valor: String(ativa) }, transaction);
    if (ativa !== anterior) await recordAudit('CAIXA_SEGREGACAO', req, req.user.id, { transaction, dados: { anterior, ativa } });
  });
  res.json({ ativa });
}));

module.exports = router;
