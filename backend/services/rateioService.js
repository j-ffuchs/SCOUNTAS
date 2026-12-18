const { fail } = require('./httpError');
const { LIMITE_CENTAVOS } = require('../constants/caixas');

const proporcionais = new Set([
  'PARTICIPANTES', 'CONVIDADOS', 'PARTICIPANTES_E_CONVIDADOS', 'ASSOCIADOS_ATIVOS', 'RECEITAS', 'CONTRIBUICAO', 'PESOS',
]);

function inteiro(valor, min, max, campo) {
  if (!Number.isSafeInteger(valor) || valor < min || valor > max) fail(400, `Informe ${campo} válido.`);
  return BigInt(valor);
}

function dividir(total, pesos, soma) {
  const itens = pesos.map(({ destinoId, base }) => {
    const produto = total * base;
    return { destinoId, base, valor: produto / soma, resto: produto % soma };
  });
  const restante = Number(total - itens.reduce((acum, item) => acum + item.valor, 0n));
  const maiores = [...itens].sort((a, b) => a.resto === b.resto ? a.destinoId - b.destinoId : a.resto > b.resto ? -1 : 1);
  maiores.slice(0, restante).forEach((item) => { item.valor += 1n; });
  return itens;
}

function ratear({ totalCentavos, criterio, destinos }) {
  const total = inteiro(totalCentavos, 0, LIMITE_CENTAVOS, 'um valor de rateio');
  if (!Array.isArray(destinos) || !destinos.length) fail(400, 'Selecione os destinos do rateio.');
  const ids = new Set();
  const pesos = destinos.map((item) => {
    const destinoId = Number(inteiro(item?.destinoId, 1, 2147483647, 'um destino'));
    if (ids.has(destinoId)) fail(400, 'Um destino só pode participar uma vez.');
    ids.add(destinoId);
    let base;
    if (criterio === 'IGUALITARIO' || criterio === 'EXCLUSIVO') base = 1n;
    else if (criterio === 'PERCENTUAL') base = inteiro(item.base, 0, 10000, 'um percentual em centésimos');
    else if (criterio === 'VALOR') base = inteiro(item.base, 0, LIMITE_CENTAVOS, 'um valor manual');
    else if (proporcionais.has(criterio)) base = inteiro(item.base, 0, Number.MAX_SAFE_INTEGER, 'uma base de cálculo');
    else fail(400, 'Critério de rateio inválido.');
    return { destinoId, base };
  }).sort((a, b) => a.destinoId - b.destinoId);
  const soma = pesos.reduce((acum, item) => acum + item.base, 0n);
  if (criterio === 'EXCLUSIVO' && pesos.length !== 1) fail(400, 'Escolha um único destino.');
  if (criterio === 'PERCENTUAL' && soma !== 10000n) fail(400, 'Os percentuais devem totalizar 100%.');
  if (criterio === 'VALOR' && soma !== total) fail(400, 'Os valores devem somar o total do rateio.');
  if (criterio !== 'VALOR' && !soma) fail(400, 'A base proporcional deve ser maior que zero.');
  const valores = criterio === 'VALOR' ? pesos.map((item) => ({ ...item, valor: item.base })) : dividir(total, pesos, soma);
  const percentuais = soma ? dividir(10000n, pesos, soma) : [];
  return valores.map(({ destinoId, base, valor }, i) => ({
    destinoId, base: Number(base), valorCentavos: Number(valor), percentualCentesimos: Number(percentuais[i]?.valor ?? 0n),
  }));
}

module.exports = { ratear };
