const { Atividade } = require('../models');
const { linhas } = require('./caixaDados');
const { fail } = require('./httpError');
const dados = require('./autorizacaoDados');
const avisos = require('./autorizacaoNotificacoes');
const { municipio } = require('./municipiosIbge');
const atividadeSecoes = require('./atividadeSecoes');
const workflow = require('./autorizacaoWorkflow');

const TABELA = '"AUTORIZACAOATIVIDADE"';
const SECOES = '"AUTORIZACAOATIVIDADESECAO"';
const familia = (doc) => doc.familia_id ?? doc.id;

// A atividade é bloqueada primeiro, na mesma ordem do cancelamento financeiro.
async function bloquear(id, transaction) {
  const [chave] = await linhas(`SELECT id, atividade_id, familia_id FROM ${TABELA} WHERE id = $id`, { id }, transaction);
  if (!chave) return;
  if (chave.atividade_id) await Atividade.findByPk(chave.atividade_id, { transaction, lock: transaction.LOCK.SHARE });
  await linhas('SELECT pg_advisory_xact_lock(196632, $raiz)', { raiz: familia(chave) }, transaction);
}

async function atual(raiz, transaction) {
  const [origem] = await linhas(`SELECT * FROM ${TABELA} WHERE (id = $raiz OR familia_id = $raiz)
    AND origem_id IS NULL ORDER BY id DESC LIMIT 1`, { raiz }, transaction);
  return origem;
}

async function derivadas(raiz, transaction) {
  return linhas(`SELECT DISTINCT ON (a.secao_id) a.*,
    (SELECT count(*)::int FROM "AUTORIZACAOATIVIDADEMEMBRO" m
      WHERE m.autorizacao_id = a.id AND m.tipo = 'PARTICIPANTE') AS jovens
    FROM ${TABELA} a WHERE a.familia_id = $raiz AND a.origem_id IS NOT NULL
    ORDER BY a.secao_id, a.id DESC`, { raiz }, transaction);
}

async function atividadeTemDerivadas(atividadeId, transaction) {
  const [registro] = await linhas(`SELECT id FROM ${TABELA}
    WHERE atividade_id = $atividadeId AND origem_id IS NOT NULL LIMIT 1`, { atividadeId }, transaction);
  return Boolean(registro);
}

async function impactoRemocao(doc, transaction) {
  const [impacto] = await linhas(`SELECT
    (SELECT count(*)::int FROM "AUTORIZACAOATIVIDADEDOCUMENTO" p WHERE p.autorizacao_id = $id) AS documentos,
    (SELECT count(*)::int FROM "AUTORIZACAOATIVIDADESIGNATARIO" s WHERE s.autorizacao_id = $id AND s.conferido_em IS NOT NULL) AS conferencias,
    EXISTS (SELECT 1 FROM "ATIVIDADESECAO" a WHERE a.atividade_id = $atividade AND a.secao_id = $secao
      AND a.participa_financeiramente) AS "participacaoFinanceira",
    EXISTS (SELECT 1 FROM "PRESTACAOCONTAS" p WHERE p."PCO_FK_ATIVIDADE" = $atividade) AS "temPrestacao"`,
  { id: doc.id, atividade: doc.atividade_id, secao: doc.secao_id }, transaction);
  return impacto;
}

function divergente(doc, origem) {
  return doc.situacao !== dados.CANCELADA && doc.origem_id && (
    doc.atividade_id !== origem.atividade_id ||
    !dados.isDeepStrictEqual(dados.camposCompartilhados(doc.dados), dados.camposCompartilhados(origem.dados))
  );
}

async function exigirOrigem(doc, transaction) {
  const origem = await atual(familia(doc), transaction);
  if (origem.situacao === dados.CANCELADA) fail(409, 'A autorização de origem está cancelada.');
  if (!finalizada(origem)) fail(409, 'Aguarde a finalização da revisão da autorização de origem.');
  if (divergente(doc, origem)) fail(409, 'Os dados da atividade mudaram. Emita uma revisão antes de prosseguir.');
  await exigirAtividadeAtual(origem, transaction);
  return origem;
}

// O retorno local preserva o vínculo já publicado. Os campos comuns ficam protegidos.
const finalizada = (doc) => doc.situacao === dados.DEVOLVIDA_PARA_AJUSTES || (doc.etapa_fluxo !== workflow.REVISAO
  && doc.situacao !== dados.DEVOLVIDA && (dados.guiado(doc) ? Boolean(doc.finalizada_em) : Boolean(doc.numero)));

