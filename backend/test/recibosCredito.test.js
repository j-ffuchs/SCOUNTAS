const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { writeFile } = require('node:fs/promises');
const path = require('node:path');
const { unzipSync } = require('fflate');
const { createElement } = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const {
  sequelize, Associado, Atividade, Auditoria, BaixaCredito, Categoria, Evento, LanCredito, Parametro,
  Ramo, ReciboCredito, ReciboCreditoLote, ReciboCreditoPdf, Sessao, SolCredito, SolCreditoDoc, UsoCredito, Usuario,
} = require('../models');
const auth = require('../middleware/requireAuth');
const documentos = require('../services/solicitacaoService');
const baixa = require('../services/baixaService');
const { saldoAssociado } = require('../services/creditoService');
const migrarRecibos = require('../services/migrarRecibosCredito');
const { agruparOrigens, abrirNavegador, htmlRecibo } = require('../services/reciboCreditoPdf');
const montarCabecalho = require('../../frontend/src/components/relatorio/montarCabecalhoRelatorio');

const amostra = {
  ID_RECIBO_CREDITO: '42', RCC_ANO: 2026, RCC_EMITIDO_EM: new Date('2026-11-27T17:00:00Z'),
  RCC_DADOS: {
    nome: 'Ana São João', inscricao: 'A-0005', secao: 'Tropa Fênix', atividade: 'Acampamento & trilha',
    inicio: '2026-11-28', fim: '2026-11-29', baixa: '2026-11-27', operador: 'Tesouraria',
    saldoAntes: 8000, saldoDepois: 2500, total: 5500,
  },
  RCC_ORIGENS: [
    { eventoId: 1, descricao: 'Feira', data: '2025-05-01', valor: 2000 },
    { eventoId: 1, descricao: 'Feira', data: '2025-05-01', valor: 1500 },
    { eventoId: 2, descricao: 'Feira', data: '2026-05-01', valor: 1000 },
    { eventoId: null, descricao: 'Crédito sem evento gerador', data: '', valor: 1000 },
  ],
};
const grupo = { nome: 'Grupo Escoteiro Curt Hering', numeral: '01/SC', cnpj: '00.000.000/0001-00', endereco: 'Blumenau, SC' };
const valoresRecibo = ({ RCC_DADOS: dados }) => [dados.saldoAntes, dados.total, dados.saldoDepois];

function conferirValoresNoHtml(html, [antes, utilizado, depois]) {
  const resumo = html.replace(/\s+/g, ' ');
  for (const [rotulo, valor] of [
    ['Saldo anterior disponível', antes], ['Créditos utilizados', utilizado],
    ['Saldo disponível após utilização', depois],
  ]) {
    assert.match(resumo, new RegExp(rotulo + '</th><td>(?:<strong>)?R\\$ ' + valor + '(?:</strong>)?</td>'));
  }
}

test('O recibo compartilha o cabeçalho institucional e discrimina origens em centavos', () => {
  const eventos = agruparOrigens(amostra.RCC_ORIGENS);
  assert.deepEqual(eventos, [
    { evento: 'Feira (01/05/2025)', valor: 3500 },
    { evento: 'Feira (01/05/2026)', valor: 1000 },
    { evento: 'Crédito sem evento gerador', valor: 1000 },
  ]);
  assert.equal(eventos.reduce((total, origem) => total + origem.valor, 0), amostra.RCC_DADOS.total);
  const cabecalho = renderToStaticMarkup(montarCabecalho(createElement, {
    titulo: 'RECIBO DE UTILIZAÇÃO DE CRÉDITOS', grupo, emitido: '27/11/2026, 14:00:00',
  }));
  const html = htmlRecibo(amostra, grupo);
  assert.ok(html.includes(cabecalho));
  conferirValoresNoHtml(html, ['80,00', '55,00', '25,00']);
  for (const texto of ['A-0005', 'Acampamento &amp; trilha', 'Diretor Financeiro', 'Diretor Presidente', '000042/2026']) {
    assert.ok(html.includes(texto), texto);
  }
  assert.ok(!html.includes('UTILIZAÇÃO ESTORNADA'));
  assert.ok(htmlRecibo(amostra, grupo, { id: 5, data: '2026-11-28' }).includes('UTILIZAÇÃO ESTORNADA em 28/11/2026'));
});

