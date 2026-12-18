const { createHash } = require('node:crypto');
const { execFile } = require('node:child_process');
const { mkdtemp, writeFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { promisify } = require('node:util');
const { PDFDocument, PDFSignature, PDFArray, PDFDict, PDFHexString, PDFName, PDFNumber,
  PDFRawStream, decodePDFRawStream } = require('pdf-lib');
const { fail } = require('./httpError');

const executar = promisify(execFile);
const nome = PDFName.of;
const acoesAtivas = new Set(['/JavaScript', '/Launch', '/SubmitForm', '/ImportData', '/Rendition', '/RichMediaExecute']);

function verificarAcoes(objeto) {
  if (objeto instanceof PDFRawStream) verificarAcoes(objeto.dict);
  if (objeto instanceof PDFArray) objeto.asArray().forEach(verificarAcoes);
  if (!(objeto instanceof PDFDict)) return;
  if (objeto.has(nome('JS')) || objeto.has(nome('EmbeddedFiles')) || acoesAtivas.has(String(objeto.get(nome('S'))))) {
    fail(422, 'O PDF contém ações automáticas ou arquivos incorporados. Gere uma via sem conteúdo ativo.');
  }
  objeto.entries().forEach(([, valor]) => verificarAcoes(valor));
}

function assinatura(campo, bytes) {
  const valor = campo.acroField.dict.lookupMaybe(nome('V'), PDFDict);
  if (!valor || String(valor.get(nome('Type'))) === '/DocTimeStamp') return null;
  const intervalo = valor.lookupMaybe(nome('ByteRange'), PDFArray)?.asArray();
  const conteudo = valor.lookupMaybe(nome('Contents'), PDFHexString);
  const [inicio, separador, fim, tamanho] = (intervalo || []).map((n) => n instanceof PDFNumber ? n.asNumber() : NaN);
  if (intervalo?.length !== 4 || !intervalo.every((n) => n instanceof PDFNumber && Number.isSafeInteger(n.asNumber()))
      || inicio !== 0 || separador <= 0 || fim <= separador || tamanho <= 0 || fim + tamanho > bytes.length
      || !conteudo || !/^<[\da-f\s]+>$/i.test(bytes.toString('latin1', separador, fim))
      || bytes.toString('latin1', separador + 1, fim - 1).replace(/\s/g, '').toUpperCase() !== conteudo.asString().replace(/\s/g, '').toUpperCase()
      || !/%%EOF[\x00\t\n\f\r ]*$/.test(bytes.toString('latin1', Math.max(fim, fim + tamanho - 64), fim + tamanho))) {
    fail(422, 'O PDF contém uma assinatura digital com intervalo de bytes inválido. Corrija a via assinada.');
  }
  const der = Buffer.from(conteudo.asBytes());
  if (der[0] !== 0x30) fail(422, 'O PDF contém dados de assinatura digital inválidos. Corrija a via assinada.');
  const id = createHash('sha256').update(bytes.subarray(0, fim + tamanho)).digest('hex');
  return { id, fimAssinado: fim + tamanho, campo: campo.getName(), subfiltro: String(valor.get(nome('SubFilter'))),
    der, partes: [bytes.subarray(0, separador), bytes.subarray(fim, fim + tamanho)] };
}

function conteudoDasPaginas(documento) {
  return documento.getPages().map((pagina) => {
    const conteudo = pagina.node.Contents();
    const streams = conteudo instanceof PDFArray ? conteudo.asArray() : conteudo ? [conteudo] : [];
    return streams.map((ref) => createHash('sha256')
      .update(decodePDFRawStream(documento.context.lookup(ref, PDFRawStream)).decode()).digest('hex')).join(':');
  });
}

async function inspecionar(bytes) {
  try {
    const documento = await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: true });
    documento.context.enumerateIndirectObjects().forEach(([, objeto]) => verificarAcoes(objeto));
    const assinaturas = documento.getForm().getFields().filter((campo) => campo instanceof PDFSignature)
      .map((campo) => assinatura(campo, bytes)).filter(Boolean);
    return { documento, assinaturas };
  } catch (erro) {
    if (erro.status) throw erro;
    fail(422, 'O PDF ou seus campos de assinatura não puderam ser verificados.');
  }
}

async function verificarCms(assinaturas, executavel) {
  const pasta = await mkdtemp(join(tmpdir(), 'scountas-cms-'));
  try {
    const assinatura = join(pasta, 'assinatura.der');
    const dados = join(pasta, 'revisao.pdf');
    for (const { der, partes } of assinaturas) {
      await Promise.all([writeFile(assinatura, der), writeFile(dados, Buffer.concat(partes))]);
      try {
        await executar(executavel, ['cms', '-verify', '-binary', '-inform', 'DER', '-noverify',
          '-in', assinatura, '-content', dados, '-out', join(pasta, 'verificado.pdf')], { timeout: 10000, windowsHide: true });
      } catch (erro) {
        if (typeof erro.code !== 'number') fail(503, 'O verificador de assinaturas digitais está indisponível.');
        fail(422, 'A verificação criptográfica dos bytes assinados falhou. Corrija a assinatura digital.');
      }
    }
  } finally {
    await rm(pasta, { recursive: true, force: true });
  }
}

async function verificarContinuidade(base, novo, validacaoExterna, assinaturaDeRevisaoAnterior) {
  const anterior = await inspecionar(base);
  const atual = await inspecionar(novo);
  if (anterior.documento.getPageCount() !== atual.documento.getPageCount()) {
    fail(422, 'O PDF enviado tem uma quantidade de páginas diferente da via usada para assinatura.');
  }
  if (anterior.assinaturas.some((a) => !atual.assinaturas.some((b) => a.id === b.id && a.campo === b.campo))) {
    fail(422, 'Uma assinatura digital da via anterior foi removida ou sua revisão assinada foi alterada.');
  }
  if (!atual.assinaturas.length) return 'MANUAL';
  const novas = atual.assinaturas.filter((a) => !anterior.assinaturas.some((b) => a.id === b.id));
  if (!novas.length) {
    fail(422, 'A via enviada não acrescenta uma assinatura digital.');
  }
  if (await assinaturaDeRevisaoAnterior?.(novas)) fail(422, 'A via contém assinatura digital arquivada em outra revisão. Assine a via atual.');
  try {
    if (conteudoDasPaginas(anterior.documento).join('|') !== conteudoDasPaginas(atual.documento).join('|')) {
      fail(422, 'O conteúdo das páginas mudou. Envie a via assinada sem editar o documento.');
    }
  } catch (erro) {
    if (erro.status) throw erro;
    // Alguns filtros de compressão exigem revisão visual no validador externo.
  }
  const executavel = process.env.AAE_OPENSSL;
  const cms = atual.assinaturas.filter(({ subfiltro }) => ['/adbe.pkcs7.detached', '/ETSI.CAdES.detached'].includes(subfiltro));
  if (executavel && cms.length) await verificarCms(cms, executavel);
  if (validacaoExterna !== true) fail(422, 'Confira todas as assinaturas digitais no VALIDAR do ITI e confirme o resultado antes de anexar.');
  return executavel && cms.length === atual.assinaturas.length ? 'CMS_E_CONFERENCIA_EXTERNA' : 'CONFERENCIA_EXTERNA';
}

module.exports = { verificarContinuidade };
