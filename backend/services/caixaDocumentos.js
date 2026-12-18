const { Transaction } = require('sequelize');
const sequelize = require('../database');
const { MENUS_CAIXAS, LIMITE_CENTAVOS } = require('../constants/caixas');
const { hasManagementScope, hasMenu } = require('./accessPolicy');
const { idDoFiltro } = require('./userAccessScope');
const { data, texto } = require('./prestacaoContasCalculo');
const { inteiroDecimal } = require('../../frontend/src/shared/utils/prestacaoCalculos');
const { linhas, centavos, decimal, saldos } = require('./caixaDados');
const { saldoDaFinalidade } = require('./caixaService');
const { fail } = require('./httpError');

const meios = ['PIX', 'TRANSFERENCIA', 'DINHEIRO', 'CARTAO_CREDITO', 'CARTAO_DEBITO', 'OUTRO'];
const menusFinanceiro = {
  DOACAO: MENUS_CAIXAS.DOACOES, SOLICITACAO: MENUS_CAIXAS.AUTORIZACAO, TRANSFERENCIA: MENUS_CAIXAS.TRANSFERENCIAS,
};
const categoriasEquipe = new Set(['Chefe de Seção', 'Chefe Assistente', 'Assistente']);
const uid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const parametroSegregacao = 'CAIXAS_IMPEDIR_AUTOAPROVACAO';

function acesso(tipo, user, somenteFinanceiro = false) {
  const gestor = hasManagementScope(user, menusFinanceiro[tipo]);
  if (gestor) return { gestor: true, user };
  if (somenteFinanceiro || tipo === 'TRANSFERENCIA' || user?.perfil !== 'ASSOCIADO'
      || (!user.dirigente && !categoriasEquipe.has(user.categoria)) || !Number.isInteger(user.sessaoId)) {
    fail(403, 'Operação restrita à equipe autorizada.');
  }
  return { gestor: false, user, secaoId: user.sessaoId };
}

function idObrigatorio(valor, campo) {
  const id = idDoFiltro(valor, campo);
  if (!id) fail(400, `Informe ${campo}.`);
  return id;
}

function documentoId(id) {
  if (typeof id !== 'string' || !uid.test(id)) fail(400, 'Documento inválido.');
  return id.toLowerCase();
}

function valorEmCentavos(valor) {
  const inteiro = inteiroDecimal(valor, 2, LIMITE_CENTAVOS);
  if (!inteiro) fail(400, 'Informe um valor maior que zero com até duas casas decimais.');
  return inteiro;
}

function somarValores(itens) {
  const total = itens.reduce((soma, { valor }) => soma + valor, 0);
  if (total > LIMITE_CENTAVOS || total <= 0) fail(400, 'Confira o total da operação.');
  return total;
}

function meioPagamento(meio) {
  if (!meios.includes(meio)) fail(400, 'Selecione um meio de pagamento ou recebimento.');
  return meio;
}

function cabecalho(user, chave, body) {
  return {
    usuarioId: user.id, chave, competencia: data(body.competencia, 'Data', true),
    documento: texto(body.documento, 'comprovante ou referência', 240),
    observacoes: texto(body.observacoes, 'observações', 2000),
  };
}

async function checarCaixas(ids, transaction) {
  const caixas = await linhas(`
    SELECT c.id, c.tipo, c.secao_id AS "secaoId", s."SES_ATIVO" AS ativo
    FROM "CAIXA" c LEFT JOIN "SESSAO" s ON s."ID_SESSAO" = c.secao_id
    WHERE c.id = ANY($ids::integer[]) ORDER BY c.id
  `, { ids }, transaction);
  if (caixas.length !== new Set(ids).size) fail(404, 'Caixa não encontrado.');
  if (caixas.some((c) => c.ativo === false)) fail(409, 'Selecione caixas de seções ativas.');
  return caixas;
}

async function checarAtividade(atividadeId, secaoId, transaction) {
  if (!atividadeId) return;
  const [atividade] = await linhas(`
    SELECT 1 FROM "ATIVIDADE" a WHERE a."ID_ATIVIDADE" = $atividadeId AND a."ATI_SITUACAO" = 'ABERTA'
      AND ($secaoId::integer IS NULL OR EXISTS (
        SELECT 1 FROM "ATIVIDADESECAO" s WHERE s.atividade_id = a."ID_ATIVIDADE" AND s.secao_id = $secaoId
      ))
  `, { atividadeId, secaoId }, transaction);
  if (!atividade) fail(400, 'Selecione uma atividade aberta vinculada à seção.');
}

