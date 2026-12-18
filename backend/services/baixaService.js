const { Op } = require('sequelize');
const {
  SolCreditoDoc,
  SolCredito,
  UsoCredito,
  BaixaCredito,
  LanCredito,
  Associado,
  Atividade,
  Evento,
  Usuario,
} = require('../models');
const { fail } = require('./httpError');
const documentosCredito = require('./solicitacaoService');
const { filtrosDoEscopo, whereDoEscopo } = require('./userAccessScope');
const { sequelize } = require('../models');
const notificacoes = require('./notificacaoCreditoService');
const historico = require('./historicoAssociadoService');
const { registrarRecibos } = require('./reciboCreditoService');
const { FATOS } = require('../constants/historicoAssociado');
const {
  money,
  todayISO,
  dateOnly,
  paraCentavos,
  deCentavos,
  creditoDe,
  bloquearLancamentos,
  mapaSaldos,
  liberarReserva,
  USO_SALDO,
  transacaoDeSolicitacoes,
} = require('./creditoService');

const solicitacaoInclude = [
  { model: Associado, as: 'Beneficiario' },
  documentosCredito.chefeComSecao,
  documentosCredito.atividadeComSecao,
];

function dataDe(value, fallback) {
  const data = String(value || fallback || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) fail(400, 'Data inválida.');
  return data;
}

function observacaoDe(value) {
  const texto = String(value || '').trim();
  if (texto.length > 2000) fail(400, 'A observação pode ter no máximo 2000 caracteres.');
  return texto || null;
}

function idsDe(value) {
  if (!Array.isArray(value) || !value.length) fail(400, 'Selecione ao menos uma solicitação.');
  return [...new Set(value.map((id) => documentosCredito.idOf(id, 'Código da solicitação')))].sort((a, b) => a - b);
}

async function travarSolicitacoes(ids, transaction) {
  return SolCredito.findAll({
    where: { ID_SOLCREDITO: ids },
    order: [['ID_SOLCREDITO', 'ASC']],
    transaction,
    lock: transaction.LOCK.UPDATE,
  });
}

function exigirTodas(ids, rows) {
  if (rows.length !== ids.length) fail(404, 'Uma das solicitações não foi encontrada.');
}

async function cancelarSolicitacao(row, transaction) {
  if (!['ABERTA', 'AUTORIZADA'].includes(row.SCR_SITUACAO)) {
    fail(409, 'Só uma solicitação aberta ou autorizada pode ser cancelada.');
  }
  await liberarReserva(row.ID_SOLCREDITO, transaction);
  row.SCR_SITUACAO = 'CANCELADA';
  await row.save({ transaction });
}

async function lerOperacao(ids, opcoes, transaction) {
  if (!opcoes.usuarioId) fail(400, 'Usuário da operação não identificado.');
  let codigos = ids;
  if (opcoes.unitario) {
    const itensLegados = await SolCredito.findAll({ where: { ID_SOLCREDITO: ids }, transaction });
    exigirTodas(ids, itensLegados);
    codigos = [...new Set(itensLegados.map((item) => item.SCR_FK_DOCUMENTO))];
  }
  const docs = await documentosCredito.travarDocumentos(codigos, transaction, opcoes.user);
  const itens = await documentosCredito.itensDosDocumentos(codigos, transaction);
  if (opcoes.unitario && (docs.length !== ids.length || itens.length !== ids.length
    || itens.some((item) => !ids.includes(item.ID_SOLCREDITO)))) {
    fail(409, 'Use a solicitação completa para processar todos os seus itens.');
  }
  conferirDocumentos(docs, itens);
  return { ids: itens.map((item) => item.ID_SOLCREDITO), docs };
}

async function registrarDecisao(docs, situacao, opcoes, transaction) {
  const motivo = situacao === 'REJEITADA' ? observacaoDe(opcoes.motivo) : null;
  for (const doc of docs) {
    doc.SCD_SITUACAO = situacao;
    if (situacao !== 'CANCELADA') {
      doc.SCD_FK_DECISOR = opcoes.usuarioId;
      doc.SCD_DECIDIDA_EM = new Date();
      doc.SCD_MOTIVO = motivo;
    }
    await doc.save({ transaction });
  }
}

