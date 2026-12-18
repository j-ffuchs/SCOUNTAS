const express = require('express');
const {
  Associado,
  sequelize,
  Evento,
  LanCredito,
  SolCredito,
  UsoCredito,
  Responsavel,
  Atividade,
  Sessao,
  Categoria,
  Ramo,
  Parametro,
} = require('../models');
const { asyncRoute, fail } = require('../services/httpError');
const { requireMenu, requireMenuForDirigente, authorizationPath } = require('../middleware/requireAuth');
const { hasManagementScope, isDirigente } = require('../services/accessPolicy');
const documentos = require('../services/solicitacaoService');
const {
  listarVinculos, whereDoEscopo, validarVinculo, filtrosDoEscopo, incluirSecaoComRamo, vinculoDaSecao,
} = require('../services/userAccessScope');
const { impedeAutoaprovacao, CHAVE_AUTOAPROVACAO } = require('../services/prestacaoContasService');
const downloadRecibosCredito = require('./downloadRecibosCredito');
const historico = require('../services/historicoAssociadoService');
const { OPERACOES, registrarUmaVez } = require('../services/idempotenciaCredito');
const {
  money,
  todayISO,
  dateOnly,
  creditoDe,
  getPercentual,
  getGrupo,
  saveGrupo,
  lerLogo,
  saveLogo,
  percentualDoEvento,
  saldoAssociado,
  mapaSaldos,
  calcularLancamento,
  grossParaCredito,
  atividadesDaSessao,
  contextoAssociado,
  SITUACOES_OCUPAM,
  USO_ATIVO,
  lancamentoEmUso,
  bloquearLancamentos,
} = require('../services/creditoService');

const router = express.Router();

router.use((req, res, next) => {
  const path = authorizationPath(req);
  const desteModulo = ['/percentual', '/configuracoes', '/lancamentos', '/solicitacoes', '/contexto', '/chefes']
    .some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
  if (!desteModulo) return next();
  const solicitacaoIndividual = path === '/solicitacoes'
    || (/^\/solicitacoes\/[^/]+$/.test(path) && path !== '/solicitacoes/ramo')
    || /^\/solicitacoes\/[^/]+\/recibos(?:\/[^/]+)?$/.test(path);
  const doResponsavel = solicitacaoIndividual || path === '/contexto' || path === '/chefes' || path.startsWith('/chefes/');
  if (!doResponsavel && req.user && req.user.perfil === 'RESPONSAVEL') {
    return res.status(403).json({ message: 'Acesso restrito à equipe.' });
  }
  if (path === '/solicitacoes/ramo' || path.startsWith('/solicitacoes/ramo/')) {
    return requireMenu('solicitacoes-ramo')(req, res, next);
  }
  if (solicitacaoIndividual) {
    const ids = isDirigente(req.user) && !['GET', 'HEAD'].includes(req.method)
      ? ['solicitacoes'] : ['solicitacoes', 'solicitacoes-ramo'];
    return requireMenu(...ids)(req, res, next);
  }
  if (path === '/contexto') return requireMenu('solicitacoes')(req, res, next);
  if (path === '/chefes' && req.query.opcoes === '1' && isDirigente(req.user)) {
    return requireMenu('solicitacoes', 'solicitacoes-ramo', 'baixas')(req, res, next);
  }
  if (path === '/chefes' || path.startsWith('/chefes/')) return requireMenu('solicitacoes', 'solicitacoes-ramo')(req, res, next);
  if (path === '/percentual' && ['GET', 'HEAD'].includes(req.method)) {
    return requireMenuForDirigente('configuracoes', 'lancamentos', 'lancamentos-lote')(req, res, next);
  }
  if (path === '/configuracoes' || path.startsWith('/configuracoes/')) return requireMenu('configuracoes')(req, res, next);
  if (path === '/lancamentos/lote') return requireMenu('lancamentos-lote')(req, res, next);
  if (path === '/lancamentos' || path.startsWith('/lancamentos/')) return requireMenu('lancamentos')(req, res, next);
  return next();
});

function idOf(value, label) {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) fail(400, `${label} é obrigatório.`);
  return id;
}

const usoCreditoInclude = {
  model: UsoCredito,
  attributes: ['UCS_SITUACAO'],
  where: { UCS_SITUACAO: USO_ATIVO },
  required: false,
};
const lancamentoInclude = [Associado, usoCreditoInclude];

function mapLancamento(row) {
  return {
    id: row.ID_LANCREDITO,
    associadoId: row.LCR_FK_ASSOCIADO,
    associadoNome: row.Associado ? row.Associado.ASS_NOME : '',
    associadoInscricao: row.Associado ? row.Associado.ASS_INSCRICAO_UEB : '',
    sessaoId: row.Associado?.ASS_FK_SESSAO ?? null,
    eventoId: row.LCR_FK_EVENTO,
    data: dateOnly(row.LCR_DATA),
    tickets: row.LCR_NR_TICKETS,
    valor: money(row.LCR_VALOR),
    valorTotal: money(row.LCR_VALOR_TOTAL),
    percentual: money(row.LCR_PERCENTUAL),
    credito: creditoDe(row),
    usos: USO_ATIVO.filter((situacao) => row.UsoCreditos.some((uso) => uso.UCS_SITUACAO === situacao)),
  };
}

