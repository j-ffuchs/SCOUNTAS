const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { mkdtemp, readFile, writeFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { PDFDocument, PDFHexString, PDFName, PDFString } = require('pdf-lib');
const { verificarContinuidade } = require('../services/autorizacaoIntegridadePdf');

const espacoAssinatura = '0'.repeat(8192);

async function via({ assinatura = false, editar = false } = {}) {
  const pdf = await PDFDocument.create();
  pdf.addPage().drawText(editar ? 'Local alterado' : 'Local aprovado');
  if (assinatura) {
    const { context } = pdf;
    const assinaturaRef = context.register(context.obj({ Type: 'Sig', Filter: 'Adobe.PPKLite',
      SubFilter: 'adbe.pkcs7.detached', ByteRange: [0, 111111111, 222222222, 333333333], Contents: PDFHexString.of(espacoAssinatura) }));
    const campo = context.register(context.obj({ FT: 'Sig', T: PDFString.of('Chefia'), V: assinaturaRef }));
    pdf.catalog.set(PDFName.of('AcroForm'), context.register(context.obj({ Fields: [campo] })));
  }
  return Buffer.from(await pdf.save({ useObjectStreams: false }));
}

test('bloqueia intervalo de bytes inválido antes de considerar a declaração manual', async () => {
  await assert.rejects(verificarContinuidade(await via(), await via({ assinatura: true }), true), /intervalo de bytes inválido/);
});

test('preserva assinatura digital, compara o conteúdo e rejeita CMS adulterado', {
  skip: !process.env.AAE_OPENSSL && 'Informe AAE_OPENSSL para executar o teste com certificado sintético.',
}, async (t) => {
  const pasta = await mkdtemp(join(tmpdir(), 'scountas-cms-teste-'));
  t.after(() => rm(pasta, { recursive: true, force: true }));
  const chave = join(pasta, 'chave.pem');
  const certificado = join(pasta, 'cert.pem');
  const parte = join(pasta, 'parte.pdf');
  const cms = join(pasta, 'assinatura.der');
  const executar = (...args) => execFileSync(process.env.AAE_OPENSSL, args, { stdio: 'pipe' });
  executar('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-subj', '/CN=Teste SCOUNTAS', '-days', '1',
    '-keyout', chave, '-out', certificado);
  async function assinar(arquivo) {
    const inicio = arquivo.indexOf(`<${espacoAssinatura}>`);
    const fim = inicio + espacoAssinatura.length + 2;
    const fixo = (n) => String(n).padStart(9, '0');
    const pdf = Buffer.from(arquivo.toString('latin1').replace('111111111 222222222 333333333',
      [inicio, fim, arquivo.length - fim].map(fixo).join(' ')), 'latin1');
    await writeFile(parte, Buffer.concat([pdf.subarray(0, inicio), pdf.subarray(fim)]));
    executar('cms', '-sign', '-binary', '-in', parte, '-signer', certificado, '-inkey', chave, '-outform', 'DER', '-out', cms);
    const assinatura = (await readFile(cms)).toString('hex');
    pdf.write(assinatura, inicio + 1, 'ascii');
    return pdf;
  }
  const original = await via();
  const assinado = await assinar(await via({ assinatura: true }));
  assert.equal(await verificarContinuidade(original, assinado, true), 'CMS_E_CONFERENCIA_EXTERNA');
  const assinaturaArquivada = createHash('sha256').update(assinado).digest('hex');
  const assinadaComBytesExtras = Buffer.concat([assinado, Buffer.from('\n% Observação posterior\n')]);
  await assert.rejects(verificarContinuidade(original, assinadaComBytesExtras, true, ([nova]) => {
    assert.equal(nova.fimAssinado, assinado.length);
    return nova.id === assinaturaArquivada;
  }), /assinatura digital arquivada em outra revisão/);
  await assert.rejects(verificarContinuidade(original, assinado, false), /VALIDAR do ITI/);
  await assert.rejects(verificarContinuidade(assinado, original, true), /assinatura digital da via anterior foi removida/);
  const alterado = await assinar(await via({ assinatura: true, editar: true }));
  await assert.rejects(verificarContinuidade(original, alterado, true), /conteúdo das páginas mudou/);
  const adulterado = Buffer.from(assinado);
  adulterado[7] = 0x36;
  await assert.rejects(verificarContinuidade(original, adulterado, true), /verificação criptográfica dos bytes assinados falhou/);
});