async function autorizar(ids, opcoes = {}) {
  const selecionadas = idsDe(ids);
  return transacaoDeSolicitacoes(async (transaction) => {
    const { ids: lista, docs } = await lerOperacao(selecionadas, opcoes, transaction);
    const travadas = await travarSolicitacoes(lista, transaction);
    exigirTodas(lista, travadas);
    for (const row of travadas) {
      if (row.SCR_SITUACAO !== 'ABERTA') fail(409, 'Só uma solicitação aberta pode ser autorizada.');
      row.SCR_SITUACAO = 'AUTORIZADA';
      await row.save({ transaction });
    }
    await registrarDecisao(docs, 'AUTORIZADA', opcoes, transaction);
    await historico.registrarDocumentos(FATOS.CREDITO_AUTORIZADO, docs, travadas, opcoes.usuarioId, transaction);
    await notificacoes.registrar(docs, transaction);
    return docs.length;
  });
}

async function rejeitar(ids, opcoes = {}) {
  const selecionadas = idsDe(ids);
  return transacaoDeSolicitacoes(async (transaction) => {
    const { ids: lista, docs } = await lerOperacao(selecionadas, opcoes, transaction);
    const lidas = await SolCredito.findAll({
      where: { ID_SOLCREDITO: lista },
      attributes: ['SCR_FK_ASSOCIADO'],
      transaction,
    });
    exigirTodas(lista, lidas);
    await bloquearLancamentos(lidas.map((row) => row.SCR_FK_ASSOCIADO), transaction);
    const rows = await travarSolicitacoes(lista, transaction);
    exigirTodas(lista, rows);
    for (const row of rows) {
      if (row.SCR_SITUACAO !== 'ABERTA') fail(409, 'Só uma solicitação aberta pode ser rejeitada.');
      await liberarReserva(row.ID_SOLCREDITO, transaction);
      row.SCR_SITUACAO = 'REJEITADA';
      await row.save({ transaction });
    }
    await registrarDecisao(docs, 'REJEITADA', opcoes, transaction);
    await historico.registrarDocumentos(FATOS.CREDITO_REJEITADO, docs, rows, opcoes.usuarioId, transaction);
    await notificacoes.registrar(docs, transaction);
    return docs.length;
  });
}

async function reabrir(ids, opcoes = {}) {
  const selecionadas = idsDe(ids);
  return transacaoDeSolicitacoes(async (transaction) => {
    const { ids: lista, docs } = await lerOperacao(selecionadas, opcoes, transaction);
    if (docs.some((doc) => !doc.SCD_LEGADO)) {
      fail(409, 'Documentos novos autorizados são corrigidos por cancelamento, sem reabertura.');
    }
    const rows = await travarSolicitacoes(lista, transaction);
    exigirTodas(lista, rows);
    for (const row of rows) {
      if (row.SCR_SITUACAO !== 'AUTORIZADA') fail(409, 'Só uma solicitação autorizada pode voltar a aberta.');
      row.SCR_SITUACAO = 'ABERTA';
      await row.save({ transaction });
    }
    for (const doc of docs) {
      doc.SCD_SITUACAO = 'ABERTA';
      await doc.save({ transaction });
    }
    return docs.length;
  });
}

async function cancelar(ids, opcoes = {}) {
  const selecionadas = idsDe(ids);
  return transacaoDeSolicitacoes(async (transaction) => {
    const { ids: lista, docs } = await lerOperacao(selecionadas, opcoes, transaction);
    const lidas = await SolCredito.findAll({
      where: { ID_SOLCREDITO: lista },
      attributes: ['SCR_FK_ASSOCIADO'],
      transaction,
    });
    exigirTodas(lista, lidas);
    await bloquearLancamentos(lidas.map((row) => row.SCR_FK_ASSOCIADO), transaction);
    const rows = await travarSolicitacoes(lista, transaction);
    exigirTodas(lista, rows);
    for (const row of rows) await cancelarSolicitacao(row, transaction);
    await registrarDecisao(docs, 'CANCELADA', opcoes, transaction);
    return docs.length;
  });
}