router.get('/percentual', asyncRoute(async (req, res) => {
  res.json({ percentual: await getPercentual() });
}));

router.put('/percentual', asyncRoute(async (req, res) => {
  if (!hasManagementScope(req.user, 'configuracoes')) {
    fail(403, 'Acesso restrito à administração.');
  }
  const percentual = money(req.body.percentual);
  if (percentual < 0 || percentual > 100) fail(400, 'O percentual deve ficar entre 0 e 100.');
  const [row] = await Parametro.findOrCreate({
    where: { PAR_CHAVE: 'PERCENTUAL_CREDITO' },
    defaults: { PAR_VALOR: String(percentual) },
  });
  row.PAR_VALOR = String(percentual);
  await row.save();
  res.json({ percentual });
}));

function digitosCnpj(value) {
  const base = String(value || '').replace(/\D/g, '');
  if (base.length !== 12 && base.length !== 13) return base;
  let tamanho = base.length;
  let pos = tamanho - 7;
  let soma = 0;
  for (let i = tamanho; i >= 1; i -= 1) {
    soma += Number(base[tamanho - i]) * pos;
    pos -= 1;
    if (pos < 2) pos = 9;
  }
  const resto = soma % 11;
  const digito = resto < 2 ? 0 : 11 - resto;
  return digitosCnpj(`${base}${digito}`);
}

function normalizarCnpj(value) {
  const informado = String(value || '').trim();
  if (!informado) return '';
  const digits = informado.replace(/\D/g, '');
  if (digits.length !== 14 || /^(\d)\1+$/.test(digits) || digitosCnpj(digits.slice(0, 12)) !== digits) {
    fail(400, 'CNPJ inválido.');
  }
  return digits.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
}

function textoLimpo(value, label, max, { linhas = false } = {}) {
  const clean = String(value ?? '').replace(/\r/g, '').trim();
  if (clean.length > max) fail(400, `${label} pode ter no máximo ${max} caracteres.`);
  if (!linhas && /[\n]/.test(clean)) fail(400, `${label} deve ficar em uma linha.`);
  return clean;
}

function lerLogoEnviado(value) {
  if (value == null || value === '') return null;
  const texto = String(value).replace(/\s/g, '');
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(texto);
  if (!match) fail(400, 'Use uma imagem PNG, JPG ou WebP.');
  const buffer = Buffer.from(match[2], 'base64');
  if (!buffer.length || buffer.length > 1.5 * 1024 * 1024) {
    fail(400, 'A imagem deve ter no máximo 1,5 MB.');
  }
  const png = buffer.length >= 45 && buffer.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
    && buffer.subarray(12, 16).toString() === 'IHDR' && buffer.subarray(-8, -4).toString() === 'IEND';
  const jpeg = buffer.length >= 8 && buffer.subarray(0, 3).toString('hex') === 'ffd8ff'
    && buffer.subarray(-2).toString('hex') === 'ffd9';
  const webp = buffer.length >= 20 && buffer.subarray(0, 4).toString() === 'RIFF'
    && buffer.subarray(8, 12).toString() === 'WEBP' && buffer.readUInt32LE(4) + 8 === buffer.length;
  const mimeOk = (match[1] === 'image/png' && png)
    || (match[1] === 'image/jpeg' && jpeg)
    || (match[1] === 'image/webp' && webp);
  if (!mimeOk) fail(400, 'Use uma imagem PNG, JPG ou WebP.');
  return { mime: match[1], buffer };
}

const requireDadosDoGrupo = requireMenuForDirigente('configuracoes', 'dashboard', 'solicitacoes-ramo', 'historico-associado');

router.get('/grupo', (req, res, next) => {
  if (req.query.marca === '1') return next();
  return requireDadosDoGrupo(req, res, next);
}, asyncRoute(async (req, res) => {
  const grupo = await getGrupo();
  if (req.query.marca === '1') return res.json({ nome: grupo.nome, numeral: grupo.numeral });
  return res.json(grupo);
}));

const servirLogo = (tipo) => asyncRoute(async (req, res) => {
  const logo = await lerLogo(undefined, tipo);
  if (!logo) return res.status(204).end();
  res.set('Cache-Control', 'private, no-store');
  res.type(logo.mime).send(logo.buffer);
});
router.get('/grupo/logo', requireDadosDoGrupo, servirLogo('grupo'));
router.get('/grupo/logo-ueb', requireDadosDoGrupo, servirLogo('ueb'));

