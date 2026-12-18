const { isDeepStrictEqual } = require('node:util');
const { LIMITE_CENTAVOS } = require('../constants/caixas');
const { totalDespesa } = require('../../frontend/src/shared/utils/prestacaoCalculos');
const { data, lista, texto } = require('./prestacaoContasCalculo');
const { meios, idObrigatorio } = require('./caixaDocumentos');
const { fail } = require('./httpError');
const { idDoFiltro } = require('./userAccessScope');

const origens = ['COLETIVA', 'TICKETS_INDIVIDUAIS', 'MISTA'];
const criterios = ['IGUALITARIO', 'PERCENTUAL', 'VALOR', 'PESOS'];
const basesManuais = { PERCENTUAL: 10_000, VALOR: LIMITE_CENTAVOS, PESOS: Number.MAX_SAFE_INTEGER };
const criteriosAnteriores = ['PARTICIPANTES', 'CONVIDADOS', 'PARTICIPANTES_E_CONVIDADOS', 'ASSOCIADOS_ATIVOS', 'EXCLUSIVO'];

function inteiro(valor, nome, minimo = 0, maximo = LIMITE_CENTAVOS) {
  if (!Number.isSafeInteger(valor) || valor < minimo || valor > maximo) fail(400, `Confira ${nome}.`);
  return valor;
}

function chave(valor, nome = 'identificador da linha') {
  if (typeof valor !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(valor)) fail(400, `Confira ${nome}.`);
  return valor;
}

function regra(entrada, nome, { anterior, receita = false, distribuicao = false, id = idObrigatorio } = {}) {
  if (entrada == null) return null;
  const { criterio } = entrada;
  if (!criterios.includes(criterio) && !(criterio === 'RECEITAS' && !receita) && !(criterio === 'EXCLUSIVO' && distribuicao)) {
    if (criteriosAnteriores.includes(criterio) && isDeepStrictEqual(entrada, anterior)) return anterior;
    fail(400, `Confira o critério de ${nome}.`);
  }
  const limite = Object.hasOwn(basesManuais, criterio) ? basesManuais[criterio] : null;
  const destinos = lista(entrada.destinos, nome).map((d) => ({
    id: id(d.id, 'o destino do rateio'),
    ...(limite != null && { base: inteiro(d.base, 'a base do rateio', 0, limite) }),
  }));
  if (new Set(destinos.map((d) => d.id)).size !== destinos.length) fail(400, 'Um destino só pode participar uma vez.');
  if (limite != null && !destinos.length) fail(400, `Informe as bases do rateio de ${nome}.`);
  if (criterio === 'PERCENTUAL' && destinos.reduce((total, d) => total + d.base, 0) !== 10_000) {
    fail(400, 'Os percentuais devem totalizar 100%.');
  }
  if (criterio === 'PESOS' && !destinos.some((d) => d.base > 0)) fail(400, 'Informe ao menos um peso maior que zero.');
  return { criterio, destinos };
}

const porChave = (itens) => new Map(itens?.map((item) => [item.chave, item]));

