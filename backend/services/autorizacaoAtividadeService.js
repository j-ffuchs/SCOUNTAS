const { sequelize, Atividade } = require('../models');
const { linhas } = require('./caixaDados');
const { recordAudit } = require('./auditService');
const { fail } = require('./httpError');
const { idDoFiltro } = require('./userAccessScope');
const { municipio, municipioId } = require('./municipiosIbge');
const obrigatoriedade = require('./autorizacaoObrigatoriedade');
const configuracao = require('./autorizacaoConfiguracao');
const dados = require('./autorizacaoDados');
const atividadeSecoes = require('./atividadeSecoes');
const avisos = require('./autorizacaoNotificacoes');
const compartilhada = require('./autorizacaoCompartilhada');
const workflow = require('./autorizacaoWorkflow');
const revisoes = require('./autorizacaoRevisoes');

const TABELA = '"AUTORIZACAOATIVIDADE"';
const { RASCUNHO, CANCELADA, AUTORIZADA, DEVOLVIDA_PARA_AJUSTES } = dados;
const foiReenviada = `EXISTS (SELECT 1 FROM "AUTORIZACAOATIVIDADEREVISAO" r
  WHERE r.autorizacao_id = a.id AND r.revisao = a.revisao - 1 AND r.reenvio IS NOT NULL)`;

async function contexto(user, transaction) {
  const config = await configuracao.ler(transaction);
  const alcance = configuracao.alcances(user, config);
  if (!alcance.autorizado) fail(403, 'Acesso restrito às autorizações de atividades externas.');
  return { user, config, alcance };
}

async function carregar(id, ctx, transaction, bloqueio = false) {
  id = dados.idObrigatorio(id, 'a autorização');
  if (bloqueio) await compartilhada.bloquear(id, transaction);
  const [doc] = await linhas(`SELECT a.*, ${foiReenviada} AS reenvio_ajustes FROM ${TABELA} a WHERE a.id = $id ${bloqueio ? 'FOR UPDATE OF a' : ''}`,
    { id }, transaction);
  if (!doc) fail(404, 'Autorização não encontrada.');
  doc.secoes = await linhas(`SELECT secao_id AS id, responsavel_id AS "responsavelId", dados->>'nome' AS nome,
    dados->>'responsavel' AS responsavel, dados->>'ueb' AS ueb, dados->>'ramo' AS ramo,
    (dados->>'ramoId')::int AS "ramoId", (dados->>'chefeId')::int AS "chefeId",
    coalesce(dados->'participantes', '[]') AS participantes,
    coalesce((dados->>'somenteAdultos')::boolean, false) AS "somenteAdultos", concordou_em AS "concordouEm"
    FROM "AUTORIZACAOATIVIDADESECAO" WHERE autorizacao_id = $id ORDER BY secao_id`, { id: doc.id }, transaction);
  if (!dados.podeLer(doc, ctx.user, ctx.alcance)) fail(404, 'Autorização não encontrada.');
  doc.acoes = workflow.acoes(doc, ctx.user, ctx.alcance);
  return doc;
}

function exigir(doc, acao, versao) {
  if (doc.versao !== versao) fail(409, 'A autorização mudou. Recarregue antes de continuar.');
  if (!doc.acoes[acao]) fail(403, 'Ação indisponível para esta situação ou conta.');
}

async function auditar(doc, tipo, descricao, req, transaction, detalhes = {}) {
  const papel = workflow.papelDaEtapa[doc.etapa_fluxo];
  await recordAudit('autorizacao_atividade', req, req.user.id, {
    transaction, dados: { autorizacaoId: String(doc.id), revisao: doc.revisao, tipo, descricao, usuario: req.user.nome,
      funcao: req.user.perfil === 'ADMIN' ? 'ADMIN' : papel || req.user.categoria || req.user.perfil,
      etapaAnterior: doc.etapa_fluxo ?? null, etapaAtual: doc.etapa_fluxo ?? null, ...detalhes },
  });
}

async function alterarSituacao(doc, situacao, transaction) {
  await linhas(`UPDATE ${TABELA} SET situacao = $situacao, versao = versao + 1 WHERE id = $id RETURNING id`,
    { id: doc.id, situacao }, transaction);
}

const selecaoDe = (doc, membros) => ({
  secoes: doc.secoes,
  participantes: membros.filter((item) => item.tipo === 'PARTICIPANTE'
    && (!doc.compartilhada || item.secaoId === doc.secao_id)).map((item) => item.id),
  assistentes: membros.filter((item) => item.tipo === 'ASSISTENTE').map((item) => item.id),
});

async function membrosDe(id, transaction) {
  return (await linhas(`SELECT dados FROM "AUTORIZACAOATIVIDADEMEMBRO"
    WHERE autorizacao_id = $id ORDER BY dados->>'nome', associado_id`, { id }, transaction)).map((item) => item.dados);
}

