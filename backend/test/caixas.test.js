const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { sequelize, Ramo, Sessao, Atividade, Associado, Categoria, Usuario, Evento, LanCredito } = require('../models');
const { ensureDatabase } = require('../database');
const { allowedOrigin } = require('../middleware/originCheck');
const { hashPassword } = require('../services/passwordService');
const { ratear } = require('../services/rateioService');
const migrarCaixas = require('../services/migrarCaixas');
const caixa = require('../services/caixaService');
const consulta = require('../services/caixaConsulta');
const { linhas } = require('../services/caixaDados');
const { FATOS } = require('../constants/caixas');

test('Rateio exato, bases zero, critérios manuais e desempate estável', () => {
  const resultado = (totalCentavos, criterio, destinos) => ratear({
    totalCentavos, criterio, destinos: destinos.map(([destinoId, base]) => ({ destinoId, base })),
  }).map(({ destinoId, valorCentavos, percentualCentesimos }) => [destinoId, valorCentavos, percentualCentesimos]);
  assert.deepEqual(resultado(70000, 'PARTICIPANTES', [[2, 5], [1, 2]]), [[1, 20000, 2857], [2, 50000, 7143]]);
  assert.deepEqual(resultado(2, 'IGUALITARIO', [[3], [1], [2]]), [[1, 1, 3334], [2, 1, 3333], [3, 0, 3333]]);
  assert.deepEqual(resultado(101, 'PERCENTUAL', [[1, 5000], [2, 5000]]), [[1, 51, 5000], [2, 50, 5000]]);
  assert.deepEqual(resultado(10, 'VALOR', [[1, 6], [2, 4]]), [[1, 6, 6000], [2, 4, 4000]]);
  assert.deepEqual(resultado(0, 'VALOR', [[1, 0]]), [[1, 0, 0]]);
  assert.deepEqual(resultado(10, 'EXCLUSIVO', [[2]]), [[2, 10, 10000]]);
  for (const criterio of ['CONVIDADOS', 'PARTICIPANTES_E_CONVIDADOS', 'ASSOCIADOS_ATIVOS', 'RECEITAS', 'CONTRIBUICAO', 'PESOS']) {
    assert.deepEqual(resultado(99_999_999_999_999, criterio, [[1, Number.MAX_SAFE_INTEGER], [2, 1]]), [
      [1, 99_999_999_999_999, 10000], [2, 0, 0],
    ]);
  }
  assert.throws(() => resultado(10, 'RECEITAS', [[1, 0]]), { status: 400 });
  assert.throws(() => resultado(10, 'PERCENTUAL', [[1, 10]]), { status: 400 });
  assert.throws(() => resultado(10, 'VALOR', [[1, 9]]), { status: 400 });
  assert.throws(() => resultado(10, 'EXCLUSIVO', [[1], [2]]), { status: 400 });
  assert.throws(() => resultado(10, 'IGUALITARIO', [[1], [1]]), { status: 400 });
});

const isolado = /^scountas_caixas_teste_[a-z0-9]+$/.test(sequelize.config.database)
  && ['localhost', '127.0.0.1', '::1'].includes(sequelize.config.host);