function exigirAlteracaoCompativel(doc, retrato, filhas, alteracaoAtividade = false) {
  if (!alteracaoAtividade && dados.isDeepStrictEqual(dados.camposCompartilhados(retrato), dados.camposCompartilhados(doc.dados))) return;
  const afetadas = filhas.filter((a) => a.situacao !== dados.CANCELADA);
  if (!afetadas.length) return;
  const vinculos = afetadas.map((a) => `${a.dados.secao} (${a.numero || `rascunho nº ${a.id}`})`);
  fail(409, `A alteração dos dados compartilhados afeta ${vinculos.join(', ')}. Solicite à diretoria a regularização das autorizações vinculadas antes de alterar esses dados.`);
}

async function exigirAtividadeAtual(doc, transaction) {
  if ((!doc.compartilhada && !dados.guiado(doc)) || !doc.atividade_id || !doc.atividade_emitida) return;
  const atividade = await dados.atividadeVinculavel(doc.atividade_id, doc.secao_id, null, { amplo: true }, transaction);
  if (!dados.isDeepStrictEqual(doc.atividade_emitida, atividade)) {
    fail(409, 'O cadastro da atividade mudou. A seção organizadora precisa revisar a autorização de origem.');
  }
}

async function gerar(doc, selecao, req, transaction) {
  if (!doc.compartilhada || doc.origem_id || !selecao.secoes.length) return;
  const cadastro = require('./autorizacaoAtividadeService');
  const existentes = new Set((await derivadas(familia(doc), transaction)).map((d) => d.secao_id));
  const novas = selecao.secoes.filter((secao) => !existentes.has(secao.id));
  for (const secao of novas) {
    if (!secao.chefeId) fail(400, `Defina um chefe responsável ativo para ${secao.nome}.`);
    if (!secao.participantes.length && !secao.somenteAdultos) {
      fail(400, `Selecione jovens para ${secao.nome} ou marque a participação exclusiva de adultos.`);
    }
  }
  for (const secao of novas) {
    const retrato = {
      ...dados.camposCompartilhados(doc.dados), secao: secao.nome, ramo: secao.ramo, ramoId: secao.ramoId,
      chefe: secao.responsavel, chefeUsuarioId: secao.responsavelId, chefeUeb: secao.ueb,
      somenteAdultos: secao.somenteAdultos,
    };
    const [derivada] = await linhas(`INSERT INTO ${TABELA}
      (atividade_id, secao_id, chefe_id, criador_id, dados, compartilhada, familia_id, origem_id)
      VALUES ($atividade, $secao, $chefe, $usuario, $dados, true, $raiz, $origem) RETURNING id`, {
      atividade: doc.atividade_id, secao: secao.id, chefe: secao.chefeId, usuario: req.user.id,
      dados: JSON.stringify(retrato), raiz: familia(doc), origem: doc.id,
    }, transaction);
    const membros = selecao.membros.filter((m) => m.secaoId === secao.id && m.tipo === 'PARTICIPANTE');
    await cadastro.gravarSelecao(derivada.id, { secoes: [], membros }, transaction);
    const detalhes = { origemId: doc.id, numeroOrigem: doc.numero, secaoId: secao.id,
      derivadaId: derivada.id, participantes: membros.map((m) => m.id) };
    await cadastro.auditar(derivada, 'GERADA_DA_ORIGEM', 'Rascunho gerado a partir da autorização de origem.', req, transaction, detalhes);
    await cadastro.auditar(doc, 'DERIVADA_GERADA', 'Autorização derivada gerada.', req, transaction, detalhes);
    await avisos.notificar(derivada, [secao.responsavelId], 'DERIVADA_GERADA', doc.id, transaction,
      `Confira e finalize o rascunho nº ${derivada.id} para ${secao.nome}: ${doc.dados.descricao}.`);
  }
}