async function validarSelecao(doc, body, secaoId, chefeId, transaction) {
  if (doc && !doc.compartilhada) return dados.selecao(body, secaoId, chefeId, transaction);
  const filhos = doc ? await compartilhada.derivadas(compartilhada.familia(doc), transaction) : [];
  if (!filhos.length) return dados.selecaoCompartilhada(body, secaoId, chefeId, transaction);
  if (!Array.isArray(body.secoes)) fail(400, 'Confira as seções participantes.');
  const congeladas = [];
  const novos = [];
  const membros = [];
  for (const secao of body.secoes) {
    const id = dados.idObrigatorio(secao?.id, 'a seção participante');
    const filho = filhos.find((a) => a.secao_id === id);
    if (!filho) { novos.push(secao); continue; }
    const existente = doc.secoes.find((s) => s.id === id);
    if (!existente) fail(409, 'Uma autorização já foi gerada para essa seção. Consulte o histórico da autorização vinculada.');
    if (!Array.isArray(secao.participantes) || existente.responsavelId !== (secao.responsavelId ?? null)
      || existente.somenteAdultos !== (secao.somenteAdultos === true)
      || !dados.isDeepStrictEqual([...existente.participantes].sort(), [...(secao.participantes || [])].sort())) {
      fail(409, 'O convite original está arquivado. Altere os participantes na autorização derivada.');
    }
    congeladas.push(existente);
  }
  for (const filho of filhos) {
    if (doc.secoes.some((s) => s.id === filho.secao_id) && !congeladas.some((s) => s.id === filho.secao_id)
      && filho.situacao !== CANCELADA) fail(409, 'Cancele a autorização da seção com justificativa antes de removê-la.');
  }
  if (congeladas.length) {
    const ids = new Set(congeladas.flatMap((s) => s.participantes));
    membros.push(...(await membrosDe(doc.id, transaction)).filter((m) => ids.has(m.id)));
  }
  const selecao = await dados.selecaoCompartilhada({ ...body, secoes: novos }, secaoId, chefeId, transaction);
  const todas = [...selecao.secoes, ...congeladas];
  if (todas.length > 99 || new Set(todas.map((s) => s.id)).size !== todas.length) fail(400, 'Selecione seções distintas.');
  const pessoas = [...selecao.membros, ...membros];
  if (new Set(pessoas.map((m) => m.id)).size !== pessoas.length) fail(400, 'Cada associado só pode aparecer uma vez.');
  return { ...selecao, secoes: todas, membros: pessoas };
}

async function contextoDaEmissao(doc, ctx, arquivos, membros, selecao, transaction) {
  const contexto = await workflow.contextoDocumental(doc, ctx, arquivos, transaction);
  if (contexto.mudaram || !doc.acoes.emitir || !workflow.evidencia(doc, arquivos).originalAtual) return contexto;
  try {
    const atual = await validarSelecao(doc, selecao, doc.secao_id, doc.chefe_id, transaction);
    const retrato = { ...doc.dados, ...dados.retratoSelecao(atual) };
    return { ...contexto, mudaram: workflow.mudouPadrao(doc, { ...doc, dados: retrato }, membros, atual.membros, atual.secoes) };
  } catch (error) {
    if (![400, 403, 409].includes(error.status)) throw error;
    return { ...contexto, mudaram: true, pendenciaSelecao: error.message };
  }
}