router.get('/configuracoes', asyncRoute(async (req, res) => {
  res.json({ percentual: await getPercentual(), grupo: await getGrupo(), impedirAutoaprovacao: await impedeAutoaprovacao() });
}));

router.put('/configuracoes', asyncRoute(async (req, res) => {
  const body = req.body || {};
  if (['grupo', 'logo', 'logoUeb'].some((campo) => Object.hasOwn(body, campo))
    && !hasManagementScope(req.user, 'configuracoes')) fail(403, 'Apenas a gestão altera a identidade institucional.');
  const percentual = Object.hasOwn(body, 'percentual') ? money(body.percentual) : undefined;
  if (percentual < 0 || percentual > 100) fail(400, 'O percentual deve ficar entre 0 e 100.');
  const logo = Object.hasOwn(body, 'logo') ? lerLogoEnviado(body.logo) : undefined;
  const logoUeb = Object.hasOwn(body, 'logoUeb') ? lerLogoEnviado(body.logoUeb) : undefined;
  const regra = body.impedirAutoaprovacao;
  if (regra !== undefined && typeof regra !== 'boolean') fail(400, 'Informe uma configuração válida de aprovação.');
  await sequelize.transaction(async (transaction) => {
    if (Object.hasOwn(body, 'grupo')) {
      const grupo = body.grupo || {};
      const numeral = textoLimpo(grupo.numeral, 'Numeral / UF', 30);
      if (numeral && !/^[A-Za-zÀ-ÿ0-9 ./-]+$/.test(numeral)) fail(400, 'Informe o numeral e a UF. Exemplo: 123/SC.');
      const campos = [
        ['cep', 'CEP', 9], ['telefone', 'Telefone', 50], ['email', 'E-mail', 160],
      ];
      const identidade = Object.fromEntries(campos.filter(([campo]) => Object.hasOwn(grupo, campo))
        .map(([campo, rotulo, max]) => [campo, textoLimpo(grupo[campo], rotulo, max)]));
      if (identidade.cep && !/^\d{5}-?\d{3}$/.test(identidade.cep)) fail(400, 'Informe um CEP válido.');
      if (identidade.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identidade.email)) fail(400, 'Informe um e-mail válido.');
      await saveGrupo({
        nome: textoLimpo(grupo.nome, 'Nome do Grupo Escoteiro', 120), numeral,
        cnpj: normalizarCnpj(grupo.cnpj), endereco: textoLimpo(grupo.endereco, 'Endereço', 400, { linhas: true }),
        ...identidade,
      }, transaction);
    }
    if (logo !== undefined) await saveLogo(logo, transaction);
    if (logoUeb !== undefined) await saveLogo(logoUeb, transaction, 'ueb');
    if (percentual !== undefined) await Parametro.upsert({ PAR_CHAVE: 'PERCENTUAL_CREDITO', PAR_VALOR: String(percentual) }, { transaction });
    if (regra !== undefined) await Parametro.upsert({ PAR_CHAVE: CHAVE_AUTOAPROVACAO, PAR_VALOR: String(regra) }, { transaction });
  });
  res.json({ percentual: await getPercentual(), grupo: await getGrupo(), impedirAutoaprovacao: await impedeAutoaprovacao() });
}));

router.get('/lancamentos', asyncRoute(async (req, res) => {
  const eventoId = Number(req.query.eventoId);
  if (!Number.isInteger(eventoId) || eventoId <= 0) {
    return res.json([]);
  }
  const rows = await LanCredito.findAll({
    where: { LCR_FK_EVENTO: eventoId },
    include: lancamentoInclude,
    order: [['LCR_DATA', 'DESC'], ['ID_LANCREDITO', 'DESC']],
  });
  res.json(rows.map(mapLancamento));
}));

router.get('/lancamentos/lote', asyncRoute(async (req, res) => {
  const eventoId = Number(req.query.eventoId);
  if (!Number.isInteger(eventoId) || eventoId <= 0) return res.json([]);

  const rows = await LanCredito.findAll({
    where: { LCR_FK_EVENTO: eventoId },
    attributes: ['LCR_FK_ASSOCIADO'],
    include: [usoCreditoInclude],
  });
  const usosPorAssociado = new Map();
  for (const row of rows) {
    const associadoId = row.LCR_FK_ASSOCIADO;
    const usos = usosPorAssociado.get(associadoId) || new Set();
    row.UsoCreditos.forEach((uso) => usos.add(uso.UCS_SITUACAO));
    usosPorAssociado.set(associadoId, usos);
  }
  res.json(Array.from(usosPorAssociado, ([associadoId, usos]) => ({
    associadoId,
    usos: USO_ATIVO.filter((situacao) => usos.has(situacao)),
  })));
}));

