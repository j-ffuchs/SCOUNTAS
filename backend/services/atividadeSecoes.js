const { Op, literal } = require('sequelize');
const { sequelize } = require('../models');
const { linhas } = require('./caixaDados');
const { idDoFiltro } = require('./userAccessScope');
const { fail } = require('./httpError');

async function listar(ids, transaction) {
  if (!ids.length) return [];
  return linhas(`
    SELECT a.atividade_id AS "atividadeId", a.secao_id AS id, a.organizadora,
      a.participa_financeiramente AS financeira, a.responsavel_id AS "responsavelId", u."USU_NOME" AS responsavel,
      a.participantes, a.convidados, a.observacoes,
      s."SES_NOME" AS nome, s."SES_FK_RAMO" AS "ramoId", r."RAM_NOME" AS ramo,
      c.id AS "caixaId"
    FROM "ATIVIDADESECAO" a JOIN "SESSAO" s ON s."ID_SESSAO" = a.secao_id
    JOIN "RAMO" r ON r."ID_RAMO" = s."SES_FK_RAMO" LEFT JOIN "CAIXA" c ON c.secao_id = s."ID_SESSAO"
    LEFT JOIN "USUARIO" u ON u."ID_USUARIO" = a.responsavel_id
    WHERE a.atividade_id = ANY($ids::integer[]) ORDER BY a.organizadora DESC, s."SES_NOME", a.secao_id
  `, { ids }, transaction);
}

async function atividades({ secaoId, ramoId }, transaction) {
  if (!secaoId && !ramoId) return null;
  const rows = await linhas(`SELECT DISTINCT v.atividade_id AS id FROM "ATIVIDADESECAO" v
    JOIN "SESSAO" s ON s."ID_SESSAO" = v.secao_id
    WHERE ($secaoId::int IS NULL OR v.secao_id = $secaoId) AND ($ramoId::int IS NULL OR s."SES_FK_RAMO" = $ramoId)`,
  { secaoId: secaoId ?? null, ramoId: ramoId ?? null }, transaction);
  return rows.map(({ id }) => id);
}

async function inclui(atividade, secaoId, transaction) {
  if (!secaoId) return false;
  if (atividade.ATI_FK_SESSAO === secaoId) return true;
  return (await listar([atividade.ID_ATIVIDADE], transaction)).some(({ id }) => id === secaoId);
}

async function responsaveis(transaction, incluirUeb = false, { somenteChefes = false, secaoId = null } = {}) {
  return linhas(`SELECT u."ID_USUARIO" AS id, u."USU_NOME" AS nome, a."ASS_FK_SESSAO" AS "secaoId"
    ${incluirUeb ? ', a."ASS_INSCRICAO_UEB" AS ueb' : ''}
    FROM "USUARIO" u JOIN "ASSOCIADO" a ON a."ID_ASSOCIADO" = u."USU_FK_ASSOCIADO"
    JOIN "CATEGORIA" c ON c."ID_CATEGORIA" = a."ASS_FK_CATEGORIA"
    WHERE u."USU_ATIVO" AND a."ASS_ATIVO" AND ($secaoId::int IS NULL OR a."ASS_FK_SESSAO" = $secaoId)
      AND (c."CAT_NOME" = 'Chefe de Seção' OR (NOT $somenteChefes AND (c."CAT_DIRIGENTE" OR c."CAT_NOME" IN ('Assistente', 'Chefe Assistente'))))
      AND (NOT $somenteChefes OR (u."USU_PERFIL" = 'ASSOCIADO' AND u."USU_LOGIN" = a."ASS_INSCRICAO_UEB"))
    ORDER BY u."USU_NOME", u."ID_USUARIO"`, { somenteChefes, secaoId }, transaction);
}

function normalizar(body, organizadora) {
  if (body === undefined) return null;
  if (!Array.isArray(body) || !body.length || body.length > 100) fail(400, 'Informe as seções da atividade.');
  const secoes = body.map((item) => {
    const id = idDoFiltro(item?.id, 'Seção participante');
    if (!id) fail(400, 'Selecione a seção participante.');
    for (const campo of ['participantes', 'convidados']) {
      if (item[campo] != null && (!Number.isInteger(item[campo]) || item[campo] < 0 || item[campo] > 1000000)) fail(400, 'Confira a quantidade de pessoas.');
    }
    if ((item.observacoes != null && typeof item.observacoes !== 'string') || item.observacoes?.length > 2000
        || item.observacoes?.includes('\0')) fail(400, 'Confira as observações da seção.');
    return { id, financeira: item.financeira !== false, participantes: item.participantes ?? null,
      convidados: item.convidados ?? null, observacoes: item.observacoes?.trim() || null,
      responsavelId: idDoFiltro(item.responsavelId, 'Responsável da seção') };
  });
  if (new Set(secoes.map(({ id }) => id)).size !== secoes.length || !secoes.some(({ id }) => id === organizadora)) {
    fail(400, 'Inclua a seção organizadora uma única vez e selecione seções distintas.');
  }
  return secoes;
}

