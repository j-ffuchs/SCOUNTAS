const { ratear } = require('./rateioService');
const { inteiro } = require('./eventoContasEntrada');
const { fail } = require('./httpError');

const campos = ['bruto', 'taxas', 'creditos', 'despesas', 'compartilhadas', 'reembolsos', 'pendente', 'recebido'];
const exclusivo = { criterio: 'EXCLUSIVO', destinos: [] };
const valores = () => Object.fromEntries(campos.map((campo) => [campo, 0]));
const porId = (lista, chave = 'id') => new Map(lista.map((row) => [row[chave], row]));
const somar = (lista, fn) => lista.reduce((total, item) => total + fn(item), 0);
const fechar = (r) => ({ ...r, resultado: r.bruto - r.taxas - r.creditos - r.despesas - r.compartilhadas });

function dividir(total, regra, candidatos) {
  if (!total) return [];
  const dados = porId(candidatos);
  const regraDe = regra || { criterio: 'IGUALITARIO', destinos: [] };
  const selecionados = regraDe.destinos.length ? regraDe.destinos : candidatos.map(({ id }) => ({ id }));
  if (selecionados.some(({ id }) => !dados.has(id))) fail(400, 'O rateio contém destino fora do escopo do lançamento.');
  const ordenados = [...selecionados].sort((a, b) => typeof a.id === 'number' ? a.id - b.id : a.id.localeCompare(b.id, 'en'));
  const destinos = ordenados.map(({ id, base }, i) => {
    const row = dados.get(id);
    const bases = {
      PARTICIPANTES: row.participantes,
      CONVIDADOS: row.convidados,
      PARTICIPANTES_E_CONVIDADOS: (row.participantes || 0) + (row.convidados || 0),
      ASSOCIADOS_ATIVOS: row.ativos,
      RECEITAS: row.receitas,
      CONTRIBUICAO: row.contribuicao,
    };
    return { destinoId: i + 1, base: base ?? bases[regraDe.criterio] ?? 0 };
  });
  return ratear({ totalCentavos: total, criterio: regraDe.criterio, destinos }).map((item) => ({
    id: ordenados[item.destinoId - 1].id, base: item.base, valor: item.valorCentavos, percentual: item.percentualCentesimos,
  }));
}