async function sincronizar(origem, req, transaction) {
  const cadastro = require('./autorizacaoAtividadeService');
  const retrato = dados.camposCompartilhados(origem.dados);
  for (const doc of await derivadas(familia(origem), transaction)) {
    if (!divergente(doc, origem)) continue;
    const [anexo] = !dados.editavel(doc) || !doc.numero ? [] : await linhas(
      'SELECT id FROM "AUTORIZACAOATIVIDADEDOCUMENTO" WHERE autorizacao_id = $id AND tipo = \'ASSINADO\' LIMIT 1',
      { id: doc.id }, transaction);
    const rascunho = dados.editavel(doc) && !anexo && !workflow.correcaoDocumental(doc) && doc.etapa_fluxo !== workflow.REVISAO;
    if (rascunho) {
      const membros = await cadastro.membrosDe(doc.id, transaction);
      doc.secoes = [];
      const mudaPadrao = dados.guiado(doc) && workflow.mudouPadrao(doc,
        { ...doc, dados: { ...doc.dados, ...retrato } }, membros, membros, []);
      await linhas(`UPDATE ${TABELA} SET dados = (dados - 'avaliacao') || $dados::jsonb, parecer = NULL,
        revisao_dados = revisao_dados + $mudaPadrao::boolean::int,
        preparo_assinatura = CASE WHEN $mudaPadrao::boolean THEN NULL ELSE preparo_assinatura END,
        atividade_emitida = CASE WHEN $mudaPadrao::boolean THEN NULL ELSE atividade_emitida END,
        versao = versao + 1 WHERE id = $id`, { id: doc.id, dados: JSON.stringify(retrato), mudaPadrao }, transaction);
      if (mudaPadrao && doc.numero) {
        await workflow.registrarDesatualizacao(doc, 'Alteração dos dados compartilhados da origem.', req, transaction);
      }
    }
    await cadastro.auditar(doc, rascunho ? 'DADOS_COMPARTILHADOS_ATUALIZADOS' : 'REVISAO_DOCUMENTAL_NECESSARIA',
      rascunho ? 'Dados da atividade atualizados pela autorização de origem.' : 'A atividade mudou e o documento precisa de revisão.',
      req, transaction, { origemId: origem.id, anterior: dados.camposCompartilhados(doc.dados), atual: retrato, parecerAnterior: doc.parecer });
    await avisos.notificar(doc, [await avisos.chefia(doc, transaction)],
      rascunho ? 'ATIVIDADE_ALTERADA' : 'REVISAO_DOCUMENTAL', `${origem.id}-${origem.versao}`, transaction);
  }
}

async function atividadeAlterada(atividadeId, antes, depois, req, transaction) {
  if (dados.isDeepStrictEqual(antes, depois)) return;
  const [origem] = await linhas(`SELECT * FROM ${TABELA}
    WHERE atividade_id = $atividadeId AND origem_id IS NULL AND compartilhada AND situacao <> 'CANCELADA'`,
  { atividadeId }, transaction);
  if (!origem) return;
  const cadastro = require('./autorizacaoAtividadeService');
  const rascunho = dados.editavel(origem) && !workflow.correcaoDocumental(origem) && origem.etapa_fluxo !== workflow.REVISAO;
  const atualizados = dados.atualizarDadosDaAtividade(origem.dados, depois);
  if (antes.descricao !== depois.descricao) atualizados.descricao = depois.descricao;
  atualizados.municipio = municipio(atualizados.municipioId);
  const mudou = !dados.isDeepStrictEqual(dados.camposCompartilhados(origem.dados), dados.camposCompartilhados(atualizados));
  if (origem.situacao === dados.DEVOLVIDA_PARA_AJUSTES) {
    await bloquear(origem.id, transaction);
    exigirAlteracaoCompativel(origem, atualizados, await derivadas(familia(origem), transaction), true);
  }
  if (rascunho && mudou) {
    delete atualizados.avaliacao;
    const membros = await cadastro.membrosDe(origem.id, transaction);
    origem.secoes = [];
    const mudaPadrao = dados.guiado(origem) && workflow.mudouPadrao(origem,
      { ...origem, dados: atualizados }, membros, membros, []);
    const [salva] = await linhas(`UPDATE ${TABELA} SET dados = $dados, parecer = NULL, versao = versao + 1,
      revisao_dados = revisao_dados + $mudaPadrao::boolean::int,
      preparo_assinatura = CASE WHEN $mudaPadrao::boolean THEN NULL ELSE preparo_assinatura END,
      atividade_emitida = CASE WHEN $mudaPadrao::boolean THEN NULL ELSE atividade_emitida END
      WHERE id = $id RETURNING *`, { id: origem.id, dados: JSON.stringify(atualizados), mudaPadrao }, transaction);
    if (mudaPadrao && origem.numero) {
      await workflow.registrarDesatualizacao(origem, 'Alteração no cadastro da atividade vinculada.', req, transaction);
    }
    await cadastro.auditar(origem, 'DADOS_COMPARTILHADOS_ATUALIZADOS', 'Dados atualizados a partir do cadastro da atividade.',
      req, transaction, { anterior: origem.dados, atual: atualizados, parecerAnterior: origem.parecer });
    await sincronizar(salva, req, transaction);
  }
  if (rascunho) return;
  const relacionados = [origem, ...await derivadas(familia(origem), transaction)].filter((a) => a.situacao !== dados.CANCELADA);
  for (const doc of relacionados) {
    const evento = doc.situacao === dados.RASCUNHO ? 'ATIVIDADE_ALTERADA' : 'REVISAO_DOCUMENTAL';
    await cadastro.auditar(doc, evento, 'O cadastro da atividade vinculada mudou.', req, transaction, { atividadeId, antes, depois });
    await avisos.notificar(doc, [await avisos.chefia(doc, transaction)], evento, JSON.stringify(depois), transaction);
  }
}

