const { randomUUID } = require('node:crypto');
const { Associado, Atividade, HistAssociado, Usuario } = require('../models');
const { FATOS, ORIGENS } = require('../constants/historicoAssociado');
const { creditoDe } = require('./creditoService');
const { fail } = require('./httpError');

const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const negrito = (texto) => ({ texto: String(texto), negrito: true });
const situacoes = {
  [FATOS.CREDITO_AUTORIZADO]: 'AUTORIZADO',
  [FATOS.CREDITO_REJEITADO]: 'REJEITADO',
  [FATOS.BAIXA_CREDITO]: 'BAIXADO',
};

function descrever(fato, dados, operador) {
  if ([FATOS.RESULTADO_ATIVIDADE, FATOS.ESTORNO_RESULTADO_ATIVIDADE].includes(fato)) {
    return [fato === FATOS.RESULTADO_ATIVIDADE ? 'Crédito de ' : 'Estorno de ', negrito(moeda.format(dados.valor)),
      ' referente à prestação de contas de ', negrito(dados.atividade), '.'];
  }
  if (fato === FATOS.LANCAMENTO_CREDITO) {
    const valor = ['Valor total de ', negrito(moeda.format(dados.valor)), '. '];
    if (dados.tickets == null) return [...valor, 'Referente ao evento ', negrito(dados.evento), '.'];
    return [...valor, 'Referente a ',
      negrito(dados.tickets + (dados.tickets === 1 ? ' ticket vendido' : ' tickets vendidos')),
      ' no evento ', negrito(dados.evento), '.'];
  }
  if (fato === FATOS.ATIVIDADE_CANCELADA) {
    return ['Atividade ', negrito(dados.atividade), ' cancelada por ', negrito(operador), '.'];
  }
  const valor = negrito(moeda.format(dados.valor));
  const chefe = negrito(dados.chefe);
  const atividade = negrito(dados.atividade);
  if (fato === FATOS.SOLICITACAO_CREDITO) {
    return ['Valor solicitado de ', valor, ' pelo chefe ', chefe, ' para a atividade ', atividade, '.'];
  }
  if (fato === FATOS.CREDITO_ESTORNADO) {
    const introducao = dados.cancelamento ? ['Atividade ', atividade, ' cancelada. '] : [];
    return [...introducao, 'Valor de ', valor, ' solicitado pelo chefe ', chefe,
      ...(dados.cancelamento ? [] : [' para a atividade ', atividade]), ' foi ', negrito('ESTORNADO'),
      ' e devolvido ao saldo do associado.'];
  }
  const partes = ['Valor de ', valor, ' solicitado pelo chefe ', chefe,
    ' para a atividade ', atividade, ': ', negrito(situacoes[fato]), '.'];
  if (dados.motivo) partes.push(' Motivo: ', dados.motivo);
  return partes;
}

async function registrar(fato, contaId, ocorrencias, transaction, ignorarExistentes = false) {
  if (!ocorrencias.length) return;
  const conta = await Usuario.findByPk(contaId, { transaction });
  if (!conta) fail(409, 'Conta responsável pela ocorrência não encontrada.');
  const beneficiarios = await Associado.findAll({
    where: { ID_ASSOCIADO: [...new Set(ocorrencias.map((item) => item.associadoId))] },
    attributes: ['ID_ASSOCIADO', 'ASS_NOME'], transaction,
  });
  const nomes = new Map(beneficiarios.map((row) => [row.ID_ASSOCIADO, row.ASS_NOME]));
  const agora = new Date();
  await HistAssociado.bulkCreate(ocorrencias.map(({ associadoId, origem, agora: quando, chaveItem, dados }) => {
    const partes = descrever(fato, dados, conta.USU_NOME);
    return {
      HAS_FK_ASSOCIADO: associadoId,
      HAS_FATO_GERADOR: fato,
      HAS_DATA_HORA: quando || agora,
      HAS_FK_USUARIO: conta.USU_FK_ASSOCIADO,
      HAS_FK_CONTA: conta.ID_USUARIO,
      HAS_USUARIO_NOME: conta.USU_NOME,
      HAS_TIPO_ORIGEM: origem.tipo,
      HAS_FK_ORIGEM: origem.id,
      HAS_CHAVE_ITEM: chaveItem || '',
      HAS_TEXTO: partes.map((parte) => parte.texto ?? parte).join(''),
      HAS_DADOS: { ...dados, beneficiario: nomes.get(associadoId), partes },
    };
  }), { transaction, ignoreDuplicates: ignorarExistentes });
}

function registrarLancamentos(rows, evento, contaId, transaction, lote = false) {
  return registrar(FATOS.LANCAMENTO_CREDITO, contaId, rows.map((row) => ({
    associadoId: row.LCR_FK_ASSOCIADO,
    origem: { tipo: lote ? ORIGENS.LOTE : ORIGENS.LANCAMENTO, id: rows[0].ID_LANCREDITO },
    dados: {
      lancamentoId: row.ID_LANCREDITO,
      eventoId: evento.ID_EVENTO,
      evento: evento.EVE_DESCRICAO,
      tickets: row.LCR_NR_TICKETS,
      valor: creditoDe(row),
      valorBruto: Number(row.LCR_VALOR_TOTAL),
    },
  })), transaction);
}