const movimentosDaParcela = `
  LEFT JOIN "CAIXARESERVA" reserva ON reserva.id = i.reserva_id
  LEFT JOIN LATERAL (
    SELECT COALESCE(sum(e.valor), 0) AS consumido,
      COALESCE(sum(e.valor) FILTER (WHERE e.tipo = 'BAIXA' AND NOT EXISTS (
        SELECT 1 FROM "CAIXAMOVIMENTACAO" m WHERE m.estorno_de = e.movimento_id
      )), 0) AS liberado
    FROM "CAIXARESERVAEVENTO" e WHERE e.reserva_id = reserva.id
  ) eventos ON true
`;

const comprovacoesAprovadas = `
  SELECT h.documento_id, (envio.dados->>'itemId')::integer AS item_id, (envio.dados->>'valor')::bigint AS centavos
  FROM "CAIXADOCUMENTOHISTORICO" h JOIN "CAIXAOPERACAO" decisao ON decisao.id = h.operacao_id
  JOIN "CAIXAOPERACAO" envio ON envio.id = CASE WHEN decisao.tipo = 'SOLICITACAO_APROVARCOMPROVACAO'
    THEN (decisao.dados->>'eventoId')::uuid END
  WHERE decisao.tipo = 'SOLICITACAO_APROVARCOMPROVACAO'
`;

const selecionar = `
  SELECT d.id, d.numero, d.tipo, d.situacao, d.secao_id AS "secaoId", d.origem_caixa_id AS "origemId",
    s."SES_NOME" AS secao, s."SES_FK_RAMO" AS "ramoId", r."RAM_NOME" AS ramo, d.finalidade, d.valor::text,
    d.dados, d.baixa_id AS "baixaId", d.prazo, d.credito_origem_id AS "creditoOrigemId",
    o.competencia, o.usuario_id AS "autorId", u."USU_NOME" AS autor, o.criado_em AS "criadoEm",
    o.documento, o.observacoes, o.atividade_id AS "atividadeId", o.evento_id AS "eventoId",
    COALESCE(aplicacao.autorizado, 0)::text AS autorizado, COALESCE(aplicacao.liberado, 0)::text AS liberado,
    COALESCE(aplicacao.reservado, 0)::text AS reservado, COALESCE(aplicacao.utilizado, 0)::text AS utilizado,
    CASE WHEN o.atividade_id IS NOT NULL AND d.dados->>'modalidade' = 'ADIANTAMENTO'
      THEN COALESCE(comprovacao.total, 0)::text ELSE COALESCE(aplicacao.utilizado, 0)::text END AS comprovado,
    COALESCE(aplicacao.devolvido, 0)::text AS devolvido, COALESCE(aplicacao.pendente, 0)::text AS pendente,
    a."ATI_DESCRICAO" AS atividade, e."EVE_DESCRICAO" AS evento
  FROM "CAIXADOCUMENTO" d JOIN "CAIXAOPERACAO" o ON o.id = d.id
  JOIN "USUARIO" u ON u."ID_USUARIO" = o.usuario_id
  LEFT JOIN "SESSAO" s ON s."ID_SESSAO" = d.secao_id
  LEFT JOIN "RAMO" r ON r."ID_RAMO" = s."SES_FK_RAMO"
  LEFT JOIN "ATIVIDADE" a ON a."ID_ATIVIDADE" = o.atividade_id
  LEFT JOIN "EVENTO" e ON e."ID_EVENTO" = o.evento_id
  LEFT JOIN LATERAL (
    SELECT sum(reserva.valor) AS autorizado, sum(eventos.liberado) AS liberado,
      sum(reserva.valor - eventos.consumido) AS reservado, sum(i.utilizado) AS utilizado, sum(i.devolvido) AS devolvido,
      sum(GREATEST(eventos.liberado - i.utilizado - i.devolvido, 0)) AS pendente
    FROM "CAIXADOCUMENTOITEM" i ${movimentosDaParcela} WHERE i.documento_id = d.id AND d.tipo = 'SOLICITACAO'
  ) aplicacao ON true
  LEFT JOIN LATERAL (
    SELECT (sum(c.centavos) / 100.0)::numeric(14,2) AS total
    FROM (${comprovacoesAprovadas}) c WHERE c.documento_id = d.id AND d.dados->>'modalidade' = 'ADIANTAMENTO' AND o.atividade_id IS NOT NULL
  ) comprovacao ON true
`;

function escopo(scope, tipo) {
  return { tipo, autorId: scope.gestor ? null : scope.user.id, secaoId: scope.secaoId ?? null };
}