function normalizar({ operacoes, receitas, despesas, coberturas, distribuicao, observacoes }, financeiro, anterior) {
  const opsAnteriores = porChave(anterior?.operacoes);
  const receitasAnteriores = porChave(anterior?.receitas);
  const despesasAnteriores = porChave(anterior?.despesas);
  const ops = lista(operacoes, 'operações').map((op) => {
    const anterior = opsAnteriores.get(op.chave);
    const caixasAnteriores = new Map(anterior?.caixas.map((c) => [c.id, c]));
    const caixas = lista(op.caixas, 'caixas participantes').map((c) => {
      const id = idObrigatorio(c.id, 'a seção ou diretoria da operação');
      const caixaAnterior = caixasAnteriores.get(id);
      return { id, participantes: caixaAnterior?.participantes ?? 0, convidados: caixaAnterior?.convidados ?? 0 };
    });
    const compartilhada = caixas.length > 1;
    return {
      chave: chave(op.chave), descricao: texto(op.descricao, 'descrição da operação', 180, true),
      responsavel: texto(op.responsavel, 'responsável', 160),
      observacoes: texto(op.observacoes, 'observações', 2000), caixas,
      rateioReceitas: compartilhada ? regra(op.rateioReceitas, 'receitas', { receita: true, anterior: anterior?.rateioReceitas }) : null,
      rateioDespesas: compartilhada ? regra(op.rateioDespesas, 'despesas', { anterior: anterior?.rateioDespesas }) : null,
    };
  });
  if (ops.some((op) => !op.caixas.length || new Set(op.caixas.map((c) => c.id)).size !== op.caixas.length)
    || new Set(ops.map((op) => op.chave)).size !== ops.length) fail(400, 'Informe caixas distintos e uma chave única para cada operação.');
  const porOperacao = porChave(ops);
  const normReceitas = lista(receitas, 'receitas').map((r) => {
    const op = porOperacao.get(r.operacao);
    if (!op || !meios.includes(r.meio) || !origens.includes(r.origem)) fail(400, 'Confira a operação, o meio e a origem da receita.');
    const bruto = inteiro(r.bruto, 'o valor bruto', 1);
    const conferido = financeiro && r.conferido != null ? inteiro(r.conferido, 'o valor conferido') : null;
    const taxas = inteiro(r.taxas ?? 0, 'as taxas', 0, conferido ?? bruto);
    const recebido = financeiro ? inteiro(r.recebido ?? 0, 'o valor efetivamente recebido', 0, (conferido ?? bruto) - taxas) : 0;
    const creditos = (Array.isArray(r.creditos) ? r.creditos : []).map((id) => idObrigatorio(id, 'o crédito de origem'));
    if (creditos.length > 2000 || (creditos.length && r.origem !== 'MISTA')) fail(400, 'Vincule créditos somente a receitas de origem mista.');
    if (creditos.length && !financeiro) fail(403, 'A vinculação de créditos exige conferência da diretoria financeira.');
    return {
      chave: chave(r.chave), operacao: r.operacao, origem: r.origem, meio: r.meio,
      data: data(r.data, 'Data da receita', true), bruto, conferido, taxas, recebido, creditos,
      divergencia: financeiro ? texto(r.divergencia, 'justificativa da divergência', 1000, conferido != null && conferido !== bruto) : '',
      documento: texto(r.documento, 'comprovante', 240), observacoes: texto(r.observacoes, 'observações', 2000),
      rateio: op.caixas.length > 1 && r.origem !== 'TICKETS_INDIVIDUAIS'
        ? regra(r.rateio, 'receita', { receita: true, anterior: receitasAnteriores.get(r.chave)?.rateio }) : null,
    };
  });
  const normDespesas = lista(despesas, 'despesas').map((d) => {
    const op = porOperacao.get(d.operacao);
    if (d.operacao != null && !op) fail(400, 'Confira a operação da despesa.');
    const anterior = despesasAnteriores.get(d.chave);
    const caixaExclusivo = op?.caixas.length === 1 ? null : idDoFiltro(d.caixaExclusivo, 'Caixa responsável');
    const quantidadeMil = inteiro(d.quantidadeMil, 'a quantidade', 1, 999_999_999_999);
    const unitario = inteiro(d.unitario, 'o valor unitário', 1);
    const total = inteiro(totalDespesa(quantidadeMil, unitario), 'o valor total da despesa', 1);
    return {
      chave: chave(d.chave), operacao: d.operacao ?? null, descricao: texto(d.descricao, 'descrição da despesa', 180, true),
      categoriaId: idDoFiltro(d.categoriaId, 'Categoria'), categoriaNome: texto(d.categoriaNome, 'categoria', 100),
      data: data(d.data, 'Data da despesa', true), quantidadeMil, unitario, total,
      fornecedor: texto(d.fornecedor, 'fornecedor', 160),
      responsavel: texto(d.responsavel, 'responsável pela aquisição', 160),
      pagador: texto(d.pagador, 'responsável pelo pagamento', 160, d.reembolsar === true),
      reembolsar: d.reembolsar === true, documento: texto(d.documento, 'comprovante', 240),
      observacoes: texto(d.observacoes, 'observações', 2000),
      taxaReceita: d.taxaReceita ? chave(d.taxaReceita) : null,
      caixaExclusivo,
      rateio: op?.caixas.length !== 1 && !caixaExclusivo && !d.taxaReceita
        ? regra(d.rateio, 'despesa', { anterior: anterior?.rateio }) : null,
      rateioOperacoes: !op && !caixaExclusivo
        ? regra(d.rateioOperacoes, 'despesa compartilhada', { id: chave, anterior: anterior?.rateioOperacoes }) : null,
    };
  });
  const linhas = [...normReceitas, ...normDespesas];
  if (new Set(linhas.map((item) => item.chave)).size !== linhas.length) fail(400, 'Uma linha não pode ser informada duas vezes.');
  const creditos = normReceitas.flatMap((r) => r.creditos);
  if (new Set(creditos).size !== creditos.length) fail(400, 'Cada crédito individual só pode ser financiado uma vez.');
  const normCobertura = financeiro ? lista(coberturas, 'fontes de cobertura').map((item) => ({
    caixaId: idObrigatorio(item.caixaId, 'o caixa com déficit'), origemId: idDoFiltro(item.origemId, 'Caixa de cobertura'),
    valor: inteiro(item.valor, 'o valor da cobertura', 1),
    documento: texto(item.documento, 'a justificativa ou referência da cobertura', 240, true), confirmada: item.confirmada === true,
  })) : [];
  const normDistribuicao = financeiro && distribuicao != null ? {
    valor: inteiro(distribuicao.valor, 'o valor da distribuição', 1),
    rateio: regra(distribuicao.rateio, 'distribuição do Caixa Geral', { distribuicao: true, anterior: anterior?.distribuicao?.rateio }),
  } : null;
  return {
    operacoes: ops, receitas: normReceitas, despesas: normDespesas, coberturas: normCobertura,
    distribuicao: normDistribuicao, observacoes: texto(observacoes, 'observações gerais', 2000),
  };
}

module.exports = { normalizar, inteiro, chave };
