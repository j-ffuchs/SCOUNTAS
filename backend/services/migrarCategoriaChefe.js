const sequelize = require('../database');

async function migrarCategoriaChefe(transaction) {
  const legado = 'Chefe de Sessão';
  const corrigido = 'Chefe de Seção';
  await sequelize.query('LOCK TABLE "CATEGORIA", "ASSOCIADO", "ACESSO_MENU" IN SHARE ROW EXCLUSIVE MODE', { transaction });
  const [categorias] = await sequelize.query(`
    SELECT "ID_CATEGORIA", "CAT_NOME"
    FROM "CATEGORIA"
    WHERE "CAT_NOME" IN (:legado, :corrigido)
  `, { transaction, replacements: { legado, corrigido } });
  const antiga = categorias.find((categoria) => categoria.CAT_NOME === legado);
  if (!antiga) return;

  const atual = categorias.find((categoria) => categoria.CAT_NOME === corrigido);
  if (!atual) {
    await sequelize.query(`
      UPDATE "CATEGORIA" SET "CAT_NOME" = :corrigido WHERE "ID_CATEGORIA" = :antiga
    `, { transaction, replacements: { antiga: antiga.ID_CATEGORIA, corrigido } });
    return;
  }

  const options = { transaction, replacements: { antiga: antiga.ID_CATEGORIA, atual: atual.ID_CATEGORIA } };
  // Quando os dois cadastros coexistem, a configuração da categoria corrigida prevalece no mesmo menu.
  await sequelize.query(`
    DELETE FROM "ACESSO_MENU" AS antiga
    USING "ACESSO_MENU" AS atual
    WHERE antiga."ACM_FK_CATEGORIA" = :antiga
      AND atual."ACM_FK_CATEGORIA" = :atual
      AND antiga."ACM_ESCOPO" = 'CATEGORIA'
      AND atual."ACM_ESCOPO" = 'CATEGORIA'
      AND antiga."ACM_MENU" = atual."ACM_MENU"
  `, options);
  await sequelize.query(`
    UPDATE "ACESSO_MENU" SET "ACM_FK_CATEGORIA" = :atual WHERE "ACM_FK_CATEGORIA" = :antiga
  `, options);
  await sequelize.query(`
    UPDATE "ASSOCIADO" SET "ASS_FK_CATEGORIA" = :atual WHERE "ASS_FK_CATEGORIA" = :antiga
  `, options);
  await sequelize.query('DELETE FROM "CATEGORIA" WHERE "ID_CATEGORIA" = :antiga', options);
}

module.exports = migrarCategoriaChefe;