async function conferirReserva(row, transaction, origens) {
  const usos = await UsoCredito.findAll({
    where: { UCS_FK_SOLCREDITO: row.ID_SOLCREDITO, UCS_SITUACAO: 'RESERVADO' },
    transaction,
  });
  const soma = usos.reduce((total, uso) => total + paraCentavos(uso.UCS_VALOR), 0);
  if (soma !== paraCentavos(row.SCR_VALOR)) {
    fail(409, 'A reserva desta solicitação não confere com o valor. A baixa foi interrompida.');
  }
  if (origens) {
    for (const uso of usos) {
      if (origens.get(uso.UCS_FK_LANCREDITO)?.LCR_FK_ASSOCIADO !== row.SCR_FK_ASSOCIADO || paraCentavos(uso.UCS_VALOR) <= 0) {
        fail(409, 'Uma reserva não corresponde ao associado ou ao lançamento original.');
      }
    }
  }
  return { usos, soma };
}

async function conferirCapacidade(ids, origens, transaction) {
  if (!ids.size) return;
  const usos = await UsoCredito.findAll({
    where: { UCS_FK_LANCREDITO: [...ids], UCS_SITUACAO: USO_SALDO }, transaction,
  });
  const comprometido = new Map();
  for (const uso of usos) {
    const id = uso.UCS_FK_LANCREDITO;
    comprometido.set(id, (comprometido.get(id) || 0) + paraCentavos(uso.UCS_VALOR));
  }
  for (const id of ids) {
    if (comprometido.get(id) > paraCentavos(creditoDe(origens.get(id)))) {
      fail(409, 'O valor comprometido excede o crédito de um lançamento de origem.');
    }
  }
}

function conferirDocumentos(docs, itens) {
  const porId = new Map(docs.map((doc) => [doc.ID_SOLCREDITO_DOC, doc]));
  const totais = new Map();
  for (const item of itens) {
    const doc = porId.get(item.SCR_FK_DOCUMENTO);
    if (!doc || item.SCR_SITUACAO !== doc.SCD_SITUACAO || item.SCR_FK_BAIXA !== doc.SCD_FK_BAIXA
      || item.SCR_FK_CHEFESESSAO !== doc.SCD_FK_CHEFE || item.SCR_FK_ATIVIDADE !== doc.SCD_FK_ATIVIDADE) {
      fail(409, 'Os itens estão inconsistentes com o cabeçalho da solicitação.');
    }
    totais.set(item.SCR_FK_DOCUMENTO, (totais.get(item.SCR_FK_DOCUMENTO) || 0) + paraCentavos(item.SCR_VALOR));
  }
  if (docs.some((doc) => totais.get(doc.ID_SOLCREDITO_DOC) !== paraCentavos(doc.SCD_VALOR))) {
    fail(409, 'O total da solicitação não confere com seus itens.');
  }
}

