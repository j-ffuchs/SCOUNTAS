const sequelize = require('../database');

module.exports = async function migrarRecibosCredito(transaction) {
  await sequelize.query(`
    CREATE OR REPLACE FUNCTION proteger_recibos_credito() RETURNS trigger AS $$
    BEGIN
      RAISE EXCEPTION 'Registros de recibos de crédito são imutáveis.';
    END;
    $$ LANGUAGE plpgsql;
  `, { transaction });
  for (const tabela of ['RECIBO_CREDITO_LOTE', 'RECIBO_CREDITO', 'RECIBO_CREDITO_PDF']) {
    await sequelize.query(`
      DROP TRIGGER IF EXISTS proteger_recibo_credito ON "${tabela}";
      CREATE TRIGGER proteger_recibo_credito
        BEFORE UPDATE OR DELETE ON "${tabela}" FOR EACH ROW
        EXECUTE FUNCTION proteger_recibos_credito();
    `, { transaction });
  }
};
