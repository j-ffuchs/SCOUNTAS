const { Op } = require('sequelize');
const {
  SolCreditoDoc, SolCredito, Associado, Atividade, Categoria, Sessao, Ramo,
  Responsavel, BaixaCredito, Usuario, UsoCredito, LanCredito, Evento,
} = require('../models');
const { fail } = require('./httpError');
const { whereDoEscopo, filtrosDoEscopo, validarVinculo, incluirSecaoComRamo, vinculoDaSecao } = require('./userAccessScope');
const historico = require('./historicoAssociadoService');
const { OPERACOES, registrarUmaVez } = require('./idempotenciaCredito');
const {
  todayISO, dateOnly, money, paraCentavos, deCentavos, mapaSaldos,
  atividadesDaSessao, bloquearLancamentos, reservarCredito, liberarReserva, SITUACOES_OCUPAM, transacaoDeSolicitacoes,
} = require('./creditoService');

const MAX_CENTAVOS = 999999999999;
const colunasEscopo = { ramoId: '$Chefe.Sessao.SES_FK_RAMO$', secaoId: '$Chefe.ASS_FK_SESSAO$' };
const chefeComSecao = { model: Associado, as: 'Chefe', include: [{ model: Sessao, as: 'Sessao', include: [Ramo] }] };
const atividadeComSecao = { model: Atividade, include: [{ model: Sessao, as: 'Sessao', include: [Ramo] }] };
const itemInclude = { model: SolCredito, as: 'Itens', include: [{ model: Associado, as: 'Beneficiario' }] };
const baixaInclude = {
  model: BaixaCredito, include: [{ model: Usuario, attributes: ['USU_NOME'] }],
};
const docInclude = [
  chefeComSecao,
  atividadeComSecao,
  { model: Usuario, as: 'Decisor', attributes: ['USU_NOME'] }, baixaInclude,
  { model: BaixaCredito, as: 'Estorno', include: [{ model: Usuario, attributes: ['USU_NOME'] }] },
];

function idOf(value, campo) {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0 || id > 2147483647) fail(400, `${campo} é obrigatório.`);
  return id;
}