async function baixar({ solicitacaoIds, data, observacao, usuarioId, unitario = false, user }) {
  const selecionadas = idsDe(solicitacaoIds);
  const quando = dataDe(data, todayISO());
  const texto = observacaoDe(observacao);
  if (!usuarioId) fail(400, 'Usuário da operação não identificado.');
  const baixa = await transacaoDeSolicitacoes(async (transaction) => {
    const { ids, docs } = await lerOperacao(selecionadas, { unitario, usuarioId, user }, transaction);
    if (docs.some((doc) => doc.SCD_SITUACAO !== 'AUTORIZADA' || doc.SCD_FK_BAIXA)) {
      fail(409, 'Só solicitações autorizadas e ainda não baixadas entram na transferência.');
    }
    const previa = await SolCredito.findAll({
      where: { ID_SOLCREDITO: ids },
      attributes: ['ID_SOLCREDITO', 'SCR_FK_ASSOCIADO', 'SCR_FK_CHEFESESSAO', 'SCR_SITUACAO'],
      transaction,
    });
    exigirTodas(ids, previa);
    const chefes = new Set(previa.map((row) => row.SCR_FK_CHEFESESSAO));
    if (chefes.size !== 1) fail(409, 'Uma baixa transfere recursos para um único chefe de seção.');
    const lancamentos = await bloquearLancamentos(previa.map((row) => row.SCR_FK_ASSOCIADO), transaction);
    const origens = new Map(lancamentos.map((row) => [row.ID_LANCREDITO, row]));
    const idsOrigem = new Set();
    const rows = await travarSolicitacoes(ids, transaction);
    exigirTodas(ids, rows);
    const reservasPorItem = new Map();
    let centavos = 0;
    for (const row of rows) {
      if (row.SCR_SITUACAO !== 'AUTORIZADA') {
        fail(409, 'Só solicitações autorizadas e ainda não baixadas entram na transferência.');
      }
      if (row.SCR_FK_BAIXA) fail(409, 'Uma das solicitações já pertence a uma baixa.');
      const { usos, soma } = await conferirReserva(row, transaction, origens);
      for (const uso of usos) idsOrigem.add(uso.UCS_FK_LANCREDITO);
      reservasPorItem.set(row.ID_SOLCREDITO, soma);
      centavos += soma;
    }
    await conferirCapacidade(idsOrigem, origens, transaction);
    if (centavos > 999999999999) fail(400, 'O total excede o limite da baixa.');
    const associados = [...new Set(rows.map((row) => row.SCR_FK_ASSOCIADO))];
    const saldosComReservas = await mapaSaldos(associados, transaction);
    // A carteira já desconta as reservas. Em cada recibo, exclui apenas a do próprio item.
    const saldosAntes = new Map(rows.map((row) => [
      row.ID_SOLCREDITO,
      deCentavos(paraCentavos(saldosComReservas.get(row.SCR_FK_ASSOCIADO)) + reservasPorItem.get(row.ID_SOLCREDITO)),
    ]));
    const criada = await BaixaCredito.create({
      BXC_DATA: quando,
      BXC_FK_USUARIO: usuarioId,
      BXC_FK_CHEFE: rows[0].SCR_FK_CHEFESESSAO,
      BXC_VALOR_TOTAL: deCentavos(centavos),
      BXC_OBSERVACAO: texto,
      BXC_SITUACAO: 'EFETIVADA',
      BXC_TIPO: 'BAIXA',
      BXC_CRIADO_EM: new Date(),
    }, { transaction });
    await UsoCredito.update(
      { UCS_SITUACAO: 'CONSUMIDO' },
      { where: { UCS_FK_SOLCREDITO: ids, UCS_SITUACAO: 'RESERVADO' }, transaction },
    );
    for (const row of rows) {
      row.SCR_SITUACAO = 'BAIXADA';
      row.SCR_FK_BAIXA = criada.ID_BAIXACREDITO;
      await row.save({ transaction });
    }
    for (const doc of docs) {
      doc.SCD_SITUACAO = 'BAIXADA';
      doc.SCD_FK_BAIXA = criada.ID_BAIXACREDITO;
      await doc.save({ transaction });
    }
    const saldosDepois = await mapaSaldos(associados, transaction);
    await registrarRecibos({ baixa: criada, itens: rows, saldosAntes, saldosDepois, transaction });
    await historico.registrarDocumentos(FATOS.BAIXA_CREDITO, docs, rows, usuarioId, transaction, { baixa: criada });
    await notificacoes.registrar(docs, transaction);
    await require('./prestacaoContasEventos').depoisDoCredito(docs, usuarioId, 'Baixa', criada.ID_BAIXACREDITO, transaction);
    return criada;
  });
  return detalhar(baixa.ID_BAIXACREDITO, user);
}

