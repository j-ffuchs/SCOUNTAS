const sequelize = require('../database');

async function migrarSolicitacoes() {
  await sequelize.transaction(async (transaction) => {
    const query = (sql) => sequelize.query(sql, { transaction });
    await query('LOCK TABLE "SOLCREDITO_DOC", "SOLCREDITO" IN SHARE ROW EXCLUSIVE MODE');
    await query('ALTER TABLE "SOLCREDITO" ADD COLUMN IF NOT EXISTS "SCR_FK_DOCUMENTO" INTEGER');
    await query('ALTER TABLE "SOLCREDITO_DOC" ADD COLUMN IF NOT EXISTS "SCD_LEGADO" BOOLEAN NOT NULL DEFAULT FALSE');
    // Cada registro legado conserva seu código, estado, baixa e as parcelas ligadas ao item original.
    const [pendentes] = await query('SELECT 1 FROM "SOLCREDITO" WHERE "SCR_FK_DOCUMENTO" IS NULL LIMIT 1');
    if (pendentes.length) {
      await query(`
        INSERT INTO "SOLCREDITO_DOC"
          ("ID_SOLCREDITO_DOC", "SCD_DATA", "SCD_FK_CHEFE", "SCD_FK_ATIVIDADE", "SCD_VALOR", "SCD_SITUACAO", "SCD_OBSERVACAO", "SCD_FK_BAIXA", "SCD_LEGADO")
        SELECT "ID_SOLCREDITO", "SCR_DATA", "SCR_FK_CHEFESESSAO", "SCR_FK_ATIVIDADE", "SCR_VALOR", "SCR_SITUACAO", "SCR_OBSERVACAO", "SCR_FK_BAIXA", TRUE
        FROM "SOLCREDITO" WHERE "SCR_FK_DOCUMENTO" IS NULL
      `);
      await query('UPDATE "SOLCREDITO" SET "SCR_FK_DOCUMENTO" = "ID_SOLCREDITO" WHERE "SCR_FK_DOCUMENTO" IS NULL');
      await query(`
        SELECT setval(pg_get_serial_sequence('"SOLCREDITO_DOC"', 'ID_SOLCREDITO_DOC'),
          (SELECT MAX("ID_SOLCREDITO_DOC") FROM "SOLCREDITO_DOC"), TRUE)
      `);
    }
    await query('ALTER TABLE "SOLCREDITO" ALTER COLUMN "SCR_FK_DOCUMENTO" SET NOT NULL');
    await query(`
      DO $$ BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conrelid = '"SOLCREDITO"'::regclass
          AND conname = 'fk_solcredito_documento'
        ) THEN
          ALTER TABLE "SOLCREDITO" ADD CONSTRAINT fk_solcredito_documento
            FOREIGN KEY ("SCR_FK_DOCUMENTO") REFERENCES "SOLCREDITO_DOC" ("ID_SOLCREDITO_DOC") ON DELETE RESTRICT;
        END IF;
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conrelid = '"SOLCREDITO"'::regclass
          AND conname = 'ck_solcredito_valor_positivo'
        ) THEN
          ALTER TABLE "SOLCREDITO" ADD CONSTRAINT ck_solcredito_valor_positivo CHECK ("SCR_VALOR" > 0) NOT VALID;
        END IF;
      END $$;
    `);
    await query(`
      CREATE UNIQUE INDEX IF NOT EXISTS uk_solcredito_documento_associado
      ON "SOLCREDITO" ("SCR_FK_DOCUMENTO", "SCR_FK_ASSOCIADO")
    `);
  });
}

module.exports = migrarSolicitacoes;
