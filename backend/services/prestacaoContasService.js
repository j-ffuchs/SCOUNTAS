const { Op, Transaction } = require('sequelize');
const { createHash } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const {
  sequelize, Atividade, Associado, Categoria, Parametro, PrestacaoContas, PrestacaoCategoria, PrestacaoHistorico,
} = require('../models');
const { transacaoDeSolicitacoes, grupoDoRelatorio } = require('./creditoService');
const { idOf } = require('./solicitacaoService');
const { fail } = require('./httpError');
const politica = require('./prestacaoContasPolitica');
const { filtrosDoEscopo, validarVinculo, listarVinculos, incluirSecaoComRamo, vinculoDaSecao } = require('./userAccessScope');
const {
  decimal, hoje, texto, data, unidades, lista, normalizarParticipantes, normalizarJustificativas, conciliar, apurar,
} = require('./prestacaoContasCalculo');
const { lerItens, normalizarDespesas, normalizarReceitas, gravarItens, normalizarNomeCategoria } = require('./prestacaoContasItens');
const { calcularParticipante, chaveCategoria } = require('../../frontend/src/shared/utils/prestacaoCalculos');
const eventos = require('./prestacaoContasEventos');
const secoesAtividade = require('./atividadeSecoes');
const financeiroAtividade = require('./atividadeFinanceiro');
const { plano: planoFinanceiro } = require('./atividadeRateio');
const { resolverEscopo } = require('./userAccessScope');

const { RASCUNHO, ABERTA, APROVADA, REJEITADA, CANCELADA, situacoes, transicoes } = politica;
const opcoesDestino = {
  positivo: ['Devolução ao grupo escoteiro', 'Destinação à seção', 'Outra finalidade autorizada'],
  negativo: ['Reembolso à chefia', 'Subsídio do grupo', 'Valor assumido pelo responsável', 'Outra forma de regularização'],
};
const novoFinanceiro = { situacao: 'NAO_SE_APLICA', divergencia: 'NAO_SE_APLICA' };
const vazios = { participantes: [], despesas: [], receitas: [], anexos: [], divergencias: [] };
const inclusaoAtividade = [incluirSecaoComRamo];
const transacaoLeitura = (fn) => sequelize.transaction({ isolationLevel: Transaction.ISOLATION_LEVELS.REPEATABLE_READ, readOnly: true }, fn);
const CHAVE_AUTOAPROVACAO = 'PRESTACAO_IMPEDIR_AUTOAPROVACAO';

async function impedeAutoaprovacao(transaction) {
  const row = await Parametro.findOne({ where: { PAR_CHAVE: CHAVE_AUTOAPROVACAO }, transaction });
  return row?.PAR_VALOR === 'true';
}

function cabecalho(atividade, responsavel) {
  return {
    atividade: atividade.ATI_DESCRICAO, ramoId: atividade.Sessao.SES_FK_RAMO, ramo: atividade.Sessao.Ramo.RAM_NOME,
    secao: atividade.Sessao.SES_NOME, inicio: atividade.ATI_DATA_INI, fim: atividade.ATI_DATA_FIN, responsavel,
  };
}

async function carregarAtividade(id, transaction, lock = false) {
  const atividade = await Atividade.findByPk(id, {
    transaction, include: inclusaoAtividade,
    ...(lock && { lock: { level: transaction.LOCK.UPDATE, of: Atividade } }),
  });
  if (!atividade) fail(404, 'Atividade não encontrada.');
  atividade.secoes = await secoesAtividade.listar([atividade.ID_ATIVIDADE], transaction);
  return atividade;
}

function exigirAtiva(atividade) {
  if (atividade.ATI_SITUACAO === 'CANCELADA') fail(409, 'A atividade foi cancelada.');
}

function validarAtividade(user, atividade) {
  const escopo = resolverEscopo(user);
  if (escopo.valido && atividade.secoes?.some((s) => s.id === escopo.secaoId && s.ramoId === escopo.ramoId)) return;
  validarVinculo(user, vinculoDaSecao(atividade.Sessao), 404, 'Atividade não encontrada.');
}

async function porVinculo(user, filtros, coluna, transaction) {
  const ids = await secoesAtividade.atividades(filtrosDoEscopo(user, filtros), transaction);
  return ids ? { [coluna]: ids } : {};
}

function resumoDoc(doc, user, atividadeCancelada, bloquearAutoaprovacao) {
  const acoes = politica.acoes(user, doc, atividadeCancelada);
  if (bloquearAutoaprovacao && doc.PCO_FK_RESPONSAVEL === user.id) acoes.aprovar = false;
  const verDivergencias = politica.podeRevisar(user) || doc.secoes?.length < 2 || user.sessaoId === doc.PCO_FK_SESSAO;
  return {
    id: doc.ID_PRESTACAOCONTAS, numero: String(doc.ID_PRESTACAOCONTAS).padStart(6, '0'),
    atividadeId: doc.PCO_FK_ATIVIDADE, secaoId: doc.PCO_FK_SESSAO, responsavelId: doc.PCO_FK_RESPONSAVEL,
    data: doc.PCO_DATA, ...doc.PCO_CABECALHO, valorIndividual: unidades(doc.PCO_VALOR_INDIVIDUAL, 'o valor individual'),
    situacao: doc.PCO_SITUACAO, observacao: doc.PCO_OBSERVACAO, resumo: doc.PCO_RESUMO,
    divergencias: verDivergencias ? doc.PCO_DIVERGENCIAS : [], regularizacao: doc.PCO_REGULARIZACAO,
    finalizacao: doc.PCO_FINALIZACAO, alteradaEm: doc.PCO_ALTERADA_EM,
    atividadeCancelada, acoes, versao: doc.PCO_VERSAO,
    secoes: doc.secoes,
  };
}