async function listar(user, filtros = {}) {
  const { config, alcance } = await contexto(user);
  const ramo = idDoFiltro(filtros.ramoId, 'Ramo');
  const secao = idDoFiltro(filtros.secaoId, 'Seção');
  const chefe = idDoFiltro(filtros.chefeId, 'Chefe');
  const municipio = municipioId(filtros.municipioId);
  const filtroSituacao = filtros.situacao || null;
  if (filtroSituacao && ![...dados.situacoes, 'EM_TRAMITACAO', 'DEVOLVIDA_PARA_CORRECAO'].includes(filtroSituacao)) fail(400, 'Situação inválida.');
  if (filtros.parecer && !['PENDENTE', dados.DEFERIDA, dados.INDEFERIDA].includes(filtros.parecer)) fail(400, 'Parecer inválido.');
  if (filtros.etapa && ![workflow.ELABORACAO, workflow.DIRETORIA, workflow.METODOS, workflow.PRESIDENCIA,
    workflow.CONCLUIDA, workflow.REVISAO].includes(filtros.etapa)) fail(400, 'Etapa inválida.');
  const { dataInicio: de, dataFim: ate } = dados.periodo({ dataInicio: filtros.de, dataFim: filtros.ate });
  const rows = await linhas(`
    SELECT a.*, ${foiReenviada} AS reenvio_ajustes,
      (SELECT count(*)::int FROM "AUTORIZACAOATIVIDADEMEMBRO" m WHERE m.autorizacao_id = a.id AND m.tipo = 'PARTICIPANTE'
        AND (NOT a.compartilhada OR (m.dados->>'secaoId')::int = a.secao_id)) AS "participantesProprios",
      (SELECT count(*)::int FROM "AUTORIZACAOATIVIDADEMEMBRO" m WHERE m.autorizacao_id = a.id AND m.tipo = 'PARTICIPANTE') AS participantes,
      (SELECT count(*)::int FROM "AUTORIZACAOATIVIDADEMEMBRO" m WHERE m.autorizacao_id = a.id AND m.tipo = 'ASSISTENTE') AS assistentes,
      p.id IS NOT NULL AS "temAssinado",
      o.id IS NOT NULL AS "temOriginal",
      (SELECT count(*)::int FROM "AUTORIZACAOATIVIDADESIGNATARIO" c WHERE c.autorizacao_id = a.id
        AND c.documento_id = p.id AND c.hash_conferido = p.sha256 AND c.conferido_em IS NOT NULL) AS conferidas,
      EXISTS (SELECT 1 FROM "AUTORIZACAOATIVIDADESIGNATARIO" c WHERE c.autorizacao_id = a.id
        AND c.rejeicao->>'documentoId' = p.id::text) AS "temRejeicao",
      (SELECT "createdAt" FROM "AUDITORIA" h WHERE h."AUD_ACAO" = 'autorizacao_atividade'
        AND h."AUD_DADOS"->>'autorizacaoId' = a.id::text ORDER BY h."ID_AUDITORIA" DESC LIMIT 1) AS "ultimaAtualizacao",
      coalesce((SELECT jsonb_agg(jsonb_build_object('id', s.secao_id, 'nome', s.dados->>'nome',
        'responsavelId', s.responsavel_id, 'concordouEm', s.concordou_em, 'chefeId', s.dados->'chefeId',
        'somenteAdultos', s.dados->'somenteAdultos', 'participantes', s.dados->'participantes') ORDER BY s.secao_id)
        FROM "AUTORIZACAOATIVIDADESECAO" s WHERE s.autorizacao_id = a.id), '[]') AS secoes
    FROM ${TABELA} a
    LEFT JOIN "AUTORIZACAOATIVIDADEDOCUMENTO" o ON o.autorizacao_id = a.id AND o.tipo = 'ORIGINAL' AND o.retirado_em IS NULL
      AND (a.fluxo_guiado IS DISTINCT FROM true OR (o.revisao_dados = a.revisao_dados AND o.modelo = 'PADRAO'))
    LEFT JOIN "AUTORIZACAOATIVIDADEDOCUMENTO" p ON p.autorizacao_id = a.id AND p.tipo = 'ASSINADO' AND p.retirado_em IS NULL
      AND (a.fluxo_guiado IS DISTINCT FROM true OR (p.original_id = o.id AND p.revisao_dados = a.revisao_dados))
    WHERE ($amplo::boolean OR a.secao_id = $secaoUsuario OR (NOT a.compartilhada AND EXISTS (
      SELECT 1 FROM "AUTORIZACAOATIVIDADESECAO" s WHERE s.autorizacao_id = a.id
        AND s.secao_id = $secaoUsuario AND s.responsavel_id = $usuario)))
      AND ($ramo::int IS NULL OR (a.dados->>'ramoId')::int = $ramo)
      AND ($secao::int IS NULL OR a.secao_id = $secao OR (NOT a.compartilhada AND EXISTS (
        SELECT 1 FROM "AUTORIZACAOATIVIDADESECAO" s WHERE s.autorizacao_id = a.id AND s.secao_id = $secao))
      )
      AND ($chefe::int IS NULL OR a.chefe_id = $chefe)
      AND ($municipio::int IS NULL OR (a.dados->>'municipioId')::int = $municipio)
      AND ($de::text IS NULL OR (a.dados->>'dataFim') >= $de)
      AND ($ate::text IS NULL OR (a.dados->>'dataInicio') <= $ate)
      AND (NOT $pendentes::boolean OR a.situacao IN
        ('AGUARDANDO_ASSINATURAS','EM_ASSINATURA','AGUARDANDO_CONFERENCIA','AGUARDANDO_PARECER','DEVOLVIDA','DEVOLVIDA_PARA_AJUSTES'))
      AND (NOT $reenviadas::boolean OR (a.situacao = 'AGUARDANDO_PARECER' AND ${foiReenviada}))
      AND (NOT $apenasAjustes::boolean OR a.situacao = 'DEVOLVIDA_PARA_AJUSTES'
        OR (a.situacao = 'AGUARDANDO_PARECER' AND ${foiReenviada}))
      AND (NOT $proximas::boolean OR (a.dados->>'dataInicio')::date BETWEEN $hoje::date AND $hoje::date + $dias::int)
    ORDER BY a.dados->>'dataInicio' DESC NULLS LAST, a.id DESC`,
  { amplo: alcance.amplo, secaoUsuario: user.sessaoId || null, usuario: user.id, ramo, secao, chefe, municipio,
    de, ate, pendentes: filtros.pendentes === '1', proximas: filtros.proximas === '1', reenviadas: filtros.reenviadas === '1',
    apenasAjustes: filtros.apenasAjustes === '1',
    hoje: configuracao.hoje(), dias: config.antecedenciaDias }, undefined);
  const tipo = filtros.tipo || null;
  if (tipo && !['ORIGEM', 'DERIVADA'].includes(tipo)) fail(400, 'Tipo de autorização inválido.');
  const organizadoraId = idDoFiltro(filtros.organizadoraId, 'Seção organizadora');
  const atividadeId = idDoFiltro(filtros.atividadeId, 'Atividade');
  const grupos = await compartilhada.resumos([...new Set(rows.filter((doc) => doc.compartilhada).map(compartilhada.familia))], { user, alcance });
  const arquivos = await workflow.consultarVarios(rows.filter(workflow.sequencial).map(({ id }) => id));
  const listagem = [];
  for (const doc of rows) {
    const situacaoWorkflow = workflow.situacaoDe(doc);
    const etapaAtual = workflow.etapaDe(doc);
    const decisao = doc.parecer?.decisao ?? null;
    if (filtroSituacao && filtroSituacao !== doc.situacao && filtroSituacao !== situacaoWorkflow || filtros.etapa && filtros.etapa !== etapaAtual
      || filtros.parecer && filtros.parecer !== (decisao ?? 'PENDENTE')) continue;
    const tipoDoc = doc.origem_id ? 'DERIVADA' : 'ORIGEM';
    if ((tipo && tipo !== tipoDoc) || (atividadeId && atividadeId !== doc.atividade_id)
      || (filtros.derivadasPendentes === '1' && (!doc.origem_id || workflow.estadosFinais.includes(doc.situacao)))) continue;
    const raiz = compartilhada.familia(doc);
    const grupo = grupos.get(raiz);
    if (organizadoraId && organizadoraId !== (grupo?.vinculadas[0].secaoId ?? doc.secao_id)) continue;
    const quantidadeVinculadas = Math.max(0, (grupo?.vinculadas.length ?? 1) - 1);
    const atividadeCompartilhada = quantidadeVinculadas > 0 || Boolean(grupo?.faltantes);
    const pendenciasVinculadas = atividadeCompartilhada && !grupo.regularizada;
    if (filtros.compartilhadas === '1' && !atividadeCompartilhada) continue;
    if (filtros.vinculadasPendentes === '1' && !pendenciasVinculadas) continue;
    const fila = workflow.resumirFila({ ...doc, arquivosFila: arquivos.get(doc.id) }, user, alcance, config, grupo);
    if (filtros.minhasPendencias === '1' && !fila.minhaPendencia) continue;
    const { id, numero, descricao, ramo, secao, municipio, dataInicio, dataFim, chefe, situacao, emitidaEm, versao } = dados.resumo(doc);
    listagem.push({ id, numero, descricao, ramo, secao, municipio, dataInicio, dataFim, chefe, situacao, emitidaEm, versao,
      secaoId: doc.secao_id, ramoId: doc.dados.ramoId, organizadoraId: grupo?.vinculadas[0].secaoId ?? doc.secao_id,
      atividadeId: doc.atividade_id, tipo: tipoDoc, quantidadeVinculadas, atividadeCompartilhada, pendenciasVinculadas,
      organizadora: grupo?.origem.secao ?? secao,
      participantes: doc.participantes, assistentes: doc.assistentes, conferidas: doc.conferidas,
      temAssinado: doc.temAssinado, temOriginal: doc.temOriginal,
      decisao, situacaoWorkflow, etapaAtual, inicioEtapa: doc.etapa_iniciada_em,
      fluxoGuiado: dados.guiado(doc) || workflow.sequencial(doc), fluxoSequencial: workflow.sequencial(doc), ultimaAtualizacao: doc.ultimaAtualizacao,
      secoesParticipantes: doc.secoes.map((s) => s.nome).filter(Boolean), ...fila });
  }
  return listagem;
}

