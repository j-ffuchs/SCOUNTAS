const { Op } = require('sequelize');
const { Associado, Categoria } = require('../models');
const { fail } = require('./httpError');
const { idOf } = require('./solicitacaoService');
const { carregarCreditos, vazio } = require('./prestacaoContasCreditos');
const { inteiroDecimal, calcularComplemento, calcularParticipante, calcularResumo, divergenciasDe } = require('../../frontend/src/shared/utils/prestacaoCalculos');

const decimal = (valor, casas = 2) => (valor / 10 ** casas).toFixed(casas);
const hoje = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
function texto(valor, campo, max, obrigatorio = false) {
  if (valor != null && typeof valor !== 'string') fail(400, `${campo} inválido.`);
  const limpo = (valor || '').trim();
  if ((obrigatorio && !limpo) || limpo.length > max || limpo.includes('\0')) fail(400, `Confira o campo ${campo} (até ${max} caracteres válidos).`);
  return limpo;
}
function data(valor, campo, obrigatorio = false) {
  if ((valor == null || valor === '') && !obrigatorio) return null;
  if (typeof valor !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(valor)
      || !Number.isFinite(Date.parse(valor)) || new Date(valor).toISOString().slice(0, 10) !== valor) {
    fail(400, `${campo} inválida.`);
  }
  return valor;
}
function unidades(valor, campo, casas = 2) {
  const resultado = inteiroDecimal(valor, casas);
  if (resultado === null) fail(400, `Informe ${campo} com até ${casas} casas decimais e sem valores negativos.`);
  return resultado;
}
function lista(valor, campo) {
  if (!Array.isArray(valor) || valor.length > 2000 || valor.some((item) => !item || typeof item !== 'object' || Array.isArray(item))) {
    fail(400, `Lista de ${campo} inválida ou acima de 2.000 itens.`);
  }
  return valor;
}

async function baseParticipantes(atividade, existentes, convidados, transaction) {
  const creditos = await carregarCreditos(atividade.ID_ATIVIDADE, transaction);
  const vinculados = [...new Set([...creditos.keys(), ...existentes, ...convidados])];
  const secoes = atividade.secoes?.map(({ id }) => id) || [atividade.ATI_FK_SESSAO];
  const criterios = [{ ASS_FK_SESSAO: secoes, ASS_ATIVO: true,
    ...(secoes.length === 1 && { '$Categoria.CAT_NOME$': 'Beneficiário' }) }];
  if (vinculados.length) criterios.push({ ID_ASSOCIADO: vinculados });
  const pessoas = await Associado.findAll({
    where: { [Op.or]: criterios }, include: [Categoria],
    attributes: ['ID_ASSOCIADO', 'ASS_FK_SESSAO', 'ASS_NOME', 'ASS_ATIVO'], transaction,
  });
  return pessoas.map((pessoa) => ({
    associadoId: pessoa.ID_ASSOCIADO, nome: pessoa.ASS_NOME, ativo: pessoa.ASS_ATIVO,
    outraSecao: !secoes.includes(pessoa.ASS_FK_SESSAO), secaoId: pessoa.ASS_FK_SESSAO,
    categoria: pessoa.Categoria?.CAT_NOME,
    beneficiario: pessoa.Categoria?.CAT_NOME === 'Beneficiário',
    ...vazio(), ...creditos.get(pessoa.ID_ASSOCIADO),
  })).sort((a, b) => Number(b.ativo) - Number(a.ativo) || a.nome.localeCompare(b.nome, 'pt-BR'));
}

function normalizarParticipantes(entradas) {
  const resultado = new Map();
  for (const item of lista(entradas, 'participantes')) {
    if (item.participou !== true) continue;
    const id = idOf(item.associadoId, 'Associado');
    if (resultado.has(id)) fail(400, 'O mesmo associado foi informado mais de uma vez.');
    const valorPago = item.valorPago == null ? undefined : unidades(item.valorPago, 'o valor pago');
    const complementoInformado = item.aPagar == null ? undefined : unidades(item.aPagar, 'o complemento exibido');
    const desconto = unidades(item.desconto ?? 0, 'o desconto');
    const observacao = texto(item.observacao, 'observação do participante', 2000);
    const justificativa = texto(item.justificativa, 'justificativa da divergência', 2000);
    const motivoConvidado = texto(item.motivoConvidado, 'justificativa do convidado', 1000);
    resultado.set(id, { valorPago, desconto, observacao, justificativa, motivoConvidado,
      complementoInformado, pagamentoConfirmado: item.pagamentoConfirmado !== false });
  }
  return resultado;
}

