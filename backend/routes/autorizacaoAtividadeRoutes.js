const express = require('express');
const { requireMenu } = require('../middleware/requireAuth');
const { asyncRoute, fail } = require('../services/httpError');
const { hasManagementScope, isAdmin } = require('../services/accessPolicy');
const config = require('../services/autorizacaoConfiguracao');
const cadastro = require('../services/autorizacaoAtividadeService');
const documentos = require('../services/autorizacaoDocumentos');
const { avaliar } = require('../services/autorizacaoObrigatoriedade');
const { atividadeVinculavel, criterios, idObrigatorio } = require('../services/autorizacaoDados');
const { municipios } = require('../services/municipiosIbge');
const integracao = require('../services/autorizacaoIntegracaoAtividade');
const { diagnosticar } = require('../services/autorizacaoDiagnostico');

const router = express.Router();
const semCache = (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); };

router.use(semCache, requireMenu(config.MENU));
router.get('/', asyncRoute(async (req, res) => res.json(await cadastro.listar(req.user, req.query))));
router.get('/pendencias-ajustes', asyncRoute(async (req, res) => {
  const pendencias = await cadastro.listar(req.user, { apenasAjustes: '1', minhasPendencias: '1' });
  const devolvidas = pendencias.filter((doc) => doc.situacao === 'DEVOLVIDA_PARA_AJUSTES').length;
  res.json({ devolvidas, reenviadas: pendencias.length - devolvidas });
}));
router.get('/diagnostico', asyncRoute(async (req, res) => {
  if (!isAdmin(req.user)) fail(403, 'Diagnóstico disponível apenas para ADMIN.');
  res.json(await diagnosticar());
}));
router.get('/opcoes', asyncRoute(async (req, res) => res.json(await cadastro.opcoes(req.user))));
router.get('/candidatos', asyncRoute(async (req, res) => res.json(await cadastro.candidatos(req.user, req.query))));
router.get('/secoes-participantes', asyncRoute(async (req, res) =>
  res.json(await cadastro.opcoesParticipantes(req.user, req.query))));
router.get('/secoes-participantes/:secaoId/jovens', asyncRoute(async (req, res) =>
  res.json(await cadastro.opcoesParticipantes(req.user, { ...req.query, secaoId: req.params.secaoId }, true))));
router.get('/atividades/:id/participantes', asyncRoute(async (req, res) =>
  res.json(await integracao.participantes(req.params.id, req.user, req.query))));
router.get('/atividades/:id', asyncRoute(async (req, res) => {
  const ctx = await cadastro.contexto(req.user);
  if (!ctx.alcance.criar) fail(403, 'Ação restrita à chefia ou gestão.');
  const atividade = await atividadeVinculavel(idObrigatorio(req.params.id, 'a atividade'), null, ctx.user, ctx.alcance);
  res.json({ ...atividade, secoes: ctx.alcance.gestao ? atividade.secoes : [] });
}));
router.post('/avaliar', asyncRoute(async (req, res) => {
  const ctx = await cadastro.contexto(req.user);
  const body = req.body || {};
  res.json(avaliar(criterios(body), ctx.config));
}));
router.post('/', asyncRoute(async (req, res) => res.status(201).json(await cadastro.gravar(null, req.body || {}, req))));
router.get('/:id', asyncRoute(async (req, res) => res.json(await cadastro.detalhar(req.params.id, req.user))));
router.put('/:id', asyncRoute(async (req, res) => res.json(await cadastro.gravar(req.params.id, req.body || {}, req))));
router.delete('/:id', asyncRoute(async (req, res) => {
  await cadastro.excluir(req.params.id, Number(req.query.versao), req);
  res.sendStatus(204);
}));
router.get('/:id/historico', asyncRoute(async (req, res) => res.json(await cadastro.historico(req.params.id, req.user))));
function enviarPdf(req, res, arquivo) {
  res.attachment(arquivo.nome);
  if (req.query.visualizar === '1') res.set('Content-Disposition', res.get('Content-Disposition').replace(/^attachment/, 'inline'));
  res.set({ 'Content-Type': arquivo.tipo, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'" });
  res.send(arquivo.conteudo);
}
router.get('/:id/pdf/versao/:documentoId', asyncRoute(async (req, res) => {
  enviarPdf(req, res, await documentos.baixarVersao(req.params.id, req.params.documentoId, req.user));
}));
router.get('/:id/pdf/:tipo', asyncRoute(async (req, res) => {
  enviarPdf(req, res, await documentos.baixar(req.params.id, req.params.tipo, req.user));
}));
router.post('/:id/pdf/assinado',
  express.raw({ type: 'application/pdf', limit: config.LIMITE_MAXIMO_MB * 1024 * 1024, inflate: false }),
  asyncRoute(async (req, res) => {
    let nome;
    try {
      nome = decodeURIComponent(req.get('X-Nome-Arquivo') || '');
    } catch {
      fail(400, 'Nome de arquivo inválido.');
    }
    res.json(await documentos.modificarPdf(req.params.id, { nome, tipo: req.get('Content-Type'), conteudo: req.body,
      versao: Number(req.query.versao), originalId: Number(req.query.originalId), baseId: Number(req.query.baseId),
      motivo: req.query.motivo, confirmado: req.query.confirmado === '1', assinaturaPropria: req.query.assinaturaPropria === '1',
      integridadeConfirmada: req.query.integridadeConfirmada === '1', validacaoExterna: req.query.validacaoExterna === '1' }, req));
  }));
router.delete('/:id/pdf/assinado', asyncRoute(async (req, res) => {
  res.json(await documentos.modificarPdf(req.params.id, req.body || {}, req, true));
}));
router.post('/:id/acoes/:acao', asyncRoute(async (req, res) => {
  res.json(await documentos.operar(req.params.id, req.params.acao, req.body || {}, req));
}));
router.use((err, req, res, next) => {
  if (!err.status) return next(err);
  return res.status(err.status).json({ message: err.status === 413
    ? `Cada PDF pode ter até ${config.LIMITE_MAXIMO_MB} MB.` : 'Não foi possível ler o PDF enviado.' });
});

const configuracoes = express.Router();
configuracoes.use(semCache, requireMenu('configuracoes'));
configuracoes.get('/', asyncRoute(async (req, res) => {
  if (!hasManagementScope(req.user, 'configuracoes')) fail(403, 'Acesso restrito à gestão.');
  const [valores, pessoas] = await Promise.all([config.ler(), config.dirigentes()]);
  res.json({ valores, pessoas, limiteMaximoMb: config.LIMITE_MAXIMO_MB });
}));
configuracoes.put('/', asyncRoute(async (req, res) => res.json(await config.salvar(req.body || {}, req, req.query.secao))));

const listarMunicipios = [requireMenu(config.MENU, 'atividades', 'configuracoes'), (req, res) => res.json(municipios)];
module.exports = { router, configuracoes, listarMunicipios };
