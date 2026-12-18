const { Op, fn, col, literal } = require('sequelize');
const { sequelize, NotificacaoCredito, SolCreditoDoc } = require('../models');
const { idOf, resumirParaNotificacoes, chefeComSecao, colunasEscopo } = require('./solicitacaoService');
const { resolverEscopo, whereDoEscopo } = require('./userAccessScope');
const { hasMenu, hasManagementScope } = require('./accessPolicy');
const { MENUS_CAIXAS } = require('../constants/caixas');

const TAMANHO_PAGINA = 20;

async function notificarCaixa(ctx, doc, situacao) {
  const { Usuario, Associado, Categoria } = require('../models');
  const { publishUser, categoriaDeEquipe } = require('./identityService');
  const { incluirSecaoComRamo } = require('./userAccessScope');
  const analise = ['ABERTA', 'COMPROVACAO_ENVIADA', 'CONVERSAO_SOLICITADA'].includes(situacao);
  const transaction = ctx.transaction;
  if (situacao === 'DEVOLUCAO_PENDENTE' && await NotificacaoCredito.count({ where: { NTC_FK_USUARIO: doc.autorId,
    NTC_DADOS: { [Op.contains]: { tipo: 'SOLICITACAO_CAIXA', caixaSolicitacaoId: doc.id, situacao } } }, transaction })) return;
  const contas = await Usuario.findAll({
    where: { USU_ATIVO: true, ...(analise ? { USU_PERFIL: ['ADMIN', 'ASSOCIADO'] } : { ID_USUARIO: doc.autorId }) },
    include: [{ model: Associado, include: [Categoria, incluirSecaoComRamo] }], transaction,
  });
  const destinatarios = [];
  for (const conta of contas) {
    const pessoa = conta.Associado;
    if (conta.USU_PERFIL !== 'ADMIN' && (!pessoa?.ASS_ATIVO || pessoa.ASS_INSCRICAO_UEB !== conta.USU_LOGIN || !categoriaDeEquipe(pessoa))) continue;
    const user = await publishUser(conta, pessoa, transaction);
    const financeiro = hasManagementScope(user, MENUS_CAIXAS.AUTORIZACAO);
    if (analise ? !financeiro : (!financeiro && (!hasMenu(user, MENUS_CAIXAS.SOLICITACOES) || user.sessaoId !== doc.secaoId))) continue;
    destinatarios.push({ NTC_FK_USUARIO: user.id, NTC_DADOS: { tipo: 'SOLICITACAO_CAIXA', caixaSolicitacaoId: doc.id,
      situacao, finalidade: doc.finalidade, numero: doc.numero, financeiro: analise || !hasMenu(user, MENUS_CAIXAS.SOLICITACOES) } });
  }
  await NotificacaoCredito.bulkCreate(destinatarios, { transaction });
}

async function notificarVencimentosCaixa(user) {
  const financeiro = hasManagementScope(user, MENUS_CAIXAS.AUTORIZACAO);
  if (!financeiro && !hasMenu(user, MENUS_CAIXAS.SOLICITACOES)) return;
  const { movimentosDaParcela } = require('./caixaDocumentos');
  const { hoje } = require('./prestacaoContasCalculo');
  await sequelize.query(`INSERT INTO "NOTIFICACAO_CREDITO" ("NTC_FK_USUARIO", "NTC_DADOS", "NTC_CRIADA_EM")
    SELECT $userId, jsonb_build_object('tipo', 'SOLICITACAO_CAIXA', 'caixaSolicitacaoId', d.id,
      'situacao', 'VENCIDA', 'numero', d.numero, 'finalidade', d.finalidade, 'financeiro', $financeiro::boolean), now()
    FROM "CAIXADOCUMENTO" d JOIN "CAIXAOPERACAO" o ON o.id = d.id
    WHERE d.tipo = 'SOLICITACAO' AND d.situacao IN ('AUTORIZADA', 'BAIXADA') AND d.prazo < $hoje::date
      AND ($financeiro::boolean OR (o.usuario_id = $userId AND d.secao_id = $secaoId::integer))
      AND EXISTS (SELECT 1 FROM "CAIXADOCUMENTOITEM" i ${movimentosDaParcela}
        WHERE i.documento_id = d.id AND eventos.liberado > i.utilizado + i.devolvido)
      AND NOT EXISTS (SELECT 1 FROM "NOTIFICACAO_CREDITO" n WHERE n."NTC_FK_USUARIO" = $userId AND n."NTC_DADOS"->>'situacao' = 'VENCIDA'
        AND n."NTC_DADOS"->>'caixaSolicitacaoId' = d.id::text)
    ON CONFLICT DO NOTHING`, { bind: { userId: user.id, secaoId: user.sessaoId ?? null, financeiro, hoje: hoje() } });
}

