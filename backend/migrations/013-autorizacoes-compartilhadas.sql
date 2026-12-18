ALTER TABLE "AUTORIZACAOATIVIDADE"
  ADD COLUMN compartilhada boolean NOT NULL DEFAULT false,
  ADD COLUMN familia_id integer REFERENCES "AUTORIZACAOATIVIDADE" (id),
  ADD COLUMN origem_id integer REFERENCES "AUTORIZACAOATIVIDADE" (id),
  ADD CONSTRAINT ck_aae_familia_anterior CHECK (familia_id IS NULL OR familia_id < id),
  ADD CONSTRAINT ck_aae_origem_derivada CHECK (
    origem_id IS NULL OR (compartilhada AND familia_id IS NOT NULL AND origem_id >= familia_id AND origem_id < id)
  );

WITH RECURSIVE revisoes AS (
  SELECT id, id AS raiz FROM "AUTORIZACAOATIVIDADE" WHERE anterior_id IS NULL
  UNION ALL
  SELECT a.id, r.raiz FROM "AUTORIZACAOATIVIDADE" a JOIN revisoes r ON a.anterior_id = r.id
)
UPDATE "AUTORIZACAOATIVIDADE" a SET familia_id = r.raiz
FROM revisoes r WHERE r.id = a.id AND r.raiz <> a.id;

DROP INDEX uk_aae_atividade_vigente;
CREATE UNIQUE INDEX uk_aae_atividade_vigente ON "AUTORIZACAOATIVIDADE" (atividade_id)
  WHERE origem_id IS NULL AND situacao <> 'CANCELADA';
CREATE UNIQUE INDEX uk_aae_derivada_inicial ON "AUTORIZACAOATIVIDADE" (familia_id, secao_id)
  WHERE origem_id IS NOT NULL AND anterior_id IS NULL;
CREATE UNIQUE INDEX uk_aae_derivada_vigente ON "AUTORIZACAOATIVIDADE" (familia_id, secao_id)
  WHERE origem_id IS NOT NULL AND situacao <> 'CANCELADA';
CREATE INDEX idx_aae_familia ON "AUTORIZACAOATIVIDADE" (familia_id);

ALTER TABLE "AUTORIZACAOATIVIDADESECAO" ALTER COLUMN responsavel_id DROP NOT NULL;
