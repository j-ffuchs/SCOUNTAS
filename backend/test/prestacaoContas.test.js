const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const express = require('express');
const {
  sequelize, Ramo, Sessao, Categoria, Associado, Usuario, Atividade, Evento, LanCredito,
  SolCredito, SolCreditoDoc, BaixaCredito, UsoCredito, NotificacaoCredito, Parametro, PrestacaoContas, PrestacaoParticipante,
} = require('../models');
const solicitacoes = require('../services/solicitacaoService');
const baixa = require('../services/baixaService');
const atividades = require('../services/atividadeService');
const prestacoes = require('../services/prestacaoContasService');
const pdf = require('../services/prestacaoContasPdf');
const anexos = require('../services/prestacaoContasAnexos');
const { reservarCredito } = require('../services/creditoService');
const { listar: listarAvisos } = require('../services/notificacaoCreditoService');
const { criarEscopo } = require('../services/userAccessScope');
const { calcularParticipante, calcularResumo, inteiroDecimal, totalDespesa } = require('../../frontend/src/shared/utils/prestacaoCalculos');

const isolado = /^scountas_prestacao_teste_[a-z0-9]+$/.test(sequelize.config.database)
  && ['localhost', '127.0.0.1', '::1'].includes(sequelize.config.host);
const erro = (status) => (err) => err.status === status;
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==', 'base64');

test('Fórmulas de participantes e despesas usam centavos e arredondam o item uma vez', () => {
  const pessoa = (creditoUtilizado, valorPago, participou = true, pagamentoConfirmado = true, desconto = 0) => {
    const linha = { valorAtividade: 3000, creditoUtilizado, valorPago, participou, pagamentoConfirmado, desconto };
    return { ...linha, ...calcularParticipante(linha) };
  };
  const resumo = calcularResumo([pessoa(3000, 0), pessoa(2000, 1000), pessoa(0, 3000), pessoa(0, 0, false)], [], []);
  assert.equal(resumo.creditos, 5000);
  assert.equal(resumo.pagos, 4000);
  assert.equal(resumo.receitas, 9000);
  assert.equal(resumo.participantes, 3);
  assert.equal(pessoa(0, 1250).pendente, 1750);
  assert.equal(pessoa(0, 3000, true, false).pendente, 3000);
  assert.equal(pessoa(0, 1250, true, true, 1750).pendente, 0);
  assert.equal(pessoa(3500, 0).aPagar, 0);
  assert.equal(calcularResumo([pessoa(500, 100, false)], [], []).creditosDivergentes, 500);
  assert.equal(calcularResumo([pessoa(2000, 500, true, false)], [], []).pagos, 500);
  assert.equal(calcularResumo([pessoa(2000, 500, true, false)], [], []).pendentes, 1000);
  assert.equal(calcularResumo([], [{ total: 1800 }], [{ valor: 1800 }]).saldo, 0);
  assert.equal(inteiroDecimal('1,125', 3), 1125);
  assert.equal(totalDespesa(1125, 599), 674);
  assert.equal(totalDespesa(500, 1), 1);
  for (const invalido of ['-0.01', '1.001', '1e2', Infinity, null, true]) assert.equal(inteiroDecimal(invalido, 2), null);
  assert.equal(anexos.validarArquivo('Nota.png', 'image/png', png), 'Nota.png');
  assert.throws(() => anexos.validarArquivo('Nota.exe', 'image/png', png), erro(400));
  assert.throws(() => anexos.validarArquivo('Nota.png', 'image/png', Buffer.from('outro conteúdo')), erro(400));
  assert.throws(() => anexos.validarArquivo('Nota.png', 'image/png', Buffer.alloc(anexos.LIMITE + 1)), erro(413));
});