async function listar(user, filtros = {}) {
  const where = {};
  for (const [chave, coluna] of [
    ['atividadeId', 'PCO_FK_ATIVIDADE'], ['responsavelId', 'PCO_FK_RESPONSAVEL'],
  ]) {
    if (!filtros[chave]) continue;
    where[coluna] = idOf(filtros[chave], chave === 'atividadeId' ? 'Atividade' : 'Responsável');
  }
  if (filtros.situacao) {
    if (!situacoes.includes(filtros.situacao)) fail(400, 'Situação inválida.');
    where.PCO_SITUACAO = filtros.situacao;
  }
  const de = data(filtros.de, 'Data inicial');
  const ate = data(filtros.ate, 'Data final');
  if (de && ate && de > ate) fail(400, 'A data inicial deve ser anterior ou igual à data final.');
  if (de || ate) where.PCO_DATA = { ...(de && { [Op.gte]: de }), ...(ate && { [Op.lte]: ate }) };
  return transacaoLeitura(async (transaction) => {
    const escopo = await porVinculo(user, filtros, 'PCO_FK_ATIVIDADE', transaction);
    const rows = await PrestacaoContas.findAll({
      where: { [Op.and]: [where, escopo] }, attributes: { exclude: ['PCO_APROVACAO'] },
      order: [['PCO_DATA', 'DESC NULLS LAST'], ['ID_PRESTACAOCONTAS', 'DESC']], transaction,
    });
    const canceladas = await Atividade.findAll({
      attributes: ['ID_ATIVIDADE'], where: { ID_ATIVIDADE: rows.map((row) => row.PCO_FK_ATIVIDADE), ATI_SITUACAO: 'CANCELADA' }, transaction,
    });
    const ids = new Set(canceladas.map((row) => row.ID_ATIVIDADE));
    const vinculos = await secoesAtividade.listar(rows.map((row) => row.PCO_FK_ATIVIDADE), transaction);
    const [integradas] = await sequelize.query(`SELECT prestacao_id FROM "PRESTACAOATIVIDADEFINANCEIRO" WHERE prestacao_id = ANY($ids::int[])`,
      { bind: { ids: rows.map((r) => r.ID_PRESTACAOCONTAS) }, transaction });
    const idsIntegradas = new Set(integradas.map((item) => item.prestacao_id));
    const bloquear = await impedeAutoaprovacao(transaction);
    return rows.map((row) => {
      row.secoes = vinculos.filter((s) => s.atividadeId === row.PCO_FK_ATIVIDADE);
      const resumo = resumoDoc(row, user, ids.has(row.PCO_FK_ATIVIDADE), bloquear);
      if (idsIntegradas.has(row.ID_PRESTACAOCONTAS)) resumo.acoes.autorizarCancelamentoAtividade = false;
      else resumo.acoes.estornarFinanceiro = false;
      return resumo;
    });
  });
}

async function opcoes(user) {
  const where = { ...await porVinculo(user, {}, 'ID_ATIVIDADE'), ATI_SITUACAO: 'ABERTA' };
  const [atividades, usadas, categorias, vinculos] = await Promise.all([
    Atividade.findAll({ where, include: inclusaoAtividade, order: [['ATI_DATA_INI', 'DESC']] }),
    PrestacaoContas.findAll({ where: { PCO_SITUACAO: { [Op.ne]: CANCELADA } }, attributes: ['PCO_FK_ATIVIDADE'] }),
    PrestacaoCategoria.findAll({ order: [['PCC_NOME', 'ASC']] }),
    listarVinculos(user),
  ]);
  const ids = new Set(usadas.map((row) => row.PCO_FK_ATIVIDADE));
  const secoes = await secoesAtividade.listar(atividades.map((row) => row.ID_ATIVIDADE));
  return {
    atividades: atividades.filter((row) => !ids.has(row.ID_ATIVIDADE)
      && politica.podeIniciar(user, secoes.filter((s) => s.atividadeId === row.ID_ATIVIDADE))).map((row) => ({
      id: row.ID_ATIVIDADE, secaoId: row.ATI_FK_SESSAO, ...cabecalho(row, user.nome),
    })),
    categorias: categorias.map((row) => ({ id: row.ID_PCC, nome: row.PCC_NOME, ativa: row.PCC_ATIVA })),
    podeCriar: politica.podeCriar(user), podeConvidar: politica.podeConvidar(user), podeGerirCategorias: politica.podeRevisar(user),
    destinos: opcoesDestino, vinculos,
  };
}

async function lerDoc(id, user, transaction, versao) {
  const doc = await PrestacaoContas.findOne({
    where: { ID_PRESTACAOCONTAS: idOf(id, 'Prestação de contas'), ...await porVinculo(user, {}, 'PCO_FK_ATIVIDADE', transaction) }, transaction,
    ...(versao !== undefined && { lock: transaction.LOCK.UPDATE }),
  });
  if (!doc) fail(404, 'Prestação de contas não encontrada.');
  doc.secoes = await secoesAtividade.listar([doc.PCO_FK_ATIVIDADE], transaction);
  if (versao !== undefined && (Number(versao) !== doc.PCO_VERSAO || !Number.isInteger(Number(versao)))) {
    fail(409, 'A prestação foi atualizada. Recarregue o documento e confira as alterações.');
  }
  return doc;
}

const mapear = (participantes) => new Map(participantes.map((pessoa) => [pessoa.associadoId, pessoa]));
const presentes = (participantes) => participantes.filter((pessoa) => pessoa.participou === true);