async function detalhar(id, user) {
  return sequelize.transaction({ isolationLevel: 'REPEATABLE READ', readOnly: true }, async (transaction) => {
    const ctx = await contexto(user, transaction);
    const doc = await carregar(id, ctx, transaction);
    const membros = await membrosDe(doc.id, transaction);
    const arquivos = await workflow.consultar(doc.id, transaction);
    const [origemGeradora] = doc.origem_id ? await linhas(`SELECT id, numero FROM ${TABELA} WHERE id = $id`, { id: doc.origem_id }, transaction) : [];
    let divergenciaAtividade = false;
    if (doc.atividade_emitida) {
      const atividade = doc.atividade_id && await Atividade.findByPk(doc.atividade_id, { transaction });
      divergenciaAtividade = !atividade || !dados.isDeepStrictEqual(doc.atividade_emitida,
        dados.dadosDaAtividade(atividade, await atividadeSecoes.listar([doc.atividade_id], transaction)));
    }
    const grupo = await compartilhada.resumo(doc, membros, ctx, transaction);
    const selecao = selecaoDe(doc, membros);
    const estado = dados.guiado(doc) || workflow.sequencial(doc) ? workflow.apresentar(doc, ctx, arquivos, selecao, grupo,
      await contextoDaEmissao(doc, ctx, arquivos, membros, selecao, transaction), divergenciaAtividade) : null;
    const [movimentacao] = await linhas(`SELECT max("createdAt") AS data FROM "AUDITORIA" WHERE "AUD_ACAO" = 'autorizacao_atividade'
      AND "AUD_DADOS"->>'autorizacaoId' = $id`, { id: String(doc.id) }, transaction);
    const resumo = dados.resumo(doc);
    if (estado?.parecer === 'PENDENTE') resumo.parecer = null;
    const desatualizado = estado?.documento.desatualizado;
    const anteriores = await revisoes.consultar(doc, transaction);
    const [anterior] = anteriores;
    const comparacao = anterior && ctx.alcance.conferir && anterior.reenvio ? {
      anterior: anterior.revisao, atual: doc.revisao, motivo: anterior.devolucao.motivo, ajustes: anterior.reenvio.descricao,
      alteracoes: revisoes.comparar(anterior.retrato, { dados: doc.dados, secoes: doc.secoes, membros }),
    } : null;
    const versoesDocumentais = arquivos.versoesDocumentais.map((p) => ({
      ...p, vigente: p.revisaoAutorizacao === doc.revisao && !p.retiradoEm && (p.definitivo || !desatualizado),
      situacao: p.revisaoAutorizacao !== doc.revisao ? 'Revisão anterior' : p.definitivo ? 'Definitivo'
        : p.retiradoEm ? 'Arquivada' : desatualizado ? 'Desatualizada' : 'Vigente',
    }));
    return {
      ...resumo, ...arquivos, pdfs: estado?.sequencial && desatualizado ? [] : arquivos.pdfs,
      versoesDocumentais, secoes: doc.secoes, membros, acoes: estado?.acoesPermitidas ?? doc.acoes,
      fluxoGuiado: Boolean(estado), ultimaAtualizacao: movimentacao.data, autorizadorId: doc.autorizador_id,
      signatarios: estado?.signatarios ?? arquivos.signatarios, workflow: estado, divergenciaAtividade,
      grupo, origemGeradora: origemGeradora ?? null, selecao, comparacao,
      revisoesAnteriores: anteriores.map(({ revisao, retrato, devolucao, reenvio }) => ({ revisao, devolucao, reenvio,
        parecer: retrato.parecer, signatarios: retrato.signatarios, documentos: retrato.documentos })),
      camposPendentesEmissao: dados.editavel(doc) ? dados.camposPendentesEmissao(doc.dados) : [],
      avaliacao: (!dados.editavel(doc) && doc.dados.avaliacao) || obrigatoriedade.avaliar(doc.dados, ctx.config),
      assinadorUrl: ctx.config.assinadorUrl, validadorUrl: ctx.config.validadorUrl, limitePdfMb: ctx.config.limitePdfMb,
    };
  });
}

