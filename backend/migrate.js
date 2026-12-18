const sequelize = require('./database');
const migrarSolicitacoes = require('./services/migrarSolicitacoes');
const migrarCategoriaChefe = require('./services/migrarCategoriaChefe');
const { Sessao } = require('./models');
const { corPadrao } = require('./services/coresSecao');
const migrarCancelamentoAtividade = require('./services/migrarCancelamentoAtividade');
const { CATEGORIA_DIRIGENTE } = require('./services/accessPolicy');

async function columnExists(table, column, transaction) {
  const [rows] = await sequelize.query(
    `SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = :table AND column_name = :column`,
    { replacements: { table, column }, transaction }
  );
  return rows.length > 0;
}

async function addBoolean(table, column, defaultSql) {
  if (await columnExists(table, column)) return false;
  await sequelize.query(
    `ALTER TABLE "${table}" ADD COLUMN "${column}" BOOLEAN NOT NULL DEFAULT ${defaultSql}`
  );
  return true;
}

async function preencherCoresDasSecoes(transaction) {
  await sequelize.query('ALTER TABLE "SESSAO" ADD COLUMN IF NOT EXISTS "SES_COR" VARCHAR(7)', { transaction });
  const secoes = await Sessao.findAll({
    where: { SES_COR: null }, attributes: ['ID_SESSAO', 'SES_NOME'], raw: true, transaction,
  });
  for (const secao of secoes) {
    const cor = corPadrao(secao.SES_NOME);
    if (cor) {
      await Sessao.update({ SES_COR: cor }, { where: { ID_SESSAO: secao.ID_SESSAO, SES_COR: null }, transaction });
    }
  }
}

async function renomearIndicesNotificacoes() {
  await sequelize.query(`
    DO $$
    BEGIN
      IF to_regclass('public.idx_notificacao_credito_chefe_id') IS NULL THEN
        ALTER INDEX IF EXISTS public.n_o_t_i_f_i_c_a_c_a_o__c_r_e_d_i_t_o__n_t_c__f_k__c_h_e_f_e__i_
          RENAME TO idx_notificacao_credito_chefe_id;
      END IF;
      IF to_regclass('public.idx_notificacao_credito_nao_lidas') IS NULL THEN
        ALTER INDEX IF EXISTS public.n_o_t_i_f_i_c_a_c_a_o__c_r_e_d_i_t_o__n_t_c__f_k__c_h_e_f_e
          RENAME TO idx_notificacao_credito_nao_lidas;
      END IF;
    END $$;
  `);
}