async function registrar(docs, transaction) {
  const resumos = await resumirParaNotificacoes(docs.map((doc) => doc.ID_SOLCREDITO_DOC), transaction);
  await NotificacaoCredito.bulkCreate(resumos.map((doc) => ({
    NTC_FK_CHEFE: doc.chefeId,
    NTC_DADOS: {
      solicitacaoId: doc.id,
      dataSolicitacao: doc.data,
      atividadeDescricao: doc.atividadeDescricao,
      chefeNome: doc.chefeNome,
      quantidade: doc.quantidade,
      valor: doc.valor,
      situacao: doc.situacao === 'BAIXADA' ? 'PAGA' : doc.situacao,
      decisaoEm: doc.decisaoEm,
      decisor: doc.decisor,
      motivo: doc.motivo,
      dataPagamento: doc.dataBaixa,
      responsavelPagamento: doc.responsavelBaixa,
    },
  })), { transaction });
}

async function destinatario(chefeId, usuarioId, user) {
  const escopo = user && resolverEscopo(user);
  if (escopo && !escopo.valido) return null;
  const destinos = [];
  if (chefeId) destinos.push({
    NTC_FK_CHEFE: chefeId,
    ...(escopo && !escopo.podeSelecionar && { [Op.and]: literal(`EXISTS (
      SELECT 1 FROM "SOLCREDITO_DOC" d
      JOIN "ATIVIDADE" a ON a."ID_ATIVIDADE" = d."SCD_FK_ATIVIDADE"
      JOIN "SESSAO" s ON s."ID_SESSAO" = a."ATI_FK_SESSAO"
      WHERE d."ID_SOLCREDITO_DOC"::text = "NTC_DADOS"->>'solicitacaoId'
        AND s."ID_SESSAO" = ${sequelize.escape(escopo.secaoId)}
        AND s."SES_FK_RAMO" = ${sequelize.escape(escopo.ramoId)}
    )`) }),
  });
  if (usuarioId) destinos.push({
    NTC_FK_USUARIO: usuarioId,
    [Op.and]: [
      literal(`("NTC_DADOS"->>'tipo') IS DISTINCT FROM 'AUTORIZACAO_ATIVIDADE'`),
      ...(user ? [literal(`CASE WHEN "NTC_DADOS"->>'tipo' = 'CAIXA' THEN CASE "NTC_DADOS"->>'origem'
        WHEN 'prestacao' THEN ${hasMenu(user, 'prestacao-contas')}
        WHEN 'atividade' THEN ${hasMenu(user, 'atividades')}
        WHEN 'evento' THEN ${hasMenu(user, MENUS_CAIXAS.EVENTOS)}
        WHEN 'doacao' THEN ${hasMenu(user, MENUS_CAIXAS.DOACOES)}
        WHEN 'extrato' THEN ${hasMenu(user, MENUS_CAIXAS.EXTRATO)}
        ELSE false END
        WHEN "NTC_DADOS"->>'tipo' = 'SOLICITACAO_CAIXA' THEN CASE WHEN "NTC_DADOS"->>'financeiro' = 'true'
        THEN ${hasManagementScope(user, MENUS_CAIXAS.AUTORIZACAO)} ELSE ${hasMenu(user, MENUS_CAIXAS.SOLICITACOES)} END
        ELSE ${hasMenu(user, 'prestacao-contas')} END`)] : []),
      ...(escopo && !escopo.podeSelecionar ? [literal(`(EXISTS (
      SELECT 1 FROM "PRESTACAOCONTAS" p
      WHERE p."ID_PRESTACAOCONTAS"::text = "NTC_DADOS"->>'prestacaoId'
        AND p."PCO_FK_SESSAO" = ${sequelize.escape(escopo.secaoId)}
        AND p."PCO_CABECALHO"->>'ramoId' = ${sequelize.escape(String(escopo.ramoId))}
    ) OR ("NTC_DADOS"->>'tipo' = 'CAIXA' AND "NTC_DADOS"->>'secaoDestino' = ${sequelize.escape(String(escopo.secaoId))}) OR EXISTS (
      SELECT 1 FROM "CAIXADOCUMENTO" d JOIN "CAIXAOPERACAO" o ON o.id = d.id
      WHERE d.id::text = "NTC_DADOS"->>'caixaSolicitacaoId' AND d.tipo = 'SOLICITACAO'
        AND d.secao_id = ${sequelize.escape(escopo.secaoId)} AND o.usuario_id = ${sequelize.escape(usuarioId)}
    ))`)] : []),
    ],
  });
  if (user && usuarioId && hasMenu(user, 'autorizacoes-atividades')) {
    const { ler, alcances } = require('./autorizacaoConfiguracao');
    const config = await ler();
    const alcance = alcances(user, config);
    const secao = sequelize.escape(user.sessaoId || null);
    const id = sequelize.escape(usuarioId);
    if (alcance.autorizado && config.horarios) destinos.push({
      NTC_FK_USUARIO: usuarioId,
      [Op.and]: literal(`"NTC_DADOS"->>'tipo' = 'AUTORIZACAO_ATIVIDADE' AND EXISTS (
        SELECT 1 FROM "AUTORIZACAOATIVIDADE" a
        WHERE a.id::text = "NTC_DADOS"->>'autorizacaoId'
          AND (${alcance.amplo} OR a.secao_id = ${secao} OR (NOT a.compartilhada AND EXISTS (
            SELECT 1 FROM "AUTORIZACAOATIVIDADESECAO" s
            WHERE s.autorizacao_id = a.id AND s.secao_id = ${secao} AND s.responsavel_id = ${id}
          )))
      )`),
    });
  }
  return destinos.length ? { [Op.or]: destinos } : null;
}

