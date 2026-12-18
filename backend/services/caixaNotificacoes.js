const { Op } = require('sequelize');
const { Usuario, Associado, Categoria } = require('../models');
const { publishUser, categoriaDeEquipe } = require('./identityService');
const { incluirSecaoComRamo } = require('./userAccessScope');
const { hasMenu, hasManagementScope } = require('./accessPolicy');
const { MENUS_CAIXAS } = require('../constants/caixas');
const { linhas } = require('./caixaDados');

async function enviar(chave, payload, selecionar, transaction, secoes = [], financeiro = false) {
  const candidatos = [{ '$Associado.ASS_FK_SESSAO$': secoes }];
  if (financeiro) candidatos.push({ USU_PERFIL: 'ADMIN' }, { '$Associado.Categoria.CAT_DIRIGENTE$': true });
  const contas = await Usuario.findAll({
    where: { USU_ATIVO: true, USU_PERFIL: ['ADMIN', 'ASSOCIADO'], [Op.or]: candidatos },
    include: [{ model: Associado, include: [Categoria, incluirSecaoComRamo] }], transaction,
  });
  const avisos = [];
  for (const conta of contas) {
    const pessoa = conta.Associado;
    if (conta.USU_PERFIL !== 'ADMIN' && (!pessoa?.ASS_ATIVO || pessoa.ASS_INSCRICAO_UEB !== conta.USU_LOGIN || !categoriaDeEquipe(pessoa))) continue;
    const user = await publishUser(conta, pessoa, transaction);
    const destino = selecionar(user);
    if (destino) avisos.push({ usuario: user.id, dados: { tipo: 'CAIXA', chaveCaixa: chave, secaoDestino: user.sessaoId, ...payload, ...destino } });
  }
  if (avisos.length) await linhas(`INSERT INTO "NOTIFICACAO_CREDITO" ("NTC_FK_USUARIO","NTC_DADOS","NTC_CRIADA_EM")
    SELECT a.usuario, a.dados, clock_timestamp() FROM jsonb_to_recordset($avisos::jsonb) AS a(usuario int, dados jsonb)
    ON CONFLICT DO NOTHING`, { avisos: JSON.stringify(avisos) }, transaction);
}

const chefia = (user, secoes) => user.categoria === 'Chefe de Seção' && secoes.includes(user.sessaoId);
const revisaAtividade = (u) => hasMenu(u, 'prestacao-contas') && hasMenu(u, 'baixas');

function atividade(doc, situacao, secoes, transaction, { revisores = false, chefes = !revisores, excluir = null } = {}) {
  const id = doc.ID_PRESTACAOCONTAS;
  return enviar(`atividade/${id}/${situacao}/${doc.PCO_VERSAO}`, { situacao, titulo: doc.PCO_CABECALHO.atividade }, (u) => {
    if (u.id === excluir || !hasMenu(u, 'prestacao-contas')) return null;
    if ((revisores && revisaAtividade(u)) || (chefes && chefia(u, secoes))) {
      return { origem: 'prestacao', documentoId: id };
    }
    return null;
  }, transaction, secoes, revisores);
}

function cadastro(atividadeId, titulo, secoes, transaction) {
  if (!secoes.length) return;
  return enviar(`atividade/${atividadeId}/vinculo/${new Date().toISOString()}`, { situacao: 'ATIVIDADE_COMPARTILHADA', titulo },
    (u) => chefia(u, secoes) && hasMenu(u, 'atividades') ? { origem: 'atividade', documentoId: atividadeId } : null,
    transaction, secoes);
}

function evento(doc, situacao, secoes, transaction, financeiro = false, versao = doc.versao + 1, chefes = !financeiro) {
  return enviar(`evento/${doc.id}/${situacao}/${versao}`, { situacao, titulo: doc.evento }, (u) => (
    ((financeiro && hasManagementScope(u, MENUS_CAIXAS.EVENTOS)) || (chefes && chefia(u, secoes) && hasMenu(u, MENUS_CAIXAS.EVENTOS)))
      ? { origem: 'evento', documentoId: doc.id } : null
  ), transaction, secoes, financeiro);
}