test('Prestação de contas concilia o razão, protege o fluxo e preserva documentos e anexos', {
  skip: !isolado && 'Use um banco PostgreSQL local scountas_prestacao_teste_* vazio.',
}, async (t) => {
  t.after(() => sequelize.close());
  await sequelize.sync();
  await require('../migrate')();
  await require('../migrate')();
  await require('../services/migrarCaixas')();
  await require('../services/migrarAutorizacoes')();
  assert.equal((await prestacoes.opcoes({ perfil: 'ADMIN' })).categorias.length, 10);
  const ramo = await Ramo.create({ RAM_NOME: 'Escoteiro' });
  const secao = async (nome) => Sessao.create({ SES_NOME: nome, SES_FK_RAMO: ramo.ID_RAMO });
  const tropa = await secao('Tropa');
  const outra = await secao('Outra seção');
  const beneficiario = await Categoria.create({ CAT_NOME: 'Beneficiário' });
  const chefeCat = await Categoria.findOne({ where: { CAT_NOME: 'Chefe de Seção' } })
    || await Categoria.create({ CAT_NOME: 'Chefe de Seção' });
  const pessoa = async (nome, categoria = beneficiario, sessao = tropa) => Associado.create({
    ASS_INSCRICAO_UEB: nome, ASS_NOME: nome, ASS_FK_SESSAO: sessao.ID_SESSAO,
    ASS_FK_CATEGORIA: categoria.ID_CATEGORIA, ASS_RECEBE_CREDITO: true,
  });
  const chefe = await pessoa('Chefia', chefeCat);
  const joao = await pessoa('João');
  const maria = await pessoa('Maria');
  const jose = await pessoa('José');
  const pedro = await pessoa('Pedro');
  const externo = await pessoa('Convidado', beneficiario, outra);
  const admin = await Usuario.create({ USU_LOGIN: 'ADMIN', USU_NOME: 'Financeiro', USU_PERFIL: 'ADMIN' });
  const user = await Usuario.create({
    USU_LOGIN: chefe.ASS_INSCRICAO_UEB, USU_NOME: chefe.ASS_NOME, USU_PERFIL: 'ASSOCIADO', USU_FK_ASSOCIADO: chefe.ID_ASSOCIADO,
  });
  const fin = { id: admin.ID_USUARIO, nome: admin.USU_NOME, perfil: 'ADMIN' };
  const autor = { id: user.ID_USUARIO, nome: user.USU_NOME, perfil: 'ASSOCIADO', associadoId: chefe.ID_ASSOCIADO,
    sessaoId: tropa.ID_SESSAO, menus: ['prestacao-contas', 'atividades'] };
  autor.escopoAcesso = criarEscopo(autor, { ...tropa.get(), Ramo: ramo });
  const intruso = { ...autor, sessaoId: outra.ID_SESSAO, escopoAcesso: criarEscopo(autor, { ...outra.get(), Ramo: ramo }) };
  const atividade = (nome, custo = 30) => Atividade.create({
    ATI_DESCRICAO: nome, ATI_FK_SESSAO: tropa.ID_SESSAO, ATI_DATA_INI: '2026-11-01', ATI_DATA_FIN: '2099-12-31', ATI_CUSTO_INDIV: custo,
  });
  const trilha = await atividade('Trilha');
  const acamp = await atividade('Acampamento');
  const oficina = await atividade('Oficina');
  const visita = await atividade('Visita', 0);
  const pernoite = await atividade('Pernoite');
  const evento = await Evento.create({ EVE_DESCRICAO: 'Feira', EVE_DATA_REAL: '2026-11-01', EVE_VALOR: 100, EVE_PERCENTUAL: 100 });
  for (const associado of [joao, maria, jose, pedro]) {
    await LanCredito.create({
      LCR_FK_ASSOCIADO: associado.ID_ASSOCIADO, LCR_FK_EVENTO: evento.ID_EVENTO, LCR_DATA: '2026-11-01',
      LCR_VALOR: 100, LCR_VALOR_TOTAL: 100, LCR_PERCENTUAL: 100,
    });
  }
  const pedir = (atv, associado, valor) => solicitacoes.gravar(null, {
    chefeId: chefe.ID_ASSOCIADO, atividadeId: atv.ID_ATIVIDADE, data: '2026-11-01',
    itens: [{ associadoId: associado.ID_ASSOCIADO, valor }],
  }, fin);
  const decidir = { unitario: false, usuarioId: fin.id };
  const transferir = async (lista) => {
    const ids = lista.map((doc) => doc.id);
    await baixa.autorizar(ids, decidir);
    return baixa.baixar({ unitario: false, solicitacaoIds: ids, data: '2026-11-02', usuarioId: fin.id });
  };
  const participante = (associado, valorPago, extras = {}) => ({
    associadoId: associado.ID_ASSOCIADO, participou: true, valorPago, ...extras,
  });
  const corpo = (atv, participantes = [], despesas = [], receitas = []) => ({
    atividadeId: atv.ID_ATIVIDADE, data: '2026-11-10', participantes, despesas, receitas,
  });
  const operar = (doc, acao, dados, gestor = fin) => prestacoes.mudarSituacao(doc.id, acao, {
    versao: doc.versao, revisaoFinanceira: doc.revisaoFinanceira, ...dados,
  }, gestor);
  const finalizar = (doc, dados = {}, gestor = autor) => operar(doc, 'finalizar', dados, gestor);
  const avisos = (doc) => NotificacaoCredito.count({ where: { 'NTC_DADOS.prestacaoId': doc.id } });

  const joaoDoc = await pedir(trilha, joao, 30);
  const mariaDoc = await pedir(trilha, maria, 12);
  // A API atual impede o segundo pedido. Recria um documento legado com sua reserva real.
  const mariaDoc2 = await sequelize.transaction(async (transaction) => {
    const doc = await SolCreditoDoc.create({
      SCD_FK_ATIVIDADE: trilha.ID_ATIVIDADE, SCD_FK_CHEFE: chefe.ID_ASSOCIADO,
      SCD_DATA: '2026-11-01', SCD_VALOR: 8, SCD_LEGADO: true,
    }, { transaction });
    const item = await SolCredito.create({
      SCR_FK_ATIVIDADE: trilha.ID_ATIVIDADE, SCR_FK_CHEFESESSAO: chefe.ID_ASSOCIADO, SCR_FK_ASSOCIADO: maria.ID_ASSOCIADO,
      SCR_FK_DOCUMENTO: doc.ID_SOLCREDITO_DOC, SCR_DATA: doc.SCD_DATA, SCR_VALOR: 8,
    }, { transaction });
    await reservarCredito({ associadoId: maria.ID_ASSOCIADO, solicitacaoId: item.ID_SOLCREDITO, valor: 8, transaction });
    return { id: doc.ID_SOLCREDITO_DOC };
  });
  const pedroDoc = await pedir(trilha, pedro, 5);
  const transferencia = await transferir([joaoDoc, mariaDoc, mariaDoc2, pedroDoc]);
  const algumaPendente = await pedir(trilha, jose, 10);
  await baixa.autorizar([algumaPendente.id], decidir);
  const emitidasAntes = await BaixaCredito.count();
  const entradas = [
    participante(joao, '0'), participante(maria, '10'), participante(jose, '20', { justificativa: 'Recebimento parcial.' }),
    participante(pedro, '2', { participou: false }),
  ];
  const despesa = [{ descricao: 'Suco', quantidade: '1,125', unitario: '5,99' }];
  const receita = [{ descricao: 'Doação', origem: 'Apoiadores', valor: '10' }];
  let doc;

  await t.test('Escopo, convidados, inativos, créditos baixados, múltiplos itens e aprovação bloqueada', async () => {
    await maria.update({ ASS_ATIVO: false });
    const previa = await prestacoes.novo(trilha.ID_ATIVIDADE, autor);
    const valorPago = (associado) => previa.participantes.find((p) => p.associadoId === associado.ID_ASSOCIADO).valorPago;
    assert.equal(valorPago(joao), 0);
    assert.equal(valorPago(maria), 1000);
    assert.equal(valorPago(jose), 3000);
    assert.equal(valorPago(pedro), 2500);
    assert.equal(previa.participantes.find((p) => p.associadoId === maria.ID_ASSOCIADO).creditoUtilizado, 2000);
    assert.equal(previa.participantes.find((p) => p.associadoId === maria.ID_ASSOCIADO).ativo, false);
    assert.equal(previa.participantes.find((p) => p.associadoId === jose.ID_ASSOCIADO).creditoAutorizado, 1000);
    assert.equal(previa.participantes.find((p) => p.associadoId === jose.ID_ASSOCIADO).creditoUtilizado, 0);
    await assert.rejects(prestacoes.novo(trilha.ID_ATIVIDADE, intruso), erro(404));
    await assert.rejects(prestacoes.gravar(null, corpo(trilha, [participante(externo, 0)]), autor), erro(403));
    await assert.rejects(prestacoes.gravar(null, corpo(trilha, [participante(externo, 0)]), fin), erro(400));
    assert.deepEqual((await prestacoes.convidados(trilha.ID_ATIVIDADE, fin, 'Convidado')).map((p) => p.associadoId), [externo.ID_ASSOCIADO]);
    doc = await prestacoes.gravar(null, corpo(trilha, entradas, despesa, receita), autor);
    assert.equal(doc.situacao, 'RASCUNHO');
    assert.equal(doc.resumo.creditos, 5000);
    assert.equal(doc.resumo.pagos, 3000);
    assert.equal(doc.resumo.creditosDivergentes, 500);
    assert.equal(doc.resumo.pagamentosDivergentes, 0);
    assert.ok(doc.divergencias.some((item) => item.tipo === 'NAO_PARTICIPANTE' && item.associadoId === pedro.ID_ASSOCIADO));
    assert.equal(doc.resumo.pendentes, 1000);
    assert.equal(doc.resumo.despesas, 674);
    assert.equal(doc.resumo.saldo, 8326);
    const origem = doc.participantes.find((p) => p.associadoId === maria.ID_ASSOCIADO).origens;
    assert.deepEqual(origem.map((item) => item.solicitacaoId), [mariaDoc.id, mariaDoc2.id]);
    assert.equal(origem[0].baixaId, transferencia.id);
    await assert.rejects(operar(doc, 'aprovar', {}), erro(409));
    await assert.rejects(operar(doc, 'rejeitar', { motivo: 'Motivo' }), erro(409));
    await assert.rejects(finalizar(doc), (error) => erro(400)(error) && error.dadosPublicos.impeditivas.length > 0);
    await assert.rejects(prestacoes.gravar(null, corpo(trilha), autor), erro(409));
    assert.equal((await prestacoes.listar(intruso)).length, 0);
    assert.equal(await avisos(doc), 0);
    assert.equal(await BaixaCredito.count(), emitidasAntes);
    assert.equal((await prestacoes.listar(fin, { ramoId: ramo.ID_RAMO, secaoId: tropa.ID_SESSAO, situacao: 'RASCUNHO' })).length, 1);
    assert.equal((await prestacoes.listar(fin, { ramoId: ramo.ID_RAMO, secaoId: outra.ID_SESSAO, situacao: 'RASCUNHO' })).length, 0);
    assert.equal((await prestacoes.indicadores(fin)).abertas, 0);
  });

  await t.test('Rascunho reaberto, alterações concorrentes e atualização da conciliação', async () => {
    const original = await prestacoes.detalhar(doc.id, autor, { modo: 'alterar' });
    assert.equal(original.situacao, 'RASCUNHO');
    const historicoAntes = await prestacoes.historico(doc.id, autor);
    const semMudanca = await prestacoes.gravar(doc.id, { versao: doc.versao }, autor);
    assert.equal(semMudanca.versao, doc.versao);
    assert.deepEqual(await prestacoes.historico(doc.id, autor), historicoAntes);
    const gravar = () => prestacoes.gravar(doc.id, {
      versao: doc.versao, observacao: 'Observação incluída durante a elaboração.', situacao: 'APROVADA',
    }, autor);
    const resultados = await Promise.allSettled([gravar(), gravar()]);
    assert.equal(resultados.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal(resultados.find((r) => r.status === 'rejected').reason.status, 409);
    doc = resultados.find((r) => r.status === 'fulfilled').value;
    assert.equal(await avisos(doc), 0);
    assert.equal(doc.situacao, 'RASCUNHO');
    await baixa.cancelar([algumaPendente.id], decidir);
    await assert.rejects(operar(doc, 'aprovar', {}), erro(409));
    doc = await prestacoes.detalhar(doc.id, autor, { modo: 'alterar' });
    assert.equal(doc.participantes.find((p) => p.associadoId === jose.ID_ASSOCIADO).creditoCancelado, 1000);
    doc = await prestacoes.gravar(doc.id, {
      ...corpo(trilha, entradas, [{ ...despesa[0], id: doc.despesas[0].id }], [{ ...receita[0], id: doc.receitas[0].id }]),
      versao: doc.versao, justificativasNaoParticipantes: [
        { associadoId: pedro.ID_ASSOCIADO, justificativa: 'Crédito identificado e encaminhado ao controle financeiro.' },
      ],
    }, autor);
    assert.ok(doc.divergencias.every((item) => !item.critica));
  });

  await t.test('API de comprovantes valida escopo, tipo, vínculo, download e exclusão', async () => {
    const app = express();
    app.use((req, res, next) => {
      req.user = { fin, autor, intruso, bloqueado: { ...autor, menus: [] } }[req.get('x-conta')];
      if (!req.user) return res.sendStatus(401);
      return next();
    });
    app.use(express.json(), require('../routes/prestacaoContasRoutes'));
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      const raiz = 'http://127.0.0.1:' + server.address().port;
      const detalhe = async (query = '') => (await fetch(`${raiz}/${doc.id}${query}`, { headers: { 'x-conta': 'autor' } })).json();
      assert.equal((await detalhe()).participantes.length, 3);
      assert.equal((await detalhe('?modo=alterar')).participantes.length, 4);
      const url = `${raiz}/${doc.id}/anexos`;
      const enviar = (despesaId) => fetch(`${url}?versao=${doc.versao}&despesaId=${despesaId}`, {
        method: 'POST', headers: { 'x-conta': 'autor', 'Content-Type': 'image/png', 'X-Nome-Arquivo': 'Nota.png' }, body: png,
      });
      assert.equal((await enviar(99999)).status, 400);
      const post = await enviar(doc.despesas[0].id);
      assert.equal(post.status, 201, () => post.text());
      doc = await post.json();
      const comprovante = url + '/' + doc.anexos[0].id;
      for (const [conta, status] of [['intruso', 404], ['bloqueado', 403], ['anonimo', 401]]) {
        assert.equal((await fetch(comprovante, { headers: { 'x-conta': conta } })).status, status);
      }
      const download = await fetch(comprovante, { headers: { 'x-conta': 'autor' } });
      assert.equal(download.status, 200);
      assert.deepEqual(Buffer.from(await download.arrayBuffer()), png);
      assert.match(download.headers.get('content-disposition'), /Nota\.png/);
      const remover = await fetch(`${comprovante}?versao=${doc.versao}`, { method: 'DELETE', headers: { 'x-conta': 'autor' } });
      assert.equal(remover.status, 200);
      doc = await remover.json();
      assert.equal(doc.anexos.length, 0);
      const finalizacoes = await Promise.allSettled([finalizar(doc, { observacao: 'Enviado com a observação pendente.' }), finalizar(doc)]);
      assert.equal(finalizacoes.filter((r) => r.status === 'fulfilled').length, 1);
      assert.equal(finalizacoes.find((r) => r.status === 'rejected').reason.status, 409);
      doc = finalizacoes.find((r) => r.status === 'fulfilled').value;
      assert.equal(doc.situacao, 'ABERTA');
      assert.equal(doc.finalizacao.usuarioId, autor.id);
      assert.equal(doc.acoes.alterar, false);
      assert.equal((await detalhe('?modo=alterar')).participantes.length, 3);
      assert.equal(await avisos(doc), 1);
      await assert.rejects(operar(doc, 'aprovar', {}, autor), erro(403));
      await assert.rejects(operar(doc, 'rejeitar', { motivo: ' ' }), erro(400));
      assert.equal((await enviar(doc.despesas[0].id)).status, 409);
      for (const conta of ['autor', 'fin']) {
        const put = await fetch(`${raiz}/${doc.id}`, { method: 'PUT', headers: { 'x-conta': conta, 'Content-Type': 'application/json' },
          body: JSON.stringify({ versao: doc.versao, observacao: 'Alteração incompatível.' }) });
        assert.equal(put.status, 409);
      }
      await assert.rejects(operar(doc, 'aprovar', {}), erro(400));
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  await t.test('Aprovação única, destinação, relatório e estorno posterior preservam o retrato aprovado', async () => {
    const destino = {
      divergenciasConferidas: true, destinacoes: [{ tipo: 'Devolução ao grupo escoteiro', valor: '83.26' }],
      responsavelSaldo: 'Tesouraria',
    };
    const resultados = await Promise.allSettled([operar(doc, 'aprovar', destino), operar(doc, 'aprovar', destino)]);
    assert.equal(resultados.filter((r) => r.status === 'fulfilled').length, 1);
    doc = resultados.find((r) => r.status === 'fulfilled').value;
    assert.equal(doc.situacao, 'APROVADA');
    assert.equal(doc.regularizacao.situacao, 'PENDENTE');
    assert.equal(await BaixaCredito.count(), emitidasAntes);
    await assert.rejects(prestacoes.gravar(doc.id, { ...corpo(trilha), versao: doc.versao }, autor), erro(409));
    await assert.rejects(anexos.alterar(doc.id, null, { versao: doc.versao, nome: 'Nota.png', tipo: 'image/png', conteudo: png }, autor), erro(409));
    await assert.rejects(atividades.cancelar(trilha.ID_ATIVIDADE, 'Teste', fin), erro(409));
    const aprovado = await prestacoes.detalhar(doc.id, fin, { incluirGrupo: true });
    const html = pdf.htmlPrestacao(aprovado, aprovado.aprovacao.grupo);
    assert.match(html, /Trilha/);
    assert.match(html, /83,26/);
    assert.match(html, /Apoiadores/);
    assert.match(html, /Assinatura|Responsável pela aprovação/);
    if (process.env.TESTAR_PDF_PRESTACAO === '1') {
      const arquivo = await pdf.gerar(doc.id, fin);
      assert.equal(arquivo.conteudo.subarray(0, 5).toString(), '%PDF-');
    }
    await trilha.update({ ATI_CUSTO_INDIV: 100, ATI_DESCRICAO: 'Trilha revista' });
    await jose.update({ ASS_FK_SESSAO: outra.ID_SESSAO, ASS_NOME: 'José transferido' });
    await baixa.estornar({ baixaId: transferencia.id, usuarioId: fin.id, observacao: 'Regularização pelo financeiro' });
    doc = await prestacoes.detalhar(doc.id, fin, { incluirGrupo: true });
    assert.equal(doc.valorIndividual, 3000);
    assert.equal(doc.atividade, 'Trilha');
    assert.deepEqual(doc.resumo, aprovado.resumo);
    assert.deepEqual(doc.participantes, aprovado.participantes);
    assert.equal(doc.regularizacao.divergencia, 'PENDENTE');
    assert.match(doc.regularizacao.ultimaDivergencia, /Estorno/);
    doc = await operar(doc, 'regularizar', { regularizarSaldo: true, regularizarDivergencia: true, motivo: 'Conciliado no registro financeiro nº 18.' });
    assert.equal(doc.regularizacao.situacao, 'REGULARIZADA');
    assert.equal(doc.regularizacao.divergencia, 'REGULARIZADA');
    doc = await operar(doc, 'autorizarCancelamentoAtividade', { motivo: 'Autorização formal nº 19.' });
    await atividades.cancelar(trilha.ID_ATIVIDADE, 'Atividade cancelada após conferência.', fin);
    doc = await prestacoes.detalhar(doc.id, fin);
    assert.equal(doc.situacao, 'APROVADA');
    assert.deepEqual(doc.resumo, aprovado.resumo);
    assert.ok((await prestacoes.historico(doc.id, fin)).some((item) => item.evento === 'DIVERGENCIA_FINANCEIRA'));
    assert.ok((await SolCredito.findAll({ where: { SCR_FK_ATIVIDADE: trilha.ID_ATIVIDADE } })).some((item) => item.SCR_SITUACAO === 'ESTORNADA'));
  });

  await t.test('Saldo negativo ou zerado, convidado autorizado, segregação e cancelamento com documento aberto', async () => {
    let negativo = await prestacoes.gravar(null, corpo(acamp, [participante(externo, 0, {
      motivoConvidado: 'Intercâmbio entre seções.', justificativa: 'Isenção integral para convidados.', desconto: '30',
    })], despesa), fin);
    assert.equal(negativo.resumo.saldo, -674);
    negativo = await finalizar(negativo, {}, fin);
    await Parametro.create({ PAR_CHAVE: prestacoes.CHAVE_AUTOAPROVACAO, PAR_VALOR: 'true' });
    assert.equal((await prestacoes.detalhar(negativo.id, fin)).acoes.aprovar, false);
    await assert.rejects(operar(negativo, 'aprovar', {}), erro(403));
    await Parametro.destroy({ where: { PAR_CHAVE: prestacoes.CHAVE_AUTOAPROVACAO } });
    negativo = await operar(negativo, 'aprovar', {
      destinacoes: [{ tipo: 'Reembolso à chefia', valor: '6.74' }], responsavelSaldo: 'Tesouraria', divergenciasConferidas: true,
    });
    assert.equal(negativo.aprovacao.destino.destinacoes[0].valor, 674);
    const zerado = await operar(await finalizar(await prestacoes.gravar(null, corpo(visita), autor)), 'aprovar', {});
    assert.equal(zerado.regularizacao.situacao, 'NAO_SE_APLICA');
    const aberto = await finalizar(await prestacoes.gravar(null, corpo(oficina, [], despesa), autor));
    assert.match(pdf.htmlPrestacao(aberto, {}), /NÃO APROVADA/);
    await atividades.cancelar(oficina.ID_ATIVIDADE, 'Cancelada na agenda', autor);
    const canceladoAtividade = await prestacoes.detalhar(aberto.id, autor);
    assert.equal(canceladoAtividade.acoes.alterar, false);
    assert.equal(canceladoAtividade.resumo.despesas, 674);
    await assert.rejects(operar(canceladoAtividade, 'cancelar', {}, autor), erro(400));
    const cancelado = await operar(canceladoAtividade, 'cancelar', { motivo: 'Despesa preservada no histórico.' }, autor);
    assert.equal(cancelado.situacao, 'CANCELADA');
    await assert.rejects(prestacoes.gravar(null, corpo(oficina), autor), erro(409));
    assert.ok((await prestacoes.indicadores(fin)).aprovadas >= 3);
  });

  await t.test('Crédito acima do custo continua visível e exige justificativa conferida', async () => {
    await transferir([await pedir(pernoite, pedro, 30)]);
    await pernoite.update({ ATI_CUSTO_INDIV: 20 });
    const entrada = participante(pedro, undefined);
    let excesso = await prestacoes.gravar(null, corpo(pernoite, [entrada]), autor);
    assert.equal(excesso.resumo.creditos, 3000);
    assert.equal(excesso.participantes.find((p) => p.associadoId === pedro.ID_ASSOCIADO).aPagar, 0);
    assert.equal(excesso.participantes.find((p) => p.associadoId === pedro.ID_ASSOCIADO).valorPago, 0);
    assert.ok(excesso.divergencias.some((item) => item.tipo === 'CREDITO_EXCEDENTE' && item.critica));
    await assert.rejects(finalizar(excesso), erro(400));
    entrada.justificativa = 'Custo reduzido depois da transferência. Diferença encaminhada à tesouraria.';
    excesso = await prestacoes.gravar(excesso.id, { ...corpo(pernoite, [entrada]), versao: excesso.versao }, autor);
    const aprovado = await operar(await finalizar(excesso), 'aprovar', { divergenciasConferidas: true });
    assert.equal(aprovado.resumo.saldo, 3000);
  });

  await t.test('Grava só marcados, preserva pagamentos e concilia o crédito do associado removido', async () => {
    const passeio = await atividade('Passeio');
    await transferir([await pedir(passeio, pedro, 15)]);
    const carlos = await pessoa('Carlos');
    const beatriz = await pessoa('Beatriz');
    const tabelasCredito = [SolCredito, SolCreditoDoc, BaixaCredito, UsoCredito, LanCredito];
    const lerCredito = () => Promise.all(tabelasCredito.map((model) => model.findAll({
      raw: true, order: [[model.primaryKeyAttribute, 'ASC']],
    })));
    const antesCredito = await lerCredito();
    const justificativa = 'Recebimento parcial acertado com a tesouraria.';
    const selecionados = [participante(joao, '5,25', { pagamentoConfirmado: false, justificativa }), participante(pedro, undefined)];
    for (const invalido of ['-1', '1,001']) {
      await assert.rejects(prestacoes.gravar(null, corpo(passeio, [participante(joao, invalido)]), autor), erro(400));
    }
    await assert.rejects(prestacoes.gravar(null, corpo(passeio, [selecionados[0], selecionados[0]]), autor), erro(400));
    for (const valor of ['5,25', '0', '31']) {
      const dados = corpo(passeio, [participante(joao, valor)]);
      const rascunho = await prestacoes.gravar(null, dados, autor);
      await assert.rejects(finalizar(rascunho), (error) => erro(400)(error) && /João/.test(error.message));
      await operar(rascunho, 'cancelar', { motivo: 'Rascunho substituído no teste.' }, autor);
    }
    let doc = await prestacoes.gravar(null, corpo(passeio, [...selecionados, {
      participou: false, associadoId: 'ignorado', valorPago: '-1',
    }]), autor);
    const linhas = () => PrestacaoParticipante.findAll({
      where: { PCP_FK_PRESTACAO: doc.id }, order: [['PCP_FK_ASSOCIADO', 'ASC']],
    });
    const cabecalho = async () => (await PrestacaoContas.findByPk(doc.id)).PCO_RESUMO;
    const inseridos = await linhas();
    assert.deepEqual(inseridos.map((item) => [item.PCP_FK_ASSOCIADO, item.PCP_DADOS.valorPago]), [
      [joao.ID_ASSOCIADO, 525], [pedro.ID_ASSOCIADO, 1500],
    ]);
    assert.equal(doc.resumo.participantes, 2);
    assert.equal(doc.resumo.creditos, 1500);
    assert.equal(doc.resumo.pagos, 2025);
    assert.deepEqual(await cabecalho(), doc.resumo);
    assert.equal(doc.resumo.pendentes, 2475);
    assert.equal(inseridos[0].PCP_DADOS.pagamentoConfirmado, true);
    assert.ok(doc.divergencias.some((item) => item.tipo === 'PAGAMENTO_PARCIAL' && !item.critica));
    await assert.rejects(operar(doc, 'aprovar', {}), erro(409));

    const candidatoLegado = doc.participantes.find((item) => item.associadoId === beatriz.ID_ASSOCIADO);
    await PrestacaoParticipante.create({
      PCP_FK_PRESTACAO: doc.id, PCP_FK_ASSOCIADO: beatriz.ID_ASSOCIADO, PCP_DADOS: { ...candidatoLegado, valorPago: 9999 },
    });
    await passeio.update({ ATI_CUSTO_INDIV: 35 });
    const consulta = await prestacoes.detalhar(doc.id, autor);
    assert.deepEqual(consulta.participantes.map((item) => item.valorPago), [525, 1500]);
    assert.equal(consulta.valorIndividual, 3000);
    const pagamentoParcial = consulta.divergencias.find((item) => item.associadoId === joao.ID_ASSOCIADO && item.tipo === 'PAGAMENTO_PARCIAL');
    assert.deepEqual(pagamentoParcial.valores, { 'Valor esperado': 3000, 'Valor recebido': 525, 'Diferença': 2475 });
    doc = await prestacoes.detalhar(doc.id, autor, { modo: 'alterar' });
    const linha = (associado) => doc.participantes.find((item) => item.associadoId === associado.ID_ASSOCIADO);
    assert.equal(linha(joao).valorPago, 525);
    assert.equal(linha(joao).justificativa, justificativa);
    assert.equal(linha(joao).complementoAnterior, 3000);
    assert.equal(linha(pedro).valorPago, 1500);
    assert.equal(linha(pedro).aPagar, 2000);
    assert.equal(linha(beatriz).valorPago, 3500);
    assert.equal(linha(carlos).valorPago, 3500);
    assert.equal(linha(carlos).participou, false);
    const pedidoDesatualizado = { ...corpo(passeio, [{ ...selecionados[0], aPagar: '30' }]), versao: doc.versao };
    await assert.rejects(prestacoes.gravar(doc.id, pedidoDesatualizado, autor),
      (error) => erro(409)(error) && error.dadosPublicos.conciliacao.valorIndividual === 3500);
    const revisao = await prestacoes.detalhar(doc.id, autor, { modo: 'alterar' });
    assert.ok(revisao.divergencias.some((item) => item.tipo === 'COMPLEMENTO_ALTERADO' && item.critica));
    await assert.rejects(finalizar(revisao), erro(400));
    doc = await prestacoes.gravar(doc.id, {
      ...corpo(passeio, [participante(joao, '5,25', { justificativa, aPagar: '35' }),
        participante(carlos, undefined), { ...selecionados[1], participou: false }], despesa, receita),
      versao: doc.versao,
    }, autor);
    const atualizados = await linhas();
    assert.deepEqual(atualizados.map((item) => [item.PCP_FK_ASSOCIADO, item.PCP_DADOS.valorPago]), [
      [joao.ID_ASSOCIADO, 525], [carlos.ID_ASSOCIADO, 3500],
    ]);
    assert.equal(atualizados[0].ID_PCP, inseridos[0].ID_PCP);
    assert.equal(doc.resumo.participantes, 2);
    assert.equal(doc.resumo.pagos, 4025);
    assert.equal(doc.resumo.creditos, 0);
    assert.equal(doc.resumo.receitas, 5025);
    assert.equal(doc.resumo.saldo, 4351);
    assert.deepEqual(await cabecalho(), doc.resumo);
    assert.equal(linha(pedro).participou, false);
    assert.equal(linha(pedro).valorPago, 2000);
    assert.ok(doc.divergencias.some((item) => item.tipo === 'NAO_PARTICIPANTE' && item.associadoId === pedro.ID_ASSOCIADO && item.critica));
    assert.ok((await prestacoes.historico(doc.id, autor)).some((item) => item.evento === 'PARTICIPANTE_REMOVIDO'));
    const reaberto = await prestacoes.detalhar(doc.id, autor, { modo: 'alterar' });
    assert.deepEqual(reaberto.participantes.filter((item) => item.associadoId === joao.ID_ASSOCIADO)
      .map((item) => [item.valorPago, item.justificativa, item.complementoAnterior]), [[525, justificativa, undefined]]);
    assert.deepEqual((await prestacoes.detalhar(doc.id, autor)).participantes.map((item) => item.associadoId),
      [joao.ID_ASSOCIADO, carlos.ID_ASSOCIADO]);
    assert.deepEqual(await lerCredito(), antesCredito);
  });

  await t.test('Confirma os complementos dos marcados e aprova com o mesmo resumo exibido no PDF', async () => {
    const normal = await atividade('Atividade com pagamentos automáticos');
    await maria.update({ ASS_ATIVO: true });
    const familia = await pessoa('Ana');
    await transferir([await pedir(normal, joao, 30), await pedir(normal, maria, 20)]);
    const participantes = [participante(joao), participante(maria), participante(familia),
      participante(pedro, '30', { participou: false })];
    const previa = await prestacoes.novo(normal.ID_ATIVIDADE, autor);
    assert.equal(previa.resumo.participantes, 0);
    assert.equal(previa.participantes.find((item) => item.associadoId === pedro.ID_ASSOCIADO).valorPago, 3000);
    const doc = await prestacoes.gravar(null, corpo(normal, participantes), autor);
    const gravados = (await prestacoes.detalhar(doc.id, autor)).participantes;
    assert.deepEqual(Object.fromEntries(gravados.map(({ nome, valorPago, pendente, pagamentoConfirmado }) =>
      [nome, [valorPago, pendente, pagamentoConfirmado]])), {
      João: [0, 0, true], Maria: [1000, 0, true], Ana: [3000, 0, true],
    });
    assert.deepEqual([doc.resumo.participantes, doc.resumo.creditos, doc.resumo.pagos, doc.resumo.receitas], [3, 5000, 4000, 9000]);
    assert.deepEqual(doc.divergencias, []);
    const aprovado = await operar(await finalizar(doc), 'aprovar', {});
    assert.equal(aprovado.situacao, 'APROVADA');
    assert.deepEqual(aprovado.resumo, doc.resumo);
    const html = pdf.htmlPrestacao(aprovado, {});
    assert.match(html, /<td>Valores pagos<\/td><td>R\$\s40,00/);
    assert.match(html, /<td>Receitas<\/td><td>R\$\s90,00/);
    assert.doesNotMatch(html, /<td>Pedro<\/td>/);
  });

  await t.test('Criação de categorias em despesas é atômica, normalizada e restrita ao lançamento', async () => {
    const primeira = await atividade('Despesas da primeira seção');
    const segunda = await atividade('Despesas de outra prestação');
    const nova = (nome) => ({ ...despesa[0], categoriaNome: nome, documentoFiscal: 'NF 123', total: 1 });
    const listarCategorias = async () => (await prestacoes.opcoes(autor)).categorias;
    const quantidadeAntes = (await listarCategorias()).length;
    await assert.rejects(prestacoes.categoria(null, { nome: 'Própria' }, autor), erro(403));
    await assert.rejects(prestacoes.gravar(null, corpo(primeira, [], [nova('Própria')]), intruso), erro(404));
    await assert.rejects(prestacoes.gravar(null, corpo(primeira, [participante(joao, '-1')], [nova('Própria')]), autor), erro(400));
    assert.equal((await listarCategorias()).length, quantidadeAntes);

    const [um, dois] = await Promise.all([
      prestacoes.gravar(null, corpo(primeira, [], [
        nova('  Material   de Primeiros Socorros  '), nova('material de primeiros socorros'), nova(' alimentacao '),
      ]), autor),
      prestacoes.gravar(null, corpo(segunda, [], [nova('MATERIAL de primeiros socórros')]), autor),
    ]);
    const categoriaId = um.despesas[0].categoriaId;
    assert.equal(um.despesas[1].categoriaId, categoriaId);
    assert.equal(dois.despesas[0].categoriaId, categoriaId);
    assert.equal(um.despesas[0].total, 674);
    assert.equal(um.despesas[0].documentoFiscal, 'NF 123');
    assert.equal(um.despesas[2].categoria, 'Alimentação');
    assert.equal((await listarCategorias()).length, quantidadeAntes + 1);
    const categoria = (await listarCategorias()).find((item) => item.id === categoriaId);
    assert.equal(categoria.ativa, true);
    assert.equal(categoria.nome, categoria.nome.trim().replace(/\s+/g, ' '));
    await assert.rejects(prestacoes.categoria(null, { nome: 'material  de primeiros socorros' }, fin), erro(409));
    await prestacoes.categoria(categoriaId, { nome: categoria.nome, ativa: false }, fin);
    const alterar = (linhas) => prestacoes.gravar(um.id, { ...corpo(primeira, [], linhas), versao: um.versao }, autor);
    await assert.rejects(alterar([nova('material de primeiros socorros')]), erro(400));
    const mantida = await alterar([{ ...despesa[0], id: um.despesas[0].id, categoriaId }]);
    assert.equal(mantida.despesas[0].categoriaId, categoriaId);
  });

  await t.test('Preserva uma prestação aberta legada e exige retirar da análise para corrigir pagamentos', async () => {
    const legado = await atividade('Prestação anterior');
    const entradas = [participante(joao, '30')];
    let doc = await prestacoes.gravar(null, corpo(legado, entradas), autor);
    await PrestacaoContas.update({ PCO_SITUACAO: 'ABERTA' }, { where: { ID_PRESTACAOCONTAS: doc.id } });
    await require('../migrate')();
    const row = await PrestacaoParticipante.findOne({ where: { PCP_FK_PRESTACAO: doc.id } });
    await row.update({ PCP_DADOS: { ...row.PCP_DADOS, pagamentoConfirmado: false, pendente: 3000 } });
    const revisar = await prestacoes.detalhar(doc.id, fin, { modo: 'aprovar' });
    assert.equal(revisar.participantes[0].pagamentoConfirmado, false);
    await assert.rejects(operar(revisar, 'aprovar', {}), erro(409));
    assert.equal(revisar.situacao, 'ABERTA');
    assert.equal(revisar.finalizacao, null);
    assert.equal((await prestacoes.detalhar(doc.id, autor, { modo: 'alterar' })).acoes.alterar, false);
    doc = await operar(revisar, 'retirarDaAnalise', { motivo: 'Corrigir pagamento anterior.' }, autor);
    const editar = await prestacoes.detalhar(doc.id, autor, { modo: 'alterar' });
    assert.equal(editar.pagamentosLegados, true);
    assert.equal(editar.participantes.find((item) => item.participou).valorPago, 3000);
    assert.equal((await row.reload()).PCP_DADOS.pagamentoConfirmado, false);
    const gravado = await prestacoes.gravar(doc.id, { ...corpo(legado, entradas), versao: doc.versao }, autor);
    assert.equal(gravado.pagamentosLegados, false);
    assert.equal((await operar(await finalizar(gravado), 'aprovar', {})).situacao, 'APROVADA');
  });

  await t.test('Finalização atômica, retirada da análise, rejeição e novo ciclo de revisão', async () => {
    const atv = await atividade('Novo ciclo de revisão');
    const saldo = await BaixaCredito.count();
    const uso = await UsoCredito.findAll({ raw: true, order: [[UsoCredito.primaryKeyAttribute, 'ASC']] });
    const indicadoresAntes = await prestacoes.indicadores(fin);
    let doc = await prestacoes.gravar(null, { atividadeId: atv.ID_ATIVIDADE, situacao: 'APROVADA' }, autor);
    const id = doc.id;
    assert.equal(doc.situacao, 'RASCUNHO');
    assert.equal(doc.data, null);
    assert.equal(doc.acoes.finalizar, true);
    const categoria = 'Categoria de teste para finalização atômica';
    await assert.rejects(finalizar(doc, { despesas: [{ ...despesa[0], categoriaNome: categoria }] }), erro(400));
    assert.ok(!(await prestacoes.opcoes(autor)).categorias.some((item) => item.nome === categoria));
    assert.equal((await prestacoes.indicadores(fin)).rascunhos, indicadoresAntes.rascunhos + 1);
    assert.equal((await prestacoes.indicadores(fin)).abertas, indicadoresAntes.abertas);
    assert.equal(await avisos(doc), 0);
    doc = await prestacoes.gravar(id, { versao: doc.versao, observacao: 'Em elaboração' }, autor);
    doc = await prestacoes.gravar(id, { versao: doc.versao, observacao: 'Ainda em elaboração' }, autor);
    const colega = { ...autor, id: autor.id + 100 };
    await assert.rejects(finalizar(doc, { data: '2026-11-18' }, colega), erro(403));
    await assert.rejects(finalizar(doc, { data: '2026-11-18' }, intruso), erro(404));
    const payload = { data: '2026-11-18', observacao: 'Pronta para análise', despesas: [{ ...despesa[0], categoriaNome: categoria }] };
    doc = await finalizar(doc, payload);
    assert.equal(doc.observacao, payload.observacao);
    assert.equal(doc.resumo.saldo, -674);
    assert.equal(doc.situacao, 'ABERTA');
    assert.equal((await prestacoes.indicadores(fin)).abertas, indicadoresAntes.abertas + 1);
    const revisao = await prestacoes.detalhar(id, fin, { modo: 'aprovar' });
    await assert.rejects(operar(doc, 'retirarDaAnalise', {}, autor), erro(400));
    await assert.rejects(operar(doc, 'retirarDaAnalise', { motivo: 'Fora do escopo.' }, intruso), erro(404));
    doc = await operar(doc, 'retirarDaAnalise', { motivo: 'Atualizar comprovantes.' }, autor);
    assert.equal(doc.situacao, 'RASCUNHO');
    assert.equal(doc.acoes.alterar, true);
    await assert.rejects(operar(revisao, 'aprovar', {}), erro(409));
    await assert.rejects(operar(doc, 'aprovar', {}), erro(409));
    const avisosDo = async (conta) => (await listarAvisos(null, undefined, conta.id, conta)).itens.filter((item) => item.prestacaoId === id);
    assert.deepEqual((await avisosDo(fin)).map((item) => [item.situacao, item.lida]), [['ANALISE_ENCERRADA', true]]);
    doc = await finalizar(doc, { observacao: 'Comprovantes conferidos.' });
    assert.deepEqual((await avisosDo(fin)).map((item) => [item.situacao, item.lida]), [['ABERTA', false], ['ANALISE_ENCERRADA', true]]);
    await assert.rejects(operar(revisao, 'aprovar', {}), erro(409));
    doc = await operar(doc, 'rejeitar', { motivo: 'Revisar as despesas.' });
    const rejeicao = doc.rejeicao;
    assert.equal(rejeicao.usuarioId, fin.id);
    assert.equal(rejeicao.motivo, 'Revisar as despesas.');
    assert.equal(doc.acoes.alterar, false);
    await assert.rejects(operar(doc, 'retirarDaAnalise', { motivo: 'Já analisada.' }, autor), erro(409));
    await assert.rejects(prestacoes.gravar(id, { versao: doc.versao, observacao: 'Sem retornar' }, autor), erro(409));
    doc = await operar(doc, 'retornarParaCorrecao', {}, autor);
    assert.equal(doc.situacao, 'RASCUNHO');
    assert.deepEqual(doc.rejeicao, rejeicao);
    assert.deepEqual((await avisosDo(autor)).map((item) => item.situacao), ['RETORNADA_CORRECAO', 'REJEITADA']);
    assert.equal((await avisosDo(autor))[1].motivo, rejeicao.motivo);
    doc = await finalizar(doc, { despesas: [], receitas: [{ descricao: 'Arrecadação', valor: '15' }] });
    const opostas = await Promise.allSettled([
      operar(doc, 'aprovar', {}), operar(doc, 'retirarDaAnalise', { motivo: 'Rever comprovante.' }, autor),
    ]);
    assert.equal(opostas.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal(opostas.find((r) => r.status === 'rejected').reason.status, 409);
    doc = opostas.find((r) => r.status === 'fulfilled').value;
    if (doc.situacao === 'RASCUNHO') doc = await operar(await finalizar(doc), 'aprovar', {});
    assert.equal(doc.situacao, 'APROVADA');
    assert.equal(doc.id, id);
    assert.equal((await avisosDo(autor))[0].situacao, 'APROVADA');
    const historico = await prestacoes.historico(id, autor);
    const mudancas = historico.filter((item) => item.anterior !== item.situacao).reverse();
    assert.deepEqual(mudancas.slice(0, 7).map((item) => item.evento), [
      'INCLUIDA', 'FINALIZADA', 'RETIRADA_ANALISE', 'FINALIZADA', 'REJEITADA', 'RETORNADA_CORRECAO', 'FINALIZADA',
    ]);
    assert.equal(mudancas.find((item) => item.evento === 'RETIRADA_ANALISE').motivo, 'Atualizar comprovantes.');
    assert.equal(mudancas.find((item) => item.evento === 'REJEITADA').usuarioId, fin.id);
    assert.ok(mudancas.every((item) => item.data instanceof Date));
    assert.equal(await BaixaCredito.count(), saldo);
    assert.deepEqual(await UsoCredito.findAll({ raw: true, order: [[UsoCredito.primaryKeyAttribute, 'ASC']] }), uso);
  });
});