async function gravarLancamento(row, body, contaId, transaction) {
  const associadoId = idOf(body.associadoId, 'Associado');
  const eventoId = idOf(body.eventoId, 'Evento');
  const data = String(body.data || todayISO()).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) fail(400, 'Data inválida.');
  const associado = await Associado.findByPk(associadoId, { transaction });
  if (!associado) fail(400, 'Associado não encontrado.');
  const mesmoAssociado = row.ID_LANCREDITO && row.LCR_FK_ASSOCIADO === associadoId;
  if (!mesmoAssociado && !associado.ASS_RECEBE_CREDITO) {
    fail(400, 'Este associado não está apto a receber créditos de eventos.');
  }
  const evento = await Evento.findByPk(eventoId, { transaction, lock: transaction.LOCK.SHARE });
  if (!evento) fail(400, 'Evento não encontrado.');
  if (evento.EVE_GERA_CREDITOS === false) fail(409, 'Este evento não permite lançamentos de crédito.');

  const percentual = await percentualDoEvento(evento, transaction);
  const valorInformado = body.valor === '' || body.valor === null || body.valor === undefined
    ? null
    : body.valor;
  const valorBase = valorInformado === null ? money(evento.EVE_VALOR) : valorInformado;
  const calculo = calcularLancamento({
    tickets: body.tickets,
    valor: valorBase,
    percentual,
  });

  const novo = row.isNewRecord;
  const associados = [associadoId];
  if (row.ID_LANCREDITO) associados.push(row.LCR_FK_ASSOCIADO);
  await bloquearLancamentos(associados, transaction);
  if (row.ID_LANCREDITO && await lancamentoEmUso(row.ID_LANCREDITO, transaction)) {
    fail(409, 'Este lançamento já está reservado ou consumido por uma solicitação e não pode ser alterado.');
  }
  if (row.ID_LANCREDITO && row.LCR_FK_ASSOCIADO !== associadoId) {
    const saldoAntigo = await saldoAssociado(row.LCR_FK_ASSOCIADO, null, transaction);
    if (money(saldoAntigo - creditoDe(row)) < 0) {
      fail(400, 'Este lançamento compõe o saldo já reservado e não pode ser transferido.');
    }
  }
  const saldoBase = row.ID_LANCREDITO && row.LCR_FK_ASSOCIADO === associadoId
    ? money((await saldoAssociado(associadoId, null, transaction)) - creditoDe(row))
    : await saldoAssociado(associadoId, null, transaction);
  if (row.ID_LANCREDITO && money(saldoBase + calculo.credito) < 0) {
    fail(400, 'Este lançamento deixaria o saldo do associado negativo.');
  }
  row.LCR_FK_ASSOCIADO = associadoId;
  row.LCR_FK_EVENTO = eventoId;
  row.LCR_DATA = data;
  row.LCR_NR_TICKETS = calculo.tickets;
  row.LCR_VALOR = calculo.valor;
  row.LCR_VALOR_TOTAL = calculo.valorTotal;
  row.LCR_PERCENTUAL = calculo.percentual;
  await row.save({ transaction });
  if (novo) await historico.registrarLancamentos([row], evento, contaId, transaction);
  return row.ID_LANCREDITO;
}

router.post('/lancamentos', asyncRoute(async (req, res) => {
  const id = await sequelize.transaction((transaction) => registrarUmaVez({
    chave: req.get('Idempotency-Key'), contaId: req.user.id, operacao: OPERACOES.LANCAMENTO, entrada: req.body,
  }, transaction, () => gravarLancamento(LanCredito.build(), req.body, req.user.id, transaction)));
  const full = await LanCredito.findByPk(id, { include: lancamentoInclude });
  if (!full) fail(404, 'O lançamento desta requisição foi excluído.');
  res.status(201).json(mapLancamento(full));
}));