const isolado = /^scountas_recibos_teste_[a-z0-9]+$/.test(sequelize.config.database)
  && ['localhost', '127.0.0.1', '::1'].includes(sequelize.config.host);
test('Recibos acompanham a baixa, permissões, downloads e estorno', {
  skip: !isolado && 'Use um banco PostgreSQL local scountas_recibos_teste_* vazio e Chromium.',
}, async (t) => {
  t.after(() => sequelize.close());
  await sequelize.sync();
  await require('../services/migrarCaixas')();
  await sequelize.transaction(migrarRecibos);
  await sequelize.sync();
  await sequelize.transaction(migrarRecibos);
  const ramo = await Ramo.create({ RAM_NOME: 'Escoteiro' });
  const secao = await Sessao.create({ SES_NOME: 'Tropa Fênix', SES_FK_RAMO: ramo.ID_RAMO });
  const categoria = await Categoria.create({ CAT_NOME: 'Beneficiário' });
  const categoriaChefe = await Categoria.create({ CAT_NOME: 'Chefe de Seção' });
  const pessoa = (nome, inscricao, cat = categoria) => Associado.create({
    ASS_NOME: nome, ASS_INSCRICAO_UEB: inscricao, ASS_FK_SESSAO: secao.ID_SESSAO,
    ASS_FK_CATEGORIA: cat.ID_CATEGORIA, ASS_ATIVO: true, ASS_RECEBE_CREDITO: true,
  });
  const chefe = await pessoa('Chefe de teste', '0001', categoriaChefe);
  const ana = await pessoa('Ana São João', '0002');
  const bia = await pessoa('Bia Teste', '0003');
  const clara = await pessoa('Clara Teste', '0005');
  const evento = (ano) => Evento.create({
    EVE_DESCRICAO: 'Feira', EVE_DATA_REAL: ano + '-05-01', EVE_VALOR: 100, EVE_PERCENTUAL: 100,
  });
  const feira2025 = await evento(2025);
  const feira2026 = await evento(2026);
  const lancar = (associado, origem, valor, dia) => LanCredito.create({
    LCR_FK_ASSOCIADO: associado.ID_ASSOCIADO, LCR_FK_EVENTO: origem.ID_EVENTO, LCR_DATA: '2026-01-' + dia,
    LCR_VALOR: valor, LCR_VALOR_TOTAL: valor, LCR_PERCENTUAL: 100,
  });
  await lancar(ana, feira2025, 30, '01');
  await lancar(ana, feira2025, 20, '02');
  await lancar(ana, feira2026, 40, '03');
  const semEvento = await lancar(ana, feira2026, 20, '04');
  await lancar(bia, feira2026, 90, '01');
  // Simula um lançamento legado sem evento somente no banco isolado.
  await sequelize.query('ALTER TABLE "LANCREDITO" ALTER COLUMN "LCR_FK_EVENTO" DROP NOT NULL');
  await sequelize.query('UPDATE "LANCREDITO" SET "LCR_FK_EVENTO" = NULL WHERE "ID_LANCREDITO" = :id', {
    replacements: { id: semEvento.ID_LANCREDITO },
  });
  const atividade = (nome) => Atividade.create({
    ATI_FK_SESSAO: secao.ID_SESSAO, ATI_DESCRICAO: nome, ATI_DATA_INI: '2026-01-10',
    ATI_DATA_FIN: '2099-12-31', ATI_CUSTO_INDIV: 200,
  });
  const acampamento = await atividade('Acampamento original');
  const outra = await atividade('Trilha');
  const rejeitadaAtividade = await atividade('Atividade rejeitada');
  const canceladaAtividade = await atividade('Atividade cancelada');
  const usuario = await Usuario.create({ USU_NOME: 'Tesoureira', USU_LOGIN: 'ADMIN', USU_PERFIL: 'ADMIN' });
  await Parametro.create({ PAR_CHAVE: 'GRUPO_NOME', PAR_VALOR: grupo.nome });
  const operador = { usuarioId: usuario.ID_USUARIO };
  const gestor = { perfil: 'ADMIN', id: usuario.ID_USUARIO };
  const criar = (atv, itens) => documentos.gravar(null, {
    chefeId: chefe.ID_ASSOCIADO, atividadeId: atv.ID_ATIVIDADE, data: '2026-01-10',
    itens: itens.map(([associado, valor]) => ({ associadoId: associado.ID_ASSOCIADO, valor })),
  }, gestor);

  const conjunto = await criar(acampamento, [[ana, 100], [bia, 25]]);
  const individual = await criar(outra, [[bia, 10]]);
  await criar(outra, [[ana, 5]]);
  const rejeitada = await criar(rejeitadaAtividade, [[bia, 2]]);
  const cancelada = await criar(canceladaAtividade, [[bia, 3]]);
  await baixa.rejeitar([rejeitada.id], operador);
  await baixa.cancelar([cancelada.id], operador);

  const users = {
    admin: gestor,
    financeiro: { id: gestor.id, perfil: 'ASSOCIADO', categoria: 'Dirigente', menus: ['baixas'] },
    dono: { id: gestor.id, perfil: 'ASSOCIADO', categoria: 'Chefe de Seção', associadoId: chefe.ID_ASSOCIADO, menus: ['solicitacoes'] },
    outro: { id: gestor.id, perfil: 'ASSOCIADO', categoria: 'Chefe de Seção', associadoId: 9999, menus: ['solicitacoes'] },
    semMenu: { id: gestor.id, perfil: 'ASSOCIADO', categoria: 'Dirigente', menus: [] },
  };
  t.mock.method(auth, 'requireAuth', (req, res, next) => {
    req.user = users[req.get('x-test-user')];
    return req.user ? next() : res.sendStatus(401);
  });
  const server = require('../index').app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port + '/api';
  const baixar = (id, user = 'admin', rota = 'solicitacoes', associadoId) => fetch(
    base + '/' + rota + '/' + id + '/recibos' + (associadoId === undefined ? '' : '/' + associadoId), {
    headers: { 'x-test-user': user },
  });

  await t.test('Bloqueia estados anteriores à baixa e verifica o acesso ao documento', async () => {
    for (const id of [conjunto.id, rejeitada.id, cancelada.id]) {
      assert.equal((await baixar(id)).status, 409);
      const associado = id === conjunto.id ? ana : bia;
      assert.equal((await baixar(id, 'admin', 'solicitacoes', associado.ID_ASSOCIADO)).status, 409);
    }
    await baixa.autorizar([conjunto.id, individual.id], operador);
    assert.equal((await baixar(conjunto.id)).status, 409);
    assert.equal((await baixar(conjunto.id, 'admin', 'solicitacoes', ana.ID_ASSOCIADO)).status, 409);
    assert.equal((await baixar(conjunto.id, 'anonimo')).status, 401);
    assert.equal((await baixar(conjunto.id, 'semMenu')).status, 403);
    assert.equal((await baixar(conjunto.id, 'outro')).status, 403);
    assert.equal((await baixar(conjunto.id, 'dono', 'baixas/solicitacoes')).status, 403);
    assert.equal((await baixar(conjunto.id, 'financeiro')).status, 403);
    assert.equal((await baixar(99999)).status, 404);
    assert.equal(await ReciboCredito.count(), 0);
  });

  let baixaRealizada;
  await t.test('Desfaz baixa se a persistência falhar e numera uma vez em baixa concorrente', async (t) => {
    const falha = t.mock.method(ReciboCredito, 'bulkCreate', async () => { throw new Error('falha no recibo'); });
    const op = { solicitacaoIds: [conjunto.id, individual.id], ...operador, data: '2026-11-27' };
    await assert.rejects(baixa.baixar(op), /falha no recibo/);
    falha.mock.restore();
    assert.equal(await BaixaCredito.count(), 0);
    assert.equal(await ReciboCreditoLote.count(), 0);
    assert.equal((await SolCreditoDoc.findByPk(conjunto.id)).SCD_SITUACAO, 'AUTORIZADA');
    assert.equal(await UsoCredito.count({ where: { UCS_SITUACAO: 'CONSUMIDO' } }), 0);
    const resultados = await Promise.allSettled([baixa.baixar(op), baixa.baixar(op)]);
    assert.deepEqual(resultados.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
    baixaRealizada = resultados.find((r) => r.status === 'fulfilled').value;
    assert.equal(resultados.find((r) => r.status === 'rejected').reason.status, 409);
    assert.equal(await ReciboCredito.count(), 3);
    assert.equal(await ReciboCreditoLote.count(), 1);

    const registros = await ReciboCredito.findAll({ where: { RCC_FK_DOCUMENTO: conjunto.id } });
    const reciboAna = registros.find((r) => r.RCC_FK_ASSOCIADO === ana.ID_ASSOCIADO);
    const dados = reciboAna.RCC_DADOS;
    assert.equal(dados.inscricao, '0002');
    assert.equal(dados.operador, 'Tesoureira');
    assert.deepEqual(valoresRecibo(reciboAna), [10500, 10000, 500]);
    const reciboBia = registros.find((r) => r.RCC_FK_ASSOCIADO === bia.ID_ASSOCIADO);
    assert.deepEqual(valoresRecibo(reciboBia), [8000, 2500, 5500]);
    const outraBia = await ReciboCredito.findOne({ where: { RCC_FK_DOCUMENTO: individual.id } });
    assert.deepEqual(valoresRecibo(outraBia), [6500, 1000, 5500]);
    assert.deepEqual(agruparOrigens(reciboAna.RCC_ORIGENS).map((origem) => origem.valor), [5000, 4000, 1000]);
    for (const origem of reciboAna.RCC_ORIGENS) {
      const uso = await UsoCredito.findByPk(origem.usoId);
      assert.equal(uso.UCS_FK_LANCREDITO, origem.lancamentoId);
      assert.equal(uso.UCS_SITUACAO, 'CONSUMIDO');
    }
    await assert.rejects(reciboAna.update({ RCC_ANO: 1900 }), /imutáveis/);
    await assert.rejects(reciboAna.destroy(), /imutáveis/);
  });

  await t.test('O download individual exige acesso à solicitação e vínculo do associado', async () => {
    for (const [usuario, rota, status] of [
      ['anonimo', 'solicitacoes', 401], ['semMenu', 'solicitacoes', 403],
      ['outro', 'solicitacoes', 403], ['financeiro', 'solicitacoes', 403],
      ['dono', 'baixas/solicitacoes', 403], ['semMenu', 'baixas/solicitacoes', 403],
    ]) {
      assert.equal((await baixar(conjunto.id, usuario, rota, ana.ID_ASSOCIADO)).status, status);
    }
    assert.equal((await baixar(99999, 'admin', 'solicitacoes', ana.ID_ASSOCIADO)).status, 404);
    for (const associadoId of [clara.ID_ASSOCIADO, 99999]) {
      const resposta = await baixar(conjunto.id, 'dono', 'solicitacoes', associadoId);
      assert.equal(resposta.status, 404);
      assert.match((await resposta.json()).message, /não pertence/);
    }
    assert.equal(await ReciboCreditoPdf.count(), 0);
  });

  await t.test('Diferencia baixa legada incompleta de baixa sem utilização', async () => {
    const baseDoc = {
      SCD_DATA: '2026-11-27', SCD_FK_CHEFE: chefe.ID_ASSOCIADO, SCD_FK_ATIVIDADE: acampamento.ID_ATIVIDADE,
      SCD_SITUACAO: 'BAIXADA', SCD_FK_BAIXA: baixaRealizada.id, SCD_LEGADO: true,
    };
    const semValor = await SolCreditoDoc.create({ ...baseDoc, SCD_VALOR: 0 });
    const semSnapshot = await SolCreditoDoc.create({ ...baseDoc, SCD_VALOR: 55 });
    assert.equal((await baixar(semValor.ID_SOLCREDITO_DOC)).status, 204);
    const resposta = await baixar(semSnapshot.ID_SOLCREDITO_DOC);
    assert.equal(resposta.status, 409);
    assert.match((await resposta.json()).message, /dados históricos/);
    await semValor.destroy();
    await semSnapshot.destroy();
  });

  let pdfIndividual;
  let pdfConjunto;
  await t.test('Entrega PDF, ZIP com escopo da solicitação e segunda via idêntica', async () => {
    const resposta = await baixar(individual.id, 'financeiro', 'baixas/solicitacoes');
    assert.equal(resposta.status, 200, resposta.status === 200 ? '' : await resposta.text());
    assert.equal(resposta.headers.get('content-type'), 'application/pdf');
    assert.match(resposta.headers.get('content-disposition'), /Recibo_\d+_Bia_Teste\.pdf/);
    assert.equal(resposta.headers.get('cache-control'), 'private, no-store');
    pdfIndividual = Buffer.from(await resposta.arrayBuffer());
    assert.equal(pdfIndividual.toString('utf8', 0, 5), '%PDF-');
    const viaIndividual = await baixar(individual.id, 'financeiro', 'baixas/solicitacoes', bia.ID_ASSOCIADO);
    assert.equal(viaIndividual.status, 200);
    assert.deepEqual(Buffer.from(await viaIndividual.arrayBuffer()), pdfIndividual);

    // Altera os cadastros antes da primeira emissão do documento com dois associados.
    await ana.update({ ASS_NOME: 'Novo nome', ASS_INSCRICAO_UEB: '0004' });
    await acampamento.update({ ATI_DESCRICAO: 'Novo título' });
    await feira2025.update({ EVE_DESCRICAO: 'Novo evento' });
    await Parametro.update({ PAR_VALOR: 'Nova identificação do grupo' }, { where: { PAR_CHAVE: 'GRUPO_NOME' } });

    const antes = (await ReciboCredito.findAll({ order: [['ID_RECIBO_CREDITO', 'ASC']] })).map((r) => r.toJSON());
    const anaPdf = await baixar(conjunto.id, 'dono', 'solicitacoes', ana.ID_ASSOCIADO);
    assert.equal(anaPdf.status, 200);
    assert.equal(anaPdf.headers.get('content-type'), 'application/pdf');
    assert.equal(anaPdf.headers.get('cache-control'), 'private, no-store');
    assert.equal(await ReciboCreditoPdf.count(), 2);
    const conjuntoResposta = await baixar(conjunto.id, 'dono');
    assert.equal(conjuntoResposta.status, 200);
    assert.equal(conjuntoResposta.headers.get('content-type'), 'application/zip');
    const nomeZip = 'Recibos_solicitacao_' + conjunto.id + '.zip';
    assert.ok(conjuntoResposta.headers.get('content-disposition').includes(nomeZip));
    const zip = new Uint8Array(await conjuntoResposta.arrayBuffer());
    const arquivos = Object.entries(unzipSync(zip));
    assert.equal(arquivos.length, 2);
    assert.match(arquivos[0][0], /^Recibo_\d+_Ana_Sao_Joao\.pdf$/);
    assert.match(arquivos[1][0], /^Recibo_\d+_Bia_Teste\.pdf$/);
    assert.ok(arquivos.every(([, bytes]) => Buffer.from(bytes).toString('utf8', 0, 5) === '%PDF-'));
    assert.equal(anaPdf.headers.get('content-disposition').replaceAll('"', ''), `attachment; filename=${arquivos[0][0]}`);
    assert.deepEqual(new Uint8Array(await anaPdf.arrayBuffer()), arquivos[0][1]);
    const biaPdf = await baixar(conjunto.id, 'financeiro', 'baixas/solicitacoes', bia.ID_ASSOCIADO);
    assert.equal(biaPdf.status, 200);
    assert.equal(biaPdf.headers.get('content-disposition').replaceAll('"', ''), `attachment; filename=${arquivos[1][0]}`);
    assert.deepEqual(new Uint8Array(await biaPdf.arrayBuffer()), arquivos[1][1]);
    pdfConjunto = arquivos[0][1];
    const via = await baixar(conjunto.id, 'financeiro', 'baixas/solicitacoes');
    assert.deepEqual(new Uint8Array(await via.arrayBuffer()), zip);
    const lote = await ReciboCreditoLote.findByPk(baixaRealizada.id);
    const recibo = await ReciboCredito.findOne({ where: { RCC_FK_DOCUMENTO: conjunto.id, RCC_FK_ASSOCIADO: ana.ID_ASSOCIADO } });
    const html = htmlRecibo(recibo, lote.RCL_GRUPO);
    for (const texto of [grupo.nome, 'Ana São João', '0002', 'Acampamento original', 'Feira (01/05/2025)']) {
      assert.ok(html.includes(texto), texto);
    }
    for (const texto of ['Nova identificação', 'Novo nome', 'Novo título', 'Novo evento']) {
      assert.ok(!html.includes(texto), texto);
    }
    assert.equal(await ReciboCreditoPdf.count(), 3);
    assert.deepEqual((await ReciboCredito.findAll({ order: [['ID_RECIBO_CREDITO', 'ASC']] })).map((r) => r.toJSON()), antes);
  });

  await t.test('Estorno vincula o movimento e mantém o PDF original e a numeração', async () => {
    const estorno = await baixa.estornar({ baixaId: baixaRealizada.id, ...operador });
    const doc = await documentos.detalhar(individual.id, gestor);
    assert.equal(doc.situacao, 'ESTORNADA');
    assert.equal(doc.estornoId, estorno.id);
    const resposta = await baixar(individual.id);
    assert.equal(resposta.status, 200);
    const pdfEstornado = Buffer.from(await resposta.arrayBuffer());
    const viaEstornada = await baixar(individual.id, 'dono', 'solicitacoes', bia.ID_ASSOCIADO);
    assert.equal(viaEstornada.status, 200);
    assert.deepEqual(Buffer.from(await viaEstornada.arrayBuffer()), pdfEstornado);
    assert.notDeepEqual(pdfEstornado, pdfIndividual);
    const registro = await ReciboCredito.findOne({ where: { RCC_FK_DOCUMENTO: individual.id } });
    assert.deepEqual(valoresRecibo(registro), [6500, 1000, 5500]);
    assert.equal(await saldoAssociado(bia.ID_ASSOCIADO), 90);
    const armazenados = await ReciboCreditoPdf.findAll({ where: { RCP_FK_RECIBO: registro.ID_RECIBO_CREDITO } });
    assert.deepEqual(armazenados.find((pdf) => !pdf.RCP_ESTORNADO).RCP_ARQUIVO, pdfIndividual);
    assert.deepEqual(armazenados.find((pdf) => pdf.RCP_ESTORNADO).RCP_ARQUIVO, pdfEstornado);
    assert.equal(await ReciboCredito.count(), 3);
    const ultimaAuditoria = await Auditoria.findOne({ order: [['ID_AUDITORIA', 'DESC']] });
    assert.equal(ultimaAuditoria.AUD_FK_USUARIO, gestor.id);
    assert.equal(ultimaAuditoria.AUD_DADOS.estornoId, estorno.id);
    assert.equal(ultimaAuditoria.AUD_DADOS.associadoId, bia.ID_ASSOCIADO);

    const saida = process.env.SCOUNTAS_PDF_QA;
    if (saida) {
      await writeFile(path.join(saida, 'recibo.pdf'), pdfConjunto);
      await writeFile(path.join(saida, 'estornado.pdf'), pdfEstornado);
      const browser = await abrirNavegador();
      try {
        const pagina = await browser.newPage();
        const origens = Array.from({ length: 90 }, (_, i) => ({
          eventoId: i + 1, descricao: 'Feira de arrecadação ' + (i + 1), data: '2026-05-01', valor: 100,
        }));
        await pagina.setContent(htmlRecibo({
          ...amostra, RCC_DADOS: { ...amostra.RCC_DADOS, total: 9000 }, RCC_ORIGENS: origens,
        }, grupo));
        await pagina.pdf({ path: path.join(saida, 'varias-paginas.pdf'), printBackground: true, preferCSSPageSize: true });
      } finally {
        await browser.close();
      }
    }
  });

  await t.test('Omite o associado sem consumo de uma baixa com outros itens', async () => {
    const atv = await atividade('Atividade com item legado');
    const misto = await criar(atv, [[bia, 5]]);
    await SolCredito.create({
      SCR_FK_DOCUMENTO: misto.id, SCR_FK_CHEFESESSAO: chefe.ID_ASSOCIADO,
      SCR_FK_ATIVIDADE: atv.ID_ATIVIDADE, SCR_FK_ASSOCIADO: clara.ID_ASSOCIADO,
      SCR_DATA: '2026-01-10', SCR_VALOR: 0, SCR_SITUACAO: 'ABERTA',
    });
    await baixa.autorizar([misto.id], operador);
    await baixa.baixar({ solicitacaoIds: [misto.id], ...operador });
    const recibos = await ReciboCredito.findAll({ where: { RCC_FK_DOCUMENTO: misto.id } });
    assert.deepEqual(recibos.map((recibo) => recibo.RCC_FK_ASSOCIADO), [bia.ID_ASSOCIADO]);
    const resposta = await baixar(misto.id, 'admin', 'solicitacoes', clara.ID_ASSOCIADO);
    assert.equal(resposta.status, 404);
    assert.match((await resposta.json()).message, /Não há recibo/);
  });

  for (const cenario of [
    { nome: 'Utilização parcial em TRAVESSIA DOS ROTAS', pessoa: 'BERNARDO BORGES DE OLIVEIRA',
      atividade: 'TRAVESSIA DOS ROTAS', credito: 65, valor: 25, reserva: 0, esperado: [6500, 2500, 4000] },
    { nome: 'Utilização integral dos créditos', pessoa: 'Associado integral',
      atividade: 'Atividade integral', credito: 65, valor: 65, reserva: 0, esperado: [6500, 6500, 0] },
    { nome: 'Utilização parcial na presença de outra reserva', pessoa: 'Associado com duas reservas',
      atividade: 'Atividade com outra reserva', credito: 100, valor: 30, reserva: 20, esperado: [8000, 3000, 5000] },
  ]) {
    await t.test(cenario.nome, async () => {
      const associado = await pessoa(cenario.pessoa, String(6000 + cenario.valor));
      await lancar(associado, feira2026, cenario.credito, '01');
      if (cenario.reserva) {
        await criar(await atividade('Atividade da outra reserva'), [[associado, cenario.reserva]]);
      }
      const doc = await criar(await atividade(cenario.atividade), [[associado, cenario.valor]]);
      const disponivelComReservas = cenario.credito - cenario.valor - cenario.reserva;
      assert.equal(await saldoAssociado(associado.ID_ASSOCIADO), disponivelComReservas);

      await baixa.autorizar([doc.id], operador);
      const operacao = await baixa.baixar({ solicitacaoIds: [doc.id], ...operador });
      const recibo = await ReciboCredito.findOne({ where: { RCC_FK_DOCUMENTO: doc.id } });
      assert.deepEqual(valoresRecibo(recibo), cenario.esperado);
      assert.equal(await saldoAssociado(associado.ID_ASSOCIADO), cenario.esperado[2] / 100);
      const lote = await ReciboCreditoLote.findByPk(operacao.id);
      conferirValoresNoHtml(htmlRecibo(recibo, lote.RCL_GRUPO),
        cenario.esperado.map((centavos) => (centavos / 100).toFixed(2).replace('.', ',')));

      if (process.env.SCOUNTAS_PDF_QA && cenario.valor === 25) {
        const resposta = await baixar(doc.id);
        assert.equal(resposta.status, 200);
        await writeFile(path.join(process.env.SCOUNTAS_PDF_QA, 'saldo-parcial.pdf'), Buffer.from(await resposta.arrayBuffer()));
      }
    });
  }
});