const filtroEscopo = `
  d.tipo = $tipo AND ($autorId::integer IS NULL OR (
    o.usuario_id = $autorId AND (d.secao_id = $secaoId::integer OR (
      d.tipo = 'DOACAO' AND EXISTS (
        SELECT 1 FROM "CAIXADOCUMENTOITEM" i JOIN "CAIXA" c ON c.id = i.caixa_id
        WHERE i.documento_id = d.id AND c.secao_id = $secaoId
      )
    ))
  ))
`;

async function buscar(scope, tipo, id, transaction, travar = false) {
  const [doc] = await linhas(`
    ${selecionar} WHERE d.id = $id AND ${filtroEscopo} ${travar ? 'FOR NO KEY UPDATE OF d' : ''}
  `, { ...escopo(scope, tipo), id: documentoId(id) }, transaction);
  if (!doc) fail(404, 'Documento não encontrado.');
  return monetarios(doc);
}

function monetarios(row) {
  const { valor, autorizado, liberado, reservado, utilizado, devolvido, pendente, comprovado, ...doc } = row;
  const saldos = { valor, autorizado, liberado, reservado, utilizado, devolvido, pendente,
    ...(comprovado != null && { comprovado }) };
  return { ...doc, ...Object.fromEntries(Object.entries(saldos).map(([campo, valor]) => [campo, centavos(valor)])) };
}

async function listar(scope, tipo, atividadeId = null, transaction) {
  const rows = await linhas(`${selecionar} WHERE ${filtroEscopo}
    AND ($atividadeId::integer IS NULL OR o.atividade_id = $atividadeId) ORDER BY d.numero DESC`,
  { ...escopo(scope, tipo), atividadeId }, transaction);
  return rows.map(monetarios);
}

async function itens(id, transaction) {
  const rows = await linhas(`
    SELECT i.id, i.caixa_id AS "caixaId", c.secao_id AS "secaoId", i.valor::text, i.utilizado::text, i.devolvido::text, i.reserva_id AS "reservaId",
      COALESCE(reserva.valor, 0)::text AS autorizado, eventos.liberado::text,
      COALESCE(reserva.valor - eventos.consumido, 0)::text AS reservado,
      GREATEST(eventos.liberado - i.utilizado - i.devolvido, 0)::text AS pendente,
      i.restricao_id AS "restricaoId", d.finalidade AS "finalidadeRestrita", COALESCE(s."SES_NOME", 'Caixa Geral') AS caixa
    FROM "CAIXADOCUMENTOITEM" i JOIN "CAIXA" c ON c.id = i.caixa_id
    LEFT JOIN "SESSAO" s ON s."ID_SESSAO" = c.secao_id
    LEFT JOIN "CAIXADOCUMENTO" d ON d.id = i.restricao_id
    ${movimentosDaParcela}
    WHERE i.documento_id = $id ORDER BY i.id
  `, { id }, transaction);
  return rows.map(monetarios);
}

async function historico(ctx, docId, anterior, situacao) {
  await linhas(`
    INSERT INTO "CAIXADOCUMENTOHISTORICO" (operacao_id, documento_id, anterior, situacao)
    VALUES ($operacao, $docId, $anterior, $situacao)
  `, { operacao: ctx.id, docId, anterior, situacao }, ctx.transaction);
}

async function comDisponibilidade(scope, doc, parcelas, transaction) {
  const autorizadas = parcelas.filter((item) => scope.gestor || item.secaoId === scope.secaoId);
  const posicao = await saldos([...new Set(autorizadas.map((item) => item.caixaId))], {}, transaction);
  const aguardando = ['RASCUNHO', 'ABERTA'].includes(doc.situacao);
  return Promise.all(parcelas.map(async (item) => {
    if (!posicao.has(item.caixaId)) return item;
    const disponivel = item.restricaoId
      ? await saldoDaFinalidade(item.caixaId, item.restricaoId, transaction)
      : posicao.get(item.caixaId).saldoLivre;
    const aReservar = aguardando ? Math.max(0, item.valor - item.reservado - item.liberado) : 0;
    const projetado = aguardando || doc.situacao === 'AUTORIZADA' ? disponivel - aReservar : null;
    return { ...item, disponivel, projetado };
  }));
}