async function resumos(raizes, ctx, transaction) {
  if (!raizes.length) return new Map();
  const vigentes = await linhas(`WITH vigentes AS (
    SELECT DISTINCT ON (coalesce(a.familia_id, a.id), a.origem_id IS NOT NULL, CASE WHEN a.origem_id IS NOT NULL THEN a.secao_id END) a.*
    FROM ${TABELA} a WHERE a.id = ANY($raizes::int[]) OR a.familia_id = ANY($raizes::int[])
    ORDER BY coalesce(a.familia_id, a.id), a.origem_id IS NOT NULL,
      CASE WHEN a.origem_id IS NOT NULL THEN a.secao_id END, a.id DESC
  )
  SELECT a.id, a.familia_id, a.origem_id, a.situacao, a.atividade_id, a.atividade_emitida, a.secao_id, a.numero, a.parecer,
    a.fluxo_guiado, a.etapa_fluxo, a.finalizada_em, a.emitida_em, a.dados,
    ARRAY(SELECT secao_id FROM ${SECOES} s WHERE s.autorizacao_id = a.id) AS convites,
    EXISTS (SELECT 1 FROM "AUTORIZACAOATIVIDADEDOCUMENTO" p WHERE p.autorizacao_id = a.id AND p.tipo = 'ORIGINAL'
      AND p.retirado_em IS NULL AND (a.fluxo_guiado IS DISTINCT FROM true OR p.revisao_dados = a.revisao_dados)) AS "temOriginal",
    EXISTS (SELECT 1 FROM "AUTORIZACAOATIVIDADEDOCUMENTO" p WHERE p.autorizacao_id = a.id AND p.tipo = 'ASSINADO'
      AND p.retirado_em IS NULL AND (a.fluxo_guiado IS DISTINCT FROM true OR p.revisao_dados = a.revisao_dados)) AS "temAssinado",
    (SELECT count(*)::int FROM "AUTORIZACAOATIVIDADESIGNATARIO" s WHERE s.autorizacao_id = a.id AND s.conferido_em IS NOT NULL) AS conferidas,
    EXISTS (SELECT 1 FROM "AUTORIZACAOATIVIDADEDOCUMENTO" p WHERE p.autorizacao_id = a.id AND p.definitivo) AS definitivo,
    (SELECT count(*)::int FROM "AUTORIZACAOATIVIDADEMEMBRO" m WHERE m.autorizacao_id = a.id AND m.tipo = 'PARTICIPANTE'
      AND (m.dados->>'secaoId')::int = a.secao_id) AS jovens
    FROM vigentes a ORDER BY a.origem_id IS NOT NULL, a.secao_id`, { raizes }, transaction);
  const idsAtividades = [...new Set(vigentes.filter((a) => !a.origem_id && a.atividade_id && a.atividade_emitida).map((a) => a.atividade_id))];
  const atividades = idsAtividades.length ? await Atividade.findAll({ where: { ID_ATIVIDADE: idsAtividades }, transaction }) : [];
  const vinculos = Map.groupBy(await atividadeSecoes.listar(idsAtividades, transaction), (s) => s.atividadeId);
  const porId = new Map(atividades.map((a) => [a.ID_ATIVIDADE, dados.dadosDaAtividade(a, vinculos.get(a.ID_ATIVIDADE) || [])]));
  return new Map([...Map.groupBy(vigentes, familia)].map(([raiz, docs]) => {
    const [origem] = docs;
    const atividadeDivergente = Boolean(origem.atividade_emitida
      && !dados.isDeepStrictEqual(origem.atividade_emitida, porId.get(origem.atividade_id)));
    const vinculadas = docs.map((a) => ({
      id: a.id, jovens: a.jovens, temOriginal: a.temOriginal, temAssinado: a.temAssinado, conferidas: a.conferidas,
      numero: a.numero, secaoId: a.secao_id, ramo: a.dados.ramo, secao: a.dados.secao, chefe: a.dados.chefe,
      tipo: a.origem_id ? 'DERIVADA' : 'ORIGEM', situacao: a.situacao, emitidaEm: a.emitida_em, etapaAtual: workflow.etapaDe(a),
      fluxoSequencial: workflow.sequencial(a), definitivo: a.definitivo,
      decisao: dados.guiado(a) && !a.finalizada_em ? null : a.parecer?.decisao ?? null, finalizadaEm: a.finalizada_em,
      divergente: a.situacao !== dados.CANCELADA && (atividadeDivergente || Boolean(divergente(a, origem))),
      podeConsultar: dados.podeLer(a, ctx.user, ctx.alcance),
    }));
    const exigidas = vinculadas.filter((a) => a.tipo === 'ORIGEM' || origem.convites.includes(a.secaoId));
    const regular = (a) => a.situacao === dados.AUTORIZADA && a.decisao === dados.DEFERIDA
      && a.temOriginal && a.temAssinado && (a.fluxoSequencial ? a.definitivo && a.conferidas === 2 : a.conferidas === 3) && !a.divergente;
    const faltantes = origem.convites.length - (exigidas.length - 1);
    return [raiz, {
      origem: { id: origem.id, numero: origem.numero, secao: origem.dados.secao, ramo: origem.dados.ramo,
        situacao: origem.situacao, finalizada: finalizada(origem) },
      vinculadas, faltantes, atividadeDivergente, regularizada: faltantes === 0 && exigidas.every(regular),
    }];
  }));
}