async function historico(id, user) {
  const ctx = await contexto(user);
  const doc = await carregar(id, ctx);
  const rows = await linhas(`SELECT "ID_AUDITORIA" AS id, "AUD_DADOS" AS dados, "AUD_FK_USUARIO" AS "usuarioId",
      "createdAt" AS data FROM "AUDITORIA"
    WHERE "AUD_ACAO" = 'autorizacao_atividade' AND "AUD_DADOS"->>'autorizacaoId' = $id
    ORDER BY "createdAt" DESC, "ID_AUDITORIA" DESC`, { id: String(doc.id) });
  return rows.map(({ dados, ...row }) => ({ ...dados, ...row }));
}

async function opcoes(user) {
  const { alcance, config } = await contexto(user);
  const ids = alcance.amplo ? null : [user.sessaoId].filter(Boolean);
  const secoes = await dados.secoesAtivas(ids);
  const chefes = (await configuracao.pessoas({ secoes: ids })).filter((p) => configuracao.chefia.includes(p.funcao));
  const contas = alcance.gestao ? await atividadeSecoes.responsaveis() : [];
  const atividades = await linhas(`SELECT "ID_ATIVIDADE" AS id, "ATI_DESCRICAO" AS descricao,
      "ATI_DATA_INI" AS data, "ATI_FK_SESSAO" AS "secaoId" FROM "ATIVIDADE"
    WHERE "ATI_SITUACAO" <> 'CANCELADA' AND ($ids::int[] IS NULL OR "ATI_FK_SESSAO" = ANY($ids))
    ORDER BY "ATI_DATA_INI" DESC, "ID_ATIVIDADE" DESC`, { ids });
  return { secoes, chefes, contas, atividades, sedeId: config.sedeId ?? null,
    horarios: (config.horarios ?? []).filter((item) => item.ativo), podeCriar: alcance.criar, gestao: alcance.gestao,
    secaoInicial: user.sessaoId, chefeInicial: chefes.some((item) => item.id === user.associadoId) ? user.associadoId : null };
}

async function opcoesParticipantes(user, filtros, listarJovens = false) {
  const ctx = await contexto(user);
  const organizadora = dados.idObrigatorio(filtros.organizadoraId, 'a seção organizadora');
  const id = idDoFiltro(filtros.autorizacaoId, 'Autorização');
  if (!ctx.alcance.criar || (!ctx.alcance.gestao && organizadora !== user.sessaoId)) fail(403, 'Seção organizadora fora do seu escopo.');
  if (id) {
    const doc = await carregar(id, ctx);
    if (doc.secao_id !== organizadora || !doc.acoes.alterar || doc.origem_id) fail(403, 'A seleção exige uma autorização de origem editável.');
  }
  if (!listarJovens) return dados.secoesAtivas(null);
  const secao = dados.idObrigatorio(filtros.secaoId, 'a seção participante');
  if (secao === organizadora) fail(400, 'Escolha uma seção diferente da organizadora.');
  if (!(await dados.secoesAtivas([secao])).length) fail(400, 'Selecione uma seção ativa.');
  const pessoas = await configuracao.pessoas({ secoes: [secao] });
  return {
    chefes: (await dados.chefesElegiveis([secao], undefined, pessoas)).map((p) => ({ id: p.usuarioId, nome: p.nome })),
    jovens: pessoas.filter((p) => p.funcao === 'Beneficiário').map(({ id, nome, ueb }) => ({ id, nome, ueb, situacao: 'Ativo' })),
  };
}

async function candidatos(user, filtros, transaction) {
  const ctx = await contexto(user, transaction);
  const secaoId = dados.idObrigatorio(filtros.secaoId, 'a seção');
  if (!ctx.alcance.criar || (!ctx.alcance.gestao && user.sessaoId !== secaoId)) fail(403, 'Seção fora do seu escopo de seleção.');
  const ids = (filtros.adicionais || '').split(',').filter(Boolean).map((id) => dados.idObrigatorio(id, 'a seção participante'));
  if (ids.length > 99) fail(400, 'Confira as seções participantes.');
  if (ids.length && !ctx.alcance.gestao) fail(403, 'A seleção entre seções exige acesso de gestão.');
  return (await configuracao.pessoas({ secoes: [secaoId, ...ids] }, transaction))
    .filter((item) => item.funcao === 'Beneficiário' || configuracao.funcoesAssistentes.includes(item.funcao));
}