async function estornarBaixa(baixaId, opcoes, transaction) {
  const baixa = await BaixaCredito.findOne({
    where: { ID_BAIXACREDITO: baixaId, ...escopoDaBaixa(opcoes.user) },
    transaction, lock: transaction.LOCK.UPDATE,
  });
  if (!baixa) fail(404, 'Baixa não encontrada.');
  if (baixa.BXC_TIPO !== 'BAIXA' || baixa.BXC_SITUACAO !== 'EFETIVADA') {
    fail(409, 'Só uma baixa efetivada pode ser estornada.');
  }
  const todos = await SolCreditoDoc.findAll({
    where: { SCD_FK_BAIXA: baixaId }, order: [['ID_SOLCREDITO_DOC', 'ASC']],
    transaction, lock: transaction.LOCK.UPDATE,
  });
  const itensDaBaixa = await SolCredito.findAll({ where: { SCR_FK_BAIXA: baixaId }, transaction });
  conferirDocumentos(todos, itensDaBaixa);
  const totalOriginal = todos.reduce((soma, doc) => soma + paraCentavos(doc.SCD_VALOR), 0);
  if (totalOriginal !== paraCentavos(baixa.BXC_VALOR_TOTAL)
    || todos.some((doc) => doc.SCD_FK_CHEFE !== baixa.BXC_FK_CHEFE
      || !['BAIXADA', 'ESTORNADA'].includes(doc.SCD_SITUACAO))) {
    fail(409, 'Os documentos divergem da transferência original.');
  }
  const pendentes = todos.filter((doc) => doc.SCD_SITUACAO === 'BAIXADA');
  const docs = opcoes.documentoIds
    ? pendentes.filter((doc) => opcoes.documentoIds.includes(doc.ID_SOLCREDITO_DOC)) : pendentes;
  if (!docs.length || (opcoes.documentoIds && docs.length !== opcoes.documentoIds.length)) {
    fail(409, 'A solicitação vinculada não está baixada ou já foi estornada.');
  }
  const selecionados = new Set(docs.map((doc) => doc.ID_SOLCREDITO_DOC));
  const itens = itensDaBaixa.filter((item) => selecionados.has(item.SCR_FK_DOCUMENTO));
  const origens = new Map((await bloquearLancamentos(itens.map((item) => item.SCR_FK_ASSOCIADO), transaction))
    .map((row) => [row.ID_LANCREDITO, row]));
  const usos = await UsoCredito.findAll({
    where: { UCS_FK_SOLCREDITO: itens.map((item) => item.ID_SOLCREDITO), UCS_SITUACAO: USO_SALDO },
    transaction,
  });
  const usosPorItem = new Map();
  for (const uso of usos) {
    const id = uso.UCS_FK_SOLCREDITO;
    if (!usosPorItem.has(id)) usosPorItem.set(id, []);
    usosPorItem.get(id).push(uso);
  }
  for (const item of itens) {
    const parcelas = usosPorItem.get(item.ID_SOLCREDITO) || [];
    const total = parcelas.reduce((soma, uso) => soma + paraCentavos(uso.UCS_VALOR), 0);
    if (!parcelas.length || total !== paraCentavos(item.SCR_VALOR) || parcelas.some((uso) =>
      uso.UCS_SITUACAO !== 'CONSUMIDO' || paraCentavos(uso.UCS_VALOR) <= 0
      || origens.get(uso.UCS_FK_LANCREDITO)?.LCR_FK_ASSOCIADO !== item.SCR_FK_ASSOCIADO)) {
      fail(409, 'Os créditos consumidos divergem dos itens ou dos lançamentos originais.');
    }
  }
  const estorno = await BaixaCredito.create({
    BXC_DATA: todayISO(),
    BXC_FK_USUARIO: opcoes.usuarioId,
    BXC_FK_CHEFE: baixa.BXC_FK_CHEFE,
    BXC_VALOR_TOTAL: deCentavos(docs.reduce((soma, doc) => soma + paraCentavos(doc.SCD_VALOR), 0)),
    BXC_OBSERVACAO: opcoes.observacao || null,
    BXC_SITUACAO: 'EFETIVADA',
    BXC_TIPO: 'ESTORNO',
    BXC_FK_BAIXA_ORIGEM: baixaId,
    BXC_CRIADO_EM: opcoes.agora || new Date(),
  }, { transaction });
  await UsoCredito.bulkCreate(usos.map((uso) => ({
    UCS_FK_SOLCREDITO: uso.UCS_FK_SOLCREDITO,
    UCS_FK_LANCREDITO: uso.UCS_FK_LANCREDITO,
    UCS_VALOR: deCentavos(-paraCentavos(uso.UCS_VALOR)),
    UCS_SITUACAO: 'ESTORNO',
    UCS_FK_USO_ORIGEM: uso.ID_USOCREDITO,
  })), { transaction });
  await documentosCredito.situar(docs, itens, 'ESTORNADA', transaction, {
    SCD_FK_ESTORNO: estorno.ID_BAIXACREDITO,
    SCD_CANCELADA_COM_ATIVIDADE: Boolean(opcoes.documentoIds),
  });
  if (pendentes.length === docs.length) {
    await baixa.update({ BXC_SITUACAO: 'ESTORNADA' }, { transaction });
  }
  await historico.registrarDocumentos(FATOS.CREDITO_ESTORNADO, docs, itens, opcoes.usuarioId, transaction, {
    baixa, estorno, cancelamento: Boolean(opcoes.documentoIds),
  });
  if (!opcoes.documentoIds) {
    await require('./prestacaoContasEventos').depoisDoCredito(docs, opcoes.usuarioId, 'Estorno', estorno.ID_BAIXACREDITO, transaction);
  }
  return estorno;
}