async function contarNaoLidas(chefeId, usuarioId, user) {
  const where = await destinatario(chefeId, usuarioId, user);
  return where ? NotificacaoCredito.count({ where: { ...where, NTC_LIDA_EM: null } }) : 0;
}

async function listar(chefeId, antesDe, usuarioId, user) {
  const where = await destinatario(chefeId, usuarioId, user);
  if (!where) return { itens: [], proximaPagina: null };
  if (antesDe !== undefined) where.ID_NOTIFICACAO = { [Op.lt]: idOf(antesDe, 'Código da notificação') };
  const rows = await NotificacaoCredito.findAll({
    where,
    order: [['ID_NOTIFICACAO', 'DESC']],
    limit: TAMANHO_PAGINA + 1,
  });
  const itens = rows.slice(0, TAMANHO_PAGINA).map((row) => ({
    ...row.NTC_DADOS,
    id: row.ID_NOTIFICACAO,
    criadaEm: row.NTC_CRIADA_EM,
    lida: Boolean(row.NTC_LIDA_EM),
  }));
  return { itens, proximaPagina: rows.length > TAMANHO_PAGINA ? itens.at(-1).id : null };
}

async function marcarTodasLidas(chefeId, usuarioId, user) {
  const where = await destinatario(chefeId, usuarioId, user);
  if (!where) return;
  await NotificacaoCredito.update({ NTC_LIDA_EM: new Date() }, {
    where: { ...where, NTC_LIDA_EM: null },
  });
}

async function marcarLida(chefeId, id, usuarioId, user) {
  const where = await destinatario(chefeId, usuarioId, user);
  if (!where) return;
  await NotificacaoCredito.update({ NTC_LIDA_EM: new Date() }, {
    where: { ...where, ID_NOTIFICACAO: idOf(id, 'Código da notificação'), NTC_LIDA_EM: null },
  });
}

async function pendencias(user) {
  if (!resolverEscopo(user).valido) return [];
  const escopo = whereDoEscopo(user, {}, colunasEscopo);
  const rows = await SolCreditoDoc.findAll({
    attributes: ['SCD_SITUACAO',
      [fn('COUNT', col('ID_SOLCREDITO_DOC')), 'quantidade'],
      [fn('SUM', col('SCD_VALOR')), 'valor'],
      [fn('MIN', col('SCD_DATA')), 'data'],
      [fn('MIN', col('SCD_DECIDIDA_EM')), 'decisao'],
      [literal(`md5(string_agg(concat_ws(':', "ID_SOLCREDITO_DOC", "SCD_VALOR", "SCD_DATA",
        "SCD_DECIDIDA_EM"), ',' ORDER BY "ID_SOLCREDITO_DOC"))`), 'versao'],
    ],
    where: { ...escopo, SCD_SITUACAO: ['ABERTA', 'AUTORIZADA'] },
    ...(Object.keys(escopo).length && { include: [{ ...chefeComSecao, attributes: [],
      include: [{ ...chefeComSecao.include[0], attributes: [], include: [] }],
    }] }),
    group: ['SCD_SITUACAO'], order: [['SCD_SITUACAO', 'ASC']], raw: true,
  });
  return rows.map(({ SCD_SITUACAO: situacao, quantidade, valor, data, decisao, versao }) => ({
    situacao, quantidade: Number(quantidade), valor,
    desde: situacao === 'AUTORIZADA' && decisao
      ? new Date(decisao).toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' }) : data,
    versao,
  }));
}

module.exports = { pendencias, registrar, contarNaoLidas, listar, marcarLida, marcarTodasLidas, notificarCaixa, notificarVencimentosCaixa };
