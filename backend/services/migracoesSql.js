const fs = require('node:fs/promises');
const path = require('node:path');
const sequelize = require('../database');

module.exports = async function migracoesSql(registro, chave, arquivos) {
  const tabela = sequelize.getQueryInterface().quoteIdentifier(registro);
  await sequelize.transaction(async (transaction) => {
    const query = (sql, bind) => sequelize.query(sql, { bind, transaction });
    await query('SELECT pg_advisory_xact_lock(196631, $1)', [chave]);
    await query(`CREATE TABLE IF NOT EXISTS ${tabela} (
      versao text PRIMARY KEY,
      aplicada_em timestamptz NOT NULL DEFAULT clock_timestamp()
    )`);
    const [aplicadas] = await query(`SELECT versao FROM ${tabela}`);
    const versoes = new Set(aplicadas.map(({ versao }) => versao));
    for (const nome of arquivos) {
      if (versoes.has(nome)) continue;
      const sql = await fs.readFile(path.join(__dirname, '../migrations', nome), 'utf8');
      await query(sql);
      await query(`INSERT INTO ${tabela} (versao) VALUES ($1)`, [nome]);
    }
  });
};