function justificativasSalvas(itens) {
  const justificativas = new Map(itens.participantes.filter((pessoa) => !pessoa.participou && pessoa.justificativa)
    .map((pessoa) => [pessoa.associadoId, pessoa.justificativa]));
  for (const item of itens.divergencias ?? []) {
    if (item.tipo === 'NAO_PARTICIPANTE' && item.justificativa) justificativas.set(item.associadoId, item.justificativa);
  }
  return justificativas;
}

function revisao(participantes, valorIndividual) {
  return createHash('sha256').update(JSON.stringify({
    valorIndividual, pessoas: participantes.filter((pessoa) => pessoa.participou || pessoa.creditoSolicitado || pessoa.inconsistencias.length)
      .sort((a, b) => a.associadoId - b.associadoId)
      .map(({ associadoId, origens, creditoSolicitado, creditoAutorizado, creditoCancelado, creditoEstornado, creditoNaoConciliado,
        inconsistencias, solicitacoesPendentes }) => [
        associadoId, origens, creditoSolicitado, creditoAutorizado, creditoCancelado, creditoEstornado, creditoNaoConciliado,
        inconsistencias, solicitacoesPendentes,
      ]),
  })).digest('hex');
}

async function estadoConciliado(atividade, itens, user, transaction, entradas,
  justificativas = justificativasSalvas(itens)) {
  const anteriores = mapear(itens.participantes);
  const participantes = await conciliar(atividade, entradas ?? mapear(presentes(itens.participantes)), anteriores,
    justificativas, politica.podeConvidar(user), transaction);
  if (!entradas) for (const pessoa of presentes(participantes)) {
    const anterior = anteriores.get(pessoa.associadoId);
    const complementoAnterior = anterior.complementoAnterior ?? anterior.aPagar;
    if (complementoAnterior != null && complementoAnterior !== pessoa.aPagar) pessoa.complementoAnterior = complementoAnterior;
  }
  const valorIndividual = unidades(atividade.ATI_CUSTO_INDIV, 'o valor individual');
  return {
    ...itens, participantes, valorIndividual, ...apurar(participantes, itens.despesas, itens.receitas),
    revisaoFinanceira: revisao(participantes, valorIndividual),
  };
}

async function novo(atividadeId, user) {
  return transacaoLeitura(async (transaction) => {
    const atividade = await carregarAtividade(idOf(atividadeId, 'Atividade'), transaction);
    validarAtividade(user, atividade);
    exigirAtiva(atividade);
    if (!politica.podeIniciar(user, atividade.secoes)) fail(403, 'A abertura da prestação exige autorização da seção organizadora.');
    await verificarDuplicidade(atividade.ID_ATIVIDADE, transaction);
    const estado = await estadoConciliado(atividade, vazios, user, transaction);
    return {
      atividadeId: atividade.ID_ATIVIDADE, secaoId: atividade.ATI_FK_SESSAO,
      ...cabecalho(atividade, user.nome), data: hoje(), situacao: RASCUNHO,
      ...estado, financeiroAtividade: await financeiroAtividade.detalhe(null, atividade, estado, user, politica.podeRevisar(user), transaction),
    };
  });
}

async function detalhar(id, user, { incluirGrupo = false, modo } = {}) {
  return transacaoLeitura(async (transaction) => {
    const doc = await lerDoc(id, user, transaction);
    const atividade = await carregarAtividade(doc.PCO_FK_ATIVIDADE, transaction);
    const cancelada = atividade.ATI_SITUACAO === 'CANCELADA';
    const itens = { ...await lerItens(doc.ID_PRESTACAOCONTAS, transaction), divergencias: doc.PCO_DIVERGENCIAS };
    let aprovacao = doc.PCO_APROVACAO;
    if (aprovacao && !incluirGrupo) {
      const { usuario, data, destino } = aprovacao;
      aprovacao = { usuario, data, destino };
    }
    const linhas = mapear(itens.participantes);
    const divergencias = itens.divergencias.map((item) => {
      const linha = linhas.get(item.associadoId);
      if (item.tipo !== 'NAO_PARTICIPANTE' || item.nome || !linha || linha.participou) return item;
      const { nome, creditoUtilizado, valorPago, justificativa } = linha;
      return { ...item, nome, creditoUtilizado, valorPago, justificativa };
    });
    const detalhes = { ...resumoDoc(doc, user, cancelada, await impedeAutoaprovacao(transaction)), ...itens,
      participantes: presentes(itens.participantes), divergencias, aprovacao,
      rejeicao: doc.PCO_REJEICAO ?? await rejeicaoLegada(doc, transaction),
      financeiroAtividade: await financeiroAtividade.detalhe(doc, atividade, itens, user, politica.podeRevisar(user), transaction) };
    if (detalhes.financeiroAtividade?.ativo) {
      detalhes.acoes.regularizar = detalhes.acoes.regularizar && doc.PCO_REGULARIZACAO.divergencia === 'PENDENTE';
      detalhes.acoes.autorizarCancelamentoAtividade = false;
      detalhes.acoes.estornarFinanceiro = doc.PCO_SITUACAO === APROVADA && politica.podeRevisar(user);
      if (!politica.podeRevisar(user) && user.sessaoId !== atividade.ATI_FK_SESSAO) {
        const podeVer = (linha) => linhas.get(linha.associadoId)?.secaoId === user.sessaoId;
        detalhes.participantes = detalhes.participantes.filter(podeVer);
        detalhes.divergencias = detalhes.divergencias.filter(podeVer);
      }
    }
    detalhes.acoes.ciencia = !!detalhes.financeiroAtividade?.podeCiencia;
    detalhes.acoes.pagarReembolso = !!detalhes.financeiroAtividade?.podePagar;
    if (!detalhes.financeiroAtividade?.ativo) detalhes.acoes.estornarFinanceiro = false;
    const editando = modo === 'alterar' && detalhes.acoes.alterar;
    if (!editando && (doc.PCO_SITUACAO !== ABERTA || cancelada)) return detalhes;
    const estado = await estadoConciliado(atividade, itens, user, transaction);
    const cabecalhoAtual = cabecalho(atividade, detalhes.responsavel);
    if (editando) {
      const pagamentosLegados = estado.participantes.some((pessoa) => pessoa.participou && pessoa.valorPago > 0 && !pessoa.pagamentoConfirmado);
      const participantes = estado.participantes.map((pessoa) => {
        if (!pessoa.participou || pessoa.pagamentoConfirmado || detalhes.financeiroAtividade?.ativo) return pessoa;
        const declarado = { ...pessoa, pagamentoConfirmado: true };
        return { ...declarado, ...calcularParticipante(declarado) };
      });
      return { ...detalhes, ...cabecalhoAtual, ...estado, participantes, pagamentosLegados,
        ...apurar(participantes, itens.despesas, itens.receitas) };
    }
    if (modo === 'aprovar' && detalhes.acoes.aprovar) {
      return { ...detalhes, ...cabecalhoAtual, ...estado, participantes: presentes(estado.participantes) };
    }
    const divergenciasVisiveis = detalhes.financeiroAtividade?.ativo && !politica.podeRevisar(user)
      && user.sessaoId !== atividade.ATI_FK_SESSAO
      ? estado.divergencias.filter((d) => linhas.get(d.associadoId)?.secaoId === user.sessaoId) : estado.divergencias;
    return { ...detalhes, divergencias: divergenciasVisiveis, revisaoFinanceira: estado.revisaoFinanceira,
      resumo: { ...detalhes.resumo, creditosDivergentes: estado.resumo.creditosDivergentes } };
  });
}

