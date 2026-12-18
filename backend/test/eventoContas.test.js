const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { sequelize, Ramo, Sessao, Associado, Categoria, Usuario, LanCredito } = require('../models');
const { linhas } = require('../services/caixaDados');
const { allowedOrigin } = require('../middleware/originCheck');
const { hashPassword } = require('../services/passwordService');
const { normalizar } = require('../services/eventoContasEntrada');
const { calcular } = require('../services/eventoContasCalculo');

const isolado = /^scountas_caixas_teste_[a-z0-9]+$/.test(sequelize.config.database)
  && ['127.0.0.1', 'localhost', '::1'].includes(sequelize.config.host);

test('Rateios de receitas e despesas de eventos validam bases independentes', () => {
  const operacao = { chave: 'op', descricao: 'Operação compartilhada', caixas: [{ id: 1 }, { id: 2 }] };
  const regra = (criterio, a, b) => ({ criterio, destinos: [{ id: 1, base: a }, { id: 2, base: b }] });
  const entrada = (rateioReceitas, rateioDespesas) => ({
    operacoes: [{ ...operacao, rateioReceitas, rateioDespesas }],
    receitas: [{ chave: 'r', operacao: 'op', bruto: 10000, meio: 'PIX', origem: 'COLETIVA', data: '2026-01-03' }],
    despesas: [{ chave: 'd', operacao: 'op', descricao: 'Compra', quantidadeMil: 1000, unitario: 2000, data: '2026-01-03' }],
    coberturas: [],
  });
  const dados = { caixas: [{ id: 1, tipo: 'GERAL' }, { id: 2, tipo: 'SECAO' }], creditos: new Map() };
  const apuracao = calcular(normalizar(entrada(regra('PERCENTUAL', 7500, 2500), regra('VALOR', 3, 1997)), true), dados);
  assert.deepEqual(apuracao.receitas[0].rateio.map(({ bruto }) => bruto), [7500, 2500]);
  assert.deepEqual(apuracao.despesas[0].rateio.map(({ valor }) => valor), [3, 1997]);
  for (const criterio of ['PARTICIPANTES', 'CONVIDADOS', 'PARTICIPANTES_E_CONVIDADOS', 'RECEITAS']) {
    assert.throws(() => normalizar(entrada({ criterio, destinos: [] }, null), true), { status: 400 });
  }
  for (const rateio of [regra('PERCENTUAL', 10, 10), regra('PESOS', 0, 0), regra('PESOS', 1000, -1)]) {
    assert.throws(() => normalizar(entrada(rateio, null), true), { status: 400 });
  }
  assert.throws(() => calcular(normalizar(entrada(null, regra('VALOR', 3, 1996)), true), dados), { status: 400 });
});

