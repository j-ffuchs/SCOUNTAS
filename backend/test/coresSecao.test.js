const test = require('node:test');
const assert = require('node:assert/strict');
const sequelize = require('../database');
const { preencherCoresDasSecoes } = require('../migrate');
const { corNaAgenda, corParaGravar } = require('../services/coresSecao');

test('Normaliza cores do cadastro e usa cor automática estável para outras seções', () => {
  assert.equal(corParaGravar('#1c234f', 'Tropa Fênix'), '#1C234F');
  assert.equal(corParaGravar('', 'Tropa Fênix'), '#2D7067');
  assert.throws(() => corParaGravar('laranja', 'Tropa Fênix'), { status: 400 });
  assert.notEqual(corNaAgenda(1, 'Outra seção'), corNaAgenda(2, 'Mais uma seção'));
});

test('A migração grava as cores padrão e preserva cores já configuradas', async (t) => {
  const transaction = await sequelize.transaction();
  t.after(async () => { await transaction.rollback(); await sequelize.close(); });
  const query = (sql) => sequelize.query(sql, { transaction });
  await query(`
    CREATE TEMP TABLE "SESSAO" ("ID_SESSAO" INTEGER PRIMARY KEY, "SES_NOME" TEXT) ON COMMIT DROP;
    INSERT INTO "SESSAO" VALUES
      (1,'Tropa Fênix'),(2,'ALCATEIA SEONEE'),(3,'  Alcateia  Waigunga '),
      (4,'Tropa Massai'),(5,'Clã Dragões do Vale'),(6,'Outra');
  `);
  const cores = async () => (await query('SELECT "SES_COR" FROM "SESSAO" ORDER BY "ID_SESSAO"'))[0].map((row) => row.SES_COR);
  await preencherCoresDasSecoes(transaction);
  assert.deepEqual(await cores(), ['#2D7067', '#C65D18', '#C65D18', '#781C46', '#BC2C35', null]);
  await query(`UPDATE "SESSAO" SET "SES_COR" = '#207040' WHERE "ID_SESSAO" = 1`);
  await preencherCoresDasSecoes(transaction);
  assert.equal((await cores())[0], '#207040');
});