async function membrosEfetivos(doc, membros, transaction) {
  const filhos = (await derivadas(familia(doc), transaction)).filter((a) => doc.secoes.some((s) => s.id === a.secao_id));
  if (!filhos.length) return membros;
  const ids = filhos.filter((a) => a.situacao !== dados.CANCELADA).map((a) => a.id);
  const efetivos = await linhas(`SELECT dados FROM "AUTORIZACAOATIVIDADEMEMBRO"
    WHERE autorizacao_id = ANY($ids::int[]) AND tipo = 'PARTICIPANTE' ORDER BY dados->>'nome', associado_id`, { ids }, transaction);
  return [...membros.filter((m) => !filhos.some((a) => a.secao_id === m.secaoId)), ...efetivos.map((m) => m.dados)];
}

async function membrosDoRelatorio(doc, membros, transaction) {
  if (!doc.compartilhada || doc.origem_id || !doc.secoes.length || (await atual(familia(doc), transaction)).id !== doc.id) return membros;
  return membrosEfetivos(doc, membros, transaction);
}

async function resumo(doc, membros, ctx, transaction) {
  if (!doc.compartilhada) return null;
  const raiz = familia(doc);
  const grupo = (await resumos([raiz], ctx, transaction)).get(raiz);
  const origem = await atual(raiz, transaction);
  const efetivos = doc.origem_id ? membros : await membrosDoRelatorio(doc, membros, transaction);
  const jovens = efetivos.filter((m) => m.tipo === 'PARTICIPANTE');
  const comDerivadas = grupo.vinculadas.some((a) => a.tipo === 'DERIVADA');
  const ativos = grupo.vinculadas.filter((a) => a.tipo === 'DERIVADA' && a.situacao !== dados.CANCELADA
    && doc.secoes.some((s) => s.id === a.secaoId));
  const [assistentes] = ativos.length ? await linhas(`SELECT ARRAY(
      SELECT a.chefe_id FROM ${TABELA} a WHERE a.id = ANY($ids::int[])
      UNION SELECT m.associado_id FROM "AUTORIZACAOATIVIDADEMEMBRO" m
        WHERE m.autorizacao_id = ANY($ids::int[]) AND m.tipo = 'ASSISTENTE') AS ids`,
  { ids: ativos.map((a) => a.id) }, transaction) : [{ ids: [] }];
  return { ...grupo, divergente: Boolean(divergente(doc, origem)),
    podeCancelarAtividade: !doc.atividade_id && doc.id === origem.id && comDerivadas && Boolean(doc.acoes.cancelar),
    jovensOutrasSecoes: new Set(jovens.filter((m) => m.secaoId !== doc.secao_id).map((m) => m.id)).size,
    jovensDistintos: new Set(jovens.map((m) => m.id)).size,
    adultosVinculados: assistentes.ids,
    participantesEfetivos: doc.origem_id ? [] : jovens.map(({ id, secaoId }) => ({ id, secaoId })),
  };
}

module.exports = {
  familia, bloquear, atual, derivadas, divergente, exigirOrigem, exigirAtividadeAtual,
  gerar, sincronizar, atividadeAlterada, atividadeTemDerivadas, impactoRemocao, resumos, resumo, membrosDoRelatorio,
  exigirAlteracaoCompativel,
};
