const { linhas, saldos, centavos } = require('./caixaDados');
const docs = require('./caixaDocumentos');
const { meios, parametroSegregacao } = docs;
const { saldoDaFinalidade } = require('./caixaService');
const { conferirOrigem } = require('./caixaSolicitacoes');
const { idDoFiltro } = require('./userAccessScope');
const { fail } = require('./httpError');

async function opcoes(scope, tipo) {
  const bind = { secaoId: scope.secaoId ?? null, incluiGeral: tipo === 'SOLICITACAO' };
  const caixas = await linhas(`
    SELECT c.id, c.tipo, c.secao_id AS "secaoId", COALESCE(s."SES_NOME", 'Caixa Geral') AS nome
    FROM "CAIXA" c LEFT JOIN "SESSAO" s ON s."ID_SESSAO" = c.secao_id
    WHERE (c.tipo = 'GERAL' OR s."SES_ATIVO")
      AND ($secaoId::integer IS NULL OR c.secao_id = $secaoId OR ($incluiGeral::boolean AND c.tipo = 'GERAL'))
    ORDER BY c.tipo, nome, c.id
  `, bind);
  const result = { caixas, meios, financeiro: scope.gestor, secoes: [], atividades: [], eventos: [], restricoes: [] };
  if (tipo !== 'DOACAO') {
    result.atividades = await linhas(`
      SELECT a."ID_ATIVIDADE" AS id, a."ATI_DESCRICAO" AS nome FROM "ATIVIDADE" a
      WHERE a."ATI_SITUACAO" = 'ABERTA' AND ($secaoId::integer IS NULL OR EXISTS (
        SELECT 1 FROM "ATIVIDADESECAO" s WHERE s.atividade_id = a."ID_ATIVIDADE" AND s.secao_id = $secaoId
      )) ORDER BY a."ATI_DATA_INI" DESC, nome
    `, bind);
  }
  if (tipo === 'TRANSFERENCIA') result.eventos = await linhas(`
    SELECT "ID_EVENTO" AS id, "EVE_DESCRICAO" AS nome FROM "EVENTO" ORDER BY "EVE_DATA_REAL" DESC, nome
  `);
  if (tipo === 'SOLICITACAO') {
    const posicao = await saldos(caixas.filter((c) => scope.gestor || c.secaoId === scope.secaoId).map((c) => c.id));
    result.caixas = caixas.map((c) => ({ ...c, ...posicao.get(c.id) }));
    result.categorias = await linhas(`SELECT "ID_PCC" AS id, "PCC_NOME" AS nome FROM "PRESTACAOCONTASCATEGORIA"
      WHERE "PCC_ATIVA" ORDER BY nome`);
    result.secoes = await linhas(`
      SELECT "ID_SESSAO" AS id, "SES_NOME" AS nome FROM "SESSAO"
      WHERE "SES_ATIVO" AND ($secaoId::integer IS NULL OR "ID_SESSAO" = $secaoId) ORDER BY nome
    `, bind);
    const restricoes = await linhas(`
      SELECT d.id, i.caixa_id AS "caixaId", d.finalidade AS nome
      FROM "CAIXADOCUMENTO" d JOIN "CAIXADOCUMENTOITEM" i ON d.id = i.documento_id JOIN "CAIXA" c ON c.id = i.caixa_id
      WHERE d.tipo = 'DOACAO' AND d.situacao = 'CONFIRMADA' AND d.dados->>'restrita' = 'true'
        AND ($secaoId::integer IS NULL OR c.secao_id = $secaoId) ORDER BY nome, d.numero
    `, bind);
    result.restricoes = await Promise.all(restricoes.map(async (r) => ({ ...r, disponivel: await saldoDaFinalidade(r.caixaId, r.id) })));
  }
  return result;
}

async function contextoAtividade(scope, query) {
  const atividadeId = docs.idObrigatorio(query.atividadeId, 'a atividade');
  const secaoId = scope.gestor ? idDoFiltro(query.secaoId, 'Seção') : scope.secaoId;
  const creditoId = idDoFiltro(query.creditoOrigemId, 'Solicitação de créditos');
  const secoes = await require('./atividadeSecoes').listar([atividadeId]);
  if (!secoes.length || (!scope.gestor && !secoes.some((s) => s.id === secaoId)) || (secaoId && !secoes.some((s) => s.id === secaoId))) {
    fail(404, 'Atividade indisponível para esta seção.');
  }
  await conferirOrigem(scope, creditoId, atividadeId, secaoId);
  const result = await opcoes(scope, 'SOLICITACAO');
  const [atividade] = await linhas(`SELECT "ATI_DESCRICAO" AS nome, "ATI_SITUACAO" = 'ABERTA' AND NOT EXISTS (
    SELECT 1 FROM "PRESTACAOCONTAS" p WHERE p."PCO_FK_ATIVIDADE" = $atividadeId AND p."PCO_SITUACAO" = 'APROVADA'
  ) AS aberta FROM "ATIVIDADE" WHERE "ID_ATIVIDADE" = $atividadeId`, { atividadeId });
  const ids = secoes.map((s) => s.id);
  const caixas = result.caixas.filter((c) => ids.includes(c.secaoId) && (!secaoId || c.secaoId === secaoId));
  const pendencias = await linhas(`SELECT i.caixa_id AS id,
    sum(GREATEST(eventos.liberado - i.utilizado - i.devolvido, 0)) FILTER (WHERE d.dados->>'modalidade' IS DISTINCT FROM 'CUSTEIO')::text AS adiantamentos,
    sum(GREATEST(eventos.liberado - i.utilizado - i.devolvido, 0)) FILTER (WHERE d.dados->>'modalidade' = 'CUSTEIO')::text AS custeios
    FROM "CAIXADOCUMENTOITEM" i JOIN "CAIXADOCUMENTO" d ON d.id = i.documento_id ${docs.movimentosDaParcela}
    WHERE d.tipo = 'SOLICITACAO' AND i.caixa_id = ANY($ids::int[]) GROUP BY i.caixa_id`, { ids: caixas.map((c) => c.id) });
  const solicitacoes = await docs.listar(scope, 'SOLICITACAO', atividadeId);
  return { ...result, atividade: { id: atividadeId, ...atividade },
    secoes: result.secoes.filter((s) => ids.includes(s.id) && (!secaoId || s.id === secaoId)),
    caixas: caixas.map((c) => {
      const p = pendencias.find((p) => p.id === c.id);
      return { ...c, adiantamentosPendentes: centavos(p?.adiantamentos ?? 0), custeiosPendentes: centavos(p?.custeios ?? 0) };
    }),
    restricoes: result.restricoes.filter((r) => caixas.some((c) => c.id === r.caixaId)),
    solicitacoes: secaoId ? solicitacoes.filter((d) => d.secaoId === secaoId) : solicitacoes,
  };
}

async function lerSegregacao(transaction) {
  const [row] = await linhas('SELECT "PAR_VALOR" AS valor FROM "PARAMETRO" WHERE "PAR_CHAVE" = $chave',
    { chave: parametroSegregacao }, transaction);
  return row?.valor === 'true';
}

module.exports = { opcoes, contextoAtividade, lerSegregacao };
