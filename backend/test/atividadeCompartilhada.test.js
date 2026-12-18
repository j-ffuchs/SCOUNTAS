const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { sequelize, Atividade, Ramo, Sessao, Usuario, Categoria, Associado } = require('../models');
const { ensureDatabase } = require('../database');
const { criarEscopo } = require('../services/userAccessScope');
const { linhas } = require('../services/caixaDados');
const { mapaSaldos } = require('../services/creditoService');
const { FATOS } = require('../constants/caixas');
const caixa = require('../services/caixaService');
const solicitacoes = require('../services/caixaSolicitacoes');
const vinculos = require('../services/atividadeSecoes');
const prestacao = require('../services/prestacaoContasService');
const { indicadores } = require('../services/caixaIndicadores');
const { dadosRecibo, relatorioPrestacao } = require('../services/caixaRelatorios');
const notificacoes = require('../services/notificacaoCreditoService');

const isolado = /^scountas_atividade_teste_[a-z0-9]+$/.test(sequelize.config.database)
  && ['localhost', '127.0.0.1', '::1'].includes(sequelize.config.host);

test('Atividade compartilhada concilia caixas, manifestações, reembolso e carteira', {
  skip: !isolado && 'Use um banco local scountas_atividade_teste_* vazio.',
}, async (t) => {
  t.after(() => sequelize.close());
  await ensureDatabase();
  assert.equal((await linhas(`SELECT to_regclass('public."SESSAO"') AS tabela`))[0].tabela, null);
  await sequelize.sync();
  await require('../migrate')();
  await require('../services/migrarCaixas')();
  const categoria = async (nome) => await Categoria.findOne({ where: { CAT_NOME: nome } }) || Categoria.create({ CAT_NOME: nome });
  const beneficiario = await categoria('Beneficiário');
  const chefia = await categoria('Chefe de Seção');
  async function secao(nome, ramoNome) {
    const ramo = await Ramo.create({ RAM_NOME: ramoNome });
    const sessao = await Sessao.create({ SES_NOME: nome, SES_FK_RAMO: ramo.ID_RAMO });
    const id = sessao.ID_SESSAO;
    const [conta] = await linhas('SELECT id FROM "CAIXA" WHERE secao_id = $id', { id });
    const associado = await Associado.create({ ASS_INSCRICAO_UEB: 'Chefe ' + nome, ASS_NOME: 'Chefe ' + nome,
      ASS_FK_SESSAO: id, ASS_FK_CATEGORIA: chefia.ID_CATEGORIA });
    const usuario = await Usuario.create({ USU_LOGIN: associado.ASS_INSCRICAO_UEB, USU_NOME: nome,
      USU_PERFIL: 'ASSOCIADO', USU_FK_ASSOCIADO: associado.ID_ASSOCIADO });
    const user = { id: usuario.ID_USUARIO, nome, perfil: 'ASSOCIADO', sessaoId: id, associadoId: associado.ID_ASSOCIADO,
      categoria: 'Chefe de Seção', menus: ['prestacao-contas', 'atividades'] };
    user.escopoAcesso = criarEscopo(user, { ...sessao.get(), Ramo: ramo });
    return { id, caixaId: conta.id, user };
  }
  const a = await secao('Seonee', 'Lobinho');
  const b = await secao('Waigunga', 'Escoteiro');
  const c = await secao('Apoio', 'Sênior');
  const d = await secao('Externo', 'Pioneiro');
  const administrador = await Usuario.create({ USU_LOGIN: 'Tesouraria', USU_NOME: 'Tesouraria', USU_PERFIL: 'ADMIN' });
  const admin = { id: administrador.ID_USUARIO, nome: 'Tesouraria', perfil: 'ADMIN' };
  const data = '2026-11-01';
  const pessoa = await Associado.create({ ASS_INSCRICAO_UEB: '001', ASS_NOME: 'Participante', ASS_FK_SESSAO: a.id,
    ASS_FK_CATEGORIA: beneficiario.ID_CATEGORIA, ASS_RECEBE_CREDITO: true });
  async function atividade(descricao, custo) {
    return sequelize.transaction(async (transaction) => {
      const row = await Atividade.create({ ATI_DESCRICAO: descricao, ATI_FK_SESSAO: a.id,
        ATI_DATA_INI: data, ATI_DATA_FIN: data, ATI_CUSTO_INDIV: custo }, { transaction });
      const secoes = vinculos.normalizar([{ id: a.id }, { id: b.id, responsavelId: b.user.id }, { id: c.id, financeira: false }], a.id);
      await vinculos.gravar(row.ID_ATIVIDADE, a.id, secoes, transaction);
      return row.ID_ATIVIDADE;
    });
  }
  const operar = (doc, acao, dados = {}, user = admin) => prestacao.mudarSituacao(doc.id, acao,
    { versao: doc.versao, revisaoFinanceira: doc.revisaoFinanceira, ...dados }, user);
  const saldo = (secao) => caixa.consultarSaldo(secao.caixaId);
  const prova = () => ({ chave: randomUUID(), competencia: data, confirmado: true, documento: 'Comprovante nº 1', motivo: 'Conferido.' });
  await caixa.executar({ usuarioId: admin.id, chave: randomUUID(), tipo: 'AJUSTE', competencia: data,
    descricao: 'Saldo sintético', caixas: [a.caixaId, b.caixaId] }, async (ctx) => {
    for (const secao of [a, b]) await caixa.movimentar(ctx, { caixaId: secao.caixaId, natureza: 'ENTRADA', fato: FATOS.AJUSTE, valor: 60000 });
  });

  const atividadeId = await atividade('Acampamento compartilhado', 0);
  const financeiro = { gestor: true, user: admin };
  const reservaAntecipada = await solicitacoes.criar(financeiro, randomUUID(), { atividadeId, secaoId: a.id,
    competencia: data, prazo: data, finalidade: 'Previsão de reembolso', itens: [{ caixaId: a.caixaId, valor: '150' }] });
  await solicitacoes.decidir(financeiro, reservaAntecipada.id, 'autorizar', randomUUID(), { competencia: data });
  assert.equal((await saldo(a)).saldoLivre, 45000);
  const corpo = { atividadeId, data, participantes: [], receitas: [], despesas: [{ descricao: 'Mercado', quantidade: '1',
    unitario: '700', reembolsar: true, responsavelPagamento: 'Chefia da Seonee' }], financeiroAtividade: {
    despesa: { criterio: 'PARTICIPANTES', destinos: [] }, exigeConcordancia: true, reaproveitarReservas: true,
    bases: [{ caixaId: a.caixaId, participantes: 2, motivo: 'Base acordada' }, { caixaId: b.caixaId, participantes: 5, motivo: 'Base acordada' }],
    coberturas: [[a, 20000], [b, 50000]].map(([s, valor]) => ({ caixaId: s.caixaId, origemId: s.caixaId, valor, motivo: 'Caixa próprio' })),
  } };
  await assert.rejects(prestacao.preverRateio(null, corpo, c.user, atividadeId), { status: 403 });
  const previa = await prestacao.preverRateio(null, corpo, a.user, atividadeId);
  assert.deepEqual(previa.projecoes.map((c) => c.saldoProjetado), [40000]);
  let doc = await prestacao.gravar(null, corpo, a.user);
  assert.equal((await prestacao.listar(b.user)).length, 1);
  assert.equal((await prestacao.listar(c.user)).length, 1);
  await assert.rejects(prestacao.detalhar(doc.id, d.user), { status: 404 });
  assert.deepEqual(doc.financeiroAtividade.apuracao.despesas[0].rateio.map(({ valor }) => valor), [20000, 50000]);
  doc = await operar(doc, 'finalizar', corpo, a.user);
  const avisosB = () => notificacoes.listar(null, undefined, b.user.id, b.user).then((r) => r.itens);
  assert.equal((await avisosB()).filter((n) => n.situacao === 'CONCORDANCIA_SOLICITADA' && n.documentoId === doc.id).length, 1);
  await assert.rejects(operar(doc, 'ciencia', { decisao: 'CONCORDO' }, c.user), { status: 403 });
  const consultarAprovacao = () => prestacao.detalhar(doc.id, admin, { modo: 'aprovar' });
  await assert.rejects(operar(await consultarAprovacao(), 'aprovar'), /Aguarde a concordância/);
  doc = await operar(doc, 'ciencia', { decisao: 'CONCORDO' }, a.user);
  doc = await operar(doc, 'ciencia', { decisao: 'CONCORDO' }, b.user);
  const vistaChefia = await prestacao.detalhar(doc.id, b.user);
  assert.deepEqual(vistaChefia.financeiroAtividade.projecoes.map(({ caixaId }) => caixaId), [b.caixaId]);
  const ajustarB = (natureza) => caixa.executar({ usuarioId: admin.id, chave: randomUUID(), tipo: 'AJUSTE',
    competencia: data, descricao: 'Ajuste sintético', caixas: [b.caixaId] }, (ctx) => caixa.movimentar(ctx, {
    caixaId: b.caixaId, natureza, fato: FATOS.AJUSTE, valor: 15000,
  }));
  await ajustarB('SAIDA');
  await assert.rejects(operar(await consultarAprovacao(), 'aprovar'), /Saldo disponível insuficiente em Waigunga/);
  await assert.rejects(operar(await consultarAprovacao(), 'aprovar'), /Saldo disponível insuficiente em Waigunga/);
  assert.equal((await avisosB()).filter((n) => n.situacao === 'SALDO_INSUFICIENTE').length, 1);
  assert.equal((await saldo(a)).saldoLivre, 45000);
  assert.equal((await linhas('SELECT situacao FROM "CAIXADOCUMENTO" WHERE id = $id', reservaAntecipada))[0].situacao, 'AUTORIZADA');
  await ajustarB('ENTRADA');
  doc = await operar(await consultarAprovacao(), 'aprovar');
  assert.equal((await linhas('SELECT situacao FROM "CAIXADOCUMENTO" WHERE id = $id', reservaAntecipada))[0].situacao, 'CANCELADA');
  for (const [s, esperado] of [[a, 40000], [b, 10000]]) assert.equal((await saldo(s)).saldoLivre, esperado);
  const despesaId = doc.financeiroAtividade.reembolsos[0].despesaId;
  doc = await operar(doc, 'pagarReembolso', { ...prova(), despesaId, valor: 35000, meio: 'PIX' });
  assert.deepEqual(doc.financeiroAtividade.reembolsos.map(({ pago, pendente }) => [pago, pendente]), [[10000, 10000], [25000, 25000]]);
  const painel = await indicadores(b.user, { de: '2026-11-01', ate: '2026-11-30' });
  assert.equal(painel.saldo.saldoTotal, 35000);
  assert.equal(painel.pendencias.reembolsos, 25000);
  assert.equal(painel.evolucao.at(-1).saldo, 35000);
  assert.equal(Object.hasOwn(painel.saldo, 'saldoGeral'), false);
  await assert.rejects(indicadores(b.user, { secaoId: a.id }), { status: 403 });
  const operacao = doc.financeiroAtividade.recibos.find((r) => r.tipo === 'ATIVIDADE_REEMBOLSAR').id;
  const filtro = { operacao, caixaId: b.caixaId, user: b.user };
  const original = await dadosRecibo(filtro);
  assert.deepEqual(original.dados.map((m) => [m.caixa, m.saldoAnterior, m.valor, m.saldoPosterior]), [['Waigunga', 60000, 25000, 35000]]);
  await assert.rejects(dadosRecibo({ ...filtro, user: d.user }), { status: 404 });
  await assert.rejects(relatorioPrestacao('atividade', doc.id, b.user, a.id), { status: 404 });
  if (process.env.SCOUNTAS_PDF_CHECK) {
    const { writeFile } = require('node:fs/promises');
    const { join } = require('node:path');
    for (const [nome, op] of [['demonstrativo', undefined], ['reembolso', operacao]]) {
      const { conteudo } = await relatorioPrestacao('atividade', doc.id, b.user, b.id, op);
      assert.equal(conteudo.subarray(0, 5).toString(), '%PDF-');
      await writeFile(join(process.env.SCOUNTAS_PDF_CHECK, nome + '.pdf'), conteudo);
    }
  }
  await assert.rejects(operar(doc, 'estornarFinanceiro', prova()), /devolução dos reembolsos/);
  doc = await operar(doc, 'estornarFinanceiro', { ...prova(), reembolsosDevolvidos: true });
  const reverso = await dadosRecibo(filtro);
  assert.equal(reverso.operacao.estornado, true);
  assert.deepEqual(reverso.dados, original.dados);
  for (const s of [a, b]) assert.equal((await saldo(s)).saldoLivre, 60000);

  const entrada = { atividadeId: await atividade('Oficina compartilhada', 100), data, despesas: [], receitas: [],
    participantes: [{ associadoId: pessoa.ID_ASSOCIADO, participou: true, pagamentoConfirmado: true, valorPago: '100' }],
    financeiroAtividade: { caixasPositivos: [{ caixaId: a.caixaId, valor: 6000 }], creditos: [{ caixaId: a.caixaId, valor: 4000 }] } };
  doc = await prestacao.gravar(null, entrada, a.user);
  doc = await operar(doc, 'finalizar', entrada, a.user);
  doc = await operar(await consultarAprovacao(), 'aprovar');
  assert.equal((await saldo(a)).saldoLivre, 66000);
  assert.equal((await mapaSaldos([pessoa.ID_ASSOCIADO])).get(pessoa.ID_ASSOCIADO), 40);
  doc = await operar(doc, 'estornarFinanceiro', prova());
  assert.equal((await saldo(a)).saldoLivre, 60000);
  assert.equal((await mapaSaldos([pessoa.ID_ASSOCIADO])).get(pessoa.ID_ASSOCIADO) || 0, 0);

  const terceira = await atividade('Atividade com adiantamento', 0);
  const adiantado = await solicitacoes.criar(financeiro, randomUUID(), { atividadeId: terceira, secaoId: a.id,
    competencia: data, prazo: data, finalidade: 'Adiantamento', itens: [{ caixaId: a.caixaId, valor: '50' }] });
  const decidir = (acao, campos = {}) => solicitacoes.decidir(financeiro, adiantado.id, acao, randomUUID(), { ...prova(), ...campos });
  await decidir('autorizar');
  await decidir('baixar', { meio: 'PIX', beneficiario: 'Chefia' });
  const [{ id: itemId }] = await linhas('SELECT id FROM "CAIXADOCUMENTOITEM" WHERE documento_id = $id', adiantado);
  await decidir('utilizar', { itemId, valor: '50' });
  const despesaAdiantada = { atividadeId: terceira, data, despesas: [{ descricao: 'Material', quantidade: '1', unitario: '50',
    rateio: { criterio: 'EXCLUSIVO', destinos: [{ id: a.caixaId }] } }], receitas: [], participantes: [], financeiroAtividade: {} };
  doc = await prestacao.gravar(null, despesaAdiantada, a.user);
  doc = await operar(doc, 'finalizar', despesaAdiantada, a.user);
  doc = await operar(await consultarAprovacao(), 'aprovar');
  assert.equal((await saldo(a)).saldoLivre, 55000);
  await assert.rejects(operar(doc, 'estornarFinanceiro', prova()), /devolução dos adiantamentos/);
  await decidir('devolver', { itemId, valor: '50', devolverValorUtilizado: true, justificativa: 'Valor devolvido.' });
  doc = await operar(doc, 'estornarFinanceiro', prova());
  assert.equal((await saldo(a)).saldoLivre, 60000);

  const quarta = await atividade('Atividade financiada por dois caixas', 0);
  async function pagarComRecursos(secao, modalidade, valor, finalidade) {
    const escopo = { gestor: false, user: secao.user, secaoId: secao.id };
    const solicitacao = await solicitacoes.criar(escopo, randomUUID(), { atividadeId: quarta, secaoId: secao.id,
      modalidade, competencia: data, finalidade, itens: [{ caixaId: secao.caixaId, valor }] });
    const decidir = (quem, acao, campos = {}) => solicitacoes.decidir(quem, solicitacao.id, acao, randomUUID(),
      { ...prova(), justificativa: 'Conferido.', ...campos });
    await decidir(financeiro, 'autorizar');
    await decidir(financeiro, 'baixar', { meio: 'PIX', beneficiario: 'Fornecedor' });
    const docs = require('../services/caixaDocumentos');
    const [{ id: itemId }] = await docs.itens(solicitacao.id);
    await decidir(escopo, 'comprovar', { itemId, descricao: finalidade, quantidade: '1', valorUnitario: valor });
    const registro = (await docs.detalhar(escopo, 'SOLICITACAO', solicitacao.id)).historico.find((h) => h.acao === 'SOLICITACAO_COMPROVAR');
    await decidir(financeiro, 'aprovarComprovacao', { eventoId: registro.id });
    return { itemId, decidir };
  }
  const materialA = await pagarComRecursos(a, 'CUSTEIO', '20', 'Material da Seonee');
  const materialB = await pagarComRecursos(b, 'CUSTEIO', '50', 'Material da Waigunga');
  const transporte = await pagarComRecursos(b, 'ADIANTAMENTO', '20', 'Transporte');
  const exclusivaB = { criterio: 'EXCLUSIVO', destinos: [{ id: b.caixaId }] };
  const aporte = { atividadeId: quarta, data, participantes: [],
    receitas: [{ descricao: 'Arrecadação do transporte', valor: '20', rateio: exclusivaB }],
    despesas: [{ descricao: 'Material compartilhado', quantidade: '1', unitario: '70', fontesCaixa: [
      { itemId: materialA.itemId, valor: 2000 }, { itemId: materialB.itemId, valor: 5000 },
    ] }, { descricao: 'Transporte', quantidade: '1', unitario: '20', rateio: exclusivaB,
      fontesCaixa: [{ itemId: transporte.itemId, valor: 2000 }] }], financeiroAtividade: {
      despesa: { criterio: 'PARTICIPANTES', destinos: [] },
      bases: [{ caixaId: a.caixaId, participantes: 2, motivo: 'Base acordada' }, { caixaId: b.caixaId, participantes: 5, motivo: 'Base acordada' }],
    } };
  doc = await prestacao.gravar(null, aporte, a.user);
  assert.ok(doc.financeiroAtividade.apuracao.problemas.some((erro) => /comprove|devolução/i.test(erro)));
  await transporte.decidir(financeiro, 'devolver', { itemId: transporte.itemId, valor: '20' });
  doc = await operar(doc, 'finalizar', aporte, a.user);
  doc = await operar(await consultarAprovacao(), 'aprovar');
  const resultado = doc.financeiroAtividade.apuracao;
  assert.deepEqual([resultado.receitasTotal, resultado.despesasTotal], [2000, 9000]);
  assert.deepEqual(resultado.caixas.map((c) => c.liquidar), [0, 0]);
  assert.equal((await saldo(a)).saldoLivre, 58000);
  assert.equal((await saldo(b)).saldoLivre, 55000);
});