async function rejeicaoLegada(doc, transaction) {
  if (![REJEITADA, RASCUNHO].includes(doc.PCO_SITUACAO)) return null;
  const evento = await PrestacaoHistorico.findOne({
    where: { PCH_FK_PRESTACAO: doc.ID_PRESTACAOCONTAS, PCH_EVENTO: REJEITADA },
    order: [['ID_PCH', 'DESC']], transaction,
  });
  if (!evento) return null;
  return { usuarioId: evento.PCH_FK_USUARIO, usuario: evento.PCH_AUTOR, data: evento.PCH_DATA,
    motivo: evento.PCH_MOTIVO ?? evento.PCH_DESCRICAO.replace(/^Prestação de contas rejeitada\.\s*/, '') };
}

async function convidados(atividadeId, user, busca) {
  if (!politica.podeConvidar(user)) fail(403, 'A inclusão de convidados exige autorização.');
  const consulta = texto(busca, 'pesquisa', 120);
  if (consulta.length < 2) return [];
  const atividade = await carregarAtividade(idOf(atividadeId, 'Atividade'));
  validarAtividade(user, atividade);
  const pessoas = await Associado.findAll({
    attributes: ['ID_ASSOCIADO', 'ASS_NOME'],
    where: {
      ASS_FK_SESSAO: { [Op.notIn]: atividade.secoes.map((s) => s.id) }, ASS_ATIVO: true,
      ASS_NOME: { [Op.iLike]: '%' + consulta.replace(/[\\%_]/g, '\\$&') + '%' },
    },
    include: [{ model: Categoria, where: { CAT_NOME: 'Beneficiário' }, attributes: [] }],
    order: [['ASS_NOME', 'ASC']], limit: 30,
  });
  return pessoas.map((row) => ({ associadoId: row.ID_ASSOCIADO, nome: row.ASS_NOME }));
}

async function verificarDuplicidade(atividadeId, transaction) {
  if (await PrestacaoContas.count({ where: { PCO_FK_ATIVIDADE: atividadeId, PCO_SITUACAO: { [Op.ne]: CANCELADA } }, transaction })) {
    fail(409, 'Já existe prestação de contas para esta atividade.');
  }
}

function versaoDo(body) {
  return idOf(body?.versao, 'Versão do documento');
}

function exigirAcao(user, doc, atividade, acao) {
  if (!politica.permiteSituacao(acao, doc.PCO_SITUACAO)) {
    fail(409, 'A operação não está disponível na situação atual da prestação. Recarregue o documento.');
  }
  if (!politica.acoes(user, doc, atividade.ATI_SITUACAO === 'CANCELADA')[acao]) {
    fail(403, 'A operação não está autorizada para este usuário ou para uma atividade cancelada.');
  }
}