async function estornar({ baixaId, observacao, usuarioId, user }) {
  const texto = observacaoDe(observacao);
  if (!usuarioId) fail(400, 'Usuário da operação não identificado.');
  const estorno = await transacaoDeSolicitacoes((transaction) =>
    estornarBaixa(baixaId, { observacao: texto, usuarioId, user }, transaction));
  return detalhar(estorno.ID_BAIXACREDITO, user);
}

async function tratarCancelamentoAtividade(atividade, usuarioId, agora, transaction) {
  const atividadeId = atividade.ID_ATIVIDADE;
  const docs = await SolCreditoDoc.findAll({
    where: { SCD_FK_ATIVIDADE: atividadeId },
    order: [['ID_SOLCREDITO_DOC', 'ASC']], transaction, lock: transaction.LOCK.UPDATE,
  });
  if (docs.some((doc) => !['ABERTA', 'REJEITADA', 'AUTORIZADA', 'BAIXADA', 'CANCELADA', 'ESTORNADA'].includes(doc.SCD_SITUACAO))) {
    fail(409, 'Há uma solicitação vinculada com situação inválida.');
  }
  const cancelarDocs = docs.filter((doc) => ['ABERTA', 'AUTORIZADA'].includes(doc.SCD_SITUACAO));
  const todosItens = await documentosCredito.itensDosDocumentos(docs.map((doc) => doc.ID_SOLCREDITO_DOC), transaction);
  const idsCancelados = new Set(cancelarDocs.map((doc) => doc.ID_SOLCREDITO_DOC));
  const itens = todosItens.filter((item) => idsCancelados.has(item.SCR_FK_DOCUMENTO));
  conferirDocumentos(cancelarDocs, itens);
  await bloquearLancamentos(itens.map((item) => item.SCR_FK_ASSOCIADO), transaction);
  const consumidos = await UsoCredito.count({
    where: { UCS_FK_SOLCREDITO: itens.map((item) => item.ID_SOLCREDITO), UCS_SITUACAO: 'CONSUMIDO' }, transaction,
  });
  if (consumidos || cancelarDocs.some((doc) => doc.SCD_FK_BAIXA)) {
    fail(409, 'Uma solicitação pendente contém efeitos de baixa.');
  }
  for (const item of itens) await liberarReserva(item.ID_SOLCREDITO, transaction);
  await documentosCredito.situar(cancelarDocs, itens, 'CANCELADA', transaction, { SCD_CANCELADA_COM_ATIVIDADE: true });
  await historico.registrarCancelamento(atividade, todosItens, usuarioId, agora, transaction);

  const porBaixa = new Map();
  for (const doc of docs) {
    if (doc.SCD_SITUACAO !== 'BAIXADA') continue;
    const baixaId = doc.SCD_FK_BAIXA;
    if (!baixaId) fail(409, 'Uma solicitação baixada não possui transferência original.');
    if (!porBaixa.has(baixaId)) porBaixa.set(baixaId, []);
    porBaixa.get(baixaId).push(doc.ID_SOLCREDITO_DOC);
  }
  for (const [baixaId, documentoIds] of porBaixa) {
    await estornarBaixa(baixaId, { documentoIds, usuarioId, agora }, transaction);
  }
}

function periodo(where, campo, de, ate) {
  const intervalo = {};
  if (de) intervalo[Op.gte] = dataDe(de);
  if (ate) intervalo[Op.lte] = dataDe(ate);
  if (Object.keys(intervalo).length) where[campo] = intervalo;
}

