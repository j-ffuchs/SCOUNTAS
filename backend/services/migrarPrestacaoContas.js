const { QueryTypes } = require('sequelize');
const { sequelize } = require('../models');

async function repararEstruturaParcial(transaction) {
  // Uma inicialização interrompida pode ter criado parte do esquema antes
  // de a sincronização falhar na chave estrangeira da categoria de despesa.
  await sequelize.query('SELECT pg_advisory_xact_lock(196629, 2)', { transaction });
  const colunas = await sequelize.query(`
    SELECT table_name AS tabela, column_name AS coluna
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name IN ('PRESTACAOCONTAS', 'PRESTACAOCONTASCATEGORIA', 'PRESTACAOCONTASPARTICIPANTE')
  `, { transaction, type: QueryTypes.SELECT });
  const temColuna = (tabela, coluna) => colunas.some((item) => item.tabela === tabela && item.coluna === coluna);

  for (const [tabela, antiga, atual] of [
    ['PRESTACAOCONTASCATEGORIA', 'ID_PRESTACAOCONTAS', 'ID_PCC'],
    ['PRESTACAOCONTASPARTICIPANTE', 'ID_PRESTACAOCONTAS', 'ID_PCP'],
    ['PRESTACAOCONTASPARTICIPANTE', 'PCO_CABECALHO', 'PCP_DADOS'],
  ]) {
    if (temColuna(tabela, antiga) && !temColuna(tabela, atual)) {
      await sequelize.query(`ALTER TABLE "${tabela}" RENAME COLUMN "${antiga}" TO "${atual}"`, { transaction });
    }
  }

  const tabela = 'PRESTACAOCONTAS';
  if (!temColuna(tabela, 'ID_PRESTACAOCONTAS')) return;
  const ausentes = [
    ['PCO_RESUMO', 'JSONB'], ['PCO_DIVERGENCIAS', 'JSONB'],
    ['PCO_REGULARIZACAO', 'JSONB'], ['PCO_ALTERADA_EM', 'TIMESTAMP WITH TIME ZONE'],
  ].filter(([coluna]) => !temColuna(tabela, coluna));
  if (!ausentes.length) return;

  const [resultado] = await sequelize.query('SELECT EXISTS (SELECT 1 FROM "PRESTACAOCONTAS") AS ocupada',
    { transaction, type: QueryTypes.SELECT });
  if (resultado.ocupada) {
    throw new Error('O esquema de prestação de contas está incompleto e contém documentos. É necessário preservar e conciliar os dados antes da migração.');
  }
  for (const [coluna, tipo] of ausentes) {
    await sequelize.query(`ALTER TABLE "PRESTACAOCONTAS" ADD COLUMN "${coluna}" ${tipo} NOT NULL`, { transaction });
  }
}

async function migrarPrestacaoContas(transaction) {
  await sequelize.query(`
    ALTER TABLE "PRESTACAOCONTAS"
      ALTER COLUMN "PCO_SITUACAO" SET DEFAULT 'RASCUNHO',
      ALTER COLUMN "PCO_DATA" DROP NOT NULL,
      ADD COLUMN IF NOT EXISTS "PCO_FINALIZACAO" JSONB,
      ADD COLUMN IF NOT EXISTS "PCO_REJEICAO" JSONB;
    ALTER TABLE "PRESTACAOCONTASHISTORICO" ADD COLUMN IF NOT EXISTS "PCH_MOTIVO" TEXT;
    ALTER TABLE "NOTIFICACAO_CREDITO" ALTER COLUMN "NTC_FK_CHEFE" DROP NOT NULL;
    ALTER TABLE "NOTIFICACAO_CREDITO" ADD COLUMN IF NOT EXISTS "NTC_FK_USUARIO" INTEGER
      REFERENCES "USUARIO" ("ID_USUARIO") ON UPDATE CASCADE ON DELETE CASCADE;
    CREATE INDEX IF NOT EXISTS idx_notificacao_conta
      ON "NOTIFICACAO_CREDITO" ("NTC_FK_USUARIO", "ID_NOTIFICACAO")
      WHERE "NTC_FK_USUARIO" IS NOT NULL;
    INSERT INTO "PRESTACAOCONTASCATEGORIA" ("PCC_NOME", "PCC_ATIVA")
    SELECT nome, TRUE FROM (VALUES ('Alimentação'), ('Bebidas'), ('Transporte'), ('Combustível'),
      ('Materiais de atividade'), ('Materiais de limpeza'), ('Locação de espaço'),
      ('Taxas e inscrições'), ('Equipamentos'), ('Outros')) AS categorias(nome)
    WHERE NOT EXISTS (SELECT FROM "PRESTACAOCONTASCATEGORIA")
      ON CONFLICT ("PCC_NOME") DO NOTHING;
  `, { transaction });
}

module.exports = migrarPrestacaoContas;
module.exports.repararEstruturaParcial = repararEstruturaParcial;
