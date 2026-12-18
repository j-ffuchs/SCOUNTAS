const assert = require('node:assert/strict');
const { once } = require('node:events');
const test = require('node:test');
const { validateGridId, validatePayload } = require('../services/gridPreferences');

const layout = {
  columns: [{ id: 'nome', width: 260, visible: true, pinned: 'left' }],
  density: 'compact', wrapCells: false, totalsScope: 'filtered',
};
const query = {
  sorting: [{ columnId: 'nome', direction: 'asc' }], groupBy: ['nome'],
  groupsExpanded: true, filterMode: 'filter-loaded', locateOperator: 'contains', pageSize: 25,
  filters: [{ columnId: 'nome', valueType: 'text', operator: 'contains', value: 'Ana' }],
};
const initial = { stateVersion: 1, revision: null, layout, query };

test('Valida o identificador e aceita apenas propriedades conhecidas das preferências', () => {
  assert.doesNotThrow(() => validateGridId('baixas-documentos-ABERTA'));
  for (const id of ['', '../associados', 'associados:1', 'a'.repeat(81)]) {
    assert.throws(() => validateGridId(id), { status: 400 });
  }
  assert.doesNotThrow(() => validatePayload(initial));
  assert.doesNotThrow(() => validatePayload({ ...initial, query: null }));
  for (const bad of [
    { ...initial, userId: 2 }, { ...initial, stateVersion: 0 }, { ...initial, revision: 'x' },
    { ...initial, layout: { ...layout, rows: [] } },
    { ...initial, layout: { ...layout, columns: [...layout.columns, ...layout.columns] } },
    { ...initial, query: { ...query, page: 2 } },
    { ...initial, query: { ...query, filters: [{ ...query.filters[0], serverField: 'arbitrario' }] } },
    { ...initial, query: { ...query, filters: [{ ...query.filters[0], operator: 'invalido' }] } },
  ]) {
    assert.throws(() => validatePayload(bad), { status: 400 });
  }
  const large = { ...initial, query: { ...query, filters: Array.from({ length: 100 },
    () => ({ ...query.filters[0], value: 'á'.repeat(1024) })) } };
  assert.throws(() => validatePayload(large), { status: 413 });
});

const isolated = /^scountas_grid_teste_[a-z0-9]+$/.test(process.env.DB_NAME || '')
  && ['localhost', '127.0.0.1', '::1'].includes(process.env.DB_HOST || 'localhost');

test('API autenticada persiste no PostgreSQL e protege revisões e usuários', {
  skip: !isolated && 'Use um banco PostgreSQL local scountas_grid_teste_* vazio.',
}, async (t) => {
  const { sequelize, Usuario, SessaoAcesso, UsuarioPreferenciaGrid } = require('../models');
  const { ensureDatabase } = require('../database');
  const { allowedOrigin } = require('../middleware/originCheck');
  const { createSession } = require('../services/sessionService');
  const { app } = require('../index');
  t.after(() => sequelize.close());
  await ensureDatabase();
  await Usuario.sync();
  await SessaoAcesso.sync();
  await UsuarioPreferenciaGrid.sync();
  const makeUser = (name) => Usuario.create({ USU_LOGIN: name, USU_NOME: name, USU_PERFIL: 'ADMIN' });
  const userA = await makeUser('GRID_A');
  const userB = await makeUser('GRID_B');
  const makeSession = (user) => createSession(user, { get() {}, ip: '127.0.0.1' });
  const tabA = await makeSession(userA);
  const tabB = await makeSession(userA);
  const other = await makeSession(userB);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const root = 'http://127.0.0.1:' + server.address().port + '/api/grid-preferences/';
  const send = (session, body, gridId = 'associados', headers = {}) => fetch(root + gridId, {
    method: body === undefined ? 'GET' : 'PUT',
    headers: {
      origin: allowedOrigin(), 'content-type': 'application/json',
      ...(session && { cookie: 'sid=' + session.token }), ...headers,
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  const load = async (session, gridId) => {
    const response = await send(session, undefined, gridId);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    return response.json();
  };
  assert.equal((await send(null)).status, 401);
  assert.equal((await send(tabA, undefined, 'id.invalido')).status, 400);
  assert.equal((await send(tabA, 'x')).status, 400);
  assert.equal((await send(tabA, ' '.repeat(65537))).status, 413);
  assert.equal((await send(tabB, initial, 'associados', { 'x-grid-user': String(userB.ID_USUARIO) })).status, 403);
  assert.equal((await send(tabA, initial, 'associados', { origin: 'https://example.com' })).status, 403);
  assert.equal((await load(tabA)).revision, null);
  const creates = await Promise.all([send(tabA, initial), send(tabB, initial)]);
  assert.deepEqual(creates.map((response) => response.status).sort(), [200, 409]);
  const saved = await load(tabB);
  assert.deepEqual(saved.layout, layout);
  assert.deepEqual(saved.query, query);
  assert.equal((await load(tabA, 'atividades')).revision, null);
  assert.equal((await load(other)).revision, null);
  const resetLayout = { ...initial, revision: saved.revision, layout: null };
  const resetQuery = { ...initial, revision: saved.revision, query: null };
  const resets = await Promise.all([send(tabA, resetLayout), send(tabB, resetQuery)]);
  assert.deepEqual(resets.map((response) => response.status).sort(), [200, 409]);
  const winner = resets[0].status === 200 ? resetLayout : resetQuery;
  const reloaded = await load(tabA);
  assert.deepEqual(reloaded.layout, winner.layout);
  assert.deepEqual(reloaded.query, winner.query);
  assert.equal((await send(other, { ...initial, revision: reloaded.revision })).status, 409);
  const upgraded = await send(tabB, { stateVersion: 2, revision: reloaded.revision, layout: null, query: null });
  assert.equal(upgraded.status, 200);
  const latest = await load(tabA);
  assert.deepEqual(latest, { ...(await upgraded.json()), stateVersion: 2, layout: null, query: null });
  assert.equal((await send(tabA, { ...initial, revision: latest.revision })).status, 409);
  assert.equal(await UsuarioPreferenciaGrid.count(), 1);
  await userA.destroy();
  assert.equal(await UsuarioPreferenciaGrid.count(), 0);
});
