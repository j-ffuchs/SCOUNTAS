-- A emissão guiada numera o rascunho antes do envio. A migração 016
-- encaminhou esses rascunhos numerados para revisão administrativa.
WITH recuperadas AS (
  UPDATE "AUTORIZACAOATIVIDADE" a
  SET etapa_fluxo = 'ELABORACAO',
      etapa_iniciada_em = coalesce(a.etapa_iniciada_em, a.criada_em),
      versao = a.versao + 1
  WHERE a.fluxo_guiado IS TRUE AND a.situacao = 'RASCUNHO' AND a.numero IS NOT NULL
    AND (a.etapa_fluxo IS NULL OR a.etapa_fluxo = 'REVISAO_ADMINISTRATIVA')
    AND a.finalizada_em IS NULL AND a.finalizador_id IS NULL AND a.versao_finalizacao IS NULL
    AND a.parecer IS NULL AND a.devolucao IS NULL AND a.autorizada_em IS NULL AND a.autorizador_id IS NULL
    AND EXISTS (
      SELECT 1 FROM "AUTORIZACAOATIVIDADEDOCUMENTO" p WHERE p.autorizacao_id = a.id
        AND p.tipo = 'ORIGINAL' AND p.modelo = 'PADRAO' AND p.versao_padrao IS NOT NULL AND p.retirado_em IS NULL
    )
    AND NOT EXISTS (
      SELECT 1 FROM "AUTORIZACAOATIVIDADEDOCUMENTO" p WHERE p.autorizacao_id = a.id AND p.definitivo
    )
    AND NOT EXISTS (
      SELECT 1 FROM "AUTORIZACAOATIVIDADESIGNATARIO" s WHERE s.autorizacao_id = a.id
        AND (s.conferido_em IS NOT NULL OR s.rejeicao IS NOT NULL)
    )
    AND NOT EXISTS (SELECT 1 FROM "AUTORIZACAOATIVIDADE" d WHERE d.origem_id = a.id)
    AND NOT EXISTS (
      SELECT 1 FROM "AUDITORIA" h WHERE h."AUD_ACAO" = 'autorizacao_atividade'
        AND h."AUD_DADOS"->>'autorizacaoId' = a.id::text
        AND h."AUD_DADOS"->>'tipo' IN ('FINALIZACAO', 'PARECER', 'AUTORIZACAO', 'DERIVADA_GERADA')
    )
  RETURNING a.id, a.revisao_dados
)
INSERT INTO "AUDITORIA" ("AUD_ACAO", "AUD_DADOS", "createdAt")
SELECT 'autorizacao_atividade', jsonb_build_object(
  'autorizacaoId', id::text, 'tipo', 'ELABORACAO_RECUPERADA', 'usuario', 'Sistema',
  'descricao', 'Rascunho emitido antes do envio reenquadrado na elaboração.',
  'etapaAtual', 'ELABORACAO', 'revisaoDados', revisao_dados,
  'motivo', 'O padrão foi emitido e não há registro de envio.'), clock_timestamp()
FROM recuperadas;