async function prepararConteudo(atual, atividade, body, user, transaction) {
  if (atual && (atual.PCO_FK_SESSAO !== atividade.ATI_FK_SESSAO
    || (body.atividadeId != null && Number(body.atividadeId) !== atual.PCO_FK_ATIVIDADE))) {
    fail(409, 'A atividade e a seção ficam vinculadas à prestação após a inclusão.');
  }
  const antes = atual ? { ...await lerItens(atual.ID_PRESTACAOCONTAS, transaction), divergencias: atual.PCO_DIVERGENCIAS } : vazios;
  const itens = {
    ...antes,
    despesas: body.despesas === undefined ? antes.despesas : await normalizarDespesas(body.despesas, antes.despesas, transaction),
    receitas: body.receitas === undefined ? antes.receitas : normalizarReceitas(body.receitas, antes.receitas),
  };
  const justificativas = body.justificativasNaoParticipantes === undefined ? undefined
    : normalizarJustificativas(body.justificativasNaoParticipantes);
  const financeiroExistente = atual ? await financeiroAtividade.buscar(atual.ID_PRESTACAOCONTAS, transaction) : null;
  const temRecursos = (await require('./atividadeRateio').adiantamentos(atividade.ID_ATIVIDADE, transaction)).length > 0;
  const config = body.financeiroAtividade !== undefined || financeiroExistente || atividade.secoes.length > 1 || temRecursos
    || itens.despesas.some((d) => d.fontesCaixa?.length)
    ? planoFinanceiro(body.financeiroAtividade ?? financeiroExistente?.plano ?? {}) : null;
  const entradas = body.participantes === undefined ? undefined : normalizarParticipantes(body.participantes);
  if (!config && entradas) for (const pessoa of entradas.values()) pessoa.pagamentoConfirmado = true;
  const estado = await estadoConciliado(atividade, itens, user, transaction, entradas, justificativas);
  const complementoMudou = estado.participantes.some((pessoa) => {
    const informado = entradas?.get(pessoa.associadoId)?.complementoInformado;
    return informado != null && informado !== pessoa.aPagar;
  });
  if (complementoMudou || (body.valorIndividual != null && unidades(body.valorIndividual, 'o valor individual exibido') !== estado.valorIndividual)) {
    fail(409, 'O custo individual ou os créditos mudaram. Confira os pagamentos e tente novamente.', {
      conciliacao: { valorIndividual: estado.valorIndividual, participantes: estado.participantes },
    });
  }
  const valores = {
    PCO_DATA: data(body.data === undefined ? atual?.PCO_DATA : body.data, 'Data da prestação'),
    PCO_OBSERVACAO: texto(body.observacao === undefined ? atual?.PCO_OBSERVACAO : body.observacao, 'observações gerais', 4000),
    PCO_CABECALHO: cabecalho(atividade, atual?.PCO_CABECALHO.responsavel ?? user.nome),
    PCO_VALOR_INDIVIDUAL: decimal(estado.valorIndividual), PCO_RESUMO: estado.resumo, PCO_DIVERGENCIAS: estado.divergencias,
  };
  return { antes, estado, valores, config, financeiroExistente };
}

function conteudoMudou(doc, { antes, estado, valores }) {
  const participantes = (linhas) => presentes(linhas).sort((a, b) => a.associadoId - b.associadoId);
  return Object.entries(valores).some(([campo, valor]) => !isDeepStrictEqual(doc[campo], valor))
    || !isDeepStrictEqual(participantes(antes.participantes), participantes(estado.participantes))
    || !isDeepStrictEqual(antes.despesas, estado.despesas) || !isDeepStrictEqual(antes.receitas, estado.receitas);
}

async function persistirItens(doc, user, { antes, estado }, transaction) {
  await gravarItens(doc.ID_PRESTACAOCONTAS, estado, antes, transaction);
  await registrarAlteracoes(doc, user, antes, estado, transaction);
}

async function gravar(id, body = {}, user) {
  filtrosDoEscopo(user, body);
  const docId = await transacaoDeSolicitacoes(async (transaction) => {
    const atual = id == null ? null : await lerDoc(id, user, transaction, versaoDo(body));
    const atividade = await carregarAtividade(atual?.PCO_FK_ATIVIDADE ?? idOf(body.atividadeId, 'Atividade'), transaction, true);
    validarAtividade(user, atividade);
    exigirAtiva(atividade);
    if (atual) exigirAcao(user, atual, atividade, 'alterar');
    else {
      if (!politica.podeIniciar(user, atividade.secoes)) fail(403, 'A inclusão de prestações exige autorização.');
      await verificarDuplicidade(atividade.ID_ATIVIDADE, transaction);
    }
    const preparado = await prepararConteudo(atual, atividade, body, user, transaction);
    if (atual && !conteudoMudou(atual, preparado) && isDeepStrictEqual(preparado.config, preparado.financeiroExistente?.plano ?? null)) {
      return atual.ID_PRESTACAOCONTAS;
    }
    const agora = new Date();
    const valores = { ...preparado.valores, PCO_ALTERADA_EM: agora, PCO_VERSAO: (atual?.PCO_VERSAO ?? 0) + 1 };
    const doc = atual ? await atual.update(valores, { transaction }) : await PrestacaoContas.create({
      ...valores, PCO_FK_ATIVIDADE: atividade.ID_ATIVIDADE, PCO_FK_SESSAO: atividade.ATI_FK_SESSAO,
      PCO_FK_RESPONSAVEL: user.id, PCO_SITUACAO: RASCUNHO, PCO_REGULARIZACAO: novoFinanceiro, PCO_CRIADA_EM: agora,
    }, { transaction });
    await eventos.registrar(doc, user, atual ? 'RASCUNHO_SALVO' : 'INCLUIDA',
      atual ? 'Rascunho salvo.' : 'Prestação de contas criada como rascunho.', transaction, atual ? RASCUNHO : null);
    await persistirItens(doc, user, preparado, transaction);
    if (preparado.config) {
      const itens = { ...preparado.estado, ...await lerItens(doc.ID_PRESTACAOCONTAS, transaction) };
      const apuracao = await financeiroAtividade.calcular(atividade, itens, preparado.config, transaction);
      await financeiroAtividade.salvar(doc.ID_PRESTACAOCONTAS, preparado.config, transaction, apuracao);
      if (atividade.secoes.length > 1 && preparado.financeiroExistente?.apuracao
          && !isDeepStrictEqual(apuracao, preparado.financeiroExistente.apuracao)) {
        await require('./caixaNotificacoes').atividade(doc, 'RATEIO_ALTERADO', atividade.secoes.map((s) => s.id), transaction);
      }
    }
    return doc.ID_PRESTACAOCONTAS;
  });
  return detalhar(docId, user, { modo: 'alterar' });
}