async function gravarSelecao(id, selecao, transaction) {
  await linhas('DELETE FROM "AUTORIZACAOATIVIDADESECAO" WHERE autorizacao_id = $id', { id }, transaction);
  await linhas('DELETE FROM "AUTORIZACAOATIVIDADEMEMBRO" WHERE autorizacao_id = $id', { id }, transaction);
  if (selecao.secoes.length) await linhas(`INSERT INTO "AUTORIZACAOATIVIDADESECAO" (autorizacao_id, secao_id, responsavel_id, dados)
    SELECT $id, (v->>'id')::int, (v->>'responsavelId')::int, v FROM jsonb_array_elements($secoes::jsonb) v`,
  { id, secoes: JSON.stringify(selecao.secoes) }, transaction);
  if (selecao.membros.length) await linhas(`INSERT INTO "AUTORIZACAOATIVIDADEMEMBRO" (autorizacao_id, associado_id, tipo, dados)
    SELECT $id, (v->>'id')::int, v->>'tipo', v FROM jsonb_array_elements($membros::jsonb) v`,
  { id, membros: JSON.stringify(selecao.membros) }, transaction);
}

async function registrarMudancas(doc, antes, depois, req, transaction) {
  for (const tipo of ['PARTICIPANTE', 'ASSISTENTE']) {
    const ids = (lista) => lista.filter((item) => item.tipo === tipo).map((item) => item.id);
    const anteriores = ids(antes);
    const novos = ids(depois);
    const incluidos = novos.filter((id) => !anteriores.includes(id));
    const removidos = anteriores.filter((id) => !novos.includes(id));
    if (incluidos.length) await auditar(doc, tipo + '_INCLUIDO', tipo === 'PARTICIPANTE'
      ? 'Participantes incluídos.' : 'Chefes assistentes incluídos.', req, transaction, { inclusoes: incluidos });
    if (removidos.length) await auditar(doc, tipo + '_REMOVIDO', tipo === 'PARTICIPANTE'
      ? 'Participantes removidos.' : 'Chefes assistentes removidos.', req, transaction, { remocoes: removidos });
  }
}