function registrarSolicitacao(doc, itens, chefe, atividade, contaId, transaction, editada) {
  return registrar(FATOS.SOLICITACAO_CREDITO, contaId, itens.map(({ associadoId, valor }) => ({
    associadoId,
    origem: { tipo: ORIGENS.SOLICITACAO, id: doc.ID_SOLCREDITO_DOC },
    dados: {
      valor,
      chefeId: chefe.ID_ASSOCIADO,
      chefe: chefe.ASS_NOME,
      atividadeId: atividade.ID_ATIVIDADE,
      atividade: atividade.ATI_DESCRICAO,
    },
  })), transaction, editada);
}

async function registrarDocumentos(fato, docs, itens, contaId, transaction, { baixa, estorno, cancelamento } = {}) {
  if (!itens.length) return;
  const chefes = await Associado.findAll({
    where: { ID_ASSOCIADO: [...new Set(docs.map((doc) => doc.SCD_FK_CHEFE))] },
    attributes: ['ID_ASSOCIADO', 'ASS_NOME'], transaction,
  });
  const atividades = await Atividade.findAll({
    where: { ID_ATIVIDADE: [...new Set(docs.map((doc) => doc.SCD_FK_ATIVIDADE))] },
    attributes: ['ID_ATIVIDADE', 'ATI_DESCRICAO'], transaction,
  });
  const nomes = new Map(chefes.map((row) => [row.ID_ASSOCIADO, row.ASS_NOME]));
  const descricoes = new Map(atividades.map((row) => [row.ID_ATIVIDADE, row.ATI_DESCRICAO]));
  const documentos = new Map(docs.map((doc) => [doc.ID_SOLCREDITO_DOC, doc]));
  // Somente documentos legados podem ser reabertos e decididos novamente.
  const decisoesLegadas = new Map(docs.filter((doc) => doc.SCD_LEGADO)
    .map((doc) => [doc.ID_SOLCREDITO_DOC, randomUUID()]));
  const origemFinanceira = estorno || baixa;
  return registrar(fato, contaId, itens.map((item) => {
    const doc = documentos.get(item.SCR_FK_DOCUMENTO);
    return {
      associadoId: item.SCR_FK_ASSOCIADO,
      origem: origemFinanceira
        ? { tipo: estorno ? ORIGENS.ESTORNO : ORIGENS.BAIXA, id: origemFinanceira.ID_BAIXACREDITO }
        : { tipo: ORIGENS.SOLICITACAO, id: doc.ID_SOLCREDITO_DOC },
      chaveItem: origemFinanceira ? String(doc.ID_SOLCREDITO_DOC)
        : decisoesLegadas.get(doc.ID_SOLCREDITO_DOC),
      agora: origemFinanceira?.BXC_CRIADO_EM || doc.SCD_DECIDIDA_EM,
      dados: {
        valor: Number(item.SCR_VALOR),
        chefeId: doc.SCD_FK_CHEFE,
        chefe: nomes.get(doc.SCD_FK_CHEFE),
        atividadeId: doc.SCD_FK_ATIVIDADE,
        atividade: descricoes.get(doc.SCD_FK_ATIVIDADE),
        solicitacaoId: doc.ID_SOLCREDITO_DOC,
        baixaId: baixa?.ID_BAIXACREDITO,
        estornoId: estorno?.ID_BAIXACREDITO,
        cancelamento,
        motivo: fato === FATOS.CREDITO_REJEITADO ? doc.SCD_MOTIVO : undefined,
      },
    };
  }), transaction);
}

function registrarCancelamento(atividade, itens, contaId, agora, transaction) {
  const porAssociado = new Map();
  for (const item of itens) {
    const ids = porAssociado.get(item.SCR_FK_ASSOCIADO) || [];
    ids.push(item.SCR_FK_DOCUMENTO);
    porAssociado.set(item.SCR_FK_ASSOCIADO, ids);
  }
  return registrar(FATOS.ATIVIDADE_CANCELADA, contaId, Array.from(porAssociado, ([associadoId, solicitacaoIds]) => ({
    associadoId,
    origem: { tipo: ORIGENS.ATIVIDADE, id: atividade.ID_ATIVIDADE },
    agora,
    dados: { atividadeId: atividade.ID_ATIVIDADE, atividade: atividade.ATI_DESCRICAO, solicitacaoIds },
  })), transaction);
}

function registrarResultadoAtividade(rows, doc, contaId, transaction, estorno = false) {
  return registrar(estorno ? FATOS.ESTORNO_RESULTADO_ATIVIDADE : FATOS.RESULTADO_ATIVIDADE, contaId, rows.map((row) => ({
    associadoId: row.LCR_FK_ASSOCIADO, origem: { tipo: ORIGENS.ATIVIDADE, id: doc.PCO_FK_ATIVIDADE },
    chaveItem: String(row.ID_LANCREDITO), dados: {
      valor: Number(row.LCR_VALOR_TOTAL), atividade: doc.PCO_CABECALHO.atividade,
      prestacaoId: doc.ID_PRESTACAOCONTAS, lancamentoId: row.ID_LANCREDITO,
    },
  })), transaction);
}

module.exports = { registrarLancamentos, registrarSolicitacao, registrarDocumentos, registrarCancelamento, registrarResultadoAtividade };