async function detalhar(scope, tipo, id) {
  return sequelize.transaction({ isolationLevel: Transaction.ISOLATION_LEVELS.REPEATABLE_READ }, async (transaction) => {
    const doc = await buscar(scope, tipo, id, transaction);
    const linhasItem = await itens(doc.id, transaction);
    const eventos = await linhas(`
      SELECT o.id, h.anterior, h.situacao, o.tipo AS acao, o.descricao, o.documento, o.dados,
        o.criado_em AS "dataHora", u."USU_NOME" AS usuario
      FROM "CAIXADOCUMENTOHISTORICO" h JOIN "CAIXAOPERACAO" o ON o.id = h.operacao_id
      JOIN "USUARIO" u ON u."ID_USUARIO" = o.usuario_id
      WHERE h.documento_id = $id ORDER BY o.criado_em, o.id
    `, { id: doc.id }, transaction);
    const anexos = await linhas(`
      SELECT id, nome, tipo, tamanho, criado_em AS "criadoEm" FROM "CAIXAANEXO_ATIVO" WHERE documento_id = $id ORDER BY id
    `, { id: doc.id }, transaction);
    return { ...doc, itens: tipo === 'SOLICITACAO' ? await comDisponibilidade(scope, doc, linhasItem, transaction) : linhasItem,
      historico: eventos, anexos, podeAnexar: podeAnexar(scope, doc), podeExcluirAnexo: podeExcluirAnexo(scope, doc) };
  });
}

async function criar(ctx, { tipo, situacao, secaoId = null, origemId = null, creditoOrigemId = null, finalidade, valor, dados = {}, prazo = null, itens: parcelas }) {
  await linhas(`
    INSERT INTO "CAIXADOCUMENTO" (id, tipo, situacao, secao_id, origem_caixa_id, finalidade, valor, dados, prazo, baixa_id, credito_origem_id)
    VALUES ($id, $tipo, $situacao, $secaoId, $origemId, $finalidade, $valor, $dados::jsonb, $prazo, $baixa, $creditoOrigemId)
  `, {
    id: ctx.id, tipo, situacao, secaoId, origemId, finalidade, valor: decimal(valor), dados: JSON.stringify(dados),
    prazo, baixa: situacao === 'EFETIVADA' ? ctx.id : null, creditoOrigemId,
  }, ctx.transaction);
  for (const { caixaId, valor: parcela, restricaoId = null } of parcelas) {
    await linhas(`
      INSERT INTO "CAIXADOCUMENTOITEM" (documento_id, caixa_id, valor, restricao_id)
      VALUES ($id, $caixaId, $valor, $restricaoId)
    `, { id: ctx.id, caixaId, valor: decimal(parcela), restricaoId }, ctx.transaction);
  }
  await historico(ctx, ctx.id, null, situacao);
}

async function mudar(ctx, doc, situacao, baixa = null) {
  await linhas(`
    UPDATE "CAIXADOCUMENTO" SET situacao = $situacao, baixa_id = COALESCE($baixa::uuid, baixa_id) WHERE id = $id
  `, { situacao, baixa, id: doc.id }, ctx.transaction);
  await historico(ctx, doc.id, doc.situacao, situacao);
}

async function exigirOutroAprovador(scope, doc, transaction) {
  if (scope.user.id !== doc.autorId) return;
  const [parametro] = await linhas(`SELECT "PAR_VALOR" AS valor FROM "PARAMETRO" WHERE "PAR_CHAVE" = $chave`,
    { chave: parametroSegregacao }, transaction);
  if (parametro?.valor === 'true' || (!parametro && doc.tipo === 'SOLICITACAO' && doc.dados.modalidade && scope.user.perfil !== 'ADMIN')) {
    fail(403, 'Outro usuário autorizado deve aprovar este documento.');
  }
}

function referencia(body) {
  return texto(body.documento, 'comprovante ou referência', 240, true);
}

function confirmacao(body) {
  if (body.confirmado !== true) fail(400, 'Confirme que a operação financeira ocorreu.');
  return referencia(body);
}

function podeAnexar(scope, doc) {
  if (['CANCELADA', 'REJEITADA', 'ESTORNADA'].includes(doc.situacao)) return false;
  return scope.gestor || ['ABERTA', 'RASCUNHO'].includes(doc.situacao)
    || (doc.tipo === 'SOLICITACAO' && doc.liberado > 0);
}

function podeExcluirAnexo(scope, doc) {
  return doc.tipo === 'SOLICITACAO' && doc.situacao === 'RASCUNHO' && hasMenu(scope.user, MENUS_CAIXAS.SOLICITACOES);
}

module.exports = {
  acesso, idObrigatorio, documentoId, valorEmCentavos, somarValores, meioPagamento, cabecalho, checarCaixas, checarAtividade,
  buscar, listar, itens, detalhar, criar, mudar, historico, exigirOutroAprovador, referencia, confirmacao, podeAnexar, meios, parametroSegregacao,
  movimentosDaParcela, comprovacoesAprovadas, podeExcluirAnexo,
};