async function registrarAlteracoes(doc, user, antes, depois, transaction) {
  const nomesPresentes = (lista) => new Map(presentes(lista).map((item) => [item.associadoId, item.nome]));
  const antigos = nomesPresentes(antes.participantes);
  const novos = nomesPresentes(depois.participantes);
  for (const [evento, origem, destino] of [['PARTICIPANTE_INCLUIDO', novos, antigos], ['PARTICIPANTE_REMOVIDO', antigos, novos]]) {
    const mudancas = [...origem].filter(([id]) => !destino.has(id)).map(([, nome]) => nome);
    if (mudancas.length) await eventos.registrar(doc, user, evento, mudancas.join(', '), transaction);
  }
  const compararDespesas = (itens) => JSON.stringify(itens.map((item) => Object.entries(item).sort(([a], [b]) => a.localeCompare(b))));
  if (compararDespesas(antes.despesas) !== compararDespesas(depois.despesas)) {
    await eventos.registrar(doc, user, 'DESPESAS_ALTERADAS', `${antes.despesas.length} → ${depois.despesas.length} despesa(s).`, transaction);
  }
  const compararDivergencias = (itens = []) =>
    JSON.stringify(itens.map(({ associadoId, tipo, mensagem, critica, justificativa }) => [associadoId, tipo, mensagem, critica, justificativa]));
  if (depois.divergencias.length && compararDivergencias(antes.divergencias) !== compararDivergencias(depois.divergencias)) {
    await eventos.registrar(doc, user, 'DIVERGENCIA_FINANCEIRA', depois.divergencias.map((item) => item.mensagem).join('\n'), transaction);
  }
}

function destinoDoSaldo(body, saldo, obrigatorio = false) {
  const linhas = body.destinacoes ?? [];
  const validas = saldo === 0 ? [] : opcoesDestino[saldo > 0 ? 'positivo' : 'negativo'];
  const destinacoes = lista(linhas, 'destinações').map((item) => {
    const valor = unidades(item.valor, 'o valor da destinação');
    if (!validas.includes(item.tipo) || !valor) fail(400, 'Informe uma destinação e um valor maior que zero.');
    return { tipo: item.tipo, valor };
  });
  if ((destinacoes.length || obrigatorio) && destinacoes.reduce((soma, item) => soma + item.valor, 0) !== Math.abs(saldo)) {
    fail(400, 'As destinações devem somar o valor integral do saldo.');
  }
  const observacao = texto(body.observacaoSaldo, 'observação do saldo', 2000,
    destinacoes.some((item) => item.tipo.startsWith('Outra')));
  return {
    destinacoes, observacao,
    responsavel: texto(body.responsavelSaldo, 'responsável pela regularização', 120, destinacoes.length > 0),
  };
}

async function aprovar(doc, atividade, body, user, transaction) {
  if (doc.PCO_FK_RESPONSAVEL === user.id && await impedeAutoaprovacao(transaction)) fail(403, 'A configuração exige aprovação por outro usuário.');
  const itens = { ...await lerItens(doc.ID_PRESTACAOCONTAS, transaction), divergencias: doc.PCO_DIVERGENCIAS };
  const estado = await estadoConciliado(atividade, itens, user, transaction);
  if (estado.revisaoFinanceira !== body.revisaoFinanceira) fail(409, 'Os valores financeiros mudaram. Recarregue a prestação antes de aprovar.');
  if (estado.divergencias.some((item) => item.critica)) fail(409, 'Resolva as divergências críticas antes de aprovar a prestação.');
  if (estado.divergencias.length && body.divergenciasConferidas !== true) fail(400, 'Confirme a análise das divergências justificadas.');
  const integrado = await financeiroAtividade.aprovar(doc, atividade, estado, user, transaction);
  const destino = integrado ? { destinacoes: [] } : destinoDoSaldo(body, estado.resumo.saldo);
  const agora = new Date();
  await gravarItens(doc.ID_PRESTACAOCONTAS, estado, itens, transaction);
  return {
    PCO_FK_APROVADOR: user.id, PCO_APROVADA_EM: agora,
    PCO_CABECALHO: cabecalho(atividade, doc.PCO_CABECALHO.responsavel),
    PCO_VALOR_INDIVIDUAL: decimal(estado.valorIndividual), PCO_RESUMO: estado.resumo, PCO_DIVERGENCIAS: estado.divergencias,
    PCO_APROVACAO: { usuario: user.nome, data: agora.toISOString(), destino, grupo: await grupoDoRelatorio(transaction) },
    PCO_REGULARIZACAO: { ...novoFinanceiro, situacao: integrado ? 'REGULARIZADA' : estado.resumo.saldo ? 'PENDENTE' : 'NAO_SE_APLICA' },
  };
}

