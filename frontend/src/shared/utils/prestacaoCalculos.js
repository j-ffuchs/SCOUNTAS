// Valores monetários em centavos. Quantidades têm até três casas decimais.
function inteiroDecimal(valor, casas, limite = 999999999999) {
  if (typeof valor !== 'number' && typeof valor !== 'string') return null;
  const texto = String(valor).trim().replace(',', '.');
  if (!new RegExp('^\\d+(?:\\.\\d{1,' + casas + '})?$').test(texto)) return null;
  const [inteira, fracao = ''] = texto.split('.');
  const unidades = Number(inteira + fracao.padEnd(casas, '0'));
  return Number.isSafeInteger(unidades) && unidades <= limite ? unidades : null;
}

function totalDespesa(quantidadeMil, unitario) {
  return Number((BigInt(quantidadeMil) * BigInt(unitario) + 500n) / 1000n);
}

function calcularComplemento(valorAtividade, creditoUtilizado) {
  return Math.max(0, valorAtividade - creditoUtilizado);
}

function calcularParticipante({ valorAtividade, creditoUtilizado, valorPago, desconto, pagamentoConfirmado }) {
  const aPagar = calcularComplemento(valorAtividade, creditoUtilizado);
  return { aPagar, pendente: Math.max(0, aPagar - (pagamentoConfirmado ? valorPago : 0) - desconto) };
}

function nomeCategoria(valor) {
  return valor.trim().replace(/\s+/g, ' ');
}

function chaveCategoria(valor) {
  return nomeCategoria(valor).normalize('NFD').replace(/\p{M}/gu, '').toUpperCase();
}

function faltaJustificativaPagamento(pessoa) {
  return pessoa.participou && (pessoa.valorPago !== pessoa.aPagar || pessoa.desconto > 0) && !pessoa.justificativa?.trim();
}

// Valores de apresentação da conciliação que gerou o aviso, em centavos.
function valoresDaDivergencia(tipo, pessoa) {
  const recebido = pessoa.pagamentoConfirmado ? 'Valor recebido' : 'Valor declarado';
  switch (tipo) {
    case 'NAO_PARTICIPANTE':
      return { 'Crédito fora das receitas de participação': pessoa.creditoUtilizado };
    case 'CREDITO_EXCEDENTE':
      return { 'Valor individual': pessoa.valorAtividade, 'Crédito utilizado': pessoa.creditoUtilizado };
    case 'COMPLEMENTO_ALTERADO':
      return { 'Complemento anterior': pessoa.complementoAnterior, 'Complemento atual': pessoa.aPagar };
    case 'PAGAMENTO_NAO_CONFIRMADO':
      return { 'Valor declarado': pessoa.valorPago };
    case 'DESCONTO':
      return { 'Valor esperado': pessoa.aPagar, [recebido]: pessoa.valorPago, 'Desconto ou isenção': pessoa.desconto };
    case 'PAGAMENTO_EXCEDENTE':
    case 'PAGAMENTO_PARCIAL':
      return { 'Valor esperado': pessoa.aPagar, [recebido]: pessoa.valorPago, 'Diferença': Math.abs(pessoa.aPagar - pessoa.valorPago) };
    default:
      return undefined;
  }
}

function divergenciasDe(participantes) {
  const divergencias = [];
  for (const pessoa of participantes) {
    function registrar(tipo, motivo, critica = true, detalhes) {
      const valores = valoresDaDivergencia(tipo, pessoa);
      divergencias.push({ associadoId: pessoa.associadoId, nome: pessoa.nome, tipo, mensagem: `${pessoa.nome} — ${motivo}`,
        critica, ...(valores && { valores }), ...detalhes });
    }
    if (pessoa.inconsistencias?.length) {
      const valor = pessoa.creditoNaoConciliado
        ? ' Há ' + (pessoa.creditoNaoConciliado / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) + ' de consumo pendente de conciliação.'
        : '';
      registrar('CREDITO_INCONSISTENTE', `confira os itens de crédito ${pessoa.inconsistencias.join(', ')}.${valor}`);
    }
    if (pessoa.solicitacoesPendentes?.length) {
      registrar('CREDITO_PENDENTE', `solicitação pendente nº ${[...new Set(pessoa.solicitacoesPendentes)].join(', ')}.`);
    }
    if (!pessoa.participou && pessoa.creditoUtilizado > 0) {
      registrar('NAO_PARTICIPANTE', 'crédito baixado para associado que não participou.', !pessoa.justificativa, {
        creditoUtilizado: pessoa.creditoUtilizado, justificativa: pessoa.justificativa,
      });
    }
    if (pessoa.creditoUtilizado > pessoa.valorAtividade) {
      registrar('CREDITO_EXCEDENTE', 'crédito utilizado acima do valor individual.', !pessoa.justificativa);
    }
    if (!pessoa.participou) continue;
    if (pessoa.complementoAnterior != null) {
      registrar('COMPLEMENTO_ALTERADO', 'o complemento devido mudou. Confira o pagamento e grave a prestação.');
    }
    if (pessoa.valorPago > 0 && !pessoa.pagamentoConfirmado) {
      registrar('PAGAMENTO_NAO_CONFIRMADO', 'pagamento de uma prestação anterior. Confira os valores e grave a prestação.');
    }
    const faltaJustificativa = faltaJustificativaPagamento(pessoa);
    if (pessoa.desconto && (pessoa.valorPago + pessoa.desconto > pessoa.aPagar || faltaJustificativa)) {
      registrar('DESCONTO', 'confira o valor e a justificativa do desconto ou isenção.');
    } else if (pessoa.valorPago > pessoa.aPagar) {
      registrar('PAGAMENTO_EXCEDENTE', 'pagamento acima do valor complementar.', faltaJustificativa);
    } else if (pessoa.valorPago < pessoa.aPagar) {
      if (pessoa.desconto && pessoa.pendente === 0) registrar('DESCONTO', 'pagamento com desconto ou isenção.', false);
      else registrar('PAGAMENTO_PARCIAL', 'pagamento abaixo do valor complementar.', faltaJustificativa);
    }
  }
  return divergencias;
}

function calcularResumo(participantes, despesas, receitas) {
  const resumo = {
    participantes: 0, creditos: 0, pagos: 0, pendentes: 0, outrasReceitas: 0,
    despesas: 0, creditosDivergentes: 0, pagamentosDivergentes: 0,
  };
  for (const pessoa of participantes) {
    if (pessoa.participou) {
      resumo.participantes += 1;
      resumo.creditos += pessoa.creditoUtilizado;
      resumo.pagos += pessoa.valorPago;
      resumo.pendentes += pessoa.pendente;
    } else {
      resumo.creditosDivergentes += pessoa.creditoUtilizado;
    }
  }
  for (const item of despesas) resumo.despesas += item.total;
  for (const item of receitas) resumo.outrasReceitas += item.valor;
  resumo.receitas = resumo.creditos + resumo.pagos + resumo.outrasReceitas;
  resumo.saldo = resumo.receitas - resumo.despesas;
  return resumo;
}

module.exports = {
  inteiroDecimal, totalDespesa, calcularComplemento, calcularParticipante, calcularResumo, divergenciasDe,
  faltaJustificativaPagamento, valoresDaDivergencia, nomeCategoria, chaveCategoria,
};
