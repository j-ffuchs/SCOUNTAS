const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { sequelize, Ramo } = require('../models');
const { repararEstruturaParcial } = require('../services/migrarPrestacaoContas');
const { allowedOrigin } = require('../middleware/originCheck');

const isolado = /^scountas_prestacao_inicio_teste_[a-z0-9]+$/.test(sequelize.config.database)
  && ['localhost', '127.0.0.1', '::1'].includes(sequelize.config.host);

test('A API recupera uma instalação interrompida de prestação de contas e permite login', {
  skip: !isolado && 'Use um banco PostgreSQL local scountas_prestacao_inicio_teste_* vazio.',
}, async (t) => {
  let server;
  t.after(async () => {
    if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await sequelize.close();
  });
  await sequelize.sync();
  const ramo = await Ramo.create({ RAM_NOME: 'Ramo existente' });

  // Reproduz as três tabelas que podiam sobrar após a falha de sincronização.
  await sequelize.query(`
    DROP TABLE "PRESTACAOCONTASANEXO", "PRESTACAOCONTASDESPESA";
    ALTER TABLE "PRESTACAOCONTAS"
      DROP COLUMN "PCO_RESUMO", DROP COLUMN "PCO_DIVERGENCIAS",
      DROP COLUMN "PCO_REGULARIZACAO", DROP COLUMN "PCO_ALTERADA_EM";
    ALTER TABLE "PRESTACAOCONTASCATEGORIA" RENAME COLUMN "ID_PCC" TO "ID_PRESTACAOCONTAS";
    ALTER TABLE "PRESTACAOCONTASPARTICIPANTE" RENAME COLUMN "ID_PCP" TO "ID_PRESTACAOCONTAS";
    ALTER TABLE "PRESTACAOCONTASPARTICIPANTE" RENAME COLUMN "PCP_DADOS" TO "PCO_CABECALHO";
    ALTER TABLE "NOTIFICACAO_CREDITO" DROP COLUMN "NTC_FK_USUARIO", ALTER COLUMN "NTC_FK_CHEFE" SET NOT NULL;
  `);
  await assert.rejects(sequelize.sync(), (error) => error.parent?.code === '42703');

  const senha = randomUUID();
  process.env.PORT = '0';
  process.env.ADMIN_INITIAL_PASSWORD = senha;
  server = await require('../index').start();
  const raiz = 'http://127.0.0.1:' + server.address().port + '/api';
  const login = await fetch(raiz + '/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: allowedOrigin() },
    body: JSON.stringify({ inscricao: 'ADMIN', senha }),
  });
  assert.equal(login.status, 200);
  assert.equal((await login.json()).authenticated, true);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const opcoes = await fetch(raiz + '/prestacoes-contas/opcoes', { headers: { Cookie: cookie } });
  assert.equal(opcoes.status, 200);
  assert.equal((await opcoes.json()).categorias.length, 10);
  const lista = await fetch(raiz + '/prestacoes-contas', { headers: { Cookie: cookie } });
  assert.equal(lista.status, 200);
  assert.deepEqual(await lista.json(), []);
  assert.equal((await Ramo.findByPk(ramo.ID_RAMO)).RAM_NOME, 'Ramo existente');
  await sequelize.transaction(repararEstruturaParcial);
});
