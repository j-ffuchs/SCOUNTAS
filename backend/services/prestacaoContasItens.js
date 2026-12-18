const { PrestacaoDespesa, PrestacaoReceita, PrestacaoCategoria, PrestacaoParticipante, PrestacaoAnexo } = require('../models');
const { fail } = require('./httpError');
const { idOf } = require('./solicitacaoService');
const { inteiroDecimal, totalDespesa, chaveCategoria, nomeCategoria } = require('../../frontend/src/shared/utils/prestacaoCalculos');
const { decimal, data, texto, unidades, lista } = require('./prestacaoContasCalculo');

function despesa(row) {
  return {
    id: row.ID_PCD, categoriaId: row.PCD_FK_CATEGORIA, descricao: row.PCD_DESCRICAO,
    quantidadeMil: unidades(row.PCD_QUANTIDADE, 'a quantidade', 3), unitario: unidades(row.PCD_UNITARIO, 'o valor unitário'),
    total: inteiroDecimal(row.PCD_TOTAL, 2, 99999999999999), ...row.PCD_DADOS,
  };
}

function receita(row) {
  return { id: row.ID_PCR, descricao: row.PCR_DESCRICAO, valor: unidades(row.PCR_VALOR, 'o valor da receita'), ...row.PCR_DADOS };
}

async function lerItens(docId, transaction) {
  const participantes = await PrestacaoParticipante.findAll({
    where: { PCP_FK_PRESTACAO: docId }, order: [['ID_PCP', 'ASC']], transaction,
  });
  const despesas = await PrestacaoDespesa.findAll({
    where: { PCD_FK_PRESTACAO: docId }, order: [['ID_PCD', 'ASC']], transaction,
  });
  const receitas = await PrestacaoReceita.findAll({
    where: { PCR_FK_PRESTACAO: docId }, order: [['ID_PCR', 'ASC']], transaction,
  });
  const anexos = await PrestacaoAnexo.findAll({
    attributes: { exclude: ['PCA_CONTEUDO'] }, where: { PCA_FK_PRESTACAO: docId }, order: [['ID_PCA', 'ASC']], transaction,
  });
  return {
    participantes: participantes.map((row) => ({ ...row.PCP_DADOS, associadoId: row.PCP_FK_ASSOCIADO })),
    despesas: despesas.map(despesa),
    receitas: receitas.map(receita),
    anexos: anexos.map((row) => ({
      id: row.ID_PCA, despesaId: row.PCA_FK_DESPESA, nome: row.PCA_NOME, tipo: row.PCA_TIPO,
      tamanho: row.PCA_TAMANHO, data: row.PCA_CRIADO_EM,
    })),
  };
}

function idDoItem(item, atuais, usadas) {
  if (item.id == null) return null;
  const id = idOf(item.id, 'Item');
  if (usadas.has(id) || !atuais.has(id)) fail(400, 'Item repetido ou pertencente a outra prestação.');
  usadas.add(id);
  return id;
}

function normalizarNomeCategoria(valor) {
  return texto(typeof valor === 'string' ? nomeCategoria(valor) : valor, 'nome da categoria', 100, true);
}

async function normalizarDespesas(entrada, anteriores, transaction) {
  const linhas = lista(entrada, 'despesas');
  const atuais = new Map(anteriores.map((item) => [item.id, item]));
  const idsCategoria = [...new Set(linhas.filter((item) => item.categoriaId != null)
    .map((item) => idOf(item.categoriaId, 'Categoria')))];
  // A gravação da prestação e o cadastro financeiro compartilham o mesmo bloqueio transacional.
  const porNome = linhas.some((item) => item.categoriaNome != null);
  const cadastradas = await PrestacaoCategoria.findAll({
    where: porNome ? undefined : { ID_PCC: idsCategoria }, order: [['PCC_ATIVA', 'DESC'], ['ID_PCC', 'ASC']], transaction,
  });
  const categorias = new Map(cadastradas.map((cat) => [cat.ID_PCC, cat]));
  const nomes = new Map();
  if (porNome) for (const cat of cadastradas) {
    const chave = chaveCategoria(cat.PCC_NOME);
    if (!nomes.has(chave)) nomes.set(chave, cat);
  }
  const usadas = new Set();
  const despesas = [];
  for (const item of linhas) {
    const id = idDoItem(item, atuais, usadas);
    const categoriaId = item.categoriaId == null ? null : Number(item.categoriaId);
    let categoria = categorias.get(categoriaId);
    if (item.categoriaNome != null) {
      if (categoriaId != null) fail(400, 'Informe apenas uma categoria por despesa.');
      const nome = normalizarNomeCategoria(item.categoriaNome);
      const chave = chaveCategoria(nome);
      categoria = nomes.get(chave);
      if (!categoria) {
        categoria = await PrestacaoCategoria.create({ PCC_NOME: nome }, { transaction });
        nomes.set(chave, categoria);
      }
    }
    if ((categoriaId && !categoria) || (categoria && !categoria.PCC_ATIVA && atuais.get(id)?.categoriaId !== categoria.ID_PCC)) {
      fail(400, categoria ? `A categoria “${categoria.PCC_NOME}” está inativa. Selecione uma categoria ativa.`
        : 'Selecione uma categoria de despesa ativa.');
    }
    const quantidadeMil = unidades(item.quantidade, 'a quantidade', 3);
    if (quantidadeMil === 0) fail(400, 'A quantidade da despesa deve ser maior que zero.');
    const unitario = unidades(item.unitario, 'o valor unitário');
    const total = totalDespesa(quantidadeMil, unitario);
    const fontesCaixa = lista(item.fontesCaixa ?? atuais.get(id)?.fontesCaixa ?? [], 'fontes do caixa').map((fonte) => ({
      itemId: idOf(fonte?.itemId, 'Parcela do caixa'), valor: fonte?.valor,
    }));
    if (fontesCaixa.length > 100 || new Set(fontesCaixa.map((fonte) => fonte.itemId)).size !== fontesCaixa.length
      || fontesCaixa.some((fonte) => !Number.isSafeInteger(fonte.valor) || fonte.valor <= 0)
      || fontesCaixa.reduce((soma, fonte) => soma + fonte.valor, 0) > total) fail(400, 'Confira as fontes de recursos da despesa.');
    despesas.push({
      id, categoriaId: categoria?.ID_PCC ?? null, descricao: texto(item.descricao, 'descrição da despesa', 180, true),
      quantidadeMil, unitario, total, ...(fontesCaixa.length && { fontesCaixa }),
      categoria: categoria?.PCC_NOME || '', data: data(item.data, 'Data da despesa'),
      fornecedor: texto(item.fornecedor, 'fornecedor', 160),
      documentoFiscal: texto(item.documentoFiscal, 'documento fiscal', 100),
      responsavelPagamento: texto(item.responsavelPagamento, 'responsável pelo pagamento', 120),
      ...(item.reembolsar === true && { reembolsar: true,
        responsavelPagamento: texto(item.responsavelPagamento, 'favorecido do reembolso', 120, true) }),
      ...(item.rateio != null && { rateio: require('./atividadeRateio').regra(item.rateio) }),
      observacao: texto(item.observacao, 'observação da despesa', 2000),
    });
  }
  return despesas;
}

