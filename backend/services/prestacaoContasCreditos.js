const { SolCredito, SolCreditoDoc, UsoCredito, BaixaCredito, LanCredito } = require('../models');
const { inteiroDecimal } = require('../../frontend/src/shared/utils/prestacaoCalculos');

const centavos = (value) => inteiroDecimal(value, 2);
const vazio = () => ({
  creditoSolicitado: 0, creditoAutorizado: 0, creditoUtilizado: 0,
  creditoCancelado: 0, creditoEstornado: 0, creditoNaoConciliado: 0, solicitacoesPendentes: [], inconsistencias: [], origens: [],
});

async function carregarCreditos(atividadeId, transaction) {
  const itens = await SolCredito.findAll({
    where: { SCR_FK_ATIVIDADE: atividadeId }, order: [['ID_SOLCREDITO', 'ASC']], transaction,
  });
  if (!itens.length) return new Map();
  const docs = await SolCreditoDoc.findAll({ where: { ID_SOLCREDITO_DOC: itens.map((item) => item.SCR_FK_DOCUMENTO) }, transaction });
  const usos = await UsoCredito.findAll({
    where: { UCS_FK_SOLCREDITO: itens.map((item) => item.ID_SOLCREDITO), UCS_SITUACAO: ['CONSUMIDO', 'ESTORNO'] },
    order: [['ID_USOCREDITO', 'ASC']], transaction,
  });
  const baixasIds = [...new Set(itens.map((item) => item.SCR_FK_BAIXA).filter(Boolean))];
  const lancamentosIds = [...new Set(usos.map((uso) => uso.UCS_FK_LANCREDITO))];
  const baixas = await BaixaCredito.findAll({ where: { ID_BAIXACREDITO: baixasIds }, transaction });
  const lancamentos = await LanCredito.findAll({ where: { ID_LANCREDITO: lancamentosIds }, transaction });
  const docPorId = new Map(docs.map((doc) => [doc.ID_SOLCREDITO_DOC, doc]));
  const baixaPorId = new Map(baixas.map((baixa) => [baixa.ID_BAIXACREDITO, baixa]));
  const associadoPorLancamento = new Map(lancamentos.map((row) => [row.ID_LANCREDITO, row.LCR_FK_ASSOCIADO]));
  const usosPorItem = new Map();
  for (const uso of usos) {
    if (!usosPorItem.has(uso.UCS_FK_SOLCREDITO)) usosPorItem.set(uso.UCS_FK_SOLCREDITO, []);
    usosPorItem.get(uso.UCS_FK_SOLCREDITO).push(uso);
  }

  const resultado = new Map();
  for (const item of itens) {
    const associadoId = item.SCR_FK_ASSOCIADO;
    if (!resultado.has(associadoId)) resultado.set(associadoId, vazio());
    const saldo = resultado.get(associadoId);
    const id = item.ID_SOLCREDITO;
    const doc = docPorId.get(item.SCR_FK_DOCUMENTO);
    const baixa = baixaPorId.get(item.SCR_FK_BAIXA);
    const situacao = item.SCR_SITUACAO;
    const valor = centavos(item.SCR_VALOR);
    const parcelas = usosPorItem.get(id) || [];
    const estornos = parcelas.filter((uso) => uso.UCS_SITUACAO === 'ESTORNO');
    const consumos = parcelas.filter((uso) => uso.UCS_SITUACAO === 'CONSUMIDO');
    const ativos = consumos.filter((uso) => !estornos.some((estorno) => estorno.UCS_FK_USO_ORIGEM === uso.ID_USOCREDITO
      && estorno.UCS_FK_LANCREDITO === uso.UCS_FK_LANCREDITO
      && Number(estorno.UCS_VALOR) === -Number(uso.UCS_VALOR)));
    const totalAtivo = ativos.reduce((total, uso) => total + centavos(uso.UCS_VALOR), 0);
    saldo.creditoSolicitado += valor;
    if (['AUTORIZADA', 'BAIXADA', 'ESTORNADA'].includes(situacao)) saldo.creditoAutorizado += valor;
    if (situacao === 'CANCELADA') saldo.creditoCancelado += valor;
    if (situacao === 'ESTORNADA') saldo.creditoEstornado += valor;
    if (['ABERTA', 'AUTORIZADA'].includes(situacao)) saldo.solicitacoesPendentes.push(doc?.ID_SOLCREDITO_DOC || id);
    const vinculoValido = doc?.SCD_SITUACAO === situacao && doc.SCD_FK_ATIVIDADE === atividadeId && valor > 0;
    if (situacao === 'BAIXADA' && ativos.length && baixa?.BXC_TIPO === 'BAIXA' && baixa.BXC_SITUACAO === 'EFETIVADA') {
      saldo.creditoUtilizado += totalAtivo;
      saldo.origens.push({
        itemId: id, solicitacaoId: doc?.ID_SOLCREDITO_DOC, baixaId: baixa.ID_BAIXACREDITO, valor: totalAtivo,
        usos: ativos.map((uso) => ({ id: uso.ID_USOCREDITO, lancamentoId: uso.UCS_FK_LANCREDITO, valor: centavos(uso.UCS_VALOR) })),
      });
    } else if (totalAtivo) {
      saldo.creditoNaoConciliado += totalAtivo;
    }
    if (!vinculoValido || (situacao === 'BAIXADA' && (totalAtivo !== valor || estornos.length > 0
      || doc.SCD_FK_BAIXA !== item.SCR_FK_BAIXA || baixa?.BXC_TIPO !== 'BAIXA' || baixa.BXC_SITUACAO !== 'EFETIVADA'
      || ativos.some((uso) => !(centavos(uso.UCS_VALOR) > 0) || associadoPorLancamento.get(uso.UCS_FK_LANCREDITO) !== associadoId)))
      || (situacao !== 'BAIXADA' && ativos.length > 0)
      || (situacao === 'ESTORNADA' && (!doc.SCD_FK_ESTORNO || !consumos.length || estornos.length !== consumos.length
        || consumos.reduce((total, uso) => total + centavos(uso.UCS_VALOR), 0) !== valor))) {
      saldo.inconsistencias.push(id);
    }
  }
  return resultado;
}

module.exports = { carregarCreditos, vazio };