function dataDe(value) {
  const data = String(value || '');
  const date = new Date(`${data}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== data) {
    fail(400, 'Data inválida.');
  }
  return data;
}

function observacaoDe(value) {
  const text = String(value || '').trim();
  if (text.length > 2000 || text.includes('\0')) fail(400, 'A observação ou motivo deve ter até 2000 caracteres válidos.');
  return text || null;
}

async function carregarChefe(id, transaction) {
  const chefe = await Associado.findByPk(id, { include: [Categoria, { model: Sessao, include: [Ramo] }], transaction });
  if (chefe?.Categoria?.CAT_NOME !== 'Chefe de Seção') fail(400, 'Selecione um associado com categoria Chefe de Seção.');
  return chefe;
}

function mapChefe(row) {
  return {
    id: row.ID_ASSOCIADO, nome: row.ASS_NOME, inscricao: row.ASS_INSCRICAO_UEB,
    sessaoId: row.ASS_FK_SESSAO, sessaoNome: row.Sessao?.SES_NOME || '', ramoNome: row.Sessao?.Ramo?.RAM_NOME || '',
  };
}

function mapDocumento(doc, detalhar = false) {
  const baixa = doc.BaixaCredito;
  const estorno = doc.Estorno;
  const canceladaEm = doc.SCD_CANCELADA_COM_ATIVIDADE && doc.Atividade?.ATI_CANCELADA_EM;
  const result = {
    id: doc.ID_SOLCREDITO_DOC,
    data: dateOnly(doc.SCD_DATA), chefeId: doc.SCD_FK_CHEFE, chefeNome: doc.Chefe?.ASS_NOME || '',
    chefeInscricao: doc.Chefe?.ASS_INSCRICAO_UEB || '', atividadeId: doc.SCD_FK_ATIVIDADE,
    atividadeDescricao: doc.Atividade?.ATI_DESCRICAO || '', sessaoId: doc.Chefe?.ASS_FK_SESSAO ?? doc.Atividade?.ATI_FK_SESSAO ?? null,
    sessaoNome: doc.Chefe?.Sessao?.SES_NOME || doc.Atividade?.Sessao?.SES_NOME || '',
    ramoNome: doc.Chefe?.Sessao?.Ramo?.RAM_NOME || doc.Atividade?.Sessao?.Ramo?.RAM_NOME || '',
    ramoId: doc.Chefe?.Sessao?.SES_FK_RAMO ?? doc.Atividade?.Sessao?.SES_FK_RAMO ?? null,
    quantidade: doc.Itens.length, valor: money(doc.SCD_VALOR), situacao: doc.SCD_SITUACAO,
    observacao: doc.SCD_OBSERVACAO, baixaId: doc.SCD_FK_BAIXA,
    dataBaixa: dateOnly(baixa?.BXC_DATA), criadaBaixaEm: baixa?.BXC_CRIADO_EM, responsavelBaixa: baixa?.Usuario?.USU_NOME || '',
    decisaoEm: doc.SCD_DECIDIDA_EM, decisor: doc.Decisor?.USU_NOME || '', motivo: doc.SCD_MOTIVO,
    estornoId: estorno?.ID_BAIXACREDITO, dataEstorno: dateOnly(estorno?.BXC_DATA),
    estornadaEm: estorno?.BXC_CRIADO_EM, responsavelEstorno: estorno?.Usuario?.USU_NOME || '',
    observacaoEstorno: estorno?.BXC_OBSERVACAO,
    cancelamentoAtividade: canceladaEm ? {
      em: canceladaEm, usuarioId: doc.Atividade.ATI_FK_CANCELADOR, motivo: doc.Atividade.ATI_MOTIVO_CANCELAMENTO,
    } : null,
  };
  if (detalhar) {
    result.itens = doc.Itens.map((item) => ({
      id: item.ID_SOLCREDITO, associadoId: item.SCR_FK_ASSOCIADO, nome: item.Beneficiario?.ASS_NOME || '',
      inscricao: item.Beneficiario?.ASS_INSCRICAO_UEB || '', valor: money(item.SCR_VALOR),
      usos: (item.UsoCreditos || []).map((uso) => ({
        id: uso.ID_USOCREDITO, lancamentoId: uso.UCS_FK_LANCREDITO, valor: money(uso.UCS_VALOR),
        situacao: uso.UCS_SITUACAO, evento: uso.LanCredito?.Evento?.EVE_DESCRICAO || (uso.LanCredito?.LCR_FK_PRESTACAO_ATIVIDADE
          ? `Resultado da prestação de atividade nº ${uso.LanCredito.LCR_FK_PRESTACAO_ATIVIDADE}` : ''),
        usoOrigemId: uso.UCS_FK_USO_ORIGEM,
      })),
    }));
  }
  return result;
}

function validarChefe(user, chefeId) {
  if (user?.categoria === 'Chefe de Seção' && chefeId !== user.associadoId) {
    fail(403, 'Você só pode acessar documentos em seu nome.');
  }
}

async function responsavelDe(user, transaction) {
  if (user?.perfil !== 'RESPONSAVEL') return null;
  const responsavel = await Responsavel.findOne({ where: { RES_INSCRICAO_UEB: user.login }, transaction });
  return responsavel?.ID_RESPONSAVEL ?? 0;
}

const permiteItens = (itens, responsavel) => responsavel === null ||
  itens.every((item) => item.Beneficiario?.ASS_FK_RESPONSAVEL === responsavel);

async function listar(query, user, { financeiro = false } = {}) {
  const where = whereDoEscopo(user, query, colunasEscopo);
  if (financeiro) {
    const situacao = query.situacao || 'AUTORIZADA';
    if (!['ABERTA', 'AUTORIZADA', 'BAIXADA', 'ESTORNADA', 'CANCELADA', 'HISTORICO'].includes(situacao)) fail(400, 'Situação de consulta inválida.');
    where.SCD_SITUACAO = situacao === 'HISTORICO' ? ['BAIXADA', 'ESTORNADA'] : situacao;
  } else if (user?.categoria === 'Chefe de Seção') {
    where.SCD_FK_CHEFE = user.associadoId || 0;
  }
  if (query.chefeId) {
    const chefeId = idOf(query.chefeId, 'Chefe de seção');
    if (!financeiro) validarChefe(user, chefeId);
    where.SCD_FK_CHEFE = chefeId;
  }
  if (query.atividadeId) where.SCD_FK_ATIVIDADE = idOf(query.atividadeId, 'Atividade');
  if (query.de || query.ate) {
    const data = {};
    if (query.de) data[Op.gte] = dataDe(query.de);
    if (query.ate) data[Op.lte] = dataDe(query.ate);
    const campo = financeiro && ['BAIXADA', 'ESTORNADA', 'HISTORICO'].includes(query.situacao) ? '$BaixaCredito.BXC_DATA$' : 'SCD_DATA';
    where[campo] = data;
  }
  const associadoId = query.associadoId ? idOf(query.associadoId, 'Associado') : null;
  const responsavel = financeiro ? null : await responsavelDe(user);
  const docs = await SolCreditoDoc.findAll({
    where, include: [...docInclude, itemInclude], order: [['SCD_DATA', 'DESC'], ['ID_SOLCREDITO_DOC', 'DESC']],
  });
  await carregarEstornosLegados(docs);
  return docs.filter((doc) => permiteItens(doc.Itens, responsavel)
    && (!associadoId || doc.Itens.some((item) => item.SCR_FK_ASSOCIADO === associadoId))).map((doc) => mapDocumento(doc));
}

async function detalhar(id, user, financeiro = false) {
  const doc = await SolCreditoDoc.findOne({
    where: { ID_SOLCREDITO_DOC: idOf(id, 'Código da solicitação'), ...whereDoEscopo(user, {}, colunasEscopo) },
    include: [...docInclude, {
      ...itemInclude,
      include: [...itemInclude.include, { model: UsoCredito, include: [{ model: LanCredito, include: [Evento] }] }],
    }],
    order: [[{ model: SolCredito, as: 'Itens' }, 'ID_SOLCREDITO', 'ASC']],
  });
  if (!doc) fail(404, 'Solicitação não encontrada.');
  if (!financeiro) {
    validarChefe(user, doc.SCD_FK_CHEFE);
    if (!permiteItens(doc.Itens, await responsavelDe(user))) fail(403, 'Solicitação fora dos seus vínculos.');
  }
  await carregarEstornosLegados([doc]);
  return { ...mapDocumento(doc, true), custo: money(doc.Atividade?.ATI_CUSTO_INDIV) };
}

async function carregarEstornosLegados(docs) {
  const legados = docs.filter((doc) => doc.SCD_SITUACAO === 'ESTORNADA' && !doc.SCD_FK_ESTORNO && doc.SCD_FK_BAIXA);
  if (!legados.length) return;
  const estornos = await BaixaCredito.findAll({
    where: { BXC_FK_BAIXA_ORIGEM: legados.map((doc) => doc.SCD_FK_BAIXA), BXC_TIPO: 'ESTORNO', BXC_SITUACAO: 'EFETIVADA' },
    include: baixaInclude.include, order: [['ID_BAIXACREDITO', 'ASC']],
  });
  for (const doc of legados) doc.Estorno = estornos.find((estorno) => estorno.BXC_FK_BAIXA_ORIGEM === doc.SCD_FK_BAIXA);
}

async function resumirParaNotificacoes(ids, transaction) {
  const docs = await SolCreditoDoc.findAll({
    where: { ID_SOLCREDITO_DOC: ids },
    include: [...docInclude, { model: SolCredito, as: 'Itens', attributes: ['ID_SOLCREDITO'] }],
    transaction,
  });
  return docs.map((doc) => mapDocumento(doc));
}

async function itensDosDocumentos(ids, transaction) {
  return SolCredito.findAll({
    where: { SCR_FK_DOCUMENTO: ids }, order: [['ID_SOLCREDITO', 'ASC']], transaction,
  });
}

async function travarDocumentos(ids, transaction, user) {
  const escopo = user ? whereDoEscopo(user, {}, colunasEscopo) : {};
  const docs = await SolCreditoDoc.findAll({
    where: { ID_SOLCREDITO_DOC: ids, ...escopo }, order: [['ID_SOLCREDITO_DOC', 'ASC']], transaction,
    ...(Object.keys(escopo).length && { include: [chefeComSecao] }),
    lock: { level: transaction.LOCK.UPDATE, of: SolCreditoDoc },
  });
  if (docs.length !== ids.length) fail(404, 'Uma das solicitações não foi encontrada.');
  return docs;
}

async function travarAberta(id, user, transaction) {
  const [doc] = await travarDocumentos([idOf(id, 'Código da solicitação')], transaction, user);
  validarChefe(user, doc.SCD_FK_CHEFE);
  if (doc.SCD_SITUACAO !== 'ABERTA') fail(409, 'Só uma solicitação aberta pode ser alterada ou excluída.');
  const itens = await SolCredito.findAll({
    include: itemInclude.include, where: { SCR_FK_DOCUMENTO: doc.ID_SOLCREDITO_DOC }, transaction,
  });
  if (!permiteItens(itens, await responsavelDe(user, transaction))) fail(403, 'Solicitação fora dos seus vínculos.');
  return { doc, itens };
}

function preparar(body) {
  const chefeId = idOf(body?.chefeId, 'Chefe de seção');
  const atividadeId = idOf(body?.atividadeId, 'Atividade');
  const data = dataDe(body.data || todayISO());
  const observacao = observacaoDe(body.observacao);
  if (!Array.isArray(body.itens) || !body.itens.length) fail(400, 'Informe pelo menos um item com valor positivo.');
  const vistos = new Set();
  let total = 0;
  const itens = body.itens.map((item) => {
    const associadoId = idOf(item?.associadoId, 'Associado');
    if (vistos.has(associadoId)) fail(400, 'O mesmo associado aparece mais de uma vez na solicitação.');
    vistos.add(associadoId);
    const valor = paraCentavos(item.valor);
    if (!Number.isSafeInteger(valor) || valor <= 0 || valor > MAX_CENTAVOS) fail(400, 'Informe um valor positivo válido para cada item.');
    total += valor;
    return { associadoId, valor: deCentavos(valor) };
  });
  if (total > MAX_CENTAVOS) fail(400, 'O total excede o limite da solicitação.');
  return { chefeId, atividadeId, data, observacao, total: deCentavos(total), itens };
}

async function documentoDeItem(id) {
  const item = await SolCredito.findByPk(idOf(id, 'Solicitação'), { attributes: ['SCR_FK_DOCUMENTO'] });
  if (!item) fail(404, 'Solicitação não encontrada.');
  return item.SCR_FK_DOCUMENTO;
}

function validarModoUnitario(itens, unitario) {
  if (unitario && itens.length !== 1) fail(409, 'Abra a solicitação completa para alterar ou excluir seus itens.');
}

async function gravar(id, body, user, { unitario = false, chave } = {}) {
  filtrosDoEscopo(user, body ?? {});
  const entrada = preparar(body);
  const { atividadeId, chefeId, data, observacao, total } = entrada;
  validarChefe(user, chefeId);
  const codigo = await transacaoDeSolicitacoes((transaction) => registrarUmaVez({
    chave, contaId: user.id, operacao: OPERACOES.SOLICITACAO, entrada,
  }, transaction, async () => {
    const anterior = id ? await travarAberta(id, user, transaction) : { doc: SolCreditoDoc.build(), itens: [] };
    if (id) validarModoUnitario(anterior.itens, unitario);
    const doc = anterior.doc;
    const chefe = await carregarChefe(chefeId, transaction);
    validarVinculo(user, vinculoDaSecao(chefe.Sessao));
    const atividade = await Atividade.findByPk(atividadeId, {
      include: [incluirSecaoComRamo], transaction, lock: { level: transaction.LOCK.UPDATE, of: Atividade },
    });
    if (atividade && atividade.ATI_SITUACAO !== 'ABERTA') fail(409, 'Não é possível solicitar créditos para uma atividade cancelada.');
    if (!atividade || !await require('./atividadeSecoes').inclui(atividade, chefe.ASS_FK_SESSAO, transaction)) {
      fail(400, 'A atividade deve incluir a seção do chefe.');
    }
    if (doc.SCD_FK_ATIVIDADE !== atividadeId && dateOnly(atividade.ATI_DATA_FIN) < todayISO()) {
      fail(400, 'Só é possível solicitar crédito para atividades em andamento ou futuras.');
    }

    const ids = entrada.itens.map((item) => item.associadoId);
    await bloquearLancamentos([...ids, ...anterior.itens.map((item) => item.SCR_FK_ASSOCIADO)], transaction);
    const associados = await Associado.findAll({ where: { ID_ASSOCIADO: ids }, transaction });
    const porId = new Map(associados.map((associado) => [associado.ID_ASSOCIADO, associado]));
    const responsavel = await responsavelDe(user, transaction);
    for (const idAssociado of ids) {
      const associado = porId.get(idAssociado);
      if (!associado?.ASS_ATIVO || associado.ASS_FK_SESSAO !== chefe.ASS_FK_SESSAO) {
        fail(400, 'Os itens devem pertencer a associados ativos da seção do chefe.');
      }
      if (responsavel !== null && associado.ASS_FK_RESPONSAVEL !== responsavel) fail(403, 'Associado fora dos seus vínculos.');
    }
    const duplicadas = {
      SCR_FK_ATIVIDADE: atividadeId, SCR_FK_ASSOCIADO: ids, SCR_SITUACAO: SITUACOES_OCUPAM,
    };
    if (id) duplicadas.SCR_FK_DOCUMENTO = { [Op.ne]: doc.ID_SOLCREDITO_DOC };
    const jaSolicitada = await SolCredito.findOne({ where: duplicadas, transaction });
    if (jaSolicitada) {
      fail(409, `${porId.get(jaSolicitada.SCR_FK_ASSOCIADO).ASS_NOME} já possui solicitação para esta atividade.`);
    }

    doc.set({ SCD_FK_CHEFE: chefeId, SCD_FK_ATIVIDADE: atividadeId, SCD_DATA: data, SCD_VALOR: total, SCD_OBSERVACAO: observacao });
    await doc.save({ transaction });
    const previos = new Map(anterior.itens.map((item) => [item.SCR_FK_ASSOCIADO, item]));
    for (const item of anterior.itens) {
      if (porId.has(item.SCR_FK_ASSOCIADO)) continue;
      await liberarReserva(item.ID_SOLCREDITO, transaction);
      // Itens removidos de documentos abertos não tiveram consumo. As parcelas liberadas são descartadas com o item.
      await UsoCredito.destroy({ where: { UCS_FK_SOLCREDITO: item.ID_SOLCREDITO, UCS_SITUACAO: 'LIBERADO' }, transaction });
      await item.destroy({ transaction });
    }
    for (const { associadoId, valor } of entrada.itens) {
      const item = previos.get(associadoId) || SolCredito.build({ SCR_FK_ASSOCIADO: associadoId });
      item.set({
        SCR_FK_DOCUMENTO: doc.ID_SOLCREDITO_DOC, SCR_FK_CHEFESESSAO: chefeId, SCR_FK_ATIVIDADE: atividadeId,
        SCR_DATA: data, SCR_VALOR: valor, SCR_SITUACAO: 'ABERTA', SCR_OBSERVACAO: observacao,
      });
      await item.save({ transaction });
      try {
        await reservarCredito({ associadoId, solicitacaoId: item.ID_SOLCREDITO, valor, transaction });
      } catch (error) {
        if (error.status === 400) fail(400, `${porId.get(associadoId).ASS_NOME}: ${error.message}`);
        throw error;
      }
    }
    const novos = entrada.itens.filter((item) => !previos.has(item.associadoId));
    await historico.registrarSolicitacao(doc, novos, chefe, atividade, user.id, transaction, Boolean(id));
    return doc.ID_SOLCREDITO_DOC;
  }));
  return detalhar(codigo, user);
}

async function excluir(id, user, { unitario = false } = {}) {
  await transacaoDeSolicitacoes(async (transaction) => {
    const { doc, itens } = await travarAberta(id, user, transaction);
    validarModoUnitario(itens, unitario);
    await bloquearLancamentos(itens.map((item) => item.SCR_FK_ASSOCIADO), transaction);
    for (const item of itens) await liberarReserva(item.ID_SOLCREDITO, transaction);
    await situar([doc], itens, 'CANCELADA', transaction);
  });
}

async function situar(docs, itens, situacao, transaction, campos = {}) {
  const docIds = docs.map((doc) => doc.ID_SOLCREDITO_DOC);
  const where = { SCR_FK_DOCUMENTO: docIds };
  if (itens.length) await SolCredito.update({ SCR_SITUACAO: situacao }, { where, transaction });
  for (const doc of docs) await doc.update({ ...campos, SCD_SITUACAO: situacao }, { transaction });
}

async function contexto(chefeId, documentoId, user) {
  const id = idOf(chefeId, 'Chefe de seção');
  validarChefe(user, id);
  const chefe = await carregarChefe(id);
  validarVinculo(user, vinculoDaSecao(chefe.Sessao));
  const anterior = documentoId ? await detalhar(documentoId, user) : null;
  if (anterior && anterior.situacao !== 'ABERTA') fail(409, 'Só uma solicitação aberta pode ser editada.');
  const atividades = await atividadesDaSessao(chefe.ASS_FK_SESSAO, { incluirId: anterior?.atividadeId });
  const responsavel = await responsavelDe(user);
  const where = { ASS_FK_SESSAO: chefe.ASS_FK_SESSAO, ASS_ATIVO: true };
  if (responsavel !== null) where.ASS_FK_RESPONSAVEL = responsavel;
  const associados = await Associado.findAll({ where, order: [['ASS_NOME', 'ASC']] });
  const ids = associados.map((item) => item.ID_ASSOCIADO);
  const saldos = await mapaSaldos(ids);
  const reservas = new Map((anterior?.itens || []).map((item) => [
    item.associadoId,
    item.usos.filter((uso) => uso.situacao === 'RESERVADO').reduce((total, uso) => total + paraCentavos(uso.valor), 0),
  ]));
  const criterios = {
    SCR_FK_ATIVIDADE: atividades.map((item) => item.ID_ATIVIDADE), SCR_FK_ASSOCIADO: ids, SCR_SITUACAO: SITUACOES_OCUPAM,
  };
  if (anterior) criterios.SCR_FK_DOCUMENTO = { [Op.ne]: anterior.id };
  const pedidos = await SolCredito.findAll({ where: criterios, attributes: ['SCR_FK_ASSOCIADO', 'SCR_FK_ATIVIDADE'] });
  const solicitadas = new Map();
  for (const pedido of pedidos) {
    const idAssociado = pedido.SCR_FK_ASSOCIADO;
    if (!solicitadas.has(idAssociado)) solicitadas.set(idAssociado, []);
    solicitadas.get(idAssociado).push(pedido.SCR_FK_ATIVIDADE);
  }
  return {
    chefe: mapChefe(chefe),
    atividades: atividades.map((row) => ({
      id: row.ID_ATIVIDADE, descricao: row.ATI_DESCRICAO, dataIni: dateOnly(row.ATI_DATA_INI),
      dataFin: dateOnly(row.ATI_DATA_FIN), custo: money(row.ATI_CUSTO_INDIV),
    })),
    associados: associados.map((row) => ({
      id: row.ID_ASSOCIADO, nome: row.ASS_NOME, inscricao: row.ASS_INSCRICAO_UEB,
      saldo: deCentavos(paraCentavos(saldos.get(row.ID_ASSOCIADO) || 0) + (reservas.get(row.ID_ASSOCIADO) || 0)),
      atividadesSolicitadas: solicitadas.get(row.ID_ASSOCIADO) || [],
    })).filter((row) => row.saldo > 0),
  };
}

module.exports = {
  listar, detalhar, gravar, excluir, contexto, carregarChefe, mapChefe, documentoDeItem,
  travarDocumentos, itensDosDocumentos, situar, observacaoDe, dataDe, idOf,
  resumirParaNotificacoes,
  colunasEscopo, atividadeComSecao, chefeComSecao,
};
