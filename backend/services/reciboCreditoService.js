const {
  Associado, Atividade, Evento, LanCredito, Sessao, Usuario, UsoCredito, ReciboCredito, ReciboCreditoLote,
} = require('../models');
const { dateOnly, grupoDoRelatorio, paraCentavos } = require('./creditoService');
const { fail } = require('./httpError');

const anoEmissao = new Intl.DateTimeFormat('pt-BR', { year: 'numeric', timeZone: 'America/Sao_Paulo' });

async function registrarRecibos({ baixa, itens, saldosAntes, saldosDepois, transaction }) {
  const usos = await UsoCredito.findAll({
    where: { UCS_FK_SOLCREDITO: itens.map((item) => item.ID_SOLCREDITO), UCS_SITUACAO: 'CONSUMIDO' },
    include: [{ model: LanCredito, include: [Evento] }],
    order: [['ID_USOCREDITO', 'ASC']], transaction,
  });
  const origensPorItem = new Map();
  for (const uso of usos) {
    const evento = uso.LanCredito?.Evento;
    const origens = origensPorItem.get(uso.UCS_FK_SOLCREDITO) || [];
    origens.push({
      usoId: uso.ID_USOCREDITO,
      lancamentoId: uso.UCS_FK_LANCREDITO,
      eventoId: uso.LanCredito?.LCR_FK_EVENTO ?? null,
      descricao: evento?.EVE_DESCRICAO || (uso.LanCredito?.LCR_FK_PRESTACAO_ATIVIDADE
        ? `Resultado da prestação de atividade nº ${uso.LanCredito.LCR_FK_PRESTACAO_ATIVIDADE}` : 'Crédito sem evento gerador'),
      data: dateOnly(evento?.EVE_DATA_REAL || uso.LanCredito?.LCR_DATA),
      valor: paraCentavos(uso.UCS_VALOR),
    });
    origensPorItem.set(uso.UCS_FK_SOLCREDITO, origens);
  }

  const beneficiarios = await Associado.findAll({
    where: { ID_ASSOCIADO: [...saldosDepois.keys()] }, include: [Sessao], transaction,
  });
  const atividades = await Atividade.findAll({
    where: { ID_ATIVIDADE: [...new Set(itens.map((item) => item.SCR_FK_ATIVIDADE))] }, transaction,
  });
  const operador = await Usuario.findByPk(baixa.BXC_FK_USUARIO, { transaction });
  const pessoas = new Map(beneficiarios.map((row) => [row.ID_ASSOCIADO, row]));
  const porAtividade = new Map(atividades.map((row) => [row.ID_ATIVIDADE, row]));
  const registros = [];
  for (const item of itens) {
    const origens = origensPorItem.get(item.ID_SOLCREDITO) || [];
    const total = origens.reduce((soma, origem) => soma + origem.valor, 0);
    if (total !== paraCentavos(item.SCR_VALOR) || origens.some((origem) => origem.valor <= 0)) {
      fail(409, 'As parcelas consumidas não conferem com o valor do recibo.');
    }
    if (total === 0) continue;
    const id = item.SCR_FK_ASSOCIADO;
    const pessoa = pessoas.get(id);
    const atividade = porAtividade.get(item.SCR_FK_ATIVIDADE);
    if (!pessoa || !atividade || !operador || !saldosAntes.has(item.ID_SOLCREDITO) || !saldosDepois.has(id)) {
      fail(409, 'Faltam dados da baixa para registrar os recibos.');
    }
    registros.push({
      RCC_ANO: Number(anoEmissao.format(baixa.BXC_CRIADO_EM)),
      RCC_EMITIDO_EM: baixa.BXC_CRIADO_EM,
      RCC_FK_DOCUMENTO: item.SCR_FK_DOCUMENTO,
      RCC_FK_ASSOCIADO: id,
      RCC_FK_BAIXA: baixa.ID_BAIXACREDITO,
      RCC_FK_OPERADOR: baixa.BXC_FK_USUARIO,
      RCC_DADOS: {
        nome: pessoa.ASS_NOME,
        inscricao: pessoa.ASS_INSCRICAO_UEB,
        secao: pessoa.Sessao?.SES_NOME || '',
        atividade: atividade.ATI_DESCRICAO,
        inicio: dateOnly(atividade.ATI_DATA_INI),
        fim: dateOnly(atividade.ATI_DATA_FIN),
        baixa: dateOnly(baixa.BXC_DATA),
        operador: operador.USU_NOME,
        saldoAntes: paraCentavos(saldosAntes.get(item.ID_SOLCREDITO)),
        saldoDepois: paraCentavos(saldosDepois.get(id)),
        total,
        itemId: item.ID_SOLCREDITO,
      },
      RCC_ORIGENS: origens,
    });
  }
  if (!registros.length) return;

  await ReciboCreditoLote.create({
    RCL_FK_BAIXA: baixa.ID_BAIXACREDITO,
    RCL_GRUPO: await grupoDoRelatorio(transaction),
  }, { transaction });
  await ReciboCredito.bulkCreate(registros, { transaction });
}

async function consultarRecibos(doc) {
  if (!['BAIXADA', 'ESTORNADA'].includes(doc.situacao)) {
    fail(409, 'Os recibos ficam disponíveis após a baixa da solicitação.');
  }
  if (!doc.baixaId) fail(409, 'A solicitação não possui vínculo com a baixa original.');
  const recibos = await ReciboCredito.findAll({
    where: { RCC_FK_DOCUMENTO: doc.id, RCC_FK_BAIXA: doc.baixaId },
    order: [['ID_RECIBO_CREDITO', 'ASC']],
  });
  const total = recibos.reduce((soma, recibo) => soma + recibo.RCC_DADOS.total, 0);
  if (total !== paraCentavos(doc.valor)) {
    fail(409, 'Os dados históricos da baixa estão incompletos. Não foi possível emitir os recibos.');
  }
  return recibos;
}

async function consultarReciboAssociado(doc, associadoId) {
  if (!doc.itens.some((item) => item.associadoId === associadoId)) {
    fail(404, 'O associado não pertence à solicitação informada.');
  }
  const recibos = await consultarRecibos(doc);
  const recibo = recibos.find((registro) => registro.RCC_FK_ASSOCIADO === associadoId);
  if (!recibo || !(recibo.RCC_DADOS.total > 0)) {
    fail(404, 'Não há recibo de utilização disponível para este associado.');
  }
  return recibo;
}

module.exports = { registrarRecibos, consultarRecibos, consultarReciboAssociado };