test('Fundação dos caixas em uma atualização de banco e nos fluxos autenticados', {
  skip: !isolado && 'Use um banco PostgreSQL local scountas_caixas_teste_* vazio.',
}, async (t) => {
  let server;
  t.after(async () => {
    if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await sequelize.close();
  });
  await ensureDatabase();
  const [existente] = await linhas("SELECT to_regclass('public.\"SESSAO\"') AS tabela");
  assert.equal(existente.tabela, null, 'Execute o teste em um banco vazio.');
  await sequelize.sync();
  const ramo = await Ramo.create({ RAM_NOME: 'Ramo sintético' });
  const novaSecao = (nome) => Sessao.create({ SES_NOME: nome, SES_FK_RAMO: ramo.ID_RAMO });
  const seonee = await novaSecao('Seonee teste');
  const secaoSemAtividade = await novaSecao('Seção protegida pelo caixa');
  const novaAtividade = (descricao) => Atividade.create({
    ATI_DESCRICAO: descricao, ATI_FK_SESSAO: seonee.ID_SESSAO,
    ATI_DATA_INI: '2026-01-01', ATI_DATA_FIN: '2026-01-02', ATI_CUSTO_INDIV: 0,
  });
  const atividade = await novaAtividade('Atividade legada');

  // Recria a instalação com as duas primeiras versões já registradas.
  await sequelize.transaction(async (transaction) => {
    await sequelize.query(`
      CREATE TABLE "MIGRACAO_CAIXAS" (
        versao text PRIMARY KEY, aplicada_em timestamptz NOT NULL DEFAULT clock_timestamp()
      )
    `, { transaction });
    for (const versao of ['001-caixas.sql', '002-atividade-secao.sql']) {
      const sql = await readFile(path.join(__dirname, '../migrations', versao), 'utf8');
      await sequelize.query(sql, { transaction });
      await linhas('INSERT INTO "MIGRACAO_CAIXAS" (versao) VALUES ($1)', [versao], transaction);
    }
  });
  const [caixaLegado] = await linhas('SELECT id FROM "CAIXA" WHERE secao_id = $1', [secaoSemAtividade.ID_SESSAO]);
  const operador = await Usuario.create({ USU_LOGIN: 'OPERADOR-LEGADO', USU_NOME: 'Operador sintético', USU_PERFIL: 'ADMIN' });
  const operacaoLegada = randomUUID();
  const horarioLegado = '2026-01-01T13:15:00.000Z';
  await linhas(`
    INSERT INTO "CAIXAOPERACAO" (id, usuario_id, chave, tipo, dados, competencia, descricao, criado_em)
    VALUES ($1, $2, $3, 'AJUSTE', '{}', '2026-01-01', 'Operação anterior à atualização', $4)
  `, [operacaoLegada, operador.ID_USUARIO, randomUUID(), horarioLegado]);
  await linhas(`
    INSERT INTO "CAIXAMOVIMENTACAO"
      (caixa_id, operacao_id, competencia, natureza, fato, valor, saldo_anterior, saldo_posterior)
    VALUES ($1, $2, '2026-01-01', 'ENTRADA', 'AJUSTE', 42.50, 0, 42.50)
  `, [caixaLegado.id, operacaoLegada]);
  await linhas('INSERT INTO "CAIXARESERVA" (caixa_id, operacao_id, valor) VALUES ($1, $2, 10)', [
    caixaLegado.id, operacaoLegada,
  ]);

  await Promise.all([migrarCaixas(), migrarCaixas()]);
  const versoes = await linhas('SELECT versao FROM "MIGRACAO_CAIXAS" ORDER BY versao');
  assert.deepEqual(versoes.map(({ versao }) => versao), [
    '001-caixas.sql', '002-atividade-secao.sql', '003-caixas-metadados-extrato.sql',
    '004-caixas-movimentacoes.sql',
    '005-prestacao-eventos.sql',
    '006-prestacao-atividades-compartilhadas.sql',
    '007-solicitacao-recursos.sql',
    '008-caixas-notificacoes.sql', '009-caixa-anexo-exclusao.sql',
  ]);
  const [legadoPreservado] = await linhas('SELECT efetivado_em FROM "CAIXAMOVIMENTACAO" WHERE operacao_id = $1', [operacaoLegada]);
  assert.equal(legadoPreservado.efetivado_em, null);
  const waigunga = await novaSecao('Waigunga teste');
  const nova = await novaAtividade('Nova atividade');
  await nova.update({ ATI_FK_SESSAO: waigunga.ID_SESSAO });
  assert.deepEqual(await linhas('SELECT atividade_id, secao_id FROM "ATIVIDADESECAO" WHERE organizadora ORDER BY atividade_id'), [
    { atividade_id: atividade.ID_ATIVIDADE, secao_id: seonee.ID_SESSAO },
    { atividade_id: nova.ID_ATIVIDADE, secao_id: waigunga.ID_SESSAO },
  ]);
  await linhas('INSERT INTO "ATIVIDADESECAO" (atividade_id, secao_id, participa_financeiramente) VALUES ($1, $2, false)', [
    atividade.ID_ATIVIDADE, waigunga.ID_SESSAO,
  ]);
  await assert.rejects(sequelize.query("INSERT INTO \"CAIXA\" (tipo) VALUES ('GERAL')"), (e) => e.parent?.code === '23505');
  await assert.rejects(secaoSemAtividade.destroy(), (e) => /CAIXA/.test(e.parent?.constraint ?? ''));

  const senha = randomUUID();
  process.env.PORT = '0';
  process.env.ADMIN_INITIAL_PASSWORD = senha;
  server = await require('../index').start();
  const raiz = 'http://127.0.0.1:' + server.address().port + '/api';
  const admin = await Usuario.findOne({ where: { USU_LOGIN: 'ADMIN' } });
  const user = { id: admin.ID_USUARIO, perfil: 'ADMIN' };
  const catalogo = await consulta.opcoes(user);
  assert.equal(catalogo.length, 4);
  const geral = catalogo.find((item) => item.tipo === 'GERAL').id;
  const a = catalogo.find((item) => item.secaoId === seonee.ID_SESSAO).id;
  const b = catalogo.find((item) => item.secaoId === waigunga.ID_SESSAO).id;

  async function login(inscricao) {
    const resposta = await fetch(raiz + '/auth/login', {
      method: 'POST', headers: { Origin: allowedOrigin(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ inscricao, senha }),
    });
    assert.equal(resposta.status, 200);
    return resposta.headers.get('set-cookie').split(';')[0];
  }
  const chave = randomUUID();
  const corpo = { competencia: '2026-01-01', valor: '700,00', documento: 'Inventário sintético', justificativa: 'Implantação em teste' };
  const criarSaldo = (cookie, id, body, token = chave) => fetch(`${raiz}/caixas/${id}/saldo-inicial`, {
    method: 'POST', headers: { Cookie: cookie, Origin: allowedOrigin(), 'Content-Type': 'application/json', 'Idempotency-Key': token },
    body: JSON.stringify(body),
  });
  const get = (cookie, caminho) => fetch(raiz + caminho, { headers: { Cookie: cookie } });
  const adminCookie = await login('ADMIN');
  const respostaLegado = await get(adminCookie, `/caixas/${caixaLegado.id}/extrato`);
  assert.equal(respostaLegado.status, 200);
  const extratoLegado = await respostaLegado.json();
  assert.equal(extratoLegado.movimentos[0].dataHora, horarioLegado);
  assert.equal(extratoLegado.movimentos[0].saldoAcumulado, 4250);
  assert.equal(extratoLegado.reservas[0].dataHora, horarioLegado);
  assert.equal(extratoLegado.reservas[0].valor, 1000);
  const detalheLegado = await get(adminCookie, `/caixas/${caixaLegado.id}/operacoes/${operacaoLegada}`);
  assert.equal(detalheLegado.status, 200);
  assert.equal((await detalheLegado.json())[0].dataHora, horarioLegado);
  const inicial = await criarSaldo(adminCookie, geral, corpo);
  assert.equal(inicial.status, 201, inicial.status === 201 ? undefined : await inicial.clone().text());
  const opInicial = await inicial.json();
  const [movimentoNovo] = await linhas('SELECT efetivado_em FROM "CAIXAMOVIMENTACAO" WHERE operacao_id = $1', [opInicial.id]);
  assert.ok(movimentoNovo.efetivado_em instanceof Date);
  assert.equal((await criarSaldo(adminCookie, geral, corpo)).status, 200);
  assert.equal((await criarSaldo(adminCookie, geral, { ...corpo, valor: 701 })).status, 409);
  assert.equal((await criarSaldo(adminCookie, geral, corpo, randomUUID())).status, 409);
  assert.equal((await criarSaldo(adminCookie, a, { ...corpo, valor: '200,00' }, randomUUID())).status, 201);

  const chefeCat = await Categoria.findOne({ where: { CAT_NOME: 'Chefe de Seção' } });
  const chefe = await Associado.create({
    ASS_INSCRICAO_UEB: '900001', ASS_NOME: 'Chefe sintético', ASS_FK_SESSAO: seonee.ID_SESSAO,
    ASS_FK_CATEGORIA: chefeCat.ID_CATEGORIA, ASS_RECEBE_CREDITO: true,
  });
  await Usuario.create({
    USU_LOGIN: chefe.ASS_INSCRICAO_UEB, USU_NOME: chefe.ASS_NOME, USU_PERFIL: 'ASSOCIADO',
    USU_FK_ASSOCIADO: chefe.ID_ASSOCIADO, USU_SENHA_HASH: await hashPassword(senha),
  });
  const evento = await Evento.create({ EVE_DESCRICAO: 'Evento sintético', EVE_DATA_REAL: '2026-01-01', EVE_VALOR: 23, EVE_PERCENTUAL: 100 });
  await LanCredito.create({
    LCR_FK_ASSOCIADO: chefe.ID_ASSOCIADO, LCR_FK_EVENTO: evento.ID_EVENTO, LCR_DATA: '2026-01-01',
    LCR_VALOR: 23, LCR_VALOR_TOTAL: 23, LCR_PERCENTUAL: 100,
  });
  const chefeCookie = await login(chefe.ASS_INSCRICAO_UEB);
  const minhaPosicao = await get(chefeCookie, '/caixas');
  assert.equal(minhaPosicao.status, 200);
  const { registros, consolidado } = await minhaPosicao.json();
  assert.deepEqual(registros.map((c) => c.id), [a]);
  assert.equal(consolidado, null);
  assert.equal((await get(chefeCookie, `/caixas/${geral}/extrato`)).status, 404);
  assert.equal((await get(chefeCookie, `/caixas/${b}/extrato`)).status, 404);
  assert.equal((await get(chefeCookie, `/caixas/${a}/operacoes/${opInicial.id}`)).status, 404);
  assert.equal((await criarSaldo(chefeCookie, a, corpo, randomUUID())).status, 403);
  assert.equal((await get('', '/caixas')).status, 401);
  assert.deepEqual((await consulta.posicao(user)).consolidado, {
    saldoGeral: 70000, saldoSecoes: 24250, saldoColetivo: 94250, creditosIndividuais: 2300,
  });
  await assert.rejects(consulta.posicao({ perfil: 'RESPONSAVEL' }), { status: 403 });
  await assert.rejects(consulta.posicao({
    perfil: 'ASSOCIADO', categoria: 'Beneficiário', sessaoId: seonee.ID_SESSAO,
  }), { status: 403 });

  const comando = (tipo, caixas, dados = {}) => ({
    tipo, caixas, dados, usuarioId: user.id, chave: randomUUID(),
    competencia: '2026-01-02', descricao: 'Operação sintética', documento: 'Ref de teste',
  });
  const reservas = await Promise.allSettled([0, 1].map(() =>
    caixa.executar(comando('RESERVAR', [a], { valor: 15000 }), (ctx) => caixa.reservar(ctx, { caixaId: a, valor: 15000 })),
  ));
  assert.equal(reservas.filter(({ status }) => status === 'fulfilled').length, 1);
  assert.equal(reservas.find(({ status }) => status === 'rejected').reason.status, 409);
  const extratoReserva = await consulta.extrato(user, a);
  assert.equal(extratoReserva.saldo.saldoTotal, 20000);
  assert.equal(extratoReserva.saldo.saldoDisponivel, 5000);
  assert.equal(extratoReserva.movimentos.length, 1);
  const [reserva] = extratoReserva.reservas;
  await caixa.executar(comando('BAIXAR', [a], { reservaId: reserva.id, valor: 9000 }),
    (ctx) => caixa.efetivar(ctx, { reservaId: reserva.id, valor: 9000 }));
  await caixa.executar(comando('CANCELAR_RESERVA', [a], { reservaId: reserva.id, valor: 6000 }),
    (ctx) => caixa.liberar(ctx, { reservaId: reserva.id, valor: 6000 }));
  assert.equal((await caixa.consultarSaldo(a)).saldoDisponivel, 11000);
  assert.equal((await caixa.consultarSaldo(a)).saldoReservado, 0);

  const transf = { origemId: geral, destinos: [{ caixaId: a, valor: 5000 }, { caixaId: b, valor: 10000 }] };
  const pedido = { ...comando('TRANSFERENCIA', [geral, a, b], transf), atividadeId: atividade.ID_ATIVIDADE };
  await assert.rejects(caixa.executar(pedido, async (ctx) => {
    await caixa.transferir(ctx, transf);
    throw new Error('Falha simulada após as escritas');
  }), /Falha simulada/);
  assert.equal((await caixa.consultarSaldo(geral)).saldoTotal, 70000);
  assert.equal((await caixa.consultarSaldo(a)).saldoTotal, 11000);
  assert.equal((await caixa.consultarSaldo(b)).saldoTotal, 0);
  const transferencia = await caixa.executar(pedido, (ctx) => caixa.transferir(ctx, transf));
  assert.equal((await caixa.executar(pedido, () => assert.fail('Reenvio executou novamente'))).id, transferencia.id);
  assert.equal((await caixa.consultarSaldo(geral)).saldoTotal, 55000);
  const filtrado = await consulta.extrato(user, a, {
    de: '2026-01-02', ate: '2026-01-02', fato: FATOS.TRANSFERENCIA_RECEBIDA, atividadeId: atividade.ID_ATIVIDADE, documento: 'ref de',
  });
  assert.equal(filtrado.saldo.saldoAnterior, 20000);
  assert.equal(filtrado.movimentos.length, 1);
  assert.equal(filtrado.movimentos[0].saldoAcumulado, 16000);

  const bloquearEstorno = (ctx) => caixa.reservar(ctx, { caixaId: b, valor: 1 });
  await caixa.executar(comando('RESERVAR', [b], { valor: 1 }), bloquearEstorno);
  const reversao = comando('ESTORNO', [geral, a, b]);
  await assert.rejects(caixa.estornar(reversao, transferencia.id), { status: 409 });
  assert.equal((await caixa.consultarSaldo(geral)).saldoTotal, 55000);
  const [reservaEstorno] = (await consulta.extrato(user, b)).reservas;
  await caixa.executar(comando('CANCELAR_RESERVA', [b], { reservaId: reservaEstorno.id, valor: 1 }),
    (ctx) => caixa.liberar(ctx, { reservaId: reservaEstorno.id, valor: 1 }));
  const estorno = await caixa.estornar(reversao, transferencia.id);
  assert.equal((await caixa.estornar(reversao, transferencia.id)).id, estorno.id);
  assert.equal((await caixa.consultarSaldo(geral)).saldoTotal, 70000);
  assert.equal((await caixa.consultarSaldo(b)).saldoTotal, 0);
  const [snapshot] = await consulta.operacao(user, a, transferencia.id);
  assert.deepEqual([snapshot.saldoAnterior, snapshot.valor, snapshot.saldoPosterior], [11000, 5000, 16000]);
  for (const sql of ['UPDATE "CAIXAMOVIMENTACAO" SET valor = 1', 'DELETE FROM "CAIXAOPERACAO"', 'DELETE FROM "CAIXARESERVA"']) {
    await assert.rejects(sequelize.query(sql), (error) => error.parent?.code === '55000');
  }
  await seonee.update({ SES_ATIVO: false });
  assert.equal((await consulta.posicao(user, { situacao: 'INATIVA' })).registros[0].saldoTotal, 11000);
});
