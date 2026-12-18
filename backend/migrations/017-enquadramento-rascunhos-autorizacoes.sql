-- A versão 016 já foi registrada em instalações com rascunhos anteriores ao fluxo guiado.
UPDATE "AUTORIZACAOATIVIDADE"
SET etapa_fluxo = 'ELABORACAO', etapa_iniciada_em = coalesce(etapa_iniciada_em, criada_em), fluxo_guiado = true
WHERE situacao = 'RASCUNHO' AND numero IS NULL AND parecer IS NULL
  AND (etapa_fluxo IS DISTINCT FROM 'ELABORACAO' OR etapa_iniciada_em IS NULL OR fluxo_guiado IS DISTINCT FROM true);

UPDATE "AUTORIZACAOATIVIDADE" SET etapa_fluxo = 'REVISAO_ADMINISTRATIVA'
WHERE situacao NOT IN ('AUTORIZADA', 'INDEFERIDA', 'CANCELADA')
  AND (etapa_fluxo IS NULL OR (situacao = 'RASCUNHO' AND numero IS NULL AND parecer IS NOT NULL));
