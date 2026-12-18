const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { app } = require('../index');
const { sequelize, Categoria, Associado, Usuario, Ramo, Sessao, Responsavel, AcessoMenu, Auditoria } = require('../models');
const { ensureDatabase } = require('../database');
const { allowedOrigin } = require('../middleware/originCheck');
const { cookieName, createSession } = require('../services/sessionService');
const { hashPassword } = require('../services/passwordService');
const { MENUS, menusDoUsuario } = require('../services/menuAcessoService');
const migrate = require('../migrate');

test('O ADMIN recebe o catálogo inteiro sem consultar permissões gravadas', async (t) => {
  const ler = t.mock.method(AcessoMenu, 'findAll', async () => []);
  assert.deepEqual(await menusDoUsuario({ perfil: 'ADMIN' }), MENUS.map(({ id }) => id));
  assert.equal(ler.mock.callCount(), 0);
  assert.deepEqual(await menusDoUsuario({ perfil: 'ASSOCIADO', categoria: 'Dirigente', id: 1 }), [
    'inicio', 'conta-acessos', 'conta-senha',
  ]);
  assert.equal(ler.mock.callCount(), 1);
});

const isolado = /^scountas_acesso_teste_[a-z0-9]+$/.test(sequelize.config.database)
  && ['localhost', '127.0.0.1', '::1'].includes(sequelize.config.host);