async function gravarLote(body, contaId, transaction) {
  const evento = await Evento.findByPk(idOf(body.eventoId, 'Evento'), { transaction, lock: transaction.LOCK.SHARE });
  if (!evento) fail(400, 'Evento não encontrado.');
  if (evento.EVE_GERA_CREDITOS === false) fail(409, 'Este evento não permite lançamentos de crédito.');
  const percentual = await percentualDoEvento(evento, transaction);
  if (!(percentual > 0)) fail(400, 'Defina o percentual do evento ou o percentual geral antes de lançar.');
  const unit = money(evento.EVE_VALOR);
  if (!(unit > 0)) fail(400, 'O evento precisa ter um valor de ticket maior que zero.');
  const itens = Array.isArray(body.itens) ? body.itens : [];
  if (!itens.length) fail(400, 'Informe tickets para ao menos um associado.');
  const vistos = new Set();
  const preparados = itens.map((item) => {
    const associadoId = idOf(item.associadoId, 'Associado');
    if (vistos.has(associadoId)) fail(400, 'Associado repetido no lançamento.');
    vistos.add(associadoId);
    const tickets = Number(item.tickets);
    if (!Number.isInteger(tickets) || tickets <= 0) fail(400, 'O nº de tickets deve ser um inteiro maior que zero.');
    const credito = money(item.valorTotal);
    if (!(credito > 0)) fail(400, 'O valor total deve ser maior que zero.');
    const grossPadrao = money(tickets * unit);
    const creditoPadrao = money((grossPadrao * percentual) / 100);
    const gross = credito === creditoPadrao ? grossPadrao : grossParaCredito(credito, percentual);
    return { associadoId, tickets, gross };
  });

  const rows = [];
  await bloquearLancamentos(preparados.map((item) => item.associadoId), transaction);
  for (const item of preparados) {
    const associado = await Associado.findByPk(item.associadoId, { transaction });
    if (!associado) fail(400, 'Associado não encontrado.');
    if (!associado.ASS_ATIVO) fail(400, `${associado.ASS_NOME} está inativo.`);
    if (!associado.ASS_RECEBE_CREDITO) {
      fail(400, `${associado.ASS_NOME} não está apto a receber créditos de eventos.`);
    }
    rows.push(await LanCredito.create({
      LCR_FK_ASSOCIADO: item.associadoId,
      LCR_FK_EVENTO: evento.ID_EVENTO,
      LCR_DATA: todayISO(),
      LCR_NR_TICKETS: item.tickets,
      LCR_VALOR: money(item.gross / item.tickets),
      LCR_VALOR_TOTAL: item.gross,
      LCR_PERCENTUAL: percentual,
    }, { transaction }));
  }
  await historico.registrarLancamentos(rows, evento, contaId, transaction, true);
  return rows.map((item) => item.ID_LANCREDITO);
}

router.post('/lancamentos/lote', asyncRoute(async (req, res) => {
  const ids = await sequelize.transaction((transaction) => registrarUmaVez({
    chave: req.get('Idempotency-Key'), contaId: req.user.id, operacao: OPERACOES.LOTE, entrada: req.body,
  }, transaction, () => gravarLote(req.body, req.user.id, transaction)));
  const full = await LanCredito.findAll({
    where: { ID_LANCREDITO: ids },
    include: lancamentoInclude,
    order: [['ID_LANCREDITO', 'ASC']],
  });
  if (full.length !== ids.length) fail(404, 'Um lançamento deste lote foi excluído.');
  res.status(201).json(full.map(mapLancamento));
}));

router.put('/lancamentos/:id', asyncRoute(async (req, res) => {
  const row = await LanCredito.findByPk(req.params.id);
  if (!row) fail(404, 'Lançamento não encontrado.');
  if (row.LCR_FK_PRESTACAO_ATIVIDADE) fail(409, 'Regularize o crédito na prestação de contas de origem.');
  const id = await sequelize.transaction((transaction) => gravarLancamento(row, req.body, req.user.id, transaction));
  const full = await LanCredito.findByPk(id, { include: lancamentoInclude });
  res.json(mapLancamento(full));
}));

router.delete('/lancamentos/:id', asyncRoute(async (req, res) => {
  const row = await LanCredito.findByPk(req.params.id);
  if (!row) fail(404, 'Lançamento não encontrado.');
  if (row.LCR_FK_PRESTACAO_ATIVIDADE) fail(409, 'Regularize o crédito na prestação de contas de origem.');
  await sequelize.transaction(async (transaction) => {
    await bloquearLancamentos([row.LCR_FK_ASSOCIADO], transaction);
    if (await lancamentoEmUso(row.ID_LANCREDITO, transaction)) {
      fail(409, 'Este lançamento já está reservado ou consumido por uma solicitação e não pode ser excluído.');
    }
    const saldo = await saldoAssociado(row.LCR_FK_ASSOCIADO, null, transaction);
    if (money(saldo - creditoDe(row)) < 0) {
      fail(409, 'Este lançamento compõe o saldo já reservado e não pode ser excluído.');
    }
    await UsoCredito.destroy({
      where: { UCS_FK_LANCREDITO: row.ID_LANCREDITO, UCS_SITUACAO: 'LIBERADO' },
      transaction,
    });
    await row.destroy({ transaction });
  });
  res.status(204).send();
}));

const solicitacaoInclude = [
  { model: Associado, as: 'Beneficiario' },
  { ...documentos.chefeComSecao, include: [Categoria, ...documentos.chefeComSecao.include] },
  documentos.atividadeComSecao,
];

function mapChefe(row) {
  return {
    id: row.ID_ASSOCIADO,
    nome: row.ASS_NOME,
    inscricao: row.ASS_INSCRICAO_UEB,
    sessaoId: row.ASS_FK_SESSAO,
    sessaoNome: row.Sessao ? row.Sessao.SES_NOME : '',
    ramoNome: row.Sessao && row.Sessao.Ramo ? row.Sessao.Ramo.RAM_NOME : '',
  };
}

