const { asyncRoute, fail } = require('../services/httpError');
const { recordAudit } = require('../services/auditService');
const documentos = require('../services/solicitacaoService');
const { consultarReciboAssociado, consultarRecibos } = require('../services/reciboCreditoService');
const { gerarArquivos } = require('../services/reciboCreditoPdf');

module.exports = function downloadRecibosCredito({ financeiro = false } = {}) {
  return asyncRoute(async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const doc = await documentos.detalhar(req.params.id, req.user, financeiro);
    const individual = req.params.associadoId !== undefined;
    const recibos = individual ? [await consultarReciboAssociado(doc, Number(req.params.associadoId))]
      : await consultarRecibos(doc);
    if (!recibos.length) return res.status(204).end();
    const arquivo = await gerarArquivos(doc, recibos);
    if (individual && (!Buffer.isBuffer(arquivo.conteudo) || arquivo.conteudo.toString('ascii', 0, 5) !== '%PDF-')) {
      fail(500, 'Não foi possível obter um arquivo PDF válido para este recibo.');
    }
    await recordAudit(`RECIBOS_CREDITO_DOWNLOAD ${doc.id}`, req, req.user.id, {
      dados: {
        baixaId: doc.baixaId, estornoId: doc.estornoId ?? null, quantidade: recibos.length,
        ...(individual && { associadoId: recibos[0].RCC_FK_ASSOCIADO }),
      },
    });
    res.type(arquivo.tipo).attachment(arquivo.nome).send(arquivo.conteudo);
  });
};