function alteracoesDaChefia({ responsavelId, secoesAdicionadas = [] }, organizadora, anteriores) {
  if (!Array.isArray(secoesAdicionadas) || secoesAdicionadas.length > 100) fail(400, 'Informe as seções participantes.');
  const ids = secoesAdicionadas.map((valor) => idDoFiltro(valor, 'Seção participante'));
  if (ids.includes(null) || ids.includes(organizadora) || new Set(ids).size !== ids.length) {
    fail(400, 'Selecione seções participantes distintas da seção organizadora.');
  }
  const principal = anteriores.find((s) => s.id === organizadora) || { id: organizadora, financeira: true };
  const novas = ids.filter((id) => !anteriores.some((s) => s.id === id));
  const responsavel = responsavelId === undefined ? principal.responsavelId : idDoFiltro(responsavelId, 'Responsável da seção');
  if (!novas.length && (responsavel ?? null) === (principal.responsavelId ?? null)) return null;
  const secoes = [{ ...principal, responsavelId: responsavel }, ...anteriores.filter((s) => s.id !== organizadora),
    ...novas.map((id) => ({ id, financeira: false }))];
  if (secoes.length > 100) fail(400, 'Informe até 100 seções da atividade.');
  return secoes;
}

async function gravar(atividadeId, organizadora, secoes, transaction, anteriores = []) {
  if (!secoes) return;
  const porId = new Map(anteriores.map((s) => [s.id, s]));
  const ids = secoes.map(({ id }) => id);
  const ativarVinculo = ids.filter((id) => !porId.has(id) || (id === organizadora && !porId.get(id).organizadora));
  if (ativarVinculo.length) {
    const ativas = await linhas('SELECT "ID_SESSAO" AS id FROM "SESSAO" WHERE "SES_ATIVO" AND "ID_SESSAO" = ANY($ids::integer[])',
      { ids: ativarVinculo }, transaction);
    if (ativas.length !== ativarVinculo.length) fail(400, 'Selecione seções ativas.');
  }
  const alterados = secoes.filter((s) => s.responsavelId && s.responsavelId !== porId.get(s.id)?.responsavelId);
  if (alterados.length) {
    const chefes = await responsaveis(transaction, false, { somenteChefes: true });
    const secaoPorChefe = new Map(chefes.map(({ id, secaoId }) => [id, secaoId]));
    if (alterados.some((s) => secaoPorChefe.get(s.responsavelId) !== s.id)) {
      fail(400, 'Selecione um chefe de seção com conta ativa na própria seção.');
    }
  }
  for (const item of secoes) {
    await linhas(`INSERT INTO "ATIVIDADESECAO" (atividade_id, secao_id, organizadora, participa_financeiramente,
        responsavel_id, participantes, convidados, observacoes)
      VALUES ($atividadeId, $id, $organiza, $financeira, $responsavelId, $participantes, $convidados, $observacoes)
      ON CONFLICT (atividade_id, secao_id) DO UPDATE SET organizadora = EXCLUDED.organizadora,
        participa_financeiramente = EXCLUDED.participa_financeiramente, responsavel_id = EXCLUDED.responsavel_id,
        participantes = EXCLUDED.participantes, convidados = EXCLUDED.convidados, observacoes = EXCLUDED.observacoes`,
    { ...item, atividadeId, organiza: item.id === organizadora, responsavelId: item.responsavelId ?? null,
      participantes: item.participantes ?? null, convidados: item.convidados ?? null, observacoes: item.observacoes ?? null }, transaction);
  }
  await linhas('DELETE FROM "ATIVIDADESECAO" WHERE atividade_id = $atividadeId AND NOT (secao_id = ANY($ids::integer[]))',
    { atividadeId, ids }, transaction);
}

function filtro(secaoId, alias = 'Atividade') {
  return { [Op.and]: literal(`EXISTS (SELECT 1 FROM "ATIVIDADESECAO" v
    WHERE v.atividade_id = "${alias}"."ID_ATIVIDADE" AND v.secao_id = ${sequelize.escape(secaoId)})`) };
}

module.exports = { listar, atividades, inclui, normalizar, alteracoesDaChefia, gravar, filtro, responsaveis };
