ALTER TABLE "AUTORIZACAOATIVIDADE"
  ADD COLUMN fluxo_guiado boolean,
  ADD COLUMN revisao_dados integer NOT NULL DEFAULT 1 CHECK (revisao_dados > 0),
  ADD COLUMN finalizada_em timestamptz,
  ADD COLUMN finalizador_id integer REFERENCES "USUARIO" ("ID_USUARIO"),
  ADD COLUMN versao_finalizacao integer,
  ADD COLUMN autorizada_em timestamptz,
  ADD COLUMN devolucao jsonb;

ALTER TABLE "AUTORIZACAOATIVIDADE" ALTER COLUMN fluxo_guiado SET DEFAULT true;

ALTER TABLE "AUTORIZACAOATIVIDADE"
  DROP CONSTRAINT "AUTORIZACAOATIVIDADE_situacao_check",
  ADD CONSTRAINT ck_aae_situacao CHECK (situacao IN (
    'RASCUNHO', 'AGUARDANDO_PARECER', 'AGUARDANDO_ASSINATURAS', 'EM_ASSINATURA',
    'AGUARDANDO_CONFERENCIA', 'ASSINATURAS_CONCLUIDAS', 'DEVOLVIDA', 'AUTORIZADA', 'INDEFERIDA', 'CANCELADA'
  ));

ALTER TABLE "AUTORIZACAOATIVIDADEDOCUMENTO"
  DROP CONSTRAINT "AUTORIZACAOATIVIDADEDOCUMENTO_check1",
  ADD COLUMN revisao_dados integer,
  ADD COLUMN versao_padrao integer CHECK (versao_padrao > 0),
  ADD COLUMN original_id integer,
  ADD COLUMN substitui_id integer,
  ADD CONSTRAINT fk_aae_pdf_original FOREIGN KEY (autorizacao_id, original_id)
    REFERENCES "AUTORIZACAOATIVIDADEDOCUMENTO" (autorizacao_id, id),
  ADD CONSTRAINT fk_aae_pdf_substituido FOREIGN KEY (autorizacao_id, substitui_id)
    REFERENCES "AUTORIZACAOATIVIDADEDOCUMENTO" (autorizacao_id, id),
  ADD CONSTRAINT ck_aae_pdf_revisao CHECK (revisao_dados IS NULL OR (
    revisao_dados > 0 AND versao_padrao IS NOT NULL AND ((tipo = 'ASSINADO') = (original_id IS NOT NULL))
  ));

CREATE UNIQUE INDEX uk_aae_versao_padrao ON "AUTORIZACAOATIVIDADEDOCUMENTO" (autorizacao_id, versao_padrao)
  WHERE tipo = 'ORIGINAL' AND versao_padrao IS NOT NULL;

ALTER TABLE "AUTORIZACAOATIVIDADESIGNATARIO"
  ADD COLUMN rejeicao jsonb,
  ADD COLUMN observacao text;