function normalizarReceitas(entrada, anteriores) {
  const atuais = new Map(anteriores.map((item) => [item.id, item]));
  const usadas = new Set();
  return lista(entrada, 'receitas').map((item) => ({
    id: idDoItem(item, atuais, usadas),
    descricao: texto(item.descricao, 'descrição da receita', 180, true),
    valor: unidades(item.valor, 'o valor da receita'),
    origem: texto(item.origem, 'origem da receita', 160),
    data: data(item.data, 'Data da receita'),
    observacao: texto(item.observacao, 'observação da receita', 2000),
    ...(item.recebida === false && { recebida: false }),
    ...(item.rateio != null && { rateio: require('./atividadeRateio').regra(item.rateio) }),
  }));
}

async function gravarItens(id, { participantes, despesas, receitas }, anteriores, transaction) {
  const presentes = participantes.filter((item) => item.participou);
  const mantidos = new Set(presentes.map((item) => item.associadoId));
  const removidos = anteriores.participantes.filter((item) => !mantidos.has(item.associadoId)).map((item) => item.associadoId);
  if (removidos.length) {
    await PrestacaoParticipante.destroy({ where: { PCP_FK_PRESTACAO: id, PCP_FK_ASSOCIADO: removidos }, transaction });
  }
  await PrestacaoParticipante.bulkCreate(presentes.map((item) => ({
    PCP_FK_PRESTACAO: id, PCP_FK_ASSOCIADO: item.associadoId, PCP_DADOS: item,
  })), { updateOnDuplicate: ['PCP_DADOS'], transaction });

  for (const { model, chave, fk, itens, ant, valores } of [
    {
      model: PrestacaoDespesa, chave: 'ID_PCD', fk: 'PCD_FK_PRESTACAO', itens: despesas, ant: anteriores.despesas,
      valores: ({ id: itemId, categoriaId, descricao, quantidadeMil, unitario, total, ...dados }) => ({
        PCD_FK_CATEGORIA: categoriaId, PCD_DESCRICAO: descricao, PCD_QUANTIDADE: decimal(quantidadeMil, 3),
        PCD_UNITARIO: decimal(unitario), PCD_TOTAL: decimal(total), PCD_DADOS: dados,
      }),
    },
    {
      model: PrestacaoReceita, chave: 'ID_PCR', fk: 'PCR_FK_PRESTACAO', itens: receitas, ant: anteriores.receitas,
      valores: ({ id: itemId, descricao, valor, ...dados }) => ({
        PCR_DESCRICAO: descricao, PCR_VALOR: decimal(valor), PCR_DADOS: dados,
      }),
    },
  ]) {
    const mantidos = new Set(itens.map((item) => item.id));
    const removidos = ant.filter((item) => !mantidos.has(item.id)).map((item) => item.id);
    if (removidos.length) await model.destroy({ where: { [fk]: id, [chave]: removidos }, transaction });
    const novos = [];
    for (const item of itens) {
      const dados = valores(item);
      if (item.id) await model.update(dados, { where: { [fk]: id, [chave]: item.id }, transaction });
      else novos.push({ [fk]: id, ...dados });
    }
    if (novos.length) await model.bulkCreate(novos, { transaction });
  }
}

module.exports = { lerItens, normalizarDespesas, normalizarReceitas, gravarItens, normalizarNomeCategoria };
