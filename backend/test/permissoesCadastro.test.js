const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const auth = require('../middleware/requireAuth');
const { allowedOrigin } = require('../middleware/originCheck');
const { sequelize, Atividade, Sessao, PrestacaoContas } = require('../models');
const configuracao = require('../services/autorizacaoConfiguracao');
const atividadeSecoes = require('../services/atividadeSecoes');
const autorizacaoCompartilhada = require('../services/autorizacaoCompartilhada');

test('Rotas de cadastro aplicam as permissões de seção e de importação', async (t) => {
  const users = {
    admin: { perfil: 'ADMIN' },
    dirigente: { perfil: 'ASSOCIADO', categoria: 'Dirigente', dirigente: true, sessaoId: 1, menus: ['atividades'] },
    chefe: { perfil: 'ASSOCIADO', categoria: 'Chefe de Seção', sessaoId: 1, menus: ['atividades', 'importacao-paxtu'] },
    assistente: { perfil: 'ASSOCIADO', categoria: 'Assistente', sessaoId: 1, menus: ['atividades'] },
    semSessao: { perfil: 'ASSOCIADO', categoria: 'Assistente', menus: ['atividades'] },
  };
  t.mock.method(auth, 'requireAuth', (req, res, next) => {
    req.user = users[req.get('x-test-user')];
    if (!req.user) return res.sendStatus(401);
    return next();
  });
  let salvo;
  const construir = () => ({ ID_ATIVIDADE: 1, ATI_SITUACAO: 'ABERTA', async save() { salvo = this; } });
  t.mock.method(sequelize, 'transaction', async (callback) => callback({ LOCK: { UPDATE: 'UPDATE' } }));
  t.mock.method(Atividade, 'build', construir);
  t.mock.method(Atividade, 'findByPk', async () => salvo);
  t.mock.method(Sessao, 'findByPk', async (id) => [1, 2].includes(id) ? {} : null);
  t.mock.method(configuracao, 'ler', async () => ({ sedeId: 4202404, horarios: [{ dia: 1, inicio: '14:30', fim: '17:30', ativo: true }] }));
  t.mock.method(atividadeSecoes, 'listar', async () => []);
  t.mock.method(autorizacaoCompartilhada, 'atividadeAlterada', async () => {});
  t.mock.method(autorizacaoCompartilhada, 'atividadeTemDerivadas', async () => false);
  const prestacoes = t.mock.method(PrestacaoContas, 'count', async () => 0);

  const { app } = require('../index');
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const base = 'http://127.0.0.1:' + server.address().port + '/api';
  const request = (path, user, body, method = 'POST') => fetch(base + path, {
    method, headers: { 'content-type': 'application/json', 'x-test-user': user, origin: allowedOrigin() },
    body: JSON.stringify(body),
  });

  const atividade = { descricao: 'Atividade teste', dataIni: '2026-11-23', dataFin: '2026-11-23', custo: 0,
    emSede: true, municipioId: 4202404, horaInicio: '14:30', horaFim: '17:30' };
  for (const [user, sessaoId, esperado] of [
    ['admin', 2, 2], ['dirigente', 2, 2], ['chefe', 2, 1], ['assistente', undefined, 1],
  ]) {
    const response = await request('/atividades', user, { ...atividade, sessaoId, situacao: 'CANCELADA' });
    assert.equal(response.status, 201);
    const cadastrada = await response.json();
    assert.equal(cadastrada.sessaoId, esperado);
    assert.equal(cadastrada.situacao, 'ABERTA');
  }
  const semSessao = await request('/atividades', 'semSessao', { ...atividade, sessaoId: 2 });
  assert.equal(semSessao.status, 403);
  for (const [path, method] of [['/atividades', 'POST'], ['/atividades/1', 'PUT']]) {
    const invalida = await request(path, 'admin', { ...atividade, sessaoId: 2, dataFin: '2026-11-22' }, method);
    assert.equal(invalida.status, 400);
    assert.match((await invalida.json()).message, /data final não pode ser anterior/);
  }
  salvo.ATI_FK_SESSAO = 2;
  for (const user of ['chefe', 'assistente']) {
    const tentativa = await request('/atividades/1', user, { ...atividade, sessaoId: 2 }, 'PUT');
    assert.equal(tentativa.status, 403);
    assert.match((await tentativa.json()).message, /alterar a atividade/);
    assert.equal(salvo.ATI_FK_SESSAO, 2);
  }
  salvo.ATI_FK_SESSAO = 1;
  for (const user of ['chefe', 'assistente']) {
    const tentativa = await request('/atividades/1', user, { ...atividade, sessaoId: 2 }, 'PUT');
    assert.equal(tentativa.status, 403);
    assert.match((await tentativa.json()).message, /alterar a seção/);
    for (const sessaoId of [1, undefined]) {
      const edicao = await request('/atividades/1', user, { ...atividade, sessaoId, descricao: 'Descrição atualizada' }, 'PUT');
      assert.equal(edicao.status, 200);
      const atualizado = await edicao.json();
      assert.equal(atualizado.sessaoId, 1);
      assert.equal(atualizado.descricao, 'Descrição atualizada');
    }
  }
  for (const [user, sessaoId] of [['admin', 1], ['dirigente', 2]]) {
    const edicao = await request('/atividades/1', user, { ...atividade, sessaoId }, 'PUT');
    assert.equal(edicao.status, 200);
    assert.equal((await edicao.json()).sessaoId, sessaoId);
  }
  prestacoes.mock.mockImplementation(async () => 1);
  const transferencia = await request('/atividades/1', 'admin', { ...atividade, sessaoId: 1 }, 'PUT');
  assert.equal(transferencia.status, 409);
  assert.match((await transferencia.json()).message, /prestação de contas vinculada/);

  const baseImportacao = '/associados/importar-paxtu';
  for (const path of [baseImportacao, baseImportacao + '/previa']) {
    assert.equal((await request(path, 'anonimo', {})).status, 401);
    assert.equal((await request(path, 'chefe', {})).status, 403);
  }
  assert.equal((await request(baseImportacao + '/previa', 'dirigente', {})).status, 403);
  assert.equal((await request(baseImportacao + '/previa', 'admin', {})).status, 422);
});