async function migrate() {
  const [tables] = await sequelize.query(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema = 'public' AND table_name = 'RAMO'`
  );
  if (!tables.length) return;
  await sequelize.transaction(async (transaction) => {
    if (await columnExists('CATEGORIA', 'CAT_DIRIGENTE', transaction)) return;
    await sequelize.query('ALTER TABLE "CATEGORIA" ADD COLUMN "CAT_DIRIGENTE" BOOLEAN NOT NULL DEFAULT FALSE', { transaction });
    await sequelize.query('UPDATE "CATEGORIA" SET "CAT_DIRIGENTE" = TRUE WHERE "CAT_NOME" = :nome', {
      replacements: { nome: CATEGORIA_DIRIGENTE }, transaction,
    });
  });
  await sequelize.transaction(migrarCategoriaChefe);

  await sequelize.query('ALTER TABLE "PARAMETRO" ALTER COLUMN "PAR_VALOR" TYPE TEXT');

  await addBoolean('RAMO', 'RAM_ATIVO', 'TRUE');
  await addBoolean('SESSAO', 'SES_ATIVO', 'TRUE');
  await sequelize.transaction(preencherCoresDasSecoes);
  await addBoolean('ASSOCIADO', 'ASS_ATIVO', 'TRUE');
  const recebeNovo = await addBoolean('ASSOCIADO', 'ASS_RECEBE_CREDITO', 'FALSE');
  if (!(await columnExists('ASSOCIADO', 'ASS_FK_RESPONSAVEL'))) {
    await sequelize.query('ALTER TABLE "ASSOCIADO" ADD COLUMN "ASS_FK_RESPONSAVEL" INTEGER');
  }

  if (recebeNovo) {
    await sequelize.query(`
      UPDATE "ASSOCIADO" a
      SET "ASS_RECEBE_CREDITO" = TRUE
      FROM "CATEGORIA" c
      WHERE a."ASS_FK_CATEGORIA" = c."ID_CATEGORIA"
        AND c."CAT_NOME" = 'Beneficiário'
    `);
  }

  const temVinculoAntigo = await columnExists('RESPONSAVEL', 'RES_FK_ASSOCIADO');
  if (temVinculoAntigo) {
    await sequelize.query(`
      UPDATE "ASSOCIADO" a
      SET "ASS_FK_RESPONSAVEL" = keeper."ID_RESPONSAVEL"
      FROM "RESPONSAVEL" old
      JOIN "RESPONSAVEL" keeper
        ON keeper."RES_INSCRICAO_UEB" = old."RES_INSCRICAO_UEB"
       AND keeper."ID_RESPONSAVEL" = (
         SELECT MIN(r."ID_RESPONSAVEL") FROM "RESPONSAVEL" r
         WHERE r."RES_INSCRICAO_UEB" = old."RES_INSCRICAO_UEB"
       )
      WHERE a."ID_ASSOCIADO" = old."RES_FK_ASSOCIADO"
        AND a."ASS_FK_RESPONSAVEL" IS NULL
    `);
  }
  if (await columnExists('SOLCREDITO', 'SCR_FK_RESPONSAVEL')) {
    await sequelize.query(`
      UPDATE "SOLCREDITO" s
      SET "SCR_FK_RESPONSAVEL" = keeper."ID_RESPONSAVEL"
      FROM "RESPONSAVEL" old
      JOIN "RESPONSAVEL" keeper
        ON keeper."RES_INSCRICAO_UEB" = old."RES_INSCRICAO_UEB"
       AND keeper."ID_RESPONSAVEL" = (
         SELECT MIN(r."ID_RESPONSAVEL") FROM "RESPONSAVEL" r
         WHERE r."RES_INSCRICAO_UEB" = old."RES_INSCRICAO_UEB"
       )
      WHERE s."SCR_FK_RESPONSAVEL" = old."ID_RESPONSAVEL"
        AND old."ID_RESPONSAVEL" <> keeper."ID_RESPONSAVEL"
    `);
  }
  await sequelize.query(`
    UPDATE "ASSOCIADO" a
    SET "ASS_FK_RESPONSAVEL" = keeper."ID_RESPONSAVEL"
    FROM "RESPONSAVEL" old
    JOIN "RESPONSAVEL" keeper
      ON keeper."RES_INSCRICAO_UEB" = old."RES_INSCRICAO_UEB"
     AND keeper."ID_RESPONSAVEL" = (
       SELECT MIN(r."ID_RESPONSAVEL") FROM "RESPONSAVEL" r
       WHERE r."RES_INSCRICAO_UEB" = old."RES_INSCRICAO_UEB"
     )
    WHERE a."ASS_FK_RESPONSAVEL" = old."ID_RESPONSAVEL"
      AND old."ID_RESPONSAVEL" <> keeper."ID_RESPONSAVEL"
  `);
  await sequelize.query(`
    DELETE FROM "RESPONSAVEL" r
    WHERE r."ID_RESPONSAVEL" <> (
      SELECT MIN(r2."ID_RESPONSAVEL") FROM "RESPONSAVEL" r2
      WHERE r2."RES_INSCRICAO_UEB" = r."RES_INSCRICAO_UEB"
    )
  `);
  if (temVinculoAntigo) {
    await sequelize.query('ALTER TABLE "RESPONSAVEL" DROP COLUMN "RES_FK_ASSOCIADO" CASCADE');
  }

  await sequelize.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS uk_responsavel_inscricao
    ON "RESPONSAVEL" ("RES_INSCRICAO_UEB")
  `);
  const [fk] = await sequelize.query(`
    SELECT 1
    FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
    WHERE c.contype = 'f'
      AND c.conrelid = '"ASSOCIADO"'::regclass
      AND a.attname = 'ASS_FK_RESPONSAVEL'
  `);
  if (!fk.length && await columnExists('ASSOCIADO', 'ASS_FK_RESPONSAVEL')) {
    await sequelize.query(`
      ALTER TABLE "ASSOCIADO"
      ADD CONSTRAINT fk_associado_responsavel
      FOREIGN KEY ("ASS_FK_RESPONSAVEL") REFERENCES "RESPONSAVEL" ("ID_RESPONSAVEL")
      ON UPDATE CASCADE ON DELETE RESTRICT
    `);
  }

  if (!(await columnExists('EVENTO', 'EVE_PERCENTUAL'))) {
    await sequelize.query(
      'ALTER TABLE "EVENTO" ADD COLUMN "EVE_PERCENTUAL" DECIMAL(5,2) NOT NULL DEFAULT 0'
    );
  }

  if (await columnExists('SOLCREDITO', 'SCR_FK_RESPONSAVEL') || !(await columnExists('SOLCREDITO', 'SCR_FK_CHEFESESSAO'))) {
    if (!(await columnExists('SOLCREDITO', 'SCR_FK_CHEFESESSAO'))) {
      await sequelize.query('ALTER TABLE "SOLCREDITO" ADD COLUMN "SCR_FK_CHEFESESSAO" INTEGER');
    }
    await sequelize.query(`
      UPDATE "SOLCREDITO" s
      SET "SCR_FK_CHEFESESSAO" = (
        SELECT MIN(chefe."ID_ASSOCIADO")
        FROM "ASSOCIADO" alvo
        JOIN "ASSOCIADO" chefe ON chefe."ASS_FK_SESSAO" = alvo."ASS_FK_SESSAO"
        JOIN "CATEGORIA" cat ON cat."ID_CATEGORIA" = chefe."ASS_FK_CATEGORIA"
         AND cat."CAT_NOME" = 'Chefe de Seção'
        WHERE alvo."ID_ASSOCIADO" = s."SCR_FK_ASSOCIADO"
      )
      WHERE s."SCR_FK_CHEFESESSAO" IS NULL
    `);
    await sequelize.query(`
      UPDATE "SOLCREDITO"
      SET "SCR_FK_CHEFESESSAO" = (
        SELECT MIN(chefe."ID_ASSOCIADO")
        FROM "ASSOCIADO" chefe
        JOIN "CATEGORIA" cat ON cat."ID_CATEGORIA" = chefe."ASS_FK_CATEGORIA"
         AND cat."CAT_NOME" = 'Chefe de Seção'
      )
      WHERE "SCR_FK_CHEFESESSAO" IS NULL
    `);
    if (await columnExists('SOLCREDITO', 'SCR_FK_RESPONSAVEL')) {
      await sequelize.query('ALTER TABLE "SOLCREDITO" DROP COLUMN "SCR_FK_RESPONSAVEL" CASCADE');
    }
    const [pendentes] = await sequelize.query(
      'SELECT COUNT(*)::int AS n FROM "SOLCREDITO" WHERE "SCR_FK_CHEFESESSAO" IS NULL'
    );
    if (!Number(pendentes[0].n)) {
      await sequelize.query('ALTER TABLE "SOLCREDITO" ALTER COLUMN "SCR_FK_CHEFESESSAO" SET NOT NULL');
    }
  }

  const [fkChefe] = await sequelize.query(`
    SELECT 1
    FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
    WHERE c.contype = 'f'
      AND c.conrelid = '"SOLCREDITO"'::regclass
      AND a.attname = 'SCR_FK_CHEFESESSAO'
  `);
  await sequelize.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS uk_acesso_menu_categoria
    ON "ACESSO_MENU" ("ACM_FK_CATEGORIA", "ACM_MENU")
    WHERE "ACM_ESCOPO" = 'CATEGORIA'
  `);
  await sequelize.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS uk_acesso_menu_associado
    ON "ACESSO_MENU" ("ACM_FK_ASSOCIADO", "ACM_MENU")
    WHERE "ACM_ESCOPO" = 'ASSOCIADO'
  `);
  await sequelize.transaction(async (transaction) => {
    await sequelize.query(`
      ALTER TABLE "ACESSO_MENU" ADD COLUMN IF NOT EXISTS "ACM_FK_USUARIO" INTEGER
        REFERENCES "USUARIO" ("ID_USUARIO") ON DELETE CASCADE ON UPDATE CASCADE;
      CREATE UNIQUE INDEX IF NOT EXISTS uk_acesso_menu_usuario
        ON "ACESSO_MENU" ("ACM_FK_USUARIO", "ACM_MENU") WHERE "ACM_ESCOPO" = 'USUARIO';
      ALTER TABLE "AUDITORIA" ADD COLUMN IF NOT EXISTS "AUD_DADOS" JSONB;
    `, { transaction });
  });

  if (!fkChefe.length && await columnExists('SOLCREDITO', 'SCR_FK_CHEFESESSAO')) {
    await sequelize.query(`
      ALTER TABLE "SOLCREDITO"
      ADD CONSTRAINT fk_solcredito_chefe
      FOREIGN KEY ("SCR_FK_CHEFESESSAO") REFERENCES "ASSOCIADO" ("ID_ASSOCIADO")
      ON UPDATE CASCADE ON DELETE RESTRICT
    `);
  }

  if (!(await columnExists('SOLCREDITO', 'SCR_SITUACAO'))) {
    await sequelize.query(`ALTER TABLE "SOLCREDITO" ADD COLUMN "SCR_SITUACAO" VARCHAR(12) NOT NULL DEFAULT 'ABERTA'`);
  }
  if (!(await columnExists('SOLCREDITO', 'SCR_OBSERVACAO'))) {
    await sequelize.query('ALTER TABLE "SOLCREDITO" ADD COLUMN "SCR_OBSERVACAO" TEXT');
  }
  if (!(await columnExists('SOLCREDITO', 'SCR_FK_BAIXA'))) {
    await sequelize.query('ALTER TABLE "SOLCREDITO" ADD COLUMN "SCR_FK_BAIXA" INTEGER');
  }
  const [fkBaixa] = await sequelize.query(`
    SELECT 1
    FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
    WHERE c.contype = 'f'
      AND c.conrelid = '"SOLCREDITO"'::regclass
      AND a.attname = 'SCR_FK_BAIXA'
  `);
  if (!fkBaixa.length && await columnExists('BAIXACREDITO', 'ID_BAIXACREDITO')) {
    await sequelize.query(`
      ALTER TABLE "SOLCREDITO"
      ADD CONSTRAINT fk_solcredito_baixa
      FOREIGN KEY ("SCR_FK_BAIXA") REFERENCES "BAIXACREDITO" ("ID_BAIXACREDITO")
      ON UPDATE CASCADE ON DELETE RESTRICT
    `);
  }
  await migrarSolicitacoes();
  await sequelize.transaction(migrarCancelamentoAtividade);
  await sequelize.transaction(require('./services/migrarRecibosCredito'));
  await sequelize.transaction(require('./services/migrarPrestacaoContas'));
  const { reservarPendenciasSemUso } = require('./services/creditoService');
  await reservarPendenciasSemUso();
}

module.exports = migrate;
module.exports.preencherCoresDasSecoes = preencherCoresDasSecoes;
module.exports.renomearIndicesNotificacoes = renomearIndicesNotificacoes;