async function operacao(ctx, tipo) {
  if (!['DOACAO_REGISTRAR', 'DOACAO_CONFIRMAR', 'TRANSFERENCIA_EFETIVAR', 'ATIVIDADE_EFETIVAR',
    'EVENTO_EFETIVAR', 'ESTORNO'].includes(tipo)) return;
  const [op] = await linhas(`SELECT o.prestacao_id AS "prestacaoId", o.prestacao_evento_id AS "eventoId", o.descricao,
    d.id AS "documentoId", d.tipo AS "tipoDoc", d.numero, d.finalidade, registro.usuario_id AS "autorDocumento"
    FROM "CAIXAOPERACAO" o LEFT JOIN "CAIXADOCUMENTOHISTORICO" h ON h.operacao_id = o.id
    LEFT JOIN "CAIXADOCUMENTO" d ON d.id = h.documento_id LEFT JOIN "CAIXAOPERACAO" registro ON registro.id = d.id
    WHERE o.id = $id`, { id: ctx.id }, ctx.transaction);
  const partes = await linhas(`SELECT c.id, c.secao_id AS "secaoId",
    EXISTS (SELECT 1 FROM "ATIVIDADESECAO" v JOIN "PRESTACAOCONTAS" p ON p."PCO_FK_ATIVIDADE" = v.atividade_id
      WHERE p."ID_PRESTACAOCONTAS" = $prestacaoId AND v.secao_id = c.secao_id) AS "atividadeVinculada",
    EXISTS (SELECT 1 FROM "PRESTACAOEVENTOCAIXA" v WHERE v.prestacao_id = $eventoId AND v.caixa_id = c.id) AS "eventoVinculado",
    COALESCE(sum(CASE m.natureza
      WHEN 'ENTRADA' THEN m.valor ELSE -m.valor END),0)::text AS valor
    FROM "CAIXA" c LEFT JOIN "CAIXAMOVIMENTACAO" m ON m.caixa_id = c.id AND m.operacao_id = $id
    WHERE c.id = ANY($ids::int[]) GROUP BY c.id HAVING count(m.id) > 0`,
  { id: ctx.id, ids: [...ctx.ids], prestacaoId: op.prestacaoId, eventoId: op.eventoId }, ctx.transaction);
  const secoes = partes.map((r) => r.secaoId).filter(Boolean);
  if (tipo === 'DOACAO_REGISTRAR') {
    return enviar(ctx.id, { situacao: 'DOACAO_AGUARDANDO_CONFERENCIA', titulo: op.finalidade, numero: op.numero },
      (u) => hasManagementScope(u, MENUS_CAIXAS.DOACOES) ? { origem: 'doacao', documentoId: op.documentoId } : null,
      ctx.transaction, [], true);
  }
  if (!secoes.length) return;
  return enviar(ctx.id, { titulo: op.finalidade || op.descricao, numero: op.numero }, (u) => {
    if (!chefia(u, secoes)) return null;
    const caixa = partes.find((parte) => parte.secaoId === u.sessaoId);
    if (op.tipoDoc === 'SOLICITACAO' && tipo === 'ESTORNO' && u.id === op.autorDocumento) return null;
    const destino = caixa.atividadeVinculada && hasMenu(u, 'prestacao-contas') ? { origem: 'prestacao', documentoId: op.prestacaoId }
      : caixa.eventoVinculado && hasMenu(u, MENUS_CAIXAS.EVENTOS) ? { origem: 'evento', documentoId: op.eventoId }
        : op.tipoDoc === 'DOACAO' && (u.id === op.autorDocumento || hasManagementScope(u, MENUS_CAIXAS.DOACOES))
          && hasMenu(u, MENUS_CAIXAS.DOACOES) ? { origem: 'doacao', documentoId: op.documentoId }
          : hasMenu(u, MENUS_CAIXAS.EXTRATO) ? { origem: 'extrato', caixaId: caixa.id, documentoId: ctx.id } : null;
    return destino && { ...destino, situacao: tipo === 'ESTORNO' ? 'ESTORNO_CAIXA'
      : tipo === 'DOACAO_CONFIRMAR' ? 'DOACAO_RECEBIDA' : Number(caixa.valor) >= 0 ? 'CREDITO_CAIXA' : 'DEBITO_CAIXA' };
  }, ctx.transaction, secoes);
}

async function encerrar(origem, documentoId, situacoes, transaction) {
  await linhas(`UPDATE "NOTIFICACAO_CREDITO" SET "NTC_LIDA_EM" = clock_timestamp()
    WHERE "NTC_LIDA_EM" IS NULL AND "NTC_DADOS" @> $origem::jsonb
      AND "NTC_DADOS"->>'situacao' = ANY($situacoes::text[])`,
  { origem: JSON.stringify({ tipo: 'CAIXA', origem, documentoId }), situacoes }, transaction);
}

module.exports = { atividade, cadastro, evento, operacao, encerrar };