async function mudarSituacao(id, acao, body = {}, user) {
  if (acao === 'reabrir') acao = 'retornarParaCorrecao';
  if (!Object.hasOwn(transicoes, acao)) fail(404, 'Operação inválida.');
  const { destino, evento, descricao, aviso, motivoObrigatorio } = transicoes[acao];
  let faltaDeSaldo;
  const docId = await transacaoDeSolicitacoes(async (transaction) => {
    const doc = await lerDoc(id, user, transaction, versaoDo(body));
    const atividade = await carregarAtividade(doc.PCO_FK_ATIVIDADE, transaction, true);
    exigirAcao(user, doc, atividade, acao);
    const anterior = doc.PCO_SITUACAO;
    const motivo = texto(body.motivo, acao === 'retirarDaAnalise' ? 'justificativa da retirada' : 'motivo', 2000, motivoObrigatorio);
    const agora = new Date();
    const autoria = { usuarioId: user.id, usuario: user.nome, data: agora.toISOString() };
    let valores = {};
    let preparado;
    const integrado = await financeiroAtividade.buscar(doc.ID_PRESTACAOCONTAS, transaction);
    if (acao === 'finalizar') {
      filtrosDoEscopo(user, body);
      validarAtividade(user, atividade);
      preparado = await prepararConteudo(doc, atividade, body, user, transaction);
      data(preparado.valores.PCO_DATA, 'Data da prestação', true);
      const impeditivas = preparado.estado.divergencias.filter((item) => item.critica);
      if (impeditivas.length) fail(400, `Resolva as pendências antes de finalizar. ${impeditivas[0].mensagem}`, { impeditivas });
      if (preparado.config) {
        await persistirItens(doc, user, preparado, transaction);
        const itens = { ...preparado.estado, ...await lerItens(doc.ID_PRESTACAOCONTAS, transaction) };
        const apuracao = await financeiroAtividade.calcular(atividade, itens, preparado.config, transaction);
        if (apuracao.problemas.length) fail(400, apuracao.problemas[0]);
        await financeiroAtividade.salvar(doc.ID_PRESTACAOCONTAS, preparado.config, transaction, apuracao, doc.PCO_VERSAO + 1);
      }
      valores = { ...preparado.valores, PCO_FINALIZACAO: autoria };
    } else if (acao === 'aprovar') {
      try { valores = await aprovar(doc, atividade, body, user, transaction); }
      catch (error) {
        if (error.dadosPublicos?.saldoDisponivel != null) faltaDeSaldo = { doc,
          secoes: atividade.secoes.filter((s) => s.caixaId === error.dadosPublicos.caixaId).map((s) => s.id) };
        throw error;
      }
    }
    else if (acao === 'rejeitar') valores.PCO_REJEICAO = { ...autoria, motivo };
    else if (acao === 'retornarParaCorrecao' && !doc.PCO_REJEICAO) valores.PCO_REJEICAO = await rejeicaoLegada(doc, transaction);
    else if (acao === 'regularizar') {
      const atual = doc.PCO_REGULARIZACAO;
      const saldo = atual.situacao === 'PENDENTE' && body.regularizarSaldo === true;
      const divergencia = atual.divergencia === 'PENDENTE' && body.regularizarDivergencia === true;
      if (!saldo && !divergencia) fail(400, 'Selecione o que foi regularizado.');
      const destino = saldo && !doc.PCO_APROVACAO.destino.destinacoes.length
        ? destinoDoSaldo(body, doc.PCO_RESUMO.saldo, true) : undefined;
      valores = { PCO_REGULARIZACAO: {
        ...atual,
        ...(saldo && { situacao: 'REGULARIZADA', saldoRegularizado: { motivo, usuario: user.nome, data: agora, destino } }),
        ...(divergencia && { divergencia: 'REGULARIZADA', divergenciaRegularizada: { motivo, usuario: user.nome, data: agora } }),
      } };
    } else if (acao === 'autorizarCancelamentoAtividade') {
      if (integrado) fail(409, 'Estorne a prestação financeira antes de cancelar a atividade.');
      valores = { PCO_REGULARIZACAO: {
        ...doc.PCO_REGULARIZACAO, cancelamentoAtividade: { motivo, usuario: user.nome, data: agora },
      } };
    } else if (acao === 'cancelar' && doc.PCO_REGULARIZACAO.divergencia === 'PENDENTE') {
      valores.PCO_REGULARIZACAO = {
        ...doc.PCO_REGULARIZACAO, divergencia: 'REGULARIZADA',
        divergenciaRegularizada: { motivo, usuario: user.nome, data: agora },
      };
    } else if (acao === 'ciencia') {
      await financeiroAtividade.registrarCiencia(doc, atividade, user, body, transaction);
    } else if (['pagarReembolso', 'estornarFinanceiro'].includes(acao)) {
      await financeiroAtividade.acaoFinanceira(doc, user, acao, body, transaction);
    }
    await doc.update({ ...valores, ...(destino && { PCO_SITUACAO: destino }),
      PCO_VERSAO: doc.PCO_VERSAO + 1, PCO_ALTERADA_EM: agora }, { transaction });
    await eventos.registrar(doc, user, evento, motivo ? `${descricao} ${motivo}` : descricao, transaction, anterior, motivo);
    if (preparado && !preparado.config) await persistirItens(doc, user, preparado, transaction);
    if (anterior === ABERTA && destino) await eventos.encerrarAnalise(doc, transaction);
    if (aviso) await eventos.notificar(doc, aviso, transaction, motivo,
      aviso === ABERTA && await impedeAutoaprovacao(transaction));
    if (integrado || preparado?.config) {
      const avisos = require('./caixaNotificacoes');
      const secoes = atividade.secoes.map((s) => s.id);
      if (anterior === ABERTA && destino) await avisos.encerrar('prestacao', doc.ID_PRESTACAOCONTAS,
        ['CONCORDANCIA_SOLICITADA', 'COBERTURA_SOLICITADA', 'RATEIO_CONTESTADO', 'SALDO_INSUFICIENTE'], transaction);
      if (acao === 'estornarFinanceiro' || (acao === 'pagarReembolso' &&
          !(await financeiroAtividade.reembolsos(doc.ID_PRESTACAOCONTAS, transaction)).some((r) => r.pendente))) {
        await avisos.encerrar('prestacao', doc.ID_PRESTACAOCONTAS, ['REEMBOLSO_PENDENTE'], transaction);
      }
      if (acao === 'finalizar') {
        await avisos.atividade(doc, 'CONCORDANCIA_SOLICITADA', atividade.secoes.filter((s) => s.financeira).map((s) => s.id), transaction);
        if (preparado.config.coberturas.some((c) => c.origemId !== c.caixaId)) {
          await avisos.atividade(doc, 'COBERTURA_SOLICITADA', secoes, transaction, { revisores: true });
        }
      }
      if (acao === 'ciencia' && body.decisao === 'CONTESTO') {
        await avisos.atividade(doc, 'RATEIO_CONTESTADO', secoes, transaction, { revisores: true });
      }
      if (['aprovar', 'rejeitar', 'estornarFinanceiro'].includes(acao)) {
        const situacao = { aprovar: 'PRESTACAO_APROVADA', rejeitar: 'PRESTACAO_REJEITADA', estornarFinanceiro: 'PRESTACAO_ESTORNADA' }[acao];
        await avisos.atividade(doc, situacao, secoes, transaction, { excluir: doc.PCO_FK_RESPONSAVEL && acao !== 'estornarFinanceiro'
          ? doc.PCO_FK_RESPONSAVEL : null });
        if (acao === 'aprovar' && integrado?.apuracao.caixas.some((c) => c.reembolsos > 0)) {
          await avisos.atividade(doc, 'REEMBOLSO_PENDENTE', secoes, transaction, { revisores: true });
        }
      }
    }
    return doc.ID_PRESTACAOCONTAS;
  }).catch(async (error) => {
    if (faltaDeSaldo) await require('./caixaNotificacoes').atividade(faltaDeSaldo.doc, 'SALDO_INSUFICIENTE',
      faltaDeSaldo.secoes, undefined, { revisores: true, chefes: true }).catch(console.error);
    throw error;
  });
  return detalhar(docId, user, { modo: 'alterar' });
}