test('Sessões reais aplicam as concessões atuais, isolam usuários e auditam as alterações', {
  skip: !isolado && 'Use um banco PostgreSQL local scountas_acesso_teste_* vazio.',
}, async (t) => {
  t.after(() => sequelize.close());
  await ensureDatabase();
  for (const model of [Ramo, Categoria, Sessao, Responsavel, Associado, Usuario]) await model.sync();
  await sequelize.query(`
    CREATE TABLE "ACESSO_MENU" (
      "ID_ACESSO_MENU" SERIAL PRIMARY KEY,
      "ACM_ESCOPO" VARCHAR(12) NOT NULL,
      "ACM_FK_CATEGORIA" INTEGER REFERENCES "CATEGORIA" ON UPDATE CASCADE ON DELETE CASCADE,
      "ACM_FK_ASSOCIADO" INTEGER REFERENCES "ASSOCIADO" ON UPDATE CASCADE ON DELETE CASCADE,
      "ACM_MENU" VARCHAR(40) NOT NULL,
      "ACM_PERMITIDO" BOOLEAN NOT NULL
    );
    CREATE TABLE "AUDITORIA" (
      "ID_AUDITORIA" SERIAL PRIMARY KEY, "AUD_ACAO" VARCHAR(60) NOT NULL,
      "AUD_FK_USUARIO" INTEGER, "AUD_IP" VARCHAR(64), "AUD_AGENTE" VARCHAR(255),
      "createdAt" TIMESTAMPTZ NOT NULL
    );
  `);
  await sequelize.sync();
  const dirigente = await Categoria.create({ CAT_NOME: 'Dirigente' });
  const assistente = await Categoria.create({ CAT_NOME: 'Assistente' });
  const beneficiario = await Categoria.create({ CAT_NOME: 'Beneficiário' });
  const ramo = await Ramo.create({ RAM_NOME: 'Escoteiro' });
  const sessao = await Sessao.create({ SES_NOME: 'Fênix', SES_FK_RAMO: ramo.ID_RAMO });
  const conta = (login, perfil, associadoId) => Usuario.create({
    USU_LOGIN: login, USU_NOME: login, USU_PERFIL: perfil, USU_FK_ASSOCIADO: associadoId,
  });
  async function associado(inscricao, categoria, criarConta = true) {
    const row = await Associado.create({
      ASS_INSCRICAO_UEB: inscricao, ASS_NOME: inscricao, ASS_FK_CATEGORIA: categoria.ID_CATEGORIA, ASS_FK_SESSAO: sessao.ID_SESSAO,
    });
    return {
      associadoId: row.ID_ASSOCIADO,
      user: criarConta ? await conta(inscricao, 'ASSOCIADO', row.ID_ASSOCIADO) : null,
    };
  }
  const [admin, financeiro, metodos, administrativo, semConta, legado, jovem] = await Promise.all([
    conta('ADMIN', 'ADMIN'),
    associado('Financeiro', dirigente), associado('Métodos', dirigente), associado('Administrativo', dirigente),
    associado('Sem conta', dirigente, false), associado('Assistente', assistente), associado('Beneficiário', beneficiario),
  ]);
  await sequelize.query(`
    INSERT INTO "ACESSO_MENU" ("ACM_ESCOPO", "ACM_FK_CATEGORIA", "ACM_FK_ASSOCIADO", "ACM_MENU", "ACM_PERMITIDO")
    VALUES ('CATEGORIA', :categoriaDirigente, NULL, 'baixas', TRUE),
      ('ASSOCIADO', NULL, :associadoFinanceiro, 'baixas', TRUE),
      ('CATEGORIA', :categoriaAssistente, NULL, 'eventos', FALSE);
    INSERT INTO "AUDITORIA" ("AUD_ACAO", "createdAt") VALUES ('evento_anterior', NOW());
  `, { replacements: {
    categoriaDirigente: dirigente.ID_CATEGORIA, associadoFinanceiro: financeiro.associadoId,
    categoriaAssistente: assistente.ID_CATEGORIA,
  } });
  await migrate();
  await migrate();
  assert.equal(await AcessoMenu.count(), 3);
  assert.equal((await Auditoria.findOne({ where: { AUD_ACAO: 'evento_anterior' } })).AUD_DADOS, null);
  const senhaAdmin = 'Senha-fixture-acesso-39';
  await admin.update({ USU_SENHA_HASH: await hashPassword(senhaAdmin) });

  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port + '/api';
  const cookies = new Map();
  for (const user of [financeiro.user, metodos.user, administrativo.user, legado.user, jovem.user]) {
    const { token } = await createSession(user, { get: () => '' });
    cookies.set(user.ID_USUARIO, cookieName() + '=' + token);
  }
  const loginAdmin = await fetch(base + '/auth/login', {
    method: 'POST',
    headers: { origin: allowedOrigin(), 'content-type': 'application/json' },
    body: JSON.stringify({ inscricao: 'ADMIN', senha: senhaAdmin }),
  });
  assert.equal(loginAdmin.status, 200);
  assert.equal((await loginAdmin.json()).user.perfil, 'ADMIN');
  cookies.set(admin.ID_USUARIO, loginAdmin.headers.get('set-cookie').split(';')[0]);
  async function request(path, user, expected, method = 'GET', body) {
    const headers = { origin: allowedOrigin(), 'content-type': 'application/json' };
    if (user) headers.cookie = cookies.get(user.ID_USUARIO);
    const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const data = await res.json();
    assert.equal(res.status, expected, method + ' ' + path + ' ' + JSON.stringify(data));
    return data;
  }

  const alvo = (pessoa) => ({ escopo: 'usuario', usuarioId: pessoa.user.ID_USUARIO });
  const salvar = (pessoa, ids, ator = admin, status = 200) => request('/menus/acesso', ator, status, 'PUT', {
    ...alvo(pessoa), menus: ids.map((id) => ({ id, permitido: true })),
  });
  const menus = async (user) => (await request('/auth/me', user, 200)).user.menus;
  const pessoais = ['inicio', 'conta-acessos', 'conta-senha'];

  assert.deepEqual(await menus(admin), MENUS.map(({ id }) => id));
  assert.deepEqual(await menus(financeiro.user), pessoais);
  const alvos = await request('/menus/alvos', admin, 200);
  assert.ok(alvos.categorias.some(({ nome, somenteIndividual }) => nome === 'Dirigente' && somenteIndividual));
  assert.equal(alvos.associados.find((row) => row.id === semConta.associadoId).usuarioId, null);
  assert.equal(alvos.associados.filter((row) => row.usuarioId === financeiro.user.ID_USUARIO).length, 1);
  await request('/menus/acesso?escopo=usuario&usuarioId=999999', admin, 400);
  await request('/menus/acesso?escopo=categoria&categoriaId=' + dirigente.ID_CATEGORIA, admin, 400);
  await request('/menus/acesso?escopo=associado&associadoId=' + financeiro.associadoId, admin, 400);
  await request('/baixas', financeiro.user, 403);
  await request('/atividades?mes=2026-11', financeiro.user, 403);
  assert.deepEqual((await request('/inicio/resumo', financeiro.user, 200)).atividades, []);
  await request('/auth/me', jovem.user, 401);

  await salvar(financeiro, ['baixas', 'lancamentos-lote']);
  await salvar(metodos, ['atividades', 'solicitacoes-ramo']);
  await salvar(administrativo, ['associados', 'usuarios', 'acesso-menus']);
  await request('/menus/acesso?escopo=usuario&usuarioId=' + financeiro.user.ID_USUARIO, admin, 200);
  assert.deepEqual(await menus(financeiro.user), ['inicio', 'lancamentos-lote', 'baixas', 'conta-acessos', 'conta-senha']);
  assert.deepEqual(await menus(metodos.user), ['inicio', 'atividades', 'solicitacoes-ramo', 'conta-acessos', 'conta-senha']);
  assert.deepEqual(await menus(administrativo.user), ['inicio', 'associados', 'usuarios', 'conta-acessos', 'conta-senha']);
  await assert.rejects(AcessoMenu.create({
    ACM_ESCOPO: 'USUARIO', ACM_FK_USUARIO: financeiro.user.ID_USUARIO, ACM_MENU: 'baixas', ACM_PERMITIDO: true,
  }), { name: 'SequelizeUniqueConstraintError' });
  await assert.rejects(AcessoMenu.create({
    ACM_ESCOPO: 'USUARIO', ACM_FK_USUARIO: 999999, ACM_MENU: 'baixas', ACM_PERMITIDO: true,
  }), { name: 'SequelizeForeignKeyConstraintError' });
  await request('/BAIXAS/', financeiro.user, 200);
  await request('/chefes?opcoes=1', financeiro.user, 200);
  await request('/associados?opcoes=1', financeiro.user, 200);
  await request('/atividades?opcoes=1', financeiro.user, 200);
  await request('/associados', financeiro.user, 403);
  await request('/EVENTOS/', financeiro.user, 403);
  await request('/eventos?opcoes=1', financeiro.user, 200);
  await request('/lancamentos/lote/?eventoId=1', financeiro.user, 200);
  await request('/lancamentos?eventoId=1', financeiro.user, 403);
  await request('/configuracoes', financeiro.user, 403);
  await request('/usuarios/' + admin.ID_USUARIO + '/senha', administrativo.user, 403, 'PUT', { senha: 'temporaria-123' });
  await request('/associados/' + administrativo.associadoId, administrativo.user, 403, 'PUT', {
    inscricao: 'Administrativo', nome: 'Administrativo', sessaoId: sessao.ID_SESSAO, categoriaId: assistente.ID_CATEGORIA,
  });
  await request('/atividades', metodos.user, 200);
  await request('/baixas', metodos.user, 403);
  await request('/solicitacoes?formato=documento', metodos.user, 200);
  await request('/solicitacoes', metodos.user, 403, 'POST', {});
  await request('/solicitacoes/ramo', administrativo.user, 403);
  await request('/menus/alvos', administrativo.user, 403);
  await request('/menus/acesso?escopo=usuario&usuarioId=' + financeiro.user.ID_USUARIO, metodos.user, 403);
  await salvar(metodos, ['configuracoes'], metodos.user, 403);
  await salvar(financeiro, ['configuracoes'], metodos.user, 403);
  await request('/menus/acesso/restaurar', administrativo.user, 403, 'POST', alvo(financeiro));
  await request('/eventos', legado.user, 200);
  await request('/eventos', legado.user, 403, 'POST', {});
  assert.ok(!(await menus(legado.user)).includes('eventos'));
  await AcessoMenu.create({
    ACM_ESCOPO: 'CATEGORIA', ACM_FK_CATEGORIA: assistente.ID_CATEGORIA, ACM_MENU: 'usuarios', ACM_PERMITIDO: true,
  });
  await request('/usuarios/' + financeiro.user.ID_USUARIO + '/senha', legado.user, 403, 'PUT', { senha: 'temporaria-123' });
  await request('/ramos', admin, 201, 'POST', { nome: 'Sênior' });
  await request('/baixas', admin, 200);

  await request('/menus/acesso/restaurar', admin, 200, 'POST', alvo(financeiro));
  assert.deepEqual(await menus(financeiro.user), pessoais);
  await request('/baixas', financeiro.user, 403);
  assert.ok((await menus(metodos.user)).includes('atividades'));
  const auditorias = await Auditoria.findAll({
    where: { AUD_FK_USUARIO: admin.ID_USUARIO, AUD_ACAO: ['menu_acesso_salvo', 'menu_acesso_restaurado'] },
    order: [['ID_AUDITORIA', 'ASC']],
  });
  assert.equal(auditorias.length, 4);
  assert.ok(auditorias.every((row) => row.createdAt instanceof Date));
  assert.equal(auditorias[3].AUD_DADOS.usuarioId, financeiro.user.ID_USUARIO);
  assert.deepEqual(auditorias[3].AUD_DADOS.mudancas, [
    { menu: 'lancamentos-lote', anterior: true, novo: false },
    { menu: 'baixas', anterior: true, novo: false },
  ]);

  const criar = Auditoria.create.bind(Auditoria);
  t.mock.method(Auditoria, 'create', (dados, options) => dados.AUD_ACAO === 'menu_acesso_salvo'
    ? Promise.reject(Object.assign(new Error('Falha simulada na auditoria.'), { status: 503 }))
    : criar(dados, options));
  await salvar(financeiro, ['baixas'], admin, 503);
  await request('/baixas', financeiro.user, 403);
});