function calcular(conteudo, { caixas, creditos }) {
  const geral = caixas.find((item) => item.tipo === 'GERAL');
  const catalogo = porId(caixas);
  const ops = porId(conteudo.operacoes, 'chave');
  const resumo = valores();
  const caixasApurados = new Map();
  const operacoesApuradas = new Map(conteudo.operacoes.map((op) => [
    op.chave, { id: op.chave, descricao: op.descricao, ...valores() },
  ]));
  const comuns = { id: 'COMUNS', descricao: 'Diretoria e despesas comuns', ...valores() };
  const basesReceita = new Map();
  for (const op of conteudo.operacoes) {
    for (const { id } of op.caixas) {
      if (!catalogo.has(id)) fail(400, 'Uma operação cita caixa desconhecido.');
      if (!caixasApurados.has(id)) caixasApurados.set(id, { id, ...valores() });
    }
    basesReceita.set(op.chave, new Map());
  }
  const candidatos = (op) => op.caixas.map((meta) => ({
    ...meta, ativos: catalogo.get(meta.id).ativos, receitas: basesReceita.get(op.chave).get(meta.id) || 0,
  }));
  const ratearCaixas = (total, op, regra) => dividir(total, op.caixas.length === 1 ? exclusivo : regra, candidatos(op));
  function acumular({ caixaId, operacao, campo, valor }) {
    if (!caixasApurados.has(caixaId)) caixasApurados.set(caixaId, { id: caixaId, ...valores() });
    caixasApurados.get(caixaId)[campo] += valor;
    (operacoesApuradas.get(operacao) || comuns)[campo] += valor;
    resumo[campo] += valor;
  }

  const receitas = conteudo.receitas.map((r) => {
    const bruto = r.conferido ?? r.bruto;
    const liquido = bruto - r.taxas;
    const pendente = liquido - r.recebido;
    if (r.origem === 'TICKETS_INDIVIDUAIS') return { chave: r.chave, bruto, liquido, pendente, separado: true, rateio: [] };
    const op = ops.get(r.operacao);
    const deducao = somar(r.creditos, (id) => {
      if (!creditos.has(id)) fail(400, 'Crédito de origem inválido para este evento.');
      return creditos.get(id);
    });
    if (deducao > liquido) fail(400, 'Os créditos vinculados excedem a receita líquida da operação.');
    const regra = r.rateio ?? op.rateioReceitas;
    if (op.caixas.length > 1 && regra?.criterio === 'RECEITAS') fail(400, 'O rateio da receita exige uma base independente da própria arrecadação.');
    const parcelas = ratearCaixas(liquido || bruto, op, regra);
    const bases = parcelas.map(({ id, valor, base }) => ({ id, contribuicao: valor || base }));
    const proporcional = { criterio: 'CONTRIBUICAO', destinos: [] };
    const taxas = porId(dividir(r.taxas, proporcional, bases));
    const deducoes = porId(dividir(deducao, proporcional, parcelas.map(({ id, valor }) => ({ id, contribuicao: valor }))));
    const pendentes = porId(dividir(pendente, proporcional, parcelas.map(({ id, valor }) => ({ id, contribuicao: valor }))));
    const rateio = parcelas.map(({ id, valor, ...base }) => {
      const taxa = taxas.get(id)?.valor || 0;
      const credito = deducoes.get(id)?.valor || 0;
      const aReceber = pendentes.get(id)?.valor || 0;
      const parteLiquida = liquido ? valor : 0;
      const totais = { bruto: parteLiquida + taxa, taxas: taxa, creditos: credito, pendente: aReceber, recebido: parteLiquida - aReceber };
      for (const [campo, valor] of Object.entries(totais)) acumular({ caixaId: id, operacao: r.operacao, campo, valor });
      const porCaixa = basesReceita.get(op.chave);
      porCaixa.set(id, (porCaixa.get(id) || 0) + totais.bruto);
      return { caixaId: id, ...base, ...totais };
    });
    return { chave: r.chave, bruto, liquido, pendente, deducao, rateio };
  });

  const receitaPorChave = porId(conteudo.receitas, 'chave');
  const taxasVinculadas = new Set();
  const despesas = conteudo.despesas.map((d) => {
    if (d.taxaReceita) {
      const r = receitaPorChave.get(d.taxaReceita);
      if (!r || r.origem === 'TICKETS_INDIVIDUAIS' || d.operacao !== r.operacao || r.taxas !== d.total
          || d.reembolsar || taxasVinculadas.has(r.chave)) fail(400, 'Vincule a taxa uma única vez à receita da mesma operação e pelo mesmo valor.');
      taxasVinculadas.add(r.chave);
      return { chave: d.chave, total: d.total, jaContada: true, rateio: [] };
    }
    const participantes = [...caixasApurados.keys()];
    const opDespesa = ops.get(d.operacao);
    let rateio;
    if (d.caixaExclusivo && opDespesa?.caixas.length !== 1) {
      const elegiveis = opDespesa ? opDespesa.caixas.map(({ id }) => id) : [...participantes, geral.id];
      if (!elegiveis.includes(d.caixaExclusivo)) fail(400, 'A despesa exclusiva deve pertencer a um caixa participante.');
      rateio = [{ caixaId: d.caixaExclusivo, operacao: d.operacao, valor: d.total, base: 1, percentual: 10_000 }];
    } else {
      const operacoes = d.operacao ? [{ id: d.operacao, valor: d.total }] : dividir(d.total, d.rateioOperacoes,
        [...ops.values()].map((op) => ({
          id: op.chave, receitas: operacoesApuradas.get(op.chave).bruto,
          participantes: somar(op.caixas, (c) => c.participantes), convidados: somar(op.caixas, (c) => c.convidados),
          ativos: somar(op.caixas, (c) => catalogo.get(c.id).ativos),
        })));
      rateio = operacoes.flatMap(({ id, valor }) => {
        const op = ops.get(id);
        return ratearCaixas(valor, op, d.rateio ?? op.rateioDespesas).map(({ id: caixaId, ...parte }) => ({
          caixaId, operacao: id, ...parte,
        }));
      });
    }
    for (const { caixaId, operacao, valor } of rateio) {
      acumular({ caixaId, operacao, campo: d.operacao ? 'despesas' : 'compartilhadas', valor });
      if (d.reembolsar) acumular({ caixaId, operacao, campo: 'reembolsos', valor });
    }
    return { chave: d.chave, total: d.total, rateio };
  });
  for (const campo of campos) inteiro(resumo[campo], 'o total monetário da prestação');
  const resultadoCaixas = [...caixasApurados.values()].map(fechar);
  const porCaixa = porId(resultadoCaixas);
  const faltas = new Map(resultadoCaixas.filter((c) => c.resultado < 0).map((c) => [c.id, -c.resultado]));
  for (const c of conteudo.coberturas) {
    if ((c.origemId && !catalogo.has(c.origemId)) || c.valor > (faltas.get(c.caixaId) ?? 0)) fail(400, 'A cobertura deve corresponder ao déficit do caixa.');
    faltas.set(c.caixaId, faltas.get(c.caixaId) - c.valor);
  }
  const insuficiencias = [...faltas].filter(([, falta]) => falta).map(([caixaId, valor]) => ({ caixaId, valor }));
  let distribuicao = null;
  if (conteudo.distribuicao) {
    const { valor, rateio } = conteudo.distribuicao;
    const cobrancas = somar(conteudo.coberturas.filter((c) => c.origemId === geral.id && c.caixaId !== geral.id), (c) => c.valor);
    if (!rateio?.destinos.length || valor > (porCaixa.get(geral.id)?.resultado || 0) - cobrancas) {
      fail(400, 'A distribuição deve usar o resultado disponível do Caixa Geral e indicar as seções.');
    }
    distribuicao = {
      origemId: geral.id, valor, criterio: rateio.criterio,
      destinos: dividir(valor, rateio, caixas.filter((c) => c.tipo === 'SECAO').map((c) => ({
        ...c, receitas: Math.max(0, porCaixa.get(c.id)?.resultado || 0),
        participantes: somar(conteudo.operacoes, (op) => op.caixas.find((item) => item.id === c.id)?.participantes || 0),
        convidados: somar(conteudo.operacoes, (op) => op.caixas.find((item) => item.id === c.id)?.convidados || 0),
      }))).map(({ id: caixaId, ...item }) => ({ caixaId, ...item })),
    };
  }
  return {
    resumo: fechar(resumo), caixas: resultadoCaixas,
    operacoes: [...operacoesApuradas.values(), ...(comuns.compartilhadas ? [comuns] : [])].map(fechar),
    receitas, despesas, insuficiencias, distribuicao,
  };
}

module.exports = { calcular, dividir };
