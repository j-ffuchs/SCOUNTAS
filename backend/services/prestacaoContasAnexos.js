const { PrestacaoAnexo, PrestacaoDespesa } = require('../models');
const { transacaoDeSolicitacoes } = require('./creditoService');
const { idOf } = require('./solicitacaoService');
const { fail } = require('./httpError');
const { texto } = require('./prestacaoContasCalculo');
const { lerDoc, carregarAtividade, exigirAcao, versaoDo, detalhar } = require('./prestacaoContasService');
const { registrar } = require('./prestacaoContasEventos');

const LIMITE = 8 * 1024 * 1024;
const leitor = {
  pdf: ['application/pdf', (b) => b.subarray(0, 5).equals(Buffer.from('%PDF-')) && b.subarray(-1024).includes('%%EOF')],
  png: ['image/png', (b) => b.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) && b.subarray(-8, -4).toString() === 'IEND'],
  jpg: ['image/jpeg', (b) => b.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex')) && b.subarray(-2).equals(Buffer.from('ffd9', 'hex'))],
  webp: ['image/webp', (b) => b.length >= 16 && b.subarray(0, 4).toString() === 'RIFF'
    && b.readUInt32LE(4) + 8 === b.length && b.subarray(8, 12).toString() === 'WEBP'],
};
leitor.jpeg = leitor.jpg;

function validarArquivo(nome, tipo, conteudo, limite = LIMITE) {
  const seguro = texto(nome, 'nome do arquivo', 180, true);
  if (/[\\/\x00-\x1f\x7f]/.test(seguro)) fail(400, 'Nome de arquivo inválido.');
  if (!Buffer.isBuffer(conteudo) || !conteudo.length) fail(400, 'Envie um arquivo válido.');
  if (conteudo.length > limite) fail(413, `Cada comprovante pode ter até ${limite / (1024 * 1024)} MB.`);
  const extensao = seguro.match(/\.([a-z0-9]+)$/i)?.[1].toLowerCase();
  const formato = Object.hasOwn(leitor, extensao) ? leitor[extensao] : null;
  if (!formato || formato[0] !== tipo || !formato[1](conteudo)) fail(400, 'Envie um PDF, PNG, JPEG ou WebP com conteúdo compatível.');
  return seguro;
}

async function alterar(id, anexoId, entrada, user) {
  await transacaoDeSolicitacoes(async (transaction) => {
    const doc = await lerDoc(id, user, transaction, versaoDo(entrada));
    const atividade = await carregarAtividade(doc.PCO_FK_ATIVIDADE, transaction);
    exigirAcao(user, doc, atividade, 'alterar');
    const docId = doc.ID_PRESTACAOCONTAS;
    const agora = new Date();
    let nome;
    if (anexoId == null) {
      nome = validarArquivo(entrada.nome, entrada.tipo, entrada.conteudo);
      const despesaId = entrada.despesaId ? idOf(entrada.despesaId, 'Despesa') : null;
      if (despesaId && !await PrestacaoDespesa.count({ where: { ID_PCD: despesaId, PCD_FK_PRESTACAO: docId }, transaction })) {
        fail(400, 'A despesa deve pertencer a esta prestação.');
      }
      const tamanho = (await PrestacaoAnexo.sum('PCA_TAMANHO', { where: { PCA_FK_PRESTACAO: docId }, transaction })) || 0;
      if (tamanho + entrada.conteudo.length > 32 * 1024 * 1024) fail(413, 'O total de comprovantes da prestação pode ter até 32 MB.');
      await PrestacaoAnexo.create({
        PCA_FK_PRESTACAO: docId, PCA_FK_DESPESA: despesaId, PCA_FK_USUARIO: user.id, PCA_NOME: nome,
        PCA_TIPO: entrada.tipo, PCA_TAMANHO: entrada.conteudo.length, PCA_CONTEUDO: entrada.conteudo, PCA_CRIADO_EM: agora,
      }, { transaction });
    } else {
      const anexo = await PrestacaoAnexo.findOne({
        attributes: ['ID_PCA', 'PCA_NOME'],
        where: { ID_PCA: idOf(anexoId, 'Comprovante'), PCA_FK_PRESTACAO: docId }, transaction,
      });
      if (!anexo) fail(404, 'Comprovante não encontrado.');
      nome = anexo.PCA_NOME;
      await anexo.destroy({ transaction });
    }
    await doc.update({ PCO_VERSAO: doc.PCO_VERSAO + 1, PCO_ALTERADA_EM: agora }, { transaction });
    await registrar(doc, user, anexoId == null ? 'ANEXO_INCLUIDO' : 'ANEXO_REMOVIDO', nome, transaction);
  });
  return detalhar(id, user, { modo: 'alterar' });
}

async function baixar(id, anexoId, user) {
  const doc = await lerDoc(id, user);
  const anexo = await PrestacaoAnexo.findOne({
    where: { ID_PCA: idOf(anexoId, 'Comprovante'), PCA_FK_PRESTACAO: doc.ID_PRESTACAOCONTAS },
  });
  if (!anexo) fail(404, 'Comprovante não encontrado.');
  return { nome: anexo.PCA_NOME, tipo: anexo.PCA_TIPO, conteudo: anexo.PCA_CONTEUDO };
}

module.exports = { LIMITE, alterar, baixar, validarArquivo };