async function listarSolicitacoes(query, user) {
  const situacao = String(query.situacao || 'AUTORIZADA');
  if (!['ABERTA', 'AUTORIZADA'].includes(situacao)) fail(400, 'Situação de consulta inválida.');
  const where = { ...(user && whereDoEscopo(user, query, documentosCredito.colunasEscopo)), SCR_SITUACAO: situacao };
  periodo(where, 'SCR_DATA', query.de, query.ate);
  if (query.atividadeId) where.SCR_FK_ATIVIDADE = Number(query.atividadeId);
  if (query.associadoId) where.SCR_FK_ASSOCIADO = Number(query.associadoId);
  if (query.chefeId) where.SCR_FK_CHEFESESSAO = Number(query.chefeId);
  const rows = await SolCredito.findAll({
    where,
    include: solicitacaoInclude,
    order: [['SCR_DATA', 'ASC'], ['ID_SOLCREDITO', 'ASC']],
  });
  return rows.map(mapSolicitacaoBaixa);
}

function mapSolicitacaoBaixa(row) {
  return {
    id: row.ID_SOLCREDITO,
    chefeId: row.SCR_FK_CHEFESESSAO,
    chefeNome: row.Chefe ? row.Chefe.ASS_NOME : '',
    associadoId: row.SCR_FK_ASSOCIADO,
    associadoNome: row.Beneficiario ? row.Beneficiario.ASS_NOME : '',
    atividadeId: row.SCR_FK_ATIVIDADE,
    atividadeDescricao: row.Atividade ? row.Atividade.ATI_DESCRICAO : '',
    sessaoNome: row.Atividade && row.Atividade.Sessao ? row.Atividade.Sessao.SES_NOME : '',
    data: dateOnly(row.SCR_DATA),
    valor: money(row.SCR_VALOR),
    situacao: row.SCR_SITUACAO,
    observacao: row.SCR_OBSERVACAO || '',
  };
}

function escopoDaBaixa(user, query) {
  if (!user) return {};
  const { ramoId, secaoId } = filtrosDoEscopo(user, query);
  const condicoes = [
    ramoId !== null && `sec."SES_FK_RAMO" = ${sequelize.escape(ramoId)}`,
    secaoId !== null && `a."ATI_FK_SESSAO" = ${sequelize.escape(secaoId)}`,
  ].filter(Boolean);
  if (!condicoes.length) return {};
  const itensDaBaixa = `
    FROM "SOLCREDITO" i
    LEFT JOIN "ATIVIDADE" a ON a."ID_ATIVIDADE" = i."SCR_FK_ATIVIDADE"
    LEFT JOIN "SESSAO" sec ON sec."ID_SESSAO" = a."ATI_FK_SESSAO"
    LEFT JOIN "SOLCREDITO_DOC" d ON d."ID_SOLCREDITO_DOC" = i."SCR_FK_DOCUMENTO"
    WHERE i."SCR_FK_BAIXA" = COALESCE("BaixaCredito"."BXC_FK_BAIXA_ORIGEM", "BaixaCredito"."ID_BAIXACREDITO")
      AND ("BaixaCredito"."BXC_TIPO" <> 'ESTORNO' OR d."SCD_FK_ESTORNO" = "BaixaCredito"."ID_BAIXACREDITO"
        OR NOT EXISTS (SELECT 1 FROM "SOLCREDITO_DOC" e WHERE e."SCD_FK_ESTORNO" = "BaixaCredito"."ID_BAIXACREDITO"))
  `;
  return { [Op.and]: [
    sequelize.literal(`EXISTS (SELECT 1 ${itensDaBaixa})`),
    sequelize.literal(`NOT EXISTS (SELECT 1 ${itensDaBaixa} AND (${condicoes.join(' AND ')}) IS NOT TRUE)`),
  ] };
}