async function historico(id, user) {
  const doc = await lerDoc(id, user);
  const rows = await PrestacaoHistorico.findAll({
    where: { PCH_FK_PRESTACAO: doc.ID_PRESTACAOCONTAS }, order: [['ID_PCH', 'DESC']],
  });
  return rows.map((row) => ({
    id: row.ID_PCH, usuarioId: row.PCH_FK_USUARIO, usuario: row.PCH_AUTOR, data: row.PCH_DATA, evento: row.PCH_EVENTO,
    anterior: row.PCH_ANTES, situacao: row.PCH_DEPOIS, descricao: row.PCH_DESCRICAO, motivo: row.PCH_MOTIVO,
  }));
}

async function preverRateio(id, body, user, atividadeId) {
  return transacaoLeitura(async (transaction) => {
    const doc = id ? await lerDoc(id, user, transaction) : null;
    const atividade = await carregarAtividade(doc?.PCO_FK_ATIVIDADE ?? idOf(atividadeId, 'Atividade'), transaction);
    validarAtividade(user, atividade);
    exigirAtiva(atividade);
    if (doc) exigirAcao(user, doc, atividade, 'alterar');
    else {
      if (!politica.podeIniciar(user, atividade.secoes)) fail(403, 'A abertura da prestação exige autorização da seção organizadora.');
      await verificarDuplicidade(atividade.ID_ATIVIDADE, transaction);
    }
    const entrada = { ...body, ...(Array.isArray(body.despesas) && { despesas: body.despesas.map((item) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
      const copia = { ...item };
      delete copia.categoriaNome;
      return copia;
    }) }) };
    const { estado, config } = await prepararConteudo(doc, atividade, entrada, user, transaction);
    const plano = config ?? planoFinanceiro();
    const apuracao = await financeiroAtividade.calcular(atividade, estado, plano, transaction);
    return financeiroAtividade.detalhe(doc, atividade, estado, user, politica.podeRevisar(user), transaction, { plano, apuracao });
  });
}

async function categoria(id, body, user) {
  if (!politica.podeRevisar(user)) fail(403, 'A administração de categorias exige acesso à Baixa de Créditos.');
  const nome = normalizarNomeCategoria(body?.nome);
  return transacaoDeSolicitacoes(async (transaction) => {
    const categorias = await PrestacaoCategoria.findAll({ transaction });
    const categoriaId = id == null ? null : idOf(id, 'Categoria');
    const row = categorias.find((item) => item.ID_PCC === categoriaId);
    if (categoriaId != null && !row) fail(404, 'Categoria não encontrada.');
    if (row && typeof body.ativa !== 'boolean') fail(400, 'Informe se a categoria está ativa.');
    const chave = chaveCategoria(nome);
    const duplicadas = categorias.filter((item) => item.ID_PCC !== categoriaId && chaveCategoria(item.PCC_NOME) === chave);
    if (duplicadas.length && (!row || chaveCategoria(row.PCC_NOME) !== chave
        || (body.ativa && !row.PCC_ATIVA && duplicadas.some((item) => item.PCC_ATIVA)))) {
      fail(409, 'Já existe uma categoria com esse nome.');
    }
    if (!row) return PrestacaoCategoria.create({ PCC_NOME: nome }, { transaction });
    return row.update({ PCC_NOME: nome, PCC_ATIVA: body.ativa }, { transaction });
  });
}

async function indicadores(user) {
  const docs = await listar(user);
  return docs.reduce((total, doc) => {
    if (doc.situacao === RASCUNHO) total.rascunhos += 1;
    if (doc.situacao === ABERTA && !doc.atividadeCancelada) total.abertas += 1;
    if (doc.situacao === REJEITADA) total.rejeitadas += 1;
    if (doc.situacao === APROVADA) {
      total.aprovadas += 1;
      total.receitas += doc.resumo.receitas;
      total.despesas += doc.resumo.despesas;
    }
    if (doc.regularizacao.situacao === 'PENDENTE' || doc.regularizacao.divergencia === 'PENDENTE') total.pendentes += 1;
    return total;
  }, { rascunhos: 0, abertas: 0, rejeitadas: 0, aprovadas: 0, receitas: 0, despesas: 0, pendentes: 0 });
}

module.exports = {
  listar, opcoes, novo, detalhar, convidados, gravar, mudarSituacao, historico, categoria, indicadores, preverRateio,
  lerDoc, carregarAtividade, exigirAcao, versaoDo, grupoDoRelatorio, impedeAutoaprovacao, CHAVE_AUTOAPROVACAO,
};