test('Prestação de evento autentica, concilia, rateia, paga e estorna sem duplicar valores', {
  skip: !isolado && 'Use um banco PostgreSQL local scountas_caixas_teste_* vazio.',
}, async (t) => {
  await require('../database').ensureDatabase();
  const [existente] = await linhas("SELECT to_regclass('public.\"CAIXA\"') AS tabela");
  assert.equal(existente.tabela, null);
  process.env.PORT = '0';
  const senha = randomUUID();
  process.env.ADMIN_INITIAL_PASSWORD = senha;
  const server = await require('../index').start();
  t.after(async () => {
    await new Promise((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
    await sequelize.close();
  });
  const raiz = 'http://127.0.0.1:' + server.address().port + '/api';
  const competencia = '2026-01-03';
  const prova = { confirmado: true, documento: 'Evidência sintética', competencia };
  async function http(caminho, status, { cookie, method = 'GET', body, key = randomUUID() } = {}) {
    const response = await fetch(raiz + caminho, {
      method, headers: { Origin: allowedOrigin(), 'Content-Type': 'application/json', Cookie: cookie || '', 'Idempotency-Key': key },
      body: body == null ? undefined : JSON.stringify(body),
    });
    if (status === 204) { assert.equal(response.status, status); return null; }
    const result = await response.json();
    assert.equal(response.status, status, JSON.stringify(result));
    return caminho === '/auth/login' ? response.headers.get('set-cookie').split(';')[0] : result;
  }
  const login = (inscricao) => http('/auth/login', 200, { method: 'POST', body: { inscricao, senha } });
  const cookie = await login('ADMIN');
  const call = (path, status, options = {}) => http(path, status, { cookie, ...options });
  const geral = (await call('/caixas/opcoes', 200))[0].id;
  const ramo = await Ramo.create({ RAM_NOME: 'Ramo teste' });
  const secao = (nome) => Sessao.create({ SES_FK_RAMO: ramo.ID_RAMO, SES_NOME: nome });
  const secaoA = await secao('Seonee teste');
  const secaoB = await secao('Waigunga teste');
  const chefes = await Categoria.findOne({ where: { CAT_NOME: 'Chefe de Seção' } });
  const chefe = await Associado.create({
    ASS_NOME: 'Chefe teste', ASS_INSCRICAO_UEB: '990301', ASS_FK_SESSAO: secaoA.ID_SESSAO,
    ASS_FK_CATEGORIA: chefes.ID_CATEGORIA, ASS_RECEBE_CREDITO: true,
  });
  await Usuario.create({
    USU_LOGIN: chefe.ASS_INSCRICAO_UEB, USU_NOME: chefe.ASS_NOME, USU_PERFIL: 'ASSOCIADO',
    USU_FK_ASSOCIADO: chefe.ID_ASSOCIADO, USU_SENHA_HASH: await hashPassword(senha),
  });
  const chefeCookie = await login(chefe.ASS_INSCRICAO_UEB);
  await http('/prestacoes-eventos', 403, { cookie: chefeCookie });
  await linhas(`INSERT INTO "ACESSO_MENU" ("ACM_ESCOPO", "ACM_FK_ASSOCIADO", "ACM_MENU", "ACM_PERMITIDO")
    VALUES ('ASSOCIADO', $id, 'caixas-prestacao-eventos', true)`, { id: chefe.ID_ASSOCIADO });
  const menuOpcoes = await call('/prestacoes-eventos/opcoes', 200);
  const a = menuOpcoes.caixas.find((row) => row.secaoId === secaoA.ID_SESSAO).id;
  const b = menuOpcoes.caixas.find((row) => row.secaoId === secaoB.ID_SESSAO).id;
  assert.deepEqual((await http('/prestacoes-eventos/opcoes', 200, { cookie: chefeCookie })).caixas.map(({ id }) => id), [a]);
  const evento = (descricao, flags) => call('/eventos', 201, {
    method: 'POST', body: { descricao, data: competencia, valor: 5, percentual: 50, ...flags },
  });
  const semCaixa = await evento('Somente tickets', {});
  assert.equal(semCaixa.geraCreditos, true);
  assert.equal(semCaixa.arrecadacaoColetiva, false);
  const misto = await evento('Evento com as duas modalidades', { arrecadacaoColetiva: true });
  const coletivo = await evento('Somente arrecadação coletiva', { arrecadacaoColetiva: true, geraCreditos: false, valor: 0 });
  const baseCredito = {
    associadoId: chefe.ID_ASSOCIADO, eventoId: coletivo.id, valor: 200, data: competencia,
  };
  await call('/lancamentos', 409, { method: 'POST', body: baseCredito });
  const lote = { itens: [{ associadoId: chefe.ID_ASSOCIADO, tickets: 2, valorTotal: 5 }] };
  await call('/lancamentos/lote', 409, { method: 'POST', body: { eventoId: coletivo.id, ...lote } });
  await call('/lancamentos/lote', 201, { method: 'POST', body: { eventoId: misto.id, ...lote } });
  const lancamento = await call('/lancamentos', 201, { method: 'POST', body: { ...baseCredito, eventoId: misto.id } });
  assert.equal((await call(`/prestacoes-eventos/eventos/${misto.id}/creditos`, 200))[0].valor, 10000);

  const item = (chave, operacao, bruto, extra = {}) => ({
    chave, operacao, bruto, data: competencia, taxas: 0, meio: 'PIX', origem: 'COLETIVA', ...extra,
  });
  const despesa = (chave, operacao, valor, extra = {}) => ({
    chave, operacao, descricao: 'Despesa sintética', quantidadeMil: 1000, unitario: valor, data: competencia, ...extra,
  });
  const operacoes = [
    { chave: 'barraca', descricao: 'Barraca compartilhada', caixas: [{ id: a }, { id: b }] },
    { chave: 'geral', descricao: 'Diretoria', caixas: [{ id: geral }] },
  ];
  const corpo = {
    eventoId: misto.id, operacoes, receitas: [
      item('cartao', 'barraca', 100000, { meio: 'CARTAO_CREDITO', origem: 'MISTA',
        taxas: 5000, recebido: 65000, creditos: [lancamento.id] }),
      item('ticket', 'barraca', 10000, { origem: 'TICKETS_INDIVIDUAIS' }),
      item('pix', 'geral', 30000, { conferido: 30000, recebido: 30000 }),
    ],
    despesas: [
      despesa('taxa', 'barraca', 5000, { taxaReceita: 'cartao' }),
      despesa('reembolso', 'barraca', 10000, { reembolsar: true, pagador: 'Favorecido teste', categoriaNome: 'Itens da barraca' }),
      despesa('comum', null, 10000, { rateioOperacoes: { criterio: 'IGUALITARIO', destinos: [] } }),
    ],
    distribuicao: { valor: 10001, rateio: { criterio: 'IGUALITARIO', destinos: [{ id: a }, { id: b }] } },
  };
  const base = '/prestacoes-eventos';
  await call(base, 409, { method: 'POST', body: { eventoId: semCaixa.id } });
  await http(base, 403, { method: 'POST', cookie: chefeCookie, body: corpo });
  const criacao = randomUUID();
  let doc = await call(base, 201, { method: 'POST', body: corpo, key: criacao });
  assert.equal((await call(base, 201, { method: 'POST', body: corpo, key: criacao })).id, doc.id);
  const enderecoAnexos = `${raiz}${base}/${doc.id}/anexos`;
  const anexoResp = await fetch(enderecoAnexos, {
    method: 'POST', headers: { Cookie: cookie, Origin: allowedOrigin(), 'Content-Type': 'application/pdf', 'X-Nome-Arquivo': 'teste.pdf' },
    body: Buffer.from('%PDF-1.4\n%%EOF'),
  });
  assert.equal(anexoResp.status, 201);
  const { id: anexoId } = await anexoResp.json();
  assert.equal((await fetch(`${enderecoAnexos}/${anexoId}`, { headers: { Cookie: cookie } })).status, 200);
  assert.equal((await fetch(`${enderecoAnexos}/${anexoId}`, { headers: { Cookie: chefeCookie } })).status, 403);
  const extrato = async (id) => call(`/caixas/${id}/extrato`, 200);
  assert.equal(doc.apuracao.resumo.bruto, 130000);
  assert.equal(doc.apuracao.resumo.taxas, 5000);
  assert.equal(doc.apuracao.resumo.resultado, 95000);
  assert.equal(doc.apuracao.resumo.pendente, 30000);
  assert.equal(doc.apuracao.despesas.find((r) => r.chave === 'taxa').jaContada, true);
  assert.equal((await http(`${base}/${doc.id}`, 200, { cookie: chefeCookie })).conteudo.operacoes.length, 1);

  const agir = (acao, status, body = {}, key) => call(`${base}/${doc.id}/acoes/${acao}`, status, {
    method: 'POST', key, body: { competencia, versao: doc.versao, ...body },
  });
  doc = await agir('finalizar', 200);
  await call(`/lancamentos/${lancamento.id}`, 409, { method: 'DELETE' });
  await call(`${base}/${doc.id}`, 409, { method: 'PUT', body: { ...corpo, versao: doc.versao } });
  doc = await agir('rejeitar', 200, { motivo: 'Conferir despesas comuns.' });
  doc = await agir('retornar', 200);
  doc = await agir('finalizar', 200);
  const aprovar = randomUUID();
  doc = await agir('aprovar', 200, {}, aprovar);
  assert.equal(doc.efetivacaoId, null);
  assert.equal((await extrato(a)).saldo.saldoDisponivel, 0);
  assert.equal((await agir('aprovar', 200, {}, aprovar)).id, doc.id);
  const chaveLiquidar = randomUUID();
  const liquidados = await Promise.all([1, 2].map(() =>
    agir('conciliar', 200, { ...prova, recebido: 95000, receita: 'cartao' }, chaveLiquidar)));
  doc = liquidados[0];
  assert.equal(doc.efetivacaoId, liquidados[1].efetivacaoId);
  assert.ok(doc.efetivacaoId);
  assert.equal(doc.apuracao.resumo.pendente, 0);
  assert.equal((await extrato(a)).saldo.saldoDisponivel, 40001);
  assert.equal((await extrato(geral)).saldo.saldoDisponivel, 14999);
  assert.equal((await extrato(a)).saldo.saldoReservado, 5000);
  assert.equal((await extrato(b)).saldo.saldoReservado, 5000);
  assert.equal((await extrato(a)).movimentos[0].prestacaoEventoId, doc.id);
  const posterior = await call('/caixas/transferencias/simular', 200, {
    method: 'POST', body: { origemId: geral, eventoId: misto.id, criterio: 'RECEITAS', valor: '10,01',
      destinos: [{ caixaId: a }, { caixaId: b }] },
  });
  assert.deepEqual(posterior.destinos.map(({ base, valor }) => [base, valor]), [[35000, 501], [35000, 500]]);
  doc = await agir('reembolsar', 200, { ...prova, despesa: 'reembolso', meio: 'PIX', valor: 3333 });
  assert.equal(doc.reservas.reduce((total, r) => total + r.pago, 0), 3333);
  assert.equal((await extrato(a)).saldo.saldoDisponivel, 40001);
  doc = await agir('reembolsar', 200, { ...prova, despesa: 'reembolso', meio: 'PIX', valor: 6667 });
  assert.equal(doc.reservas.reduce((total, r) => total + r.pago, 0), 10000);
  assert.equal(doc.apuracao.resumo.resultado, 95000);
  await agir('estornar', 409, { ...prova, motivo: 'Estorno de teste' });
  doc = await agir('estornar', 200, { ...prova, motivo: 'Devoluções comprovadas', reembolsosDevolvidos: true });
  assert.equal(doc.situacao, 'ESTORNADA');
  for (const id of [geral, a, b]) assert.equal((await extrato(id)).saldo.saldoTotal, 0);
  assert.equal(await LanCredito.count({ where: { ID_LANCREDITO: lancamento.id } }), 1);

  const negativo = {
    eventoId: coletivo.id, operacoes: [{ chave: 'negativa', descricao: 'Operação com déficit', caixas: [{ id: a }] }], receitas: [],
    despesas: [despesa('despesa', 'negativa', 8000)],
    coberturas: [{ caixaId: a, origemId: geral, valor: 8000, documento: 'Complemento autorizado' }],
  };
  doc = await call(base, 201, { method: 'POST', body: negativo });
  doc = await agir('finalizar', 200);
  await agir('aprovar', 409);
  assert.equal((await extrato(a)).saldo.saldoTotal, 0);
  await call(`/caixas/${geral}/saldo-inicial`, 201, { method: 'POST', body: { ...prova, justificativa: 'Fundo de teste', valor: 100 } });
  doc = await agir('aprovar', 200);
  assert.equal(doc.apuracao.resumo.resultado, -8000);
  assert.equal((await extrato(a)).saldo.saldoTotal, 0);
  assert.equal((await extrato(geral)).saldo.saldoTotal, 2000);

  const equilibrado = await evento('Evento com resultado zero', { arrecadacaoColetiva: true, geraCreditos: false, valor: 0 });
  doc = await call(base, 201, { method: 'POST', body: {
    eventoId: equilibrado.id, operacoes: [{ chave: 'op', descricao: 'Operação equilibrada', caixas: [{ id: a }] }],
    receitas: [item('rec', 'op', 4000, { recebido: 4000 })], despesas: [despesa('desp', 'op', 4000)],
  } });
  doc = await agir('finalizar', 200);
  doc = await agir('aprovar', 200);
  assert.equal(doc.apuracao.resumo.resultado, 0);
  assert.equal((await extrato(a)).movimentos.filter((m) => m.prestacaoEventoId === doc.id).length, 0);
  doc = await agir('estornar', 200, { ...prova, motivo: 'Encerramento de teste com saldo zero' });
  assert.equal(doc.situacao, 'ESTORNADA');

  const modalidades = await evento('Mudança de modalidade', { arrecadacaoColetiva: true });
  const compartilhada = {
    eventoId: modalidades.id,
    operacoes: [{
      chave: 'modalidade', descricao: 'Venda compartilhada', caixas: [{ id: a }, { id: b }],
      rateioReceitas: { criterio: 'PESOS', destinos: [{ id: a, base: 1000 }, { id: b, base: 3000 }] },
      rateioDespesas: { criterio: 'RECEITAS', destinos: [] },
    }],
    receitas: [item('venda', 'modalidade', 10001, { recebido: 10001 })],
    despesas: [despesa('compra', 'modalidade', 4000), despesa('extra', 'modalidade', 500, { caixaExclusivo: b })],
  };
  doc = await call(base, 201, { method: 'POST', body: compartilhada });
  assert.deepEqual(doc.apuracao.receitas[0].rateio.map(({ caixaId, bruto }) => [caixaId, bruto]), [[a, 2500], [b, 7501]]);
  assert.deepEqual(doc.apuracao.despesas[0].rateio.map(({ caixaId, valor }) => [caixaId, valor]), [[a, 1000], [b, 3000]]);

  const legado = { criterio: 'CONVIDADOS', destinos: [] };
  await linhas(`UPDATE "PRESTACAOEVENTOOPERACAO" SET dados = jsonb_set(dados, '{rateioReceitas}', $rateio::jsonb)
    WHERE prestacao_id = $id`, { id: doc.id, rateio: JSON.stringify(legado) });
  await linhas(`UPDATE "PRESTACAOEVENTOCAIXA" SET convidados = CASE WHEN caixa_id = $a THEN 1 ELSE 3 END
    WHERE prestacao_id = $id`, { id: doc.id, a });
  const detalheLegado = await call(`${base}/${doc.id}`, 200);
  const redigir = (mudancas = {}) => ({ eventoId: modalidades.id, versao: doc.versao, ...detalheLegado.conteudo, ...mudancas });
  const previa = await call(`${base}/prever`, 200, { method: 'POST', body: { ...redigir(), prestacaoId: doc.id } });
  assert.deepEqual(previa.receitas[0].rateio.map(({ bruto }) => bruto), [2500, 7501]);
  doc = await call(`${base}/${doc.id}`, 200, { method: 'PUT', body: redigir({ observacoes: 'Revisão do rascunho' }) });
  assert.deepEqual(doc.conteudo.operacoes[0].rateioReceitas, legado);
  assert.deepEqual(doc.conteudo.operacoes[0].caixas.map(({ convidados }) => convidados), [1, 3]);

  doc = await call(`${base}/${doc.id}`, 200, {
    method: 'PUT', body: redigir({
      operacoes: [{ ...doc.conteudo.operacoes[0], caixas: [{ id: geral, convidados: 'campo antigo ignorado' }] }],
      receitas: [{ ...compartilhada.receitas[0], rateio: { criterio: 'PERCENTUAL', destinos: [{ id: b, base: 5000 }] } }],
    }),
  });
  assert.equal(doc.conteudo.operacoes[0].rateioReceitas, null);
  assert.equal(doc.conteudo.operacoes[0].rateioDespesas, null);
  assert.equal(doc.conteudo.receitas[0].rateio, null);
  assert.equal(doc.conteudo.despesas.find((d) => d.chave === 'extra').caixaExclusivo, null);
  assert.deepEqual(doc.apuracao.receitas[0].rateio.map(({ caixaId, bruto, percentual }) => [caixaId, bruto, percentual]), [[geral, 10001, 10000]]);
  assert.ok(doc.apuracao.despesas.every(({ rateio }) => rateio.length === 1 && rateio[0].caixaId === geral && rateio[0].percentual === 10000));
  const antes = (await extrato(geral)).saldo.saldoTotal;
  doc = await agir('finalizar', 200);
  doc = await agir('aprovar', 200);
  const depois = await extrato(geral);
  assert.equal(depois.saldo.saldoTotal, antes + 5501);
  assert.equal((await extrato(a)).saldo.saldoTotal, 0);
  assert.equal((await extrato(b)).saldo.saldoTotal, 0);
  await call(`${base}/${doc.id}`, 409, { method: 'PUT', body: { ...compartilhada, versao: doc.versao } });
  assert.deepEqual((await call(`${base}/${doc.id}`, 200)).apuracao, doc.apuracao);
  assert.deepEqual(await extrato(geral), depois);
});
