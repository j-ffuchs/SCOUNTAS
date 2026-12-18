const { linhas } = require('./caixaDados');

// A consulta também roda antes da migração 014, usando apenas as colunas anteriores.
async function diagnosticar(transaction) {
  const registros = await linhas(`SELECT a.id, a.numero, a.situacao, a.parecer->>'decisao' AS parecer,
    to_jsonb(a)->>'fluxo_guiado' = 'true' AS guiada,
    to_jsonb(a)->>'etapa_fluxo' AS etapa,
    EXISTS (SELECT 1 FROM "AUTORIZACAOATIVIDADEDOCUMENTO" p WHERE p.autorizacao_id = a.id
      AND to_jsonb(p)->>'definitivo' = 'true' AND to_jsonb(p)->'declaracao'->>'papel' = 'PRESIDENTE') AS definitivo,
    (to_jsonb(a)->>'fluxo_guiado' = 'true' AND a.parecer IS NOT NULL AND
      a.parecer->>'revisaoDados' IS DISTINCT FROM to_jsonb(a)->>'revisao_dados') AS "parecerForaDaRevisao",
    (SELECT count(*)::int FROM "AUTORIZACAOATIVIDADEDOCUMENTO" p
      WHERE p.autorizacao_id = a.id AND p.tipo = 'ORIGINAL' AND p.retirado_em IS NULL) AS originais,
    (SELECT count(*)::int FROM "AUTORIZACAOATIVIDADEDOCUMENTO" p WHERE p.autorizacao_id = a.id
      AND p.tipo = 'ASSINADO' AND p.retirado_em IS NOT NULL) AS "assinadosArquivados",
    (SELECT count(*)::int FROM "AUTORIZACAOATIVIDADEDOCUMENTO" p WHERE p.autorizacao_id = a.id
      AND p.tipo = 'ASSINADO' AND p.retirado_em IS NULL) AS assinados,
    (SELECT count(*)::int FROM "AUTORIZACAOATIVIDADESIGNATARIO" s
      WHERE s.autorizacao_id = a.id AND s.conferido_em IS NOT NULL) AS conferencias,
    (SELECT count(*)::int FROM "AUTORIZACAOATIVIDADESIGNATARIO" s JOIN "AUTORIZACAOATIVIDADEDOCUMENTO" p
      ON p.autorizacao_id = a.id AND p.id = s.documento_id AND p.sha256 = s.hash_conferido
      WHERE s.autorizacao_id = a.id AND s.conferido_em IS NOT NULL AND p.tipo = 'ASSINADO' AND p.retirado_em IS NULL) AS vigentes,
    (a.origem_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM "AUTORIZACAOATIVIDADE" o JOIN "AUTORIZACAOATIVIDADESECAO" s ON s.autorizacao_id = o.id
      WHERE o.id = a.origem_id AND o.origem_id IS NULL AND coalesce(o.familia_id, o.id) = a.familia_id
      AND o.atividade_id IS NOT DISTINCT FROM a.atividade_id AND s.secao_id = a.secao_id
    )) AS "vinculoInconsistente"
    FROM "AUTORIZACAOATIVIDADE" a ORDER BY a.id`, {}, transaction);
  const ocorrencias = [];
  for (const r of registros) {
    const ativa = r.situacao !== 'CANCELADA';
    const motivos = [
      ativa && r.numero && r.originais !== 1 && !(r.situacao === 'DEVOLVIDA_PARA_AJUSTES' && r.originais === 0)
        && 'ORIGINAL_VIGENTE_AUSENTE',
      r.situacao === 'AUTORIZADA' && r.parecer !== 'DEFERIDA' && 'AUTORIZADA_SEM_PARECER_DEFERIDO',
      r.etapa === 'REVISAO_ADMINISTRATIVA' && 'TRAMITACAO_ANTERIOR_REQUER_REVISAO',
      r.situacao === 'AUTORIZADA' && (r.assinados !== 1 || (r.etapa === 'CONCLUIDA'
        ? r.conferencias !== 2 || !r.definitivo : r.vigentes !== 3)) && 'AUTORIZADA_SEM_CONFERENCIAS_VIGENTES',
      ativa && r.situacao !== 'AUTORIZADA' && r.vigentes === 3 && 'CONFERENCIAS_CONCLUIDAS_COM_AUTORIZACAO_PENDENTE',
      ativa && r.parecer === 'INDEFERIDA' && r.situacao !== 'INDEFERIDA' && 'SITUACAO_E_PARECER_INDEFERIDO_DIVERGENTES',
      ativa && r.parecer === 'DEFERIDA' && r.situacao === 'AGUARDANDO_PARECER' && 'PARECER_DEFERIDO_COM_ANALISE_PENDENTE',
      ativa && r.parecerForaDaRevisao && 'PARECER_FORA_DA_REVISAO',
      ativa && (!r.etapa || r.etapa === 'REVISAO_ADMINISTRATIVA') && r.conferencias !== r.vigentes && 'CONFERENCIAS_FORA_DO_ARQUIVO_VIGENTE',
      r.vinculoInconsistente && 'VINCULO_COM_ORIGEM_INCONSISTENTE',
    ].filter(Boolean);
    if (motivos.length || r.assinadosArquivados) ocorrencias.push({ ...r, motivos });
  }
  return { avaliadas: registros.length, comInconsistencias: ocorrencias.filter((r) => r.motivos.length > 0).length, ocorrencias };
}

module.exports = { diagnosticar };
