-- Uniformiza instalações que receberam a primeira versão da migração 014.
ALTER TABLE "AUTORIZACAOATIVIDADEDOCUMENTO"
  DROP CONSTRAINT IF EXISTS "AUTORIZACAOATIVIDADEDOCUMENTO_check1",
  DROP CONSTRAINT IF EXISTS "AUTORIZACAOATIVIDADEDOCUMENTO_check",
  ADD CONSTRAINT ck_aae_pdf_tamanho CHECK (tamanho > 0 AND tamanho = octet_length(conteudo)),
  ADD CONSTRAINT ck_aae_pdf_original_arquivado CHECK (
    tipo <> 'ORIGINAL' OR retirado_em IS NULL OR revisao_dados IS NOT NULL
  );

ALTER TABLE "AUTORIZACAOATIVIDADESIGNATARIO" ADD COLUMN IF NOT EXISTS observacao text;