async function listarBaixas(query, user) {
  const where = escopoDaBaixa(user, query);
  periodo(where, 'BXC_DATA', query.de, query.ate);
  if (query.chefeId) where.BXC_FK_CHEFE = Number(query.chefeId);
  const include = [
    { model: Associado, as: 'Chefe', attributes: ['ASS_NOME'] },
    { model: Usuario, attributes: ['USU_NOME'] },
  ];
  if (query.atividadeId || query.associadoId) {
    const solWhere = {};
    if (query.atividadeId) solWhere.SCR_FK_ATIVIDADE = Number(query.atividadeId);
    if (query.associadoId) solWhere.SCR_FK_ASSOCIADO = Number(query.associadoId);
    include.push({ model: SolCredito, attributes: ['ID_SOLCREDITO'], where: solWhere, required: true });
  }
  const rows = await BaixaCredito.findAll({
    where,
    include,
    order: [['BXC_DATA', 'DESC'], ['ID_BAIXACREDITO', 'DESC']],
  });
  const vistos = new Set();
  return rows.filter((row) => {
    if (vistos.has(row.ID_BAIXACREDITO)) return false;
    vistos.add(row.ID_BAIXACREDITO);
    return true;
  }).map((row) => ({
    id: row.ID_BAIXACREDITO,
    data: dateOnly(row.BXC_DATA),
    criadoEm: row.BXC_CRIADO_EM,
    tipo: row.BXC_TIPO,
    situacao: row.BXC_SITUACAO,
    valorTotal: money(row.BXC_VALOR_TOTAL),
    observacao: row.BXC_OBSERVACAO || '',
    chefeNome: row.Chefe ? row.Chefe.ASS_NOME : '',
    usuarioNome: row.Usuario ? row.Usuario.USU_NOME : '',
    origemId: row.BXC_FK_BAIXA_ORIGEM,
  }));
}

async function detalhar(id, user) {
  const baixa = await BaixaCredito.findOne({
    where: { ID_BAIXACREDITO: id, ...escopoDaBaixa(user) },
    include: [
      { model: Associado, as: 'Chefe', attributes: ['ASS_NOME'] },
      { model: Usuario, attributes: ['USU_NOME'] },
    ],
  });
  if (!baixa) fail(404, 'Baixa não encontrada.');
  const origemId = baixa.BXC_TIPO === 'ESTORNO' ? baixa.BXC_FK_BAIXA_ORIGEM : baixa.ID_BAIXACREDITO;
  const docsEstornados = baixa.BXC_TIPO === 'ESTORNO' ? await SolCreditoDoc.findAll({
    where: { SCD_FK_ESTORNO: id }, attributes: ['ID_SOLCREDITO_DOC'],
  }) : [];
  const sols = await SolCredito.findAll({
    where: { SCR_FK_BAIXA: origemId, ...(docsEstornados.length && {
      SCR_FK_DOCUMENTO: docsEstornados.map((doc) => doc.ID_SOLCREDITO_DOC),
    }) },
    include: [
      ...solicitacaoInclude,
      {
        model: UsoCredito,
        include: [{ model: LanCredito, include: [Evento] }],
      },
    ],
    order: [['ID_SOLCREDITO', 'ASC']],
  });
  return {
    id: baixa.ID_BAIXACREDITO,
    data: dateOnly(baixa.BXC_DATA),
    criadoEm: baixa.BXC_CRIADO_EM,
    tipo: baixa.BXC_TIPO,
    situacao: baixa.BXC_SITUACAO,
    valorTotal: money(baixa.BXC_VALOR_TOTAL),
    observacao: baixa.BXC_OBSERVACAO || '',
    chefeNome: baixa.Chefe ? baixa.Chefe.ASS_NOME : '',
    usuarioNome: baixa.Usuario ? baixa.Usuario.USU_NOME : '',
    origemId: baixa.BXC_FK_BAIXA_ORIGEM,
    solicitacoes: sols.map((row) => ({
      ...mapSolicitacaoBaixa(row),
      usos: (row.UsoCreditos || []).map((uso) => ({
          id: uso.ID_USOCREDITO,
          usoOrigemId: uso.UCS_FK_USO_ORIGEM,
          lancamentoId: uso.UCS_FK_LANCREDITO,
          evento: uso.LanCredito && uso.LanCredito.Evento ? uso.LanCredito.Evento.EVE_DESCRICAO : '',
          valor: money(uso.UCS_VALOR),
          situacao: uso.UCS_SITUACAO,
        })),
    })),
  };
}

module.exports = {
  autorizar,
  rejeitar,
  reabrir,
  cancelar,
  baixar,
  estornar,
  tratarCancelamentoAtividade,
  listarSolicitacoes,
  listarBaixas,
  detalhar,
};