function mapSolicitacao(row) {
  return {
    id: row.ID_SOLCREDITO,
    chefeId: row.SCR_FK_CHEFESESSAO,
    chefeNome: row.Chefe ? row.Chefe.ASS_NOME : '',
    chefeInscricao: row.Chefe ? row.Chefe.ASS_INSCRICAO_UEB : '',
    associadoId: row.SCR_FK_ASSOCIADO,
    associadoNome: row.Beneficiario ? row.Beneficiario.ASS_NOME : '',
    atividadeId: row.SCR_FK_ATIVIDADE,
    atividadeDescricao: row.Atividade ? row.Atividade.ATI_DESCRICAO : '',
    sessaoNome: row.Chefe?.Sessao?.SES_NOME || row.Atividade?.Sessao?.SES_NOME || '',
    data: dateOnly(row.SCR_DATA),
    valor: money(row.SCR_VALOR),
    situacao: row.SCR_SITUACAO || 'ABERTA',
    observacao: row.SCR_OBSERVACAO || '',
    baixaId: row.SCR_FK_BAIXA || null,
    custo: row.Atividade ? money(row.Atividade.ATI_CUSTO_INDIV) : 0,
  };
}

async function responsavelLogado(user) {
  if (user.perfil !== 'RESPONSAVEL') return null;
  return Responsavel.findOne({ where: { RES_INSCRICAO_UEB: user.login } });
}

async function associadosDoResponsavel(user) {
  const responsavel = await responsavelLogado(user);
  if (!responsavel) return [];
  return Associado.findAll({
    where: { ASS_FK_RESPONSAVEL: responsavel.ID_RESPONSAVEL },
    attributes: ['ID_ASSOCIADO', 'ASS_FK_SESSAO'],
  });
}

router.get('/lancamentos/:id', asyncRoute(async (req, res) => {
  const associado = { model: Associado, required: true };
  if (!hasManagementScope(req.user, 'lancamentos')) {
    associado.where = { ASS_FK_SESSAO: req.user.sessaoId || 0 };
  }
  const row = await LanCredito.findByPk(idOf(req.params.id, 'Lançamento'), {
    include: [associado, usoCreditoInclude, { model: Evento, attributes: ['EVE_DESCRICAO'] }],
  });
  if (!row) fail(404, 'Lançamento não encontrado.');
  res.json({ ...mapLancamento(row), evento: row.Evento?.EVE_DESCRICAO });
}));

router.get('/chefes', asyncRoute(async (req, res) => {
  const where = whereDoEscopo(req.user, req.query, { ramoId: '$Sessao.SES_FK_RAMO$', secaoId: 'ASS_FK_SESSAO' });
  const chefes = await Associado.findAll({
    where, include: [{ model: Categoria, where: { CAT_NOME: 'Chefe de Seção' } }, incluirSecaoComRamo],
    order: [['ASS_NOME', 'ASC']],
  });
  let rows = chefes;
  if (req.user.perfil === 'RESPONSAVEL') {
    const filhos = await associadosDoResponsavel(req.user);
    const sessoes = new Set(filhos.map((item) => item.ASS_FK_SESSAO));
    rows = rows.filter((item) => sessoes.has(item.ASS_FK_SESSAO));
  }
  res.json(rows.map(mapChefe));
}));

router.get('/chefes/:id/associados', asyncRoute(async (req, res) => {
  const chefe = await carregarChefe(idOf(req.params.id, 'Chefe de seção'));
  validarVinculo(req.user, vinculoDaSecao(chefe.Sessao));
  const where = { ASS_FK_SESSAO: chefe.ASS_FK_SESSAO };
  if (req.user.perfil === 'RESPONSAVEL') {
    const responsavel = await responsavelLogado(req.user);
    if (!responsavel) return res.json([]);
    where.ASS_FK_RESPONSAVEL = responsavel.ID_RESPONSAVEL;
  }
  const rows = await Associado.findAll({ where, order: [['ASS_NOME', 'ASC']] });
  res.json(rows.map((item) => ({
    id: item.ID_ASSOCIADO,
    nome: item.ASS_NOME,
    inscricao: item.ASS_INSCRICAO_UEB,
    sessaoId: item.ASS_FK_SESSAO,
  })));
}));

router.get('/solicitacoes', asyncRoute(async (req, res) => {
  if (req.query.formato === 'documento') return res.json(await documentos.listar(req.query, req.user));
  const where = whereDoEscopo(req.user, req.query, documentos.colunasEscopo);
  if (req.user.categoria === 'Chefe de Seção') where.SCR_FK_CHEFESESSAO = req.user.associadoId;
  if (req.user.perfil === 'RESPONSAVEL') {
    const filhos = await associadosDoResponsavel(req.user);
    const ids = filhos.map((item) => item.ID_ASSOCIADO);
    if (!ids.length) return res.json([]);
    where.SCR_FK_ASSOCIADO = ids;
  }
  const rows = await SolCredito.findAll({
    where,
    include: solicitacaoInclude,
    order: [['SCR_DATA', 'DESC'], ['ID_SOLCREDITO', 'DESC']],
  });
  res.json(rows.map(mapSolicitacao));
}));

