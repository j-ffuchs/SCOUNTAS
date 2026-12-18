const test = require('node:test');
const assert = require('node:assert/strict');
const sequelize = require('../database');
const migrarCategoriaChefe = require('../services/migrarCategoriaChefe');

test('Migra a categoria de chefe e preserva os vínculos quando os dois nomes coexistem', async (t) => {
  const transaction = await sequelize.transaction();
  t.after(async () => { await transaction.rollback(); await sequelize.close(); });
  const query = (sql, replacements) => sequelize.query(sql, { transaction, replacements });
  await query(`
    CREATE TEMP TABLE "CATEGORIA" ("ID_CATEGORIA" INTEGER PRIMARY KEY, "CAT_NOME" TEXT UNIQUE) ON COMMIT DROP;
    CREATE TEMP TABLE "ASSOCIADO" ("ID_ASSOCIADO" INTEGER PRIMARY KEY,
      "ASS_FK_CATEGORIA" INTEGER REFERENCES "CATEGORIA") ON COMMIT DROP;
    CREATE TEMP TABLE "ACESSO_MENU" ("ACM_FK_CATEGORIA" INTEGER REFERENCES "CATEGORIA",
      "ACM_ESCOPO" TEXT, "ACM_MENU" TEXT, "ACM_PERMITIDO" BOOLEAN,
      UNIQUE ("ACM_FK_CATEGORIA", "ACM_ESCOPO", "ACM_MENU")) ON COMMIT DROP;
  `);
  const legado = 'Chefe de Sess\u00e3o';
  const corrigido = 'Chefe de Seção';
  await query('INSERT INTO "CATEGORIA" VALUES (10, :legado)', { legado });
  await query('INSERT INTO "ASSOCIADO" VALUES (1,10)');
  await query(`INSERT INTO "ACESSO_MENU" VALUES (10,'CATEGORIA','atividades',true),(10,'CATEGORIA','eventos',true)`);

  await migrarCategoriaChefe(transaction);
  const categorias = async () => (await query('SELECT * FROM "CATEGORIA" ORDER BY "ID_CATEGORIA"'))[0];
  assert.deepEqual(await categorias(), [{ ID_CATEGORIA: 10, CAT_NOME: corrigido }]);

  await query('UPDATE "CATEGORIA" SET "CAT_NOME" = :legado WHERE "ID_CATEGORIA" = 10', { legado });
  await query('INSERT INTO "CATEGORIA" VALUES (20, :corrigido)', { corrigido });
  await query(`INSERT INTO "ACESSO_MENU" VALUES (20,'CATEGORIA','atividades',false)`);
  await migrarCategoriaChefe(transaction);
  await migrarCategoriaChefe(transaction);
  assert.deepEqual(await categorias(), [{ ID_CATEGORIA: 20, CAT_NOME: corrigido }]);
  const [[associado]] = await query('SELECT "ASS_FK_CATEGORIA" FROM "ASSOCIADO" WHERE "ID_ASSOCIADO" = 1');
  assert.equal(associado.ASS_FK_CATEGORIA, 20);
  const [menus] = await query('SELECT "ACM_FK_CATEGORIA", "ACM_MENU", "ACM_PERMITIDO" FROM "ACESSO_MENU" ORDER BY "ACM_MENU"');
  assert.deepEqual(menus, [
    { ACM_FK_CATEGORIA: 20, ACM_MENU: 'atividades', ACM_PERMITIDO: false },
    { ACM_FK_CATEGORIA: 20, ACM_MENU: 'eventos', ACM_PERMITIDO: true },
  ]);
});
