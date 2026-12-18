const { hasMenu } = require('./accessPolicy');
const { Op } = require('sequelize');
const { sequelize, PrestacaoContas, PrestacaoParticipante } = require('../models');
const { linhas } = require('./caixaDados');
const cadastro = require('./autorizacaoAtividadeService');
const config = require('./autorizacaoConfiguracao');
const dados = require('./autorizacaoDados');
const obrigatoriedade = require('./autorizacaoObrigatoriedade');
const compartilhada = require('./autorizacaoCompartilhada');

const estados = {
  RASCUNHO: 'EM_ELABORACAO', AGUARDANDO_ASSINATURAS: 'AGUARDANDO_ASSINATURAS',
  EM_ASSINATURA: 'AGUARDANDO_ASSINATURAS', ASSINATURAS_CONCLUIDAS: 'AGUARDANDO_ASSINATURAS',
  DEVOLVIDA: 'DEVOLVIDA', AGUARDANDO_PARECER: 'AGUARDANDO_PARECER',
  DEVOLVIDA_PARA_AJUSTES: 'DEVOLVIDA_PARA_AJUSTES',
  AGUARDANDO_CONFERENCIA: 'AGUARDANDO_CONFERENCIA', INDEFERIDA: 'INDEFERIDA',
  AUTORIZADA: 'AUTORIZADA', CANCELADA: 'CANCELADA',
};

async function indicadores(rows, user, vinculos) {
  if (!rows.length || !hasMenu(user, dados.MENU)) return new Map();
  const cfg = await config.ler();
  const alcance = config.alcances(user, cfg);
  if (!alcance.autorizado || !cfg.horarios) return new Map();
  const ids = rows.map((row) => row.ID_ATIVIDADE);
  const vinculados = await linhas(`SELECT DISTINCT ON (a.atividade_id)
      a.id, a.atividade_id, a.secao_id, a.situacao, a.familia_id, a.compartilhada, a.atividade_emitida, a.parecer->>'decisao' AS decisao,
      COALESCE((SELECT jsonb_agg(jsonb_build_object('id', s.secao_id, 'responsavelId', s.responsavel_id))
        FROM "AUTORIZACAOATIVIDADESECAO" s WHERE s.autorizacao_id = a.id), '[]') AS secoes
    FROM ${cadastro.TABELA} a
    WHERE a.atividade_id = ANY($ids::int[]) AND a.origem_id IS NULL
    ORDER BY a.atividade_id, (a.situacao = 'CANCELADA'), a.id DESC`, { ids });
  const porAtividade = new Map(vinculados.map((doc) => [doc.atividade_id, doc]));
  const grupos = await compartilhada.resumos(vinculados.filter((doc) => doc.compartilhada).map(compartilhada.familia), { user, alcance });
  const secoesPorAtividade = Map.groupBy(vinculos, (item) => item.atividadeId);
  return new Map(rows.map((row) => {
    const atual = dados.dadosDaAtividade(row, secoesPorAtividade.get(row.ID_ATIVIDADE) || []);
    const avaliacao = obrigatoriedade.avaliar(atual, cfg);
    const doc = porAtividade.get(row.ID_ATIVIDADE);
    const visivel = doc && dados.podeLer(doc, user, alcance);
    const grupo = doc && grupos.get(compartilhada.familia(doc));
    const temDerivadas = grupo?.vinculadas.length > 1;
    const multiSecao = grupo && (grupo.faltantes > 0 || temDerivadas);
    const derivada = !visivel && grupo?.vinculadas.find((a) => a.tipo === 'DERIVADA' && a.podeConsultar && a.secaoId === user.sessaoId);
    const referencia = visivel ? doc : derivada;
    const disponivel = alcance.criar && (alcance.gestao || row.ATI_FK_SESSAO === user.sessaoId);
    const semDocumento = avaliacao.obrigatoria === true ? 'NECESSARIA_NAO_EMITIDA'
      : avaliacao.obrigatoria === false ? 'NAO_NECESSARIA' : 'AVALIACAO_PENDENTE';
    return [row.ID_ATIVIDADE, {
      situacao: referencia
        ? (referencia.situacao !== dados.CANCELADA && referencia.decisao === dados.INDEFERIDA ? dados.INDEFERIDA : estados[referencia.situacao])
        : semDocumento,
      autorizacaoId: referencia?.id ?? null, avaliacao,
      podeCriar: Boolean(disponivel && !temDerivadas && row.ATI_SITUACAO !== 'CANCELADA' && (!doc || doc.situacao === 'CANCELADA')),
      divergencia: Boolean(referencia && (grupo?.atividadeDivergente || referencia.divergente
        || referencia.atividade_emitida && !dados.isDeepStrictEqual(referencia.atividade_emitida, atual))),
      ...(referencia && multiSecao && { documentacaoCompartilhadaRegularizada: grupo.regularizada }),
    }];
  }));
}

async function participantes(atividadeId, user, filtros) {
  const ctx = await cadastro.contexto(user);
  const id = dados.idObrigatorio(atividadeId, 'a atividade');
  const secao = dados.idObrigatorio(filtros.secaoId, 'a seção');
  return sequelize.transaction({ isolationLevel: 'REPEATABLE READ', readOnly: true }, async (transaction) => {
    await dados.atividadeVinculavel(id, secao, user, ctx.alcance, transaction);
    const candidatos = await cadastro.candidatos(user, filtros, transaction);
    if (!hasMenu(user, 'prestacao-contas')) return [];
    const prestacao = await PrestacaoContas.findOne({
      where: { PCO_FK_ATIVIDADE: id, PCO_SITUACAO: { [Op.ne]: 'CANCELADA' } },
      attributes: ['ID_PRESTACAOCONTAS'], transaction,
    });
    if (!prestacao) return [];
    try {
      await require('./prestacaoContasService').lerDoc(prestacao.ID_PRESTACAOCONTAS, user, transaction);
    } catch (error) {
      if (error.status === 403 || error.status === 404) return [];
      throw error;
    }
    const elegiveis = candidatos.filter((p) => p.funcao === 'Beneficiário').map((p) => p.id);
    const rows = await PrestacaoParticipante.findAll({
      where: { PCP_FK_PRESTACAO: prestacao.ID_PRESTACAOCONTAS, PCP_FK_ASSOCIADO: elegiveis, PCP_DADOS: { [Op.contains]: { participou: true } } },
      attributes: ['PCP_FK_ASSOCIADO'], transaction,
    });
    return rows.map((row) => row.PCP_FK_ASSOCIADO);
  });
}

module.exports = { indicadores, participantes };