router.get('/solicitacoes/opcoes', asyncRoute(async (req, res) => {
  res.json(await listarVinculos(req.user));
}));

router.get('/solicitacoes/contexto', asyncRoute(async (req, res) => {
  filtrosDoEscopo(req.user, req.query);
  res.json(await documentos.contexto(req.query.chefeId, req.query.documentoId, req.user));
}));

router.get('/contexto', asyncRoute(async (req, res) => {
  const associadoId = idOf(req.query.associadoId, 'Associado');
  const excludeId = req.query.excludeId ? Number(req.query.excludeId) : null;
  filtrosDoEscopo(req.user, req.query);
  const associado = await Associado.findByPk(associadoId, { include: [incluirSecaoComRamo] });
  if (!associado) fail(404, 'Associado não encontrado.');
  validarVinculo(req.user, vinculoDaSecao(associado.Sessao));
  if (req.user.perfil === 'RESPONSAVEL') {
    const responsavel = await Responsavel.findOne({ where: { RES_INSCRICAO_UEB: req.user.login } });
    const dono = await Associado.findByPk(associadoId);
    if (!responsavel || !dono || dono.ASS_FK_RESPONSAVEL !== responsavel.ID_RESPONSAVEL) {
      fail(403, 'Este associado não está vinculado a você.');
    }
  }
  const incluirAtividadeId = req.query.atividadeId ? Number(req.query.atividadeId) : null;
  const contexto = await contextoAssociado(
    associadoId,
    Number.isInteger(excludeId) ? excludeId : null,
    Number.isInteger(incluirAtividadeId) ? incluirAtividadeId : null
  );
  if (!contexto) fail(404, 'Associado não encontrado.');
  res.json(contexto);
}));

async function carregarChefe(chefeId) {
  const chefe = await Associado.findByPk(chefeId, {
    include: [Categoria, { model: Sessao, include: [Ramo] }],
  });
  if (!chefe || !chefe.Categoria || chefe.Categoria.CAT_NOME !== 'Chefe de Seção') {
    fail(400, 'Selecione um associado com categoria Chefe de Seção.');
  }
  return chefe;
}

router.get('/solicitacoes/:id', asyncRoute(async (req, res, next) => {
  if (!/^\d+$/.test(req.params.id)) return next();
  res.json(await documentos.detalhar(req.params.id, req.user));
}));

router.get('/solicitacoes/:id/recibos', downloadRecibosCredito());
router.get('/solicitacoes/:id/recibos/:associadoId', downloadRecibosCredito());

function payloadUnitario(body) {
  return { ...body, itens: [{ associadoId: body.associadoId, valor: body.valor }] };
}

async function carregarItensLegados(doc) {
  return SolCredito.findAll({
    where: { SCR_FK_DOCUMENTO: doc.id }, include: solicitacaoInclude, order: [['ID_SOLCREDITO', 'ASC']],
  });
}

router.post('/solicitacoes', asyncRoute(async (req, res) => {
  const unitario = req.body?.itens === undefined;
  const doc = await documentos.gravar(null, unitario ? payloadUnitario(req.body || {}) : req.body, req.user,
    { chave: req.get('Idempotency-Key') });
  const resultado = unitario ? mapSolicitacao((await carregarItensLegados(doc))[0]) : doc;
  res.status(201).json(resultado);
}));

router.put('/solicitacoes/:id', asyncRoute(async (req, res) => {
  const unitario = req.body?.itens === undefined;
  const id = unitario ? await documentos.documentoDeItem(req.params.id) : req.params.id;
  const doc = await documentos.gravar(id, unitario ? payloadUnitario(req.body || {}) : req.body, req.user, { unitario });
  res.json(unitario ? mapSolicitacao((await carregarItensLegados(doc))[0]) : doc);
}));

router.delete('/solicitacoes/:id', asyncRoute(async (req, res) => {
  const unitario = req.query.formato !== 'documento';
  const id = unitario ? await documentos.documentoDeItem(req.params.id) : req.params.id;
  await documentos.excluir(id, req.user, { unitario });
  res.status(204).send();
}));