async function persistir(body, ctx, req, transaction, anterior = null, revisao = null, compartilhadaInicial = true) {
  body = { ...body, participantes: body.participantes ?? [], assistentes: body.assistentes ?? [] };
  const { user, alcance } = ctx;
  if (!alcance.criar) fail(403, 'A chefia responsável ou a gestão pode elaborar autorizações.');
  const secaoId = dados.idObrigatorio(body.secaoId, 'a seção organizadora');
  const chefeId = dados.idObrigatorio(body.chefeId, 'o chefe responsável');
  const base = anterior || revisao;
  const modoCompartilhado = base?.compartilhada ?? compartilhadaInicial;
  const derivada = Boolean(base?.origem_id);
  if (!alcance.gestao && (secaoId !== user.sessaoId || chefeId !== user.associadoId
    || (!modoCompartilhado && (body.secoes?.length || anterior?.secoes.length)))) fail(403, 'Sua conta só pode elaborar autorizações da própria seção.');
  const atividadeId = idDoFiltro(body.atividadeId, 'Atividade');
  if (anterior?.situacao === DEVOLVIDA_PARA_AJUSTES
    && (anterior.atividade_id !== atividadeId || anterior.secao_id !== secaoId || anterior.chefe_id !== chefeId)) {
    fail(409, 'Mantenha a atividade vinculada, a seção e a chefia responsável durante os ajustes.');
  }
  const campos = dados.campos(body);
  if (anterior && !Object.hasOwn(body, 'descricaoParticipantes')) {
    campos.descricaoParticipantes = anterior.dados.descricaoParticipantes ?? null;
  }
  const filhos = base && !derivada ? await compartilhada.derivadas(compartilhada.familia(base), transaction) : [];
  if (base && (derivada || filhos.length) && (base.atividade_id !== atividadeId || base.secao_id !== secaoId)) {
    fail(409, 'A atividade e a seção responsável permanecem vinculadas à autorização de origem.');
  }
  let origem;
  if (derivada) {
    origem = await compartilhada.atual(compartilhada.familia(base), transaction);
    if (body.secoes?.length) fail(400, 'Somente a autorização de origem convida seções.');
    const fonte = revisao ? origem.dados : anterior.dados;
    const esperado = dados.camposCompartilhados(fonte);
    if (!revisao && Object.keys(esperado).some((chave) => chave !== 'municipio' && campos[chave] !== esperado[chave])) {
      fail(409, 'Altere os dados gerais na autorização de origem.');
    }
    const somenteAdultos = Object.hasOwn(body, 'somenteAdultos') ? body.somenteAdultos === true : base.dados.somenteAdultos === true;
    Object.assign(campos, esperado, { somenteAdultos });
  }
  const guiado = !anterior || dados.guiado(anterior);
  const avaliacao = guiado ? obrigatoriedade.avaliar(campos, ctx.config) : obrigatoriedade.exigirPrazo(campos, ctx.config);
  campos.emSede = avaliacao.avaliado.emSede;
  if (atividadeId) {
    const atividade = await dados.atividadeVinculavel(atividadeId, derivada ? origem.secao_id : secaoId, user,
      derivada ? { amplo: true } : alcance, transaction, true);
    if (guiado) {
      for (const chave of ['dataInicio', 'dataFim', 'horaInicio', 'horaFim', 'municipioId', 'emSede']) {
        campos[chave] ??= atividade[chave] ?? null;
      }
    }
    dados.exigirPeriodoDaAtividade(campos, atividade);
    const [vigente] = derivada ? [] : await linhas(`SELECT id FROM ${TABELA} WHERE atividade_id = $atividadeId
      AND origem_id IS NULL AND situacao <> 'CANCELADA' AND id IS DISTINCT FROM $id::int`,
    { atividadeId, id: anterior?.id || null }, transaction);
    if (vigente) fail(409, 'Já existe uma autorização vigente para esta atividade.');
    if (!base && await compartilhada.atividadeTemDerivadas(atividadeId, transaction)) {
      fail(409, 'Use a revisão da autorização de origem existente para continuar esta atividade compartilhada.');
    }
  }
  const selecao = modoCompartilhado ? await validarSelecao(base, body, secaoId, chefeId, transaction)
    : await dados.selecao(body, secaoId, chefeId, transaction);
  if (derivada && selecao.membros.some((m) => m.tipo === 'PARTICIPANTE')) campos.somenteAdultos = false;
  if (!derivada && campos.somenteAdultos && selecao.membros.some((m) => m.tipo === 'PARTICIPANTE' && m.secaoId === secaoId)) {
    fail(400, 'Uma participação exclusivamente de adultos deve ficar sem jovens na seção responsável.');
  }
  const retrato = {
    ...campos, municipio: municipio(campos.municipioId), ...dados.retratoSelecao(selecao),
  };
  if (anterior?.situacao === DEVOLVIDA_PARA_AJUSTES) {
    compartilhada.exigirAlteracaoCompativel(anterior, retrato, filhos);
  }
  const membrosAnteriores = anterior ? await membrosDe(anterior.id, transaction) : [];
  const mudouPadrao = anterior && guiado && workflow.mudouPadrao(anterior,
    { ...anterior, dados: retrato, chefe_id: chefeId, secao_id: secaoId, atividade_id: atividadeId },
    membrosAnteriores, selecao.membros, selecao.secoes);
  if (anterior && !mudouPadrao) {
    for (const campo of ['avaliacao', 'distrito']) {
      if (Object.hasOwn(anterior.dados, campo)) retrato[campo] = anterior.dados[campo];
    }
  }
  const arquivos = mudouPadrao && anterior.numero ? await workflow.consultar(anterior.id, transaction) : null;
  const evidencia = arquivos && workflow.evidencia(anterior, arquivos);
  if (evidencia?.assinadoAtual && body.confirmarDesatualizacao !== true) {
    fail(409, 'Confirme a alteração dos dados da autorização assinada.', { codigo: 'CONFIRMAR_DESATUALIZACAO_PDF' });
  }
  const chavesSelecao = (itens) => itens.map(({ id, tipo }) => `${id}:${tipo}`).sort().join('|');
  const chavesSecoes = (itens) => itens.map(({ id, responsavelId, somenteAdultos }) => `${id}:${responsavelId}:${!!somenteAdultos}`).sort().join('|');
  if (anterior && !mudouPadrao && dados.isDeepStrictEqual(retrato, anterior.dados)
    && anterior.atividade_id === atividadeId && anterior.secao_id === secaoId && anterior.chefe_id === chefeId
    && chavesSelecao(selecao.membros) === chavesSelecao(membrosAnteriores)
    && chavesSecoes(selecao.secoes) === chavesSecoes(anterior.secoes)) return anterior.id;
  const bind = {
    id: anterior?.id, atividadeId, secaoId, chefeId, retrato: JSON.stringify(retrato), mudouPadrao: Boolean(mudouPadrao),
  };
  const [doc] = anterior
    ? await linhas(`UPDATE ${TABELA} SET atividade_id = $atividadeId, secao_id = $secaoId, chefe_id = $chefeId,
      dados = $retrato, parecer = CASE WHEN $mudouPadrao::boolean OR fluxo_guiado IS DISTINCT FROM true THEN NULL ELSE parecer END,
      versao = versao + 1, revisao_dados = revisao_dados + $mudouPadrao::boolean::int,
      preparo_assinatura = CASE WHEN $mudouPadrao::boolean THEN NULL ELSE preparo_assinatura END,
      atividade_emitida = CASE WHEN $mudouPadrao::boolean THEN NULL ELSE atividade_emitida END
      WHERE id = $id RETURNING id, versao, revisao, revisao_dados, etapa_fluxo`, bind, transaction)
    : await linhas(`INSERT INTO ${TABELA} (atividade_id, secao_id, chefe_id, criador_id, dados, anterior_id, revisao, compartilhada, familia_id, origem_id)
      VALUES ($atividadeId, $secaoId, $chefeId, $autor, $retrato, $anteriorId, $revisao, $modoCompartilhado, $raiz, $origemId)
      RETURNING id, versao, revisao, etapa_fluxo`,
    { atividadeId, secaoId, chefeId, retrato: bind.retrato, autor: user.id, anteriorId: revisao?.id ?? null,
      revisao: revisao ? revisao.revisao + 1 : 1, modoCompartilhado,
      raiz: revisao ? compartilhada.familia(revisao) : null, origemId: derivada ? origem.id : null }, transaction);
  if (!anterior || mudouPadrao || !guiado) await gravarSelecao(doc.id, selecao, transaction);
  await auditar(doc, anterior ? 'ALTERACAO' : 'CRIACAO', anterior ? 'Rascunho alterado.' : 'Rascunho criado.',
    req, transaction, { anterior: anterior?.dados, atual: retrato, atividadeId, secoes: selecao.secoes });
  await registrarMudancas(doc, membrosAnteriores, selecao.membros, req, transaction);
  for (const s of selecao.secoes.filter((s) => !base?.secoes.some((a) => a.id === s.id))) {
    await auditar(doc, 'SECAO_INCLUIDA', 'Seção participante incluída.', req, transaction, { secao: s });
  }
  for (const s of (base?.secoes ?? []).filter((s) => !selecao.secoes.some((a) => a.id === s.id))) {
    const filha = filhos.find((f) => f.secao_id === s.id);
    await auditar(doc, 'SECAO_REMOVIDA', 'Seção participante removida.', req, transaction, { secao: s,
      ...(filha && { derivadaId: filha.id, impacto: await compartilhada.impactoRemocao(filha, transaction) }) });
  }
  if (anterior?.parecer && (mudouPadrao || !guiado)) await auditar(doc, 'PARECER_REABERTO',
    'O conteúdo mudou e deve receber novo parecer.', req, transaction, { parecerAnterior: anterior.parecer });
  if (evidencia?.originalAtual) {
    await workflow.registrarDesatualizacao(anterior, 'Alteração dos dados da autorização.', req, transaction, evidencia);
  }
  if ((mudouPadrao || !guiado) && anterior?.secoes.some((s) => s.concordouEm)) await auditar(doc, 'CONCORDANCIAS_REABERTAS',
    'O conteúdo mudou e as seções precisam concordar novamente.', req, transaction);
  if (!modoCompartilhado && (!anterior || mudouPadrao || !guiado)) {
    await avisos.notificar(doc, selecao.secoes.map((s) => s.responsavelId), 'CONCORDANCIA', doc.versao, transaction);
  }
  if (filhos.length && (!base || !dados.isDeepStrictEqual(dados.camposCompartilhados(base.dados), dados.camposCompartilhados(retrato)))) {
    await compartilhada.sincronizar({ ...doc, familia_id: compartilhada.familia(base), dados: retrato }, req, transaction);
  }
  return doc.id;
}

