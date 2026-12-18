ALTER TABLE "AUTORIZACAOATIVIDADE"
  ADD COLUMN etapa_fluxo text CHECK (etapa_fluxo IN (
    'ELABORACAO', 'ANALISE_DIRETORIA', 'ASSINATURA_METODOS', 'ASSINATURA_PRESIDENCIA', 'CONCLUIDA', 'REVISAO_ADMINISTRATIVA'
  )),
  ADD COLUMN etapa_iniciada_em timestamptz,
  ADD COLUMN preparo_assinatura jsonb,
  ADD COLUMN autorizador_id integer REFERENCES "USUARIO" ("ID_USUARIO");

-- A sequência antiga não identifica o responsável nem a ordem efetiva das assinaturas.
UPDATE "AUTORIZACAOATIVIDADE" SET etapa_fluxo = CASE
  WHEN situacao = 'RASCUNHO' AND numero IS NULL THEN 'ELABORACAO'
  ELSE 'REVISAO_ADMINISTRATIVA' END
WHERE situacao NOT IN ('AUTORIZADA', 'INDEFERIDA', 'CANCELADA')
  AND parecer->>'decisao' IS DISTINCT FROM 'INDEFERIDA';

ALTER TABLE "AUTORIZACAOATIVIDADE" ALTER COLUMN etapa_fluxo SET DEFAULT 'ELABORACAO';
ALTER TABLE "AUTORIZACAOATIVIDADE" ALTER COLUMN etapa_iniciada_em SET DEFAULT clock_timestamp();

ALTER TABLE "AUTORIZACAOATIVIDADEDOCUMENTO"
  ADD COLUMN versao_documento integer CHECK (versao_documento > 0),
  ADD COLUMN base_id integer,
  ADD COLUMN etapa_fluxo text,
  ADD COLUMN motivo text,
  ADD COLUMN declaracao jsonb,
  ADD COLUMN definitivo boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT fk_aae_pdf_base FOREIGN KEY (autorizacao_id, base_id)
    REFERENCES "AUTORIZACAOATIVIDADEDOCUMENTO" (autorizacao_id, id);

WITH versoes AS (
  SELECT id, row_number() OVER (PARTITION BY autorizacao_id ORDER BY id) AS ordem
  FROM "AUTORIZACAOATIVIDADEDOCUMENTO"
)
UPDATE "AUTORIZACAOATIVIDADEDOCUMENTO" p SET versao_documento = v.ordem
FROM versoes v WHERE v.id = p.id;

UPDATE "AUTORIZACAOATIVIDADEDOCUMENTO" p SET definitivo = true
FROM "AUTORIZACAOATIVIDADE" a WHERE a.id = p.autorizacao_id AND a.situacao = 'AUTORIZADA'
  AND p.tipo = 'ASSINADO' AND p.retirado_em IS NULL;

CREATE UNIQUE INDEX uk_aae_versao_documento ON "AUTORIZACAOATIVIDADEDOCUMENTO" (autorizacao_id, versao_documento);
CREATE UNIQUE INDEX uk_aae_pdf_definitivo ON "AUTORIZACAOATIVIDADEDOCUMENTO" (autorizacao_id) WHERE definitivo;
ALTER TABLE "AUTORIZACAOATIVIDADEDOCUMENTO" ADD CONSTRAINT ck_aae_pdf_definitivo
  CHECK (NOT definitivo OR (tipo = 'ASSINADO' AND retirado_em IS NULL));