router.get('/solicitacoes/ramo/relatorio', asyncRoute(async (req, res) => {
  if (req.user.perfil === 'RESPONSAVEL') fail(403, 'Acesso restrito à equipe.');
  const chefe = await carregarChefe(idOf(req.query.chefeId, 'Chefe de seção'));
  filtrosDoEscopo(req.user, req.query);
  validarVinculo(req.user, vinculoDaSecao(chefe.Sessao));
  const atividadeId = idOf(req.query.atividadeId, 'Atividade');
  const atividade = await Atividade.findByPk(atividadeId, { include: [{ model: Sessao, include: [Ramo] }] });
  if (!atividade) fail(400, 'Atividade não encontrada.');
  if (!await require('../services/atividadeSecoes').inclui(atividade, chefe.ASS_FK_SESSAO)) {
    fail(400, 'A atividade não pertence à seção do chefe de seção.');
  }
  const rows = await SolCredito.findAll({
      where: { SCR_FK_ATIVIDADE: atividadeId, SCR_SITUACAO: SITUACOES_OCUPAM },
    include: [{ model: Associado, as: 'Beneficiario' }],
    order: [
      [{ model: Associado, as: 'Beneficiario' }, 'ASS_NOME', 'ASC'],
      ['SCR_DATA', 'ASC'],
      ['ID_SOLCREDITO', 'ASC'],
    ],
  });
  const itens = rows.map((row) => ({
    id: row.ID_SOLCREDITO,
    inscricao: row.Beneficiario ? row.Beneficiario.ASS_INSCRICAO_UEB : '',
    nome: row.Beneficiario ? row.Beneficiario.ASS_NOME : '',
    data: dateOnly(row.SCR_DATA),
    valor: money(row.SCR_VALOR),
  }));
  const sessao = atividade.Sessao;
  res.json({
    ramoNome: sessao && sessao.Ramo ? sessao.Ramo.RAM_NOME : '',
    sessaoNome: sessao ? sessao.SES_NOME : '',
    atividadeDescricao: atividade.ATI_DESCRICAO,
    atividadeDataIni: dateOnly(atividade.ATI_DATA_INI),
    atividadeDataFin: dateOnly(atividade.ATI_DATA_FIN),
    chefeInscricao: chefe.ASS_INSCRICAO_UEB,
    chefeNome: chefe.ASS_NOME,
    itens,
    total: itens.reduce((sum, item) => money(sum + item.valor), 0),
  });
}));

router.get('/solicitacoes/ramo', asyncRoute(async (req, res) => {
  if (req.user.perfil === 'RESPONSAVEL') fail(403, 'Acesso restrito à equipe.');
  const chefe = await carregarChefe(idOf(req.query.chefeId, 'Chefe de seção'));
  filtrosDoEscopo(req.user, req.query);
  validarVinculo(req.user, vinculoDaSecao(chefe.Sessao));
  const atividades = await atividadesDaSessao(chefe.ASS_FK_SESSAO);
  const associados = await Associado.findAll({
    where: { ASS_FK_SESSAO: chefe.ASS_FK_SESSAO, ASS_ATIVO: true },
    order: [['ASS_NOME', 'ASC']],
  });
  const saldos = await mapaSaldos(associados.map((item) => item.ID_ASSOCIADO));
  const idsAtividade = atividades.map((item) => item.ID_ATIVIDADE);
  const solicitacoes = idsAtividade.length
    ? await SolCredito.findAll({
      where: { SCR_FK_ATIVIDADE: idsAtividade, SCR_SITUACAO: SITUACOES_OCUPAM },
      attributes: ['SCR_FK_ATIVIDADE', 'SCR_FK_ASSOCIADO'],
    })
    : [];
  const solicitadasPorAssociado = new Map();
  for (const row of solicitacoes) {
    const lista = solicitadasPorAssociado.get(row.SCR_FK_ASSOCIADO) || [];
    if (!lista.includes(row.SCR_FK_ATIVIDADE)) lista.push(row.SCR_FK_ATIVIDADE);
    solicitadasPorAssociado.set(row.SCR_FK_ASSOCIADO, lista);
  }
  res.json({
    chefe: mapChefe(chefe),
    atividades: atividades.map((item) => ({
      id: item.ID_ATIVIDADE,
      descricao: item.ATI_DESCRICAO,
      dataIni: dateOnly(item.ATI_DATA_INI),
      dataFin: dateOnly(item.ATI_DATA_FIN),
      custo: money(item.ATI_CUSTO_INDIV),
    })),
    associados: associados
      .map((item) => ({
        id: item.ID_ASSOCIADO,
        nome: item.ASS_NOME,
        inscricao: item.ASS_INSCRICAO_UEB,
        saldo: saldos.get(item.ID_ASSOCIADO) || 0,
        atividadesSolicitadas: solicitadasPorAssociado.get(item.ID_ASSOCIADO) || [],
      }))
      .filter((item) => item.saldo > 0),
  });
}));

router.post('/solicitacoes/ramo', asyncRoute(async (req, res) => {
  if (req.user.perfil === 'RESPONSAVEL') fail(403, 'Acesso restrito à equipe.');
  const doc = await documentos.gravar(null, req.body, req.user, { chave: req.get('Idempotency-Key') });
  res.status(201).json((await carregarItensLegados(doc)).map(mapSolicitacao));
}));

module.exports = router;