async function gravar(id, body, req) {
  const docId = await sequelize.transaction(async (transaction) => {
    const ctx = await contexto(req.user, transaction);
    const doc = id && await carregar(id, ctx, transaction, true);
    if (doc) exigir(doc, 'alterar', body.versao);
    return persistir(body, ctx, req, transaction, doc);
  });
  return detalhar(docId, req.user);
}

async function excluir(id, versao, req) {
  return sequelize.transaction(async (transaction) => {
    const doc = await carregar(id, await contexto(req.user, transaction), transaction, true);
    exigir(doc, 'excluir', versao);
    await auditar(doc, 'EXCLUSAO', 'Rascunho excluído.', req, transaction);
    await linhas(`DELETE FROM ${TABELA} WHERE id = $id`, { id: doc.id }, transaction);
  });
}

async function copiar(doc, ctx, req, transaction, revisao = false) {
  const selecionados = selecaoDe(doc, await membrosDe(doc.id, transaction));
  if (!revisao && (!ctx.alcance.gestao || doc.origem_id)) {
    selecionados.secoes = [];
    const pessoas = await configuracao.pessoas({ secoes: [doc.secao_id] }, transaction);
    const ids = new Set(pessoas.map((p) => p.id));
    selecionados.participantes = selecionados.participantes.filter((id) => ids.has(id));
    selecionados.assistentes = selecionados.assistentes.filter((id) => ids.has(id) && id !== req.user.associadoId);
  }
  if (revisao && doc.origem_id) {
    const origem = await compartilhada.atual(compartilhada.familia(doc), transaction);
    const [convite] = await linhas('SELECT secao_id FROM "AUTORIZACAOATIVIDADESECAO" WHERE autorizacao_id = $id AND secao_id = $secao',
      { id: origem.id, secao: doc.secao_id }, transaction);
    if (origem.situacao === CANCELADA || !convite) fail(409, 'A seção não está convidada na autorização de origem vigente.');
  }
  let retrato = doc.dados;
  if (revisao && !doc.origem_id && doc.atividade_id) {
    const atividade = await dados.atividadeVinculavel(doc.atividade_id, doc.secao_id, ctx.user, ctx.alcance, transaction, true);
    retrato = dados.atualizarDadosDaAtividade(retrato, atividade);
    if (doc.atividade_emitida && atividade.descricao !== doc.atividade_emitida.descricao) retrato.descricao = atividade.descricao;
  }
  return persistir({ ...retrato, ...selecionados, secaoId: doc.secao_id,
    chefeId: ctx.alcance.gestao ? doc.chefe_id : req.user.associadoId,
    atividadeId: revisao ? doc.atividade_id : null,
  }, ctx, req, transaction, null, revisao ? doc : null, doc.compartilhada);
}

async function concordar(doc, req, transaction) {
  await linhas(`UPDATE "AUTORIZACAOATIVIDADESECAO" SET concordou_em = clock_timestamp()
    WHERE autorizacao_id = $id AND secao_id = $secao AND responsavel_id = $usuario`,
  { id: doc.id, secao: req.user.sessaoId, usuario: req.user.id }, transaction);
  await alterarSituacao(doc, doc.situacao, transaction);
  await auditar(doc, 'CONCORDANCIA', 'O responsável concordou com a versão da seção.', req, transaction,
    { secaoId: req.user.sessaoId, versao: doc.versao });
}

module.exports = {
  TABELA, contexto, carregar, exigir, auditar, alterarSituacao, membrosDe, selecaoDe, gravarSelecao, validarSelecao,
  listar, detalhar, historico, opcoes, candidatos, opcoesParticipantes, gravar, excluir, copiar, concordar,
};