function normalizarJustificativas(entradas) {
  const resultado = new Map();
  for (const item of lista(entradas, 'justificativas de não participantes')) {
    const id = idOf(item.associadoId, 'Associado');
    if (resultado.has(id)) fail(400, 'A justificativa do associado foi informada mais de uma vez.');
    resultado.set(id, texto(item.justificativa, 'justificativa da divergência', 2000));
  }
  return resultado;
}

async function conciliar(atividade, entradas, anteriores, justificativas, podeConvidar, transaction) {
  const selecionados = [...entradas.keys()];
  const base = await baseParticipantes(atividade, [...anteriores.keys()], selecionados, transaction);
  const disponiveis = new Set(base.map((item) => item.associadoId));
  if (selecionados.some((id) => !disponiveis.has(id))) fail(400, 'Há associado indisponível para esta atividade.');
  const valorAtividade = unidades(atividade.ATI_CUSTO_INDIV, 'o valor individual da atividade');
  const participantes = base.map((pessoa) => {
    const input = entradas.get(pessoa.associadoId);
    const anterior = anteriores.get(pessoa.associadoId);
    const participou = Boolean(input);
    const temCredito = pessoa.creditoSolicitado || pessoa.inconsistencias.length;
    const historico = Boolean(anterior) || temCredito;
    const outraSecao = pessoa.outraSecao;
    const convidadoAnterior = anterior?.participou && (anterior.convidado || !anterior.outraSecao);
    const elegivel = pessoa.beneficiario || (!outraSecao && atividade.secoes?.length > 1);
    if (input && !historico && (!elegivel || !pessoa.ativo)) fail(400, 'Selecione um associado ativo elegível.');
    if (participou && outraSecao && !convidadoAnterior) {
      if (!podeConvidar) fail(403, 'Você precisa de autorização para incluir convidados de outras seções.');
      if (!input.motivoConvidado) fail(400, `Justifique a inclusão de ${pessoa.nome} como convidado.`);
    }
    if (participou && outraSecao && anterior?.convidado && !podeConvidar
        && input.motivoConvidado !== anterior.motivoConvidado) fail(403, 'A justificativa do convidado exige autorização.');
    const valorPago = input?.valorPago ?? (participou && anterior?.participou ? anterior.valorPago : undefined)
      ?? calcularComplemento(valorAtividade, pessoa.creditoUtilizado);
    const registro = {
      ...pessoa, valorAtividade, participou, valorPago, desconto: input?.desconto ?? 0,
      observacao: input?.observacao || '', motivoConvidado: input?.motivoConvidado || '',
      justificativa: participou ? input.justificativa : (pessoa.creditoUtilizado > 0 && justificativas.get(pessoa.associadoId)) || '',
      pagamentoConfirmado: Boolean(input?.pagamentoConfirmado), convidado: participou && outraSecao && Boolean(input.motivoConvidado),
    };
    return { ...registro, ...calcularParticipante(registro) };
  });
  return participantes;
}

function apurar(participantes, despesas, receitas) {
  const resumo = calcularResumo(participantes, despesas, receitas);
  if (despesas.some((item) => !Number.isSafeInteger(item.total) || item.total > 99999999999999)
      || Object.values(resumo).some((valor) => !Number.isSafeInteger(valor) || Math.abs(valor) > 99999999999999)) {
    fail(400, 'Os totais excedem o limite monetário da prestação.');
  }
  return { resumo, divergencias: divergenciasDe(participantes) };
}

module.exports = { decimal, hoje, texto, data, unidades, lista, normalizarParticipantes, normalizarJustificativas, conciliar, apurar };
