const fs = require('fs');
const path = require('path');
const { Op } = require('sequelize');
const {
  sequelize,
  LanCredito,
  SolCredito,
  UsoCredito,
  Parametro,
  Atividade,
  Associado,
  Sessao,
  Ramo,
} = require('../models');
const { fail } = require('./httpError');

const PERFIS_EQUIPE = ['Chefe de Seção', 'Assistente', 'Chefe Assistente'];
const USO_ATIVO = ['RESERVADO', 'CONSUMIDO'];
const USO_SALDO = [...USO_ATIVO, 'ESTORNO'];
const SITUACOES_OCUPAM = ['ABERTA', 'AUTORIZADA', 'BAIXADA'];

function transacaoDeSolicitacoes(operacao) {
  return sequelize.transaction(async (transaction) => {
    // Uma baixa pode agrupar atividades diferentes. Todos os escritores entram
    // pelo mesmo bloqueio antes de travar documentos, atividades ou lançamentos.
    await sequelize.query('SELECT pg_advisory_xact_lock(196629, 1)', { transaction });
    return operacao(transaction);
  });
}

function money(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.round((number + Number.EPSILON) * 100) / 100;
}

function todayISO() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

function dateOnly(value) {
  if (!value) return '';
  if (typeof value === 'string') return value.slice(0, 10);
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${date.getUTCFullYear()}-${month}-${day}`;
}

function creditoDe(row) {
  return row.LCR_ESTORNADO_EM ? 0 : money(Number(row.LCR_VALOR_TOTAL) * Number(row.LCR_PERCENTUAL) / 100);
}

function paraCentavos(value) {
  return Math.round(money(value) * 100);
}

function deCentavos(cents) {
  return cents / 100;
}

async function getPercentual(transaction) {
  const row = await Parametro.findOne({ where: { PAR_CHAVE: 'PERCENTUAL_CREDITO' }, transaction });
  const value = row ? Number(row.PAR_VALOR) : 10;
  return Number.isFinite(value) ? value : 10;
}

const CHAVES_GRUPO = {
  nome: 'GRUPO_NOME',
  numeral: 'GRUPO_NUMERAL',
  cnpj: 'GRUPO_CNPJ',
  endereco: 'GRUPO_ENDERECO',
  cep: 'GRUPO_CEP',
  telefone: 'GRUPO_TELEFONE',
  email: 'GRUPO_EMAIL',
};

const LOGO_FILE = path.join(__dirname, '..', 'data', 'grupo-logo');
const LOGO_MIMES = ['image/png', 'image/jpeg', 'image/webp'];
const CHAVES_LOGO = { grupo: 'GRUPO_LOGO_DADOS', ueb: 'GRUPO_LOGO_UEB' };
const CHAVE_LOGO_LEGADO = 'GRUPO_LOGO_TIPO';

async function temLogoLegado(mime) {
  if (!LOGO_MIMES.includes(mime)) return false;
  try {
    await fs.promises.access(LOGO_FILE);
    return true;
  } catch (err) {
    return false;
  }
}

async function lerLogo(transaction, tipo = 'grupo') {
  const salvo = await Parametro.findOne({ where: { PAR_CHAVE: CHAVES_LOGO[tipo] }, transaction });
  if (salvo) {
    const [mime, base64] = salvo.PAR_VALOR.split(';base64,');
    return { mime, buffer: Buffer.from(base64, 'base64') };
  }
  if (tipo !== 'grupo') return null;
  const row = await Parametro.findOne({ where: { PAR_CHAVE: CHAVE_LOGO_LEGADO }, transaction });
  if (!row || !LOGO_MIMES.includes(row.PAR_VALOR)) return null;
  try {
    const buffer = await fs.promises.readFile(LOGO_FILE);
    if (!buffer.length) return null;
    return { mime: row.PAR_VALOR, buffer };
  } catch (err) {
    return null;
  }
}

async function saveLogo(logo, transaction, tipo = 'grupo') {
  const chave = CHAVES_LOGO[tipo];
  if (logo) {
    await Parametro.upsert({ PAR_CHAVE: chave, PAR_VALOR: `${logo.mime};base64,${logo.buffer.toString('base64')}` }, { transaction });
  } else {
    await Parametro.destroy({ where: { PAR_CHAVE: chave }, transaction });
  }
  if (tipo === 'grupo') await Parametro.destroy({ where: { PAR_CHAVE: CHAVE_LOGO_LEGADO }, transaction });
}

async function getGrupo(transaction) {
  const [rows, logotipos] = await Promise.all([
    Parametro.findAll({ where: { PAR_CHAVE: [...Object.values(CHAVES_GRUPO), CHAVE_LOGO_LEGADO] }, transaction }),
    Parametro.findAll({ where: { PAR_CHAVE: Object.values(CHAVES_LOGO) }, attributes: ['PAR_CHAVE'], transaction }),
  ]);
  const valores = new Map(rows.map((row) => [row.PAR_CHAVE, row.PAR_VALOR || '']));
  const marcas = new Set(logotipos.map((row) => row.PAR_CHAVE));
  return {
    ...Object.fromEntries(Object.entries(CHAVES_GRUPO).map(([campo, chave]) => [campo, valores.get(chave) || ''])),
    temLogo: marcas.has(CHAVES_LOGO.grupo) || await temLogoLegado(valores.get(CHAVE_LOGO_LEGADO)),
    temLogoUeb: marcas.has(CHAVES_LOGO.ueb),
  };
}

async function saveGrupo(grupo, transaction) {
  for (const [campo, chave] of Object.entries(CHAVES_GRUPO)) {
    if (Object.hasOwn(grupo, campo)) {
      await Parametro.upsert({ PAR_CHAVE: chave, PAR_VALOR: grupo[campo] }, { transaction });
    }
  }
}

async function grupoDoRelatorio(transaction) {
  const grupo = await getGrupo(transaction);
  const [logo, logoUeb] = await Promise.all([
    grupo.temLogo ? lerLogo(transaction) : null,
    grupo.temLogoUeb ? lerLogo(transaction, 'ueb') : null,
  ]);
  const dataUrl = (imagem) => imagem ? `data:${imagem.mime};base64,${imagem.buffer.toString('base64')}` : '';
  return { ...grupo, logoUrl: dataUrl(logo), logoUebUrl: dataUrl(logoUeb) };
}

async function percentualDoEvento(evento, transaction) {
  const especifico = money(evento && evento.EVE_PERCENTUAL);
  if (especifico > 0) return especifico;
  return getPercentual(transaction);
}

async function usosAtivos(lancamentoIds, transaction, excludeSolicitacaoId = null) {
  if (!lancamentoIds.length) return [];
  const where = { UCS_FK_LANCREDITO: lancamentoIds, UCS_SITUACAO: USO_SALDO };
  if (excludeSolicitacaoId) where.UCS_FK_SOLCREDITO = { [Op.ne]: excludeSolicitacaoId };
  return UsoCredito.findAll({
    where,
    attributes: ['UCS_FK_LANCREDITO', 'UCS_FK_SOLCREDITO', 'UCS_VALOR', 'UCS_SITUACAO'],
    transaction,
  });
}

async function apurarCarteira(associadoId, excludeSolicitacaoId, transaction) {
  const lancamentos = await LanCredito.findAll({
    where: { LCR_FK_ASSOCIADO: associadoId },
    attributes: ['ID_LANCREDITO', 'LCR_VALOR_TOTAL', 'LCR_PERCENTUAL', 'LCR_ESTORNADO_EM'],
    transaction,
  });
  const usos = await usosAtivos(lancamentos.map((row) => row.ID_LANCREDITO), transaction, excludeSolicitacaoId);
  const creditos = lancamentos.reduce((sum, row) => sum + paraCentavos(creditoDe(row)), 0);
  const totais = { RESERVADO: 0, CONSUMIDO: 0, ESTORNO: 0 };
  for (const uso of usos) totais[uso.UCS_SITUACAO] += paraCentavos(uso.UCS_VALOR);
  const utilizado = totais.CONSUMIDO + totais.ESTORNO;
  return {
    creditos: deCentavos(creditos),
    reservado: deCentavos(totais.RESERVADO),
    utilizado: deCentavos(utilizado),
    estornado: deCentavos(Math.abs(totais.ESTORNO)),
    disponivel: deCentavos(creditos - totais.RESERVADO - utilizado),
  };
}

async function saldoAssociado(associadoId, excludeSolicitacaoId = null, transaction = null) {
  return (await apurarCarteira(associadoId, excludeSolicitacaoId, transaction)).disponivel;
}

async function resumoFinanceiroAssociado(associadoId, transaction) {
  const carteira = await apurarCarteira(associadoId, null, transaction);
  const solicitado = await SolCredito.sum('SCR_VALOR', {
    where: { SCR_FK_ASSOCIADO: associadoId }, transaction,
  });
  return { ...carteira, solicitado: money(solicitado) };
}

async function mapaSaldos(associadoIds, transaction = null) {
  if (associadoIds && associadoIds.length === 0) return new Map();
  const lancamentos = await LanCredito.findAll({
    where: associadoIds ? { LCR_FK_ASSOCIADO: associadoIds } : undefined,
    attributes: ['ID_LANCREDITO', 'LCR_FK_ASSOCIADO', 'LCR_VALOR_TOTAL', 'LCR_PERCENTUAL', 'LCR_ESTORNADO_EM'],
    transaction,
  });
  const usos = await usosAtivos(lancamentos.map((row) => row.ID_LANCREDITO), transaction);
  const dono = new Map(lancamentos.map((row) => [row.ID_LANCREDITO, row.LCR_FK_ASSOCIADO]));
  const map = new Map();
  const touch = (id) => {
    if (!map.has(id)) map.set(id, 0);
  };
  (associadoIds || []).forEach(touch);
  lancamentos.forEach((row) => {
    touch(row.LCR_FK_ASSOCIADO);
    map.set(row.LCR_FK_ASSOCIADO, map.get(row.LCR_FK_ASSOCIADO) + paraCentavos(creditoDe(row)));
  });
  usos.forEach((row) => {
    const id = dono.get(row.UCS_FK_LANCREDITO);
    if (!id) return;
    touch(id);
    map.set(id, map.get(id) - paraCentavos(row.UCS_VALOR));
  });
  map.forEach((value, id) => map.set(id, deCentavos(value)));
  return map;
}

async function bloquearLancamentos(associadoIds, transaction) {
  const ids = [...new Set(associadoIds.map(Number))].filter((id) => id > 0).sort((a, b) => a - b);
  if (!ids.length) return [];
  return LanCredito.findAll({
    where: { LCR_FK_ASSOCIADO: ids },
    order: [['LCR_FK_ASSOCIADO', 'ASC'], ['ID_LANCREDITO', 'ASC']],
    transaction,
    lock: transaction.LOCK.UPDATE,
  });
}

async function lancamentoEmUso(lancamentoId, transaction) {
  const total = await UsoCredito.count({
    where: { UCS_FK_LANCREDITO: lancamentoId, UCS_SITUACAO: USO_ATIVO },
    transaction,
  });
  return total > 0;
}

async function reservarCredito({ associadoId, solicitacaoId, valor, transaction }) {
  const alvo = paraCentavos(valor);
  if (alvo <= 0) fail(400, 'Informe um valor maior que zero.');
  const lancamentos = await bloquearLancamentos([associadoId], transaction);
  const reservas = await UsoCredito.findAll({
    where: { UCS_FK_SOLCREDITO: solicitacaoId, UCS_SITUACAO: 'RESERVADO' },
    order: [['ID_USOCREDITO', 'DESC']],
    transaction,
  });
  const origens = new Set(lancamentos.map((row) => row.ID_LANCREDITO));
  if (reservas.some((reserva) => !origens.has(reserva.UCS_FK_LANCREDITO))) {
    fail(409, 'Uma reserva não pertence aos lançamentos do associado.');
  }
  const reservado = reservas.reduce((total, reserva) => total + paraCentavos(reserva.UCS_VALOR), 0);
  const usos = await usosAtivos([...origens], transaction);
  const creditos = lancamentos.reduce((total, row) => total + paraCentavos(creditoDe(row)), 0);
  const comprometido = usos.reduce((total, uso) => total + paraCentavos(uso.UCS_VALOR), 0);
  const saldoParaItem = creditos - comprometido + reservado;
  if (alvo > saldoParaItem) {
    const livre = deCentavos(saldoParaItem);
    fail(400, livre > 0
      ? `O valor excede o saldo de créditos (${livre.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}).`
      : 'O associado não possui saldo de créditos.');
  }
  if (reservado >= alvo) {
    let liberar = reservado - alvo;
    for (const reserva of reservas) {
      if (!liberar) break;
      const valorAtual = paraCentavos(reserva.UCS_VALOR);
      const parcela = Math.min(liberar, valorAtual);
      if (parcela === valorAtual) {
        reserva.UCS_SITUACAO = 'LIBERADO';
      } else {
        reserva.UCS_VALOR = deCentavos(valorAtual - parcela);
        await UsoCredito.create({
          UCS_FK_SOLCREDITO: solicitacaoId,
          UCS_FK_LANCREDITO: reserva.UCS_FK_LANCREDITO,
          UCS_VALOR: deCentavos(parcela),
          UCS_SITUACAO: 'LIBERADO',
        }, { transaction });
      }
      await reserva.save({ transaction });
      liberar -= parcela;
    }
    return;
  }
  const adicional = alvo - reservado;
  const ocupado = new Map();
  usos.forEach((uso) => {
    ocupado.set(uso.UCS_FK_LANCREDITO, (ocupado.get(uso.UCS_FK_LANCREDITO) || 0) + paraCentavos(uso.UCS_VALOR));
  });
  const partes = lancamentos
    .map((row) => ({ row, livre: paraCentavos(creditoDe(row)) - (ocupado.get(row.ID_LANCREDITO) || 0) }))
    .sort((a, b) => String(a.row.LCR_DATA).localeCompare(String(b.row.LCR_DATA)) || a.row.ID_LANCREDITO - b.row.ID_LANCREDITO);
  let restante = adicional;
  const criados = [];
  for (const parte of partes) {
    if (restante <= 0) break;
    if (parte.livre <= 0) continue;
    const tomar = Math.min(parte.livre, restante);
    criados.push({
      UCS_FK_SOLCREDITO: solicitacaoId,
      UCS_FK_LANCREDITO: parte.row.ID_LANCREDITO,
      UCS_VALOR: deCentavos(tomar),
      UCS_SITUACAO: 'RESERVADO',
    });
    restante -= tomar;
  }
  if (restante > 0) fail(409, 'As parcelas disponíveis não cobrem a reserva.');
  await UsoCredito.bulkCreate(criados, { transaction });
}

async function liberarReserva(solicitacaoId, transaction) {
  await UsoCredito.update(
    { UCS_SITUACAO: 'LIBERADO' },
    { where: { UCS_FK_SOLCREDITO: solicitacaoId, UCS_SITUACAO: 'RESERVADO' }, transaction },
  );
}

async function reservarPendenciasSemUso() {
  return transacaoDeSolicitacoes(async (transaction) => {
    const sols = await SolCredito.findAll({
      where: { SCR_SITUACAO: 'ABERTA' },
      include: [{ model: Atividade, attributes: [], where: { ATI_SITUACAO: 'ABERTA' }, required: true }],
      order: [['SCR_DATA', 'ASC'], ['ID_SOLCREDITO', 'ASC']],
      transaction,
    });
    let totalReservadas = 0;
    for (const sol of sols) {
      if (await UsoCredito.count({ where: { UCS_FK_SOLCREDITO: sol.ID_SOLCREDITO }, transaction })) continue;
      await reservarCredito({
        associadoId: sol.SCR_FK_ASSOCIADO,
        solicitacaoId: sol.ID_SOLCREDITO,
        valor: sol.SCR_VALOR,
        transaction,
      });
      totalReservadas += 1;
    }
    return totalReservadas;
  });
}

function grossParaCredito(credito, percentual) {
  const alvo = money(credito);
  const taxa = Number(percentual);
  if (!(taxa > 0) || !(alvo > 0)) {
    const error = new Error('Informe um valor total maior que zero e um percentual de comissão.');
    error.status = 400;
    throw error;
  }
  const base = money((alvo * 100) / taxa);
  for (let cents = -20; cents <= 20; cents += 1) {
    const candidate = money(base + cents / 100);
    if (candidate > 0 && money((candidate * taxa) / 100) === alvo) return candidate;
  }
  return base;
}

function calcularLancamento({ tickets, valor, percentual }) {
  const unit = money(valor);
  if (!(unit > 0)) {
    const error = new Error('Informe um valor maior que zero.');
    error.status = 400;
    throw error;
  }
  const informed = tickets !== null && tickets !== undefined && String(tickets).trim() !== '';
  if (!informed) {
    return {
      tickets: null,
      valor: unit,
      valorTotal: unit,
      percentual,
      credito: money(unit * percentual / 100),
    };
  }
  const count = Number(tickets);
  if (!Number.isInteger(count) || count <= 0) {
    const error = new Error('O nº de tickets deve ser um inteiro maior que zero.');
    error.status = 400;
    throw error;
  }
  const valorTotal = money(count * unit);
  return {
    tickets: count,
    valor: unit,
    valorTotal,
    percentual,
    credito: money(valorTotal * percentual / 100),
  };
}

async function atividadesDaSessao(sessaoId, { incluirId = null } = {}) {
  const today = todayISO();
  const rows = await Atividade.findAll({
    where: { ...require('./atividadeSecoes').filtro(sessaoId), ATI_SITUACAO: 'ABERTA' },
    order: [['ATI_DATA_INI', 'ASC'], ['ATI_DESCRICAO', 'ASC']],
  });
  return rows.filter((row) => dateOnly(row.ATI_DATA_FIN) >= today || row.ID_ATIVIDADE === incluirId);
}

async function contextoAssociado(associadoId, excludeSolicitacaoId = null, incluirAtividadeId = null) {
  const associado = await Associado.findByPk(associadoId, {
    include: [{ model: Sessao, include: [Ramo] }],
  });
  if (!associado) return null;
  const atividades = await atividadesDaSessao(associado.ASS_FK_SESSAO, { incluirId: incluirAtividadeId });
  const whereSolicitadas = { SCR_FK_ASSOCIADO: associadoId, SCR_SITUACAO: SITUACOES_OCUPAM };
  if (excludeSolicitacaoId) whereSolicitadas.ID_SOLCREDITO = { [Op.ne]: excludeSolicitacaoId };
  const solicitadas = await SolCredito.findAll({
    where: whereSolicitadas,
    attributes: ['SCR_FK_ATIVIDADE'],
  });
  return {
    associado: {
      id: associado.ID_ASSOCIADO,
      nome: associado.ASS_NOME,
      inscricao: associado.ASS_INSCRICAO_UEB,
      sessaoId: associado.ASS_FK_SESSAO,
      sessaoNome: associado.Sessao ? associado.Sessao.SES_NOME : '',
      ramoNome: associado.Sessao && associado.Sessao.Ramo ? associado.Sessao.Ramo.RAM_NOME : '',
    },
    saldo: await saldoAssociado(associadoId, excludeSolicitacaoId),
    atividadesSolicitadas: [...new Set(solicitadas.map((row) => row.SCR_FK_ATIVIDADE))],
    atividades: atividades.map((row) => ({
      id: row.ID_ATIVIDADE,
      descricao: row.ATI_DESCRICAO,
      dataIni: dateOnly(row.ATI_DATA_INI),
      dataFin: dateOnly(row.ATI_DATA_FIN),
      custo: money(row.ATI_CUSTO_INDIV),
    })),
  };
}

module.exports = {
  PERFIS_EQUIPE,
  money,
  todayISO,
  dateOnly,
  creditoDe,
  getPercentual,
  getGrupo,
  grupoDoRelatorio,
  saveGrupo,
  lerLogo,
  saveLogo,
  percentualDoEvento,
  USO_ATIVO,
  USO_SALDO,
  transacaoDeSolicitacoes,
  SITUACOES_OCUPAM,
  paraCentavos,
  deCentavos,
  saldoAssociado,
  resumoFinanceiroAssociado,
  mapaSaldos,
  bloquearLancamentos,
  lancamentoEmUso,
  reservarCredito,
  liberarReserva,
  reservarPendenciasSemUso,
  calcularLancamento,
  grossParaCredito,
  atividadesDaSessao,
  contextoAssociado,
};
