const express = require('express');
const { Op } = require('sequelize');
const {
  Ramo,
  Categoria,
  Sessao,
  Associado,
  HistAssociado,
  Responsavel,
  Evento,
  Atividade,
  PrestacaoContas,
  LanCredito,
  SolCredito,
  Usuario,
  sequelize,
} = require('../models');
const { asyncRoute, fail } = require('../services/httpError');
const { requireMenu, requireMenuForDirigente, authorizationPath } = require('../middleware/requireAuth');
const { isAdmin, isDirigente, hasManagementScope } = require('../services/accessPolicy');
const { corNaAgenda, corParaGravar } = require('../services/coresSecao');
const { money, dateOnly, mapaSaldos } = require('../services/creditoService');
const atividadesService = require('../services/atividadeService');
const autorizacoesAtividade = require('../services/autorizacaoIntegracaoAtividade');
const { criterios: criteriosAutorizacao } = require('../services/autorizacaoDados');
const configuracaoAutorizacao = require('../services/autorizacaoConfiguracao');
const { avaliar, exigirPrazo } = require('../services/autorizacaoObrigatoriedade');
const atividadeSecoes = require('../services/atividadeSecoes');

const router = express.Router();

router.get('/atividades', asyncRoute(async (req, res, next) => {
  // Consultas sem mês seguem as regras e o formato do cadastro.
  if (!Object.hasOwn(req.query, 'mes')) return next('route');
  return requireMenuForDirigente('atividades')(req, res, next);
}), asyncRoute(async (req, res) => {
  const { mes } = req.query;
  if (typeof mes !== 'string' || mes.length !== 7 || !/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(mes)) {
    fail(400, 'Informe o mês da agenda no formato AAAA-MM.');
  }

  const inicio = `${mes}-01`;
  const ultimoDia = new Date(`${inicio}T00:00:00Z`);
  ultimoDia.setUTCMonth(ultimoDia.getUTCMonth() + 1, 0);
  const fim = ultimoDia.toISOString().slice(0, 10);

  const rows = await Atividade.findAll({
    attributes: ['ID_ATIVIDADE', 'ATI_DATA_INI', 'ATI_DATA_FIN', 'ATI_DESCRICAO', 'ATI_FK_SESSAO'],
    include: [{ model: Sessao, attributes: ['SES_NOME', 'SES_COR'] }],
    where: { ATI_SITUACAO: 'ABERTA', ATI_DATA_INI: { [Op.lte]: fim }, ATI_DATA_FIN: { [Op.gte]: inicio } },
    order: [['ATI_DATA_INI', 'ASC'], ['ID_ATIVIDADE', 'ASC']],
  });

  const dias = new Set();
  const atividades = rows.map((row) => {
    const dataInicio = dateOnly(row.ATI_DATA_INI);
    const dataFim = dateOnly(row.ATI_DATA_FIN);
    const primeiroDia = dataInicio < inicio ? inicio : dataInicio;
    const ultimoDiaNoMes = dataFim > fim ? fim : dataFim;
    for (let dia = Number(primeiroDia.slice(-2)); dia <= Number(ultimoDiaNoMes.slice(-2)); dia += 1) {
      dias.add(dia);
    }

    return {
      id: row.ID_ATIVIDADE,
      data: primeiroDia,
      dataInicio,
      dataFim,
      descricao: row.ATI_DESCRICAO,
      local: null,
      tipo: null,
      sessaoId: row.ATI_FK_SESSAO,
      sessaoNome: row.Sessao?.SES_NOME || '',
      sessaoCor: corNaAgenda(row.ATI_FK_SESSAO, row.Sessao?.SES_NOME, row.Sessao?.SES_COR),
    };
  });
  return res.json({ atividades, dias: [...dias].sort((a, b) => a - b) });
}));

const menusCadastro = {
  ramos: 'ramos', categorias: 'associados', sessoes: 'sessoes', associados: 'associados',
  responsaveis: 'responsaveis', eventos: 'eventos', atividades: 'atividades',
};

const menusSeletores = {
  ramos: ['sessoes'],
  sessoes: ['associados', 'atividades', 'lancamentos', 'lancamentos-lote'],
  associados: ['lancamentos', 'lancamentos-lote', 'baixas'],
  responsaveis: ['associados'],
  eventos: ['lancamentos', 'lancamentos-lote'],
  atividades: ['baixas'],
};

router.use((req, res, next) => {
  const path = authorizationPath(req);
  const recurso = path.split('/')[1];
  if (!Object.hasOwn(menusCadastro, recurso)) return next();
  const leitura = req.method === 'GET' || req.method === 'HEAD';
  const consultaDoResponsavel = req.method === 'GET' && (
    path === '/responsaveis/pessoas' || path === '/responsaveis/associados'
  );
  if (!consultaDoResponsavel && req.user && req.user.perfil === 'RESPONSAVEL') {
    return res.status(403).json({ message: 'Acesso restrito à equipe.' });
  }
  const menu = menusCadastro[recurso];
  if (!leitura) return requireMenu(menu)(req, res, next);
  const seletor = path === '/' + recurso && req.query.opcoes === '1' && Object.hasOwn(menusSeletores, recurso);
  if (seletor && isDirigente(req.user)) {
    req.consultaOpcoes = true;
    return requireMenu(menu, ...menusSeletores[recurso])(req, res, next);
  }
  return requireMenuForDirigente(menu)(req, res, next);
});

function text(value, label, min, max) {
  const clean = String(value || '').trim();
  if (clean.length < min || clean.length > max) {
    fail(400, `${label} deve ter entre ${min} e ${max} caracteres.`);
  }
  return clean;
}

function idOf(value, label) {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) fail(400, `${label} é obrigatório.`);
  return id;
}

function positiveMoney(value, label) {
  const amount = money(value);
  if (!(amount > 0)) fail(400, `${label} deve ser maior que zero.`);
  return amount;
}

function nonNegativeMoney(value, label) {
  const amount = money(value);
  if (amount < 0) fail(400, `${label} não pode ser negativo.`);
  return amount;
}

function sessaoDoChefe(req) {
  if (req.user && req.user.categoria === 'Chefe de Seção') return req.user.sessaoId || null;
  return null;
}

function exigirSessaoDoChefe(req, sessaoId) {
  const sessao = sessaoDoChefe(req);
  if (sessao && Number(sessaoId) !== Number(sessao)) {
    fail(403, 'Você só pode ver associados da sua seção.');
  }
}

function flag(value, fallback = true) {
  if (value === undefined || value === null || value === '') return fallback;
  return value === true || value === 'true' || value === 1 || value === '1';
}

function parseDate(value, label) {
  const date = String(value || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) fail(400, `${label} é obrigatória.`);
  return date;
}

async function countWhere(model, where) {
  return model.count({ where });
}

router.get('/ramos', asyncRoute(async (req, res) => {
  const rows = await Ramo.findAll({ order: [['RAM_NOME', 'ASC']] });
  res.json(rows.map((row) => ({ id: row.ID_RAMO, nome: row.RAM_NOME, ativo: !!row.RAM_ATIVO })));
}));

router.post('/ramos', asyncRoute(async (req, res) => {
  const nome = text(req.body.nome, 'Nome', 2, 80);
  const row = await Ramo.create({ RAM_NOME: nome, RAM_ATIVO: flag(req.body.ativo, true) });
  res.status(201).json({ id: row.ID_RAMO, nome: row.RAM_NOME, ativo: !!row.RAM_ATIVO });
}));

router.put('/ramos/:id', asyncRoute(async (req, res) => {
  const row = await Ramo.findByPk(req.params.id);
  if (!row) fail(404, 'Ramo não encontrado.');
  row.RAM_NOME = text(req.body.nome, 'Nome', 2, 80);
  row.RAM_ATIVO = flag(req.body.ativo, true);
  await row.save();
  res.json({ id: row.ID_RAMO, nome: row.RAM_NOME, ativo: !!row.RAM_ATIVO });
}));

router.delete('/ramos/:id', asyncRoute(async (req, res) => {
  const row = await Ramo.findByPk(req.params.id);
  if (!row) fail(404, 'Ramo não encontrado.');
  if (await countWhere(Sessao, { SES_FK_RAMO: row.ID_RAMO })) {
    fail(409, 'Este ramo possui seções e não pode ser excluído.');
  }
  await row.destroy();
  res.status(204).send();
}));

router.get('/categorias', asyncRoute(async (req, res) => {
  const rows = await Categoria.findAll({ order: [['ID_CATEGORIA', 'ASC']] });
  res.json(rows.map((row) => ({ id: row.ID_CATEGORIA, nome: row.CAT_NOME })));
}));

router.get('/sessoes', asyncRoute(async (req, res) => {
  const rows = await Sessao.findAll({
    include: [Ramo],
    order: [[{ model: Ramo }, 'RAM_NOME', 'ASC'], ['SES_NOME', 'ASC']],
  });
  res.json(rows.map(mapSessao));
}));

function mapSessao(row) {
  return {
    id: row.ID_SESSAO,
    nome: row.SES_NOME,
    cor: row.SES_COR,
    corAgenda: corNaAgenda(row.ID_SESSAO, row.SES_NOME, row.SES_COR),
    ramoId: row.SES_FK_RAMO,
    ramoNome: row.Ramo ? row.Ramo.RAM_NOME : '',
    ativo: !!row.SES_ATIVO,
  };
}

router.post('/sessoes', asyncRoute(async (req, res) => {
  const nome = text(req.body.nome, 'Nome', 2, 80);
  const ramoId = idOf(req.body.ramoId, 'Ramo');
  if (!await Ramo.findByPk(ramoId)) fail(400, 'Ramo não encontrado.');
  const row = await Sessao.create({
    SES_NOME: nome,
    SES_COR: corParaGravar(req.body.cor, nome),
    SES_FK_RAMO: ramoId,
    SES_ATIVO: flag(req.body.ativo, true),
  });
  const full = await Sessao.findByPk(row.ID_SESSAO, { include: [Ramo] });
  res.status(201).json(mapSessao(full));
}));

router.put('/sessoes/:id', asyncRoute(async (req, res) => {
  const row = await Sessao.findByPk(req.params.id);
  if (!row) fail(404, 'Seção não encontrada.');
  const ramoId = idOf(req.body.ramoId, 'Ramo');
  if (!await Ramo.findByPk(ramoId)) fail(400, 'Ramo não encontrado.');
  row.SES_NOME = text(req.body.nome, 'Nome', 2, 80);
  if (req.body.cor !== undefined) row.SES_COR = corParaGravar(req.body.cor, row.SES_NOME);
  row.SES_FK_RAMO = ramoId;
  row.SES_ATIVO = flag(req.body.ativo, true);
  await row.save();
  const full = await Sessao.findByPk(row.ID_SESSAO, { include: [Ramo] });
  res.json(mapSessao(full));
}));

router.delete('/sessoes/:id', asyncRoute(async (req, res) => {
  const row = await Sessao.findByPk(req.params.id);
  if (!row) fail(404, 'Seção não encontrada.');
  if (await countWhere(Associado, { ASS_FK_SESSAO: row.ID_SESSAO })) {
    fail(409, 'Esta seção possui associados e não pode ser excluída.');
  }
  if (await countWhere(Atividade, { ATI_FK_SESSAO: row.ID_SESSAO })) {
    fail(409, 'Esta seção possui atividades e não pode ser excluída.');
  }
  fail(409, 'A seção possui caixa financeiro. Inative a seção para preservar o vínculo com o caixa.');
}));

function mapAssociado(row, saldo = 0) {
  return {
    id: row.ID_ASSOCIADO,
    inscricao: row.ASS_INSCRICAO_UEB,
    nome: row.ASS_NOME,
    nomeUsual: row.ASS_NOME_USUAL,
    sessaoId: row.ASS_FK_SESSAO,
    sessaoNome: row.Sessao ? row.Sessao.SES_NOME : '',
    ramoNome: row.Sessao && row.Sessao.Ramo ? row.Sessao.Ramo.RAM_NOME : '',
    categoriaId: row.ASS_FK_CATEGORIA,
    categoriaNome: row.Categoria ? row.Categoria.CAT_NOME : '',
    responsavelId: row.ASS_FK_RESPONSAVEL,
    responsavelNome: row.Responsavel ? row.Responsavel.RES_NOME : '',
    ativo: !!row.ASS_ATIVO,
    recebeCredito: !!row.ASS_RECEBE_CREDITO,
    saldo,
  };
}

const associadoInclude = [{ model: Sessao, include: [Ramo] }, Categoria, Responsavel];

router.get('/associados', asyncRoute(async (req, res) => {
  const sessao = sessaoDoChefe(req);
  if (req.consultaOpcoes) {
    const filtroFinanceiro = !req.user.menus.includes('baixas');
    const rows = await Associado.findAll({
      where: filtroFinanceiro ? { ASS_RECEBE_CREDITO: true } : undefined,
      include: [{ model: Sessao, include: [Ramo] }],
      order: [['ASS_NOME', 'ASC']],
    });
    return res.json(rows.map((row) => ({
      id: row.ID_ASSOCIADO, nome: row.ASS_NOME, inscricao: row.ASS_INSCRICAO_UEB,
      sessaoId: row.ASS_FK_SESSAO, sessaoNome: row.Sessao?.SES_NOME || '', ramoNome: row.Sessao?.Ramo?.RAM_NOME || '',
      ativo: !!row.ASS_ATIVO, recebeCredito: !!row.ASS_RECEBE_CREDITO,
    })));
  }
  const rows = await Associado.findAll({
    where: sessao ? { ASS_FK_SESSAO: sessao } : undefined,
    include: associadoInclude,
    order: [['ASS_NOME', 'ASC']],
  });
  const saldos = await mapaSaldos(rows.map((row) => row.ID_ASSOCIADO));
  res.json(rows.map((row) => mapAssociado(row, saldos.get(row.ID_ASSOCIADO) || 0)));
}));

async function saveAssociado(row, body, req) {
  const inscricao = text(body.inscricao, 'Nº de inscrição', 1, 40);
  const nome = text(body.nome, 'Nome', 2, 120);
  const sessaoId = idOf(body.sessaoId, 'Seção');
  const categoriaId = idOf(body.categoriaId, 'Categoria');
  const sessao = await Sessao.findByPk(sessaoId);
  if (!sessao) fail(400, 'Seção não encontrada.');
  const categoria = await Categoria.findByPk(categoriaId);
  if (!categoria) fail(400, 'Categoria não encontrada.');
  const identidadeMudou = !row.ID_ASSOCIADO || row.ASS_FK_CATEGORIA !== categoriaId || row.ASS_INSCRICAO_UEB !== inscricao;
  if (identidadeMudou && !isAdmin(req.user)) {
    const anterior = row.ID_ASSOCIADO && await Categoria.findByPk(row.ASS_FK_CATEGORIA);
    const categorias = [categoria, anterior].filter(Boolean);
    if (categorias.some((item) => item.CAT_DIRIGENTE)
      || (isDirigente(req.user) && categorias.some((item) => item.CAT_NOME !== 'Beneficiário'))) {
      fail(403, 'Somente o administrador pode definir a inscrição ou a categoria deste associado.');
    }
  }
  if (inscricao.toUpperCase() === 'ADMIN') fail(400, 'Esta inscrição é reservada ao administrador.');

  const clash = await Usuario.findOne({ where: { USU_LOGIN: inscricao, USU_PERFIL: 'ADMIN' } });
  if (clash) fail(409, 'Esta inscrição é reservada ao administrador.');

  exigirSessaoDoChefe(req, sessaoId);
  if (row.ID_ASSOCIADO) exigirSessaoDoChefe(req, row.ASS_FK_SESSAO);

  const beneficiario = categoria.CAT_NOME === 'Beneficiário';
  let responsavelId = null;
  let recebeCredito = false;
  if (beneficiario) {
    const informado = body.responsavelId !== undefined && body.responsavelId !== null && String(body.responsavelId).trim() !== '';
    if (informado) {
      responsavelId = idOf(body.responsavelId, 'Responsável');
      if (!await Responsavel.findByPk(responsavelId)) fail(400, 'Responsável não encontrado.');
    }
    recebeCredito = flag(body.recebeCredito, true);
  }

  row.ASS_INSCRICAO_UEB = inscricao;
  row.ASS_NOME = nome;
  if (Object.hasOwn(body, 'nomeUsual')) {
    row.ASS_NOME_USUAL = configuracaoAutorizacao.texto(body.nomeUsual, 'nome usual', 120) || null;
  }
  row.ASS_FK_SESSAO = sessaoId;
  row.ASS_FK_CATEGORIA = categoriaId;
  row.ASS_FK_RESPONSAVEL = responsavelId;
  row.ASS_ATIVO = flag(body.ativo, true);
  row.ASS_RECEBE_CREDITO = recebeCredito;
  await row.save();

  const user = await Usuario.findOne({ where: { USU_FK_ASSOCIADO: row.ID_ASSOCIADO } });
  if (user) {
    const taken = await Usuario.findOne({
      where: { USU_LOGIN: inscricao, ID_USUARIO: { [Op.ne]: user.ID_USUARIO } },
    });
    if (taken) fail(409, 'Já existe um acesso com esta inscrição.');
    await user.update({ USU_LOGIN: inscricao, USU_NOME: nome });
  }
  return Associado.findByPk(row.ID_ASSOCIADO, { include: associadoInclude });
}

router.post('/associados', asyncRoute(async (req, res) => {
  const created = Associado.build();
  const full = await saveAssociado(created, req.body, req);
  const saldos = await mapaSaldos([full.ID_ASSOCIADO]);
  res.status(201).json(mapAssociado(full, saldos.get(full.ID_ASSOCIADO) || 0));
}));

router.put('/associados/:id', asyncRoute(async (req, res) => {
  const row = await Associado.findByPk(req.params.id);
  if (!row) fail(404, 'Associado não encontrado.');
  const full = await saveAssociado(row, req.body, req);
  const saldos = await mapaSaldos([full.ID_ASSOCIADO]);
  res.json(mapAssociado(full, saldos.get(full.ID_ASSOCIADO) || 0));
}));

router.delete('/associados/:id', asyncRoute(async (req, res) => {
  const row = await Associado.findByPk(req.params.id);
  if (!row) fail(404, 'Associado não encontrado.');
  if (!isAdmin(req.user)) {
    const categoria = await Categoria.findByPk(row.ASS_FK_CATEGORIA);
    if (categoria?.CAT_DIRIGENTE || (isDirigente(req.user) && categoria?.CAT_NOME !== 'Beneficiário')) {
      fail(403, 'Somente o administrador pode excluir este associado.');
    }
  }
  exigirSessaoDoChefe(req, row.ASS_FK_SESSAO);
  if (await countWhere(LanCredito, { LCR_FK_ASSOCIADO: row.ID_ASSOCIADO })) {
    fail(409, 'Este associado possui lançamentos de crédito.');
  }
  if (await countWhere(SolCredito, { SCR_FK_ASSOCIADO: row.ID_ASSOCIADO })) {
    fail(409, 'Este associado possui solicitações de crédito.');
  }
  if (await countWhere(SolCredito, { SCR_FK_CHEFESESSAO: row.ID_ASSOCIADO })) {
    fail(409, 'Este associado é chefe em solicitações de crédito.');
  }
  await sequelize.transaction(async (transaction) => {
    const historico = await HistAssociado.count({
      where: { [Op.or]: [{ HAS_FK_ASSOCIADO: row.ID_ASSOCIADO }, { HAS_FK_USUARIO: row.ID_ASSOCIADO }] }, transaction,
    });
    if (historico) fail(409, 'Este associado está vinculado a ocorrências. Inative seu cadastro para preservar o histórico.');
    await Usuario.destroy({ where: { USU_FK_ASSOCIADO: row.ID_ASSOCIADO, USU_PERFIL: 'ASSOCIADO' }, transaction });
    await row.destroy({ transaction });
  });
  res.status(204).send();
}));

function mapResponsavel(row) {
  return {
    id: row.ID_RESPONSAVEL,
    inscricao: row.RES_INSCRICAO_UEB,
    nome: row.RES_NOME,
  };
}

router.get('/responsaveis', asyncRoute(async (req, res) => {
  const rows = await Responsavel.findAll({ order: [['RES_NOME', 'ASC']] });
  res.json(rows.map(mapResponsavel));
}));

router.get('/responsaveis/pessoas', asyncRoute(async (req, res) => {
  const where = req.user.perfil === 'RESPONSAVEL' ? { RES_INSCRICAO_UEB: req.user.login } : undefined;
  const rows = await Responsavel.findAll({ where, order: [['ID_RESPONSAVEL', 'ASC']] });
  const people = new Map();
  rows.forEach((row) => {
    people.set(row.RES_INSCRICAO_UEB, { inscricao: row.RES_INSCRICAO_UEB, nome: row.RES_NOME });
  });
  res.json([...people.values()].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')));
}));

router.get('/responsaveis/associados', asyncRoute(async (req, res) => {
  const inscricao = req.user.perfil === 'RESPONSAVEL'
    ? req.user.login
    : text(req.query.inscricao, 'Responsável', 1, 40);
  const responsavel = await Responsavel.findOne({ where: { RES_INSCRICAO_UEB: inscricao } });
  if (!responsavel) return res.json([]);
  const associados = await Associado.findAll({
    where: { ASS_FK_RESPONSAVEL: responsavel.ID_RESPONSAVEL },
    include: [{ model: Sessao, include: [Ramo] }],
    order: [['ASS_NOME', 'ASC']],
  });
  const saldos = await mapaSaldos(associados.map((row) => row.ID_ASSOCIADO));
  res.json(associados.map((row) => ({
    responsavelId: responsavel.ID_RESPONSAVEL,
    inscricao: responsavel.RES_INSCRICAO_UEB,
    nome: responsavel.RES_NOME,
    associado: {
      id: row.ID_ASSOCIADO,
      nome: row.ASS_NOME,
      inscricao: row.ASS_INSCRICAO_UEB,
      sessaoId: row.ASS_FK_SESSAO,
      sessaoNome: row.Sessao ? row.Sessao.SES_NOME : '',
      ramoNome: row.Sessao && row.Sessao.Ramo ? row.Sessao.Ramo.RAM_NOME : '',
      saldo: saldos.get(row.ID_ASSOCIADO) || 0,
    },
  })));
}));

async function syncResponsavelUser(oldInscricao, inscricao, nome) {
  const user = oldInscricao
    ? await Usuario.findOne({ where: { USU_LOGIN: oldInscricao, USU_PERFIL: 'RESPONSAVEL' } })
    : null;
  if (user) {
    const taken = await Usuario.findOne({
      where: { USU_LOGIN: inscricao, ID_USUARIO: { [Op.ne]: user.ID_USUARIO } },
    });
    if (taken) fail(409, 'Já existe um acesso com esta inscrição.');
    await user.update({ USU_LOGIN: inscricao, USU_NOME: nome });
    return;
  }
  await Usuario.update({ USU_NOME: nome }, { where: { USU_LOGIN: inscricao, USU_PERFIL: 'RESPONSAVEL' } });
}

router.post('/responsaveis', asyncRoute(async (req, res) => {
  const inscricao = text(req.body.inscricao, 'Nº de inscrição', 1, 40);
  const nome = text(req.body.nome, 'Nome', 2, 120);
  if (inscricao.toUpperCase() === 'ADMIN') fail(400, 'Esta inscrição é reservada ao administrador.');
  const row = await Responsavel.create({ RES_INSCRICAO_UEB: inscricao, RES_NOME: nome });
  await syncResponsavelUser(null, inscricao, nome);
  res.status(201).json(mapResponsavel(row));
}));

router.put('/responsaveis/:id', asyncRoute(async (req, res) => {
  const row = await Responsavel.findByPk(req.params.id);
  if (!row) fail(404, 'Responsável não encontrado.');
  const oldInscricao = row.RES_INSCRICAO_UEB;
  const inscricao = text(req.body.inscricao, 'Nº de inscrição', 1, 40);
  const nome = text(req.body.nome, 'Nome', 2, 120);
  if (inscricao.toUpperCase() === 'ADMIN') fail(400, 'Esta inscrição é reservada ao administrador.');
  row.RES_INSCRICAO_UEB = inscricao;
  row.RES_NOME = nome;
  await row.save();
  await syncResponsavelUser(oldInscricao, inscricao, nome);
  res.json(mapResponsavel(row));
}));

router.delete('/responsaveis/:id', asyncRoute(async (req, res) => {
  const row = await Responsavel.findByPk(req.params.id);
  if (!row) fail(404, 'Responsável não encontrado.');
  if (await countWhere(Associado, { ASS_FK_RESPONSAVEL: row.ID_RESPONSAVEL })) {
    fail(409, 'Este responsável está vinculado a associados e não pode ser excluído.');
  }
  const inscricao = row.RES_INSCRICAO_UEB;
  await row.destroy();
  const user = await Usuario.findOne({ where: { USU_LOGIN: inscricao, USU_PERFIL: 'RESPONSAVEL' } });
  if (user && !user.USU_SENHA_HASH) await user.destroy();
  res.status(204).send();
}));

function percentualOf(value) {
  if (value === '' || value === null || value === undefined) return 0;
  const amount = money(value);
  if (amount < 0 || amount > 100) fail(400, 'O percentual deve ficar entre 0 e 100.');
  return amount;
}

function mapEvento(row) {
  return {
    id: row.ID_EVENTO,
    descricao: row.EVE_DESCRICAO,
    data: dateOnly(row.EVE_DATA_REAL),
    valor: money(row.EVE_VALOR),
    percentual: money(row.EVE_PERCENTUAL),
    geraCreditos: row.EVE_GERA_CREDITOS,
    arrecadacaoColetiva: row.EVE_ARRECADACAO_COLETIVA,
  };
}

router.get('/eventos', asyncRoute(async (req, res) => {
  const rows = await Evento.findAll({ order: [['EVE_DATA_REAL', 'DESC'], ['EVE_DESCRICAO', 'ASC']] });
  res.json(rows.map(mapEvento));
}));

function dadosEvento(body, row = {}) {
  const geraCreditos = flag(body.geraCreditos, row.EVE_GERA_CREDITOS ?? true);
  return {
    EVE_DESCRICAO: text(body.descricao, 'Descrição', 2, 160),
    EVE_DATA_REAL: parseDate(body.data, 'Data'),
    EVE_VALOR: geraCreditos ? positiveMoney(body.valor, 'Valor') : nonNegativeMoney(body.valor ?? 0, 'Valor'),
    EVE_PERCENTUAL: percentualOf(body.percentual),
    EVE_GERA_CREDITOS: geraCreditos,
    EVE_ARRECADACAO_COLETIVA: flag(body.arrecadacaoColetiva, row.EVE_ARRECADACAO_COLETIVA ?? false),
  };
}

router.post('/eventos', asyncRoute(async (req, res) => {
  const row = await Evento.create(dadosEvento(req.body));
  res.status(201).json(mapEvento(row));
}));

router.put('/eventos/:id', asyncRoute(async (req, res) => {
  const row = await Evento.findByPk(req.params.id);
  if (!row) fail(404, 'Evento não encontrado.');
  await row.update(dadosEvento(req.body, row));
  res.json(mapEvento(row));
}));

router.delete('/eventos/:id', asyncRoute(async (req, res) => {
  const row = await Evento.findByPk(req.params.id);
  if (!row) fail(404, 'Evento não encontrado.');
  if (await countWhere(LanCredito, { LCR_FK_EVENTO: row.ID_EVENTO })) {
    fail(409, 'Este evento possui lançamentos de crédito e não pode ser excluído.');
  }
  await row.destroy();
  res.status(204).send();
}));

function mapAtividade(row, secoes = [], autorizacao) {
  return {
    id: row.ID_ATIVIDADE,
    sessaoId: row.ATI_FK_SESSAO,
    sessaoNome: row.Sessao ? row.Sessao.SES_NOME : '',
    ramoId: row.Sessao?.SES_FK_RAMO ?? null,
    ramoNome: row.Sessao && row.Sessao.Ramo ? row.Sessao.Ramo.RAM_NOME : '',
    descricao: row.ATI_DESCRICAO,
    dataIni: dateOnly(row.ATI_DATA_INI),
    dataFin: dateOnly(row.ATI_DATA_FIN),
    horaInicio: row.ATI_HORA_INI?.slice(0, 5) ?? null,
    horaFim: row.ATI_HORA_FIN?.slice(0, 5) ?? null,
    municipioId: row.ATI_MUNICIPIO_IBGE,
    emSede: row.ATI_EM_SEDE ?? null,
    custo: money(row.ATI_CUSTO_INDIV),
    situacao: row.ATI_SITUACAO,
    canceladaEm: row.ATI_CANCELADA_EM,
    motivoCancelamento: row.ATI_MOTIVO_CANCELAMENTO,
    secoes,
    autorizacao,
  };
}

router.get('/atividades', asyncRoute(async (req, res) => {
  if (req.consultaOpcoes) {
    const rows = await Atividade.findAll({
      attributes: ['ID_ATIVIDADE', 'ATI_DESCRICAO'],
      order: [['ATI_DATA_INI', 'DESC']],
    });
    return res.json(rows.map((row) => ({ id: row.ID_ATIVIDADE, descricao: row.ATI_DESCRICAO })));
  }
  const gestor = hasManagementScope(req.user, 'atividades');
  if (!gestor && !req.user?.sessaoId) return res.json([]);
  const rows = await Atividade.findAll({
    ...(!gestor && { where: atividadeSecoes.filtro(req.user.sessaoId) }),
    include: [{ model: Sessao, include: [Ramo] }],
    order: [['ATI_DATA_INI', 'DESC']],
  });
  const vinculos = await atividadeSecoes.listar(rows.map((r) => r.ID_ATIVIDADE));
  const autorizacoes = await autorizacoesAtividade.indicadores(rows, req.user, vinculos);
  res.json(rows.map((row) => mapAtividade(row, vinculos.filter((v) => v.atividadeId === row.ID_ATIVIDADE),
    autorizacoes.get(row.ID_ATIVIDADE))));
}));

router.get('/atividades/padroes', requireMenu('atividades'), asyncRoute(async (req, res) => {
  const { sedeId = null, horarios = [] } = await configuracaoAutorizacao.ler();
  res.set('Cache-Control', 'no-store').json({ sedeId, horarios: horarios.filter((item) => item.ativo) });
}));

const chefeComSecao = (user) => user.perfil === 'ASSOCIADO' && user.categoria === 'Chefe de Seção' && Boolean(user.sessaoId);

router.get('/atividades/responsaveis', requireMenu('atividades'), asyncRoute(async (req, res) => {
  const gestor = hasManagementScope(req.user, 'atividades');
  if (!gestor && !chefeComSecao(req.user)) fail(403, 'A designação de responsáveis é restrita à gestão e à chefia de seção.');
  res.json(await atividadeSecoes.responsaveis(undefined, false, { somenteChefes: true,
    secaoId: gestor ? null : req.user.sessaoId }));
}));

router.post('/atividades/avaliar', asyncRoute(async (req, res) => {
  res.json(avaliar(criteriosAutorizacao(req.body || {}), await configuracaoAutorizacao.ler()));
}));

router.get('/atividades/:id', requireMenu('atividades'), asyncRoute(async (req, res) => {
  const where = { ID_ATIVIDADE: idOf(req.params.id, 'Atividade') };
  const row = await Atividade.findOne({ where, include: [{ model: Sessao, include: [Ramo] }] });
  if (!row || (!hasManagementScope(req.user, 'atividades') && !await atividadeSecoes.inclui(row, req.user.sessaoId))) {
    fail(404, 'Atividade não encontrada.');
  }
  const vinculos = await atividadeSecoes.listar([row.ID_ATIVIDADE]);
  const autorizacoes = await autorizacoesAtividade.indicadores([row], req.user, vinculos);
  res.json(mapAtividade(row, vinculos, autorizacoes.get(row.ID_ATIVIDADE)));
}));

function secoesParaGravar(body, sessaoId, user, gestor, anteriores = []) {
  if (body.secoes !== undefined) {
    if (!gestor) fail(403, 'A configuração completa das seções é restrita à gestão.');
    return atividadeSecoes.normalizar(body.secoes, sessaoId);
  }
  if (body.responsavelId === undefined && body.secoesAdicionadas === undefined) return null;
  if (!gestor && !chefeComSecao(user)) fail(403, 'Apenas a gestão ou a chefia da seção organizadora pode editar os vínculos.');
  return atividadeSecoes.alteracoesDaChefia(body, sessaoId, anteriores);
}

async function saveAtividade(row, body, { sessaoId, secoes, anteriores = [] }, transaction) {
  const dataIni = parseDate(body.dataIni, 'Data inicial');
  const dataFin = parseDate(body.dataFin, 'Data final');
  if (dataFin < dataIni) fail(400, 'A data final não pode ser anterior à data inicial.');
  if (!await Sessao.findByPk(sessaoId, { transaction })) fail(400, 'Seção não encontrada.');
  row.ATI_FK_SESSAO = sessaoId;
  row.ATI_DESCRICAO = text(body.descricao, 'Descrição', 2, 160);
  row.ATI_DATA_INI = dataIni;
  row.ATI_DATA_FIN = dataFin;
  const criterios = criteriosAutorizacao({ dataInicio: dataIni, dataFim: dataFin,
    horaInicio: body.horaInicio === undefined ? row.ATI_HORA_INI?.slice(0, 5) : body.horaInicio,
    horaFim: body.horaFim === undefined ? row.ATI_HORA_FIN?.slice(0, 5) : body.horaFim,
    municipioId: body.municipioId === undefined ? row.ATI_MUNICIPIO_IBGE : body.municipioId,
    emSede: body.emSede === undefined ? row.ATI_EM_SEDE : body.emSede });
  const avaliacao = exigirPrazo(criterios, await configuracaoAutorizacao.ler(transaction));
  row.ATI_HORA_INI = criterios.horaInicio;
  row.ATI_HORA_FIN = criterios.horaFim;
  row.ATI_MUNICIPIO_IBGE = criterios.municipioId;
  row.ATI_EM_SEDE = avaliacao.avaliado.emSede;
  row.ATI_CUSTO_INDIV = nonNegativeMoney(body.custo, 'Custo individual');
  await row.save({ transaction });
  await atividadeSecoes.gravar(row.ID_ATIVIDADE, sessaoId, secoes, transaction, anteriores);
  if (secoes?.length > 1) await require('../services/caixaNotificacoes').cadastro(row.ID_ATIVIDADE, row.ATI_DESCRICAO,
    secoes.filter((s) => !anteriores.some((a) => a.id === s.id)).map((s) => s.id), transaction);
  return Atividade.findByPk(row.ID_ATIVIDADE, { transaction, include: [{ model: Sessao, include: [Ramo] }] });
}

router.post('/atividades', asyncRoute(async (req, res) => {
  const gestor = hasManagementScope(req.user, 'atividades');
  if (!gestor && !req.user.sessaoId) {
    fail(403, 'Seu cadastro precisa estar vinculado a uma seção para incluir atividades.');
  }
  const sessaoId = idOf(gestor ? req.body.sessaoId : req.user.sessaoId, 'Seção');
  const secoes = secoesParaGravar(req.body, sessaoId, req.user, gestor);
  const full = await sequelize.transaction((transaction) => saveAtividade(Atividade.build(), req.body, { sessaoId, secoes }, transaction));
  res.status(201).json(mapAtividade(full, await atividadeSecoes.listar([full.ID_ATIVIDADE])));
}));

router.put('/atividades/:id', asyncRoute(async (req, res) => {
  const full = await sequelize.transaction(async (transaction) => {
    const row = await Atividade.findByPk(req.params.id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!row) fail(404, 'Atividade não encontrada.');
    if (row.ATI_SITUACAO === 'CANCELADA') fail(409, 'Atividades canceladas estão disponíveis para consulta.');
    const gestor = hasManagementScope(req.user, 'atividades');
    if (!gestor && req.user.sessaoId !== row.ATI_FK_SESSAO) {
      fail(403, 'Somente a gestão ou a seção organizadora pode alterar a atividade.');
    }
    if (!gestor && req.body?.sessaoId !== undefined
      && Number(req.body.sessaoId) !== row.ATI_FK_SESSAO) {
      fail(403, 'Seu perfil não pode alterar a seção da atividade.');
    }
    const sessaoId = idOf(gestor ? req.body.sessaoId : row.ATI_FK_SESSAO, 'Seção');
    const id = row.ID_ATIVIDADE;
    const anteriores = await atividadeSecoes.listar([id], transaction);
    const secoes = secoesParaGravar(req.body, sessaoId, req.user, gestor, anteriores);
    if ((secoes || sessaoId !== row.ATI_FK_SESSAO) && await PrestacaoContas.count({
      where: { PCO_FK_ATIVIDADE: row.ID_ATIVIDADE, PCO_SITUACAO: { [Op.ne]: 'CANCELADA' } }, transaction,
    })) fail(409, 'As seções e seus responsáveis ficam bloqueados enquanto houver uma prestação de contas vinculada.');
    const compartilhada = require('../services/autorizacaoCompartilhada');
    if (sessaoId !== row.ATI_FK_SESSAO
      && await compartilhada.atividadeTemDerivadas(row.ID_ATIVIDADE, transaction)) {
      fail(409, 'A atividade possui autorizações derivadas. Preserve a seção organizadora vinculada.');
    }
    const { dadosDaAtividade } = require('../services/autorizacaoDados');
    const antes = dadosDaAtividade(row, anteriores);
    const salva = await saveAtividade(row, req.body, { sessaoId, secoes, anteriores }, transaction);
    const depois = dadosDaAtividade(salva, await atividadeSecoes.listar([id], transaction));
    await compartilhada.atividadeAlterada(id, antes, depois, req, transaction);
    return salva;
  });
  res.json(mapAtividade(full, await atividadeSecoes.listar([full.ID_ATIVIDADE])));
}));

router.get('/atividades/:id/impacto-cancelamento', asyncRoute(async (req, res) =>
  res.json(await atividadesService.impactoCancelamento(req.params.id, req.user))));
router.post('/atividades/:id/cancelar', asyncRoute(async (req, res) => {
  const row = await atividadesService.cancelar(req.params.id, req.body?.motivo, req.user, req);
  res.json({ id: row.ID_ATIVIDADE, situacao: row.ATI_SITUACAO, canceladaEm: row.ATI_CANCELADA_EM,
    motivoCancelamento: row.ATI_MOTIVO_CANCELAMENTO });
}));

router.delete('/atividades/:id', asyncRoute(async (req, res) => {
  await sequelize.transaction(async (transaction) => {
    const row = await Atividade.findByPk(req.params.id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!row) fail(404, 'Atividade não encontrada.');
    if (row.ATI_SITUACAO === 'CANCELADA') fail(409, 'O histórico da atividade cancelada deve ser preservado.');
    if (await SolCredito.count({ where: { SCR_FK_ATIVIDADE: row.ID_ATIVIDADE }, transaction })) {
      fail(409, 'Esta atividade possui solicitações de crédito e não pode ser excluída.');
    }
    if (await PrestacaoContas.count({ where: { PCO_FK_ATIVIDADE: row.ID_ATIVIDADE }, transaction })) {
      fail(409, 'Esta atividade possui histórico de prestação de contas e não pode ser excluída.');
    }
    if (await require('../services/autorizacaoCompartilhada').atividadeTemDerivadas(row.ID_ATIVIDADE, transaction)) {
      fail(409, 'Esta atividade possui autorizações derivadas. Use o cancelamento para preservar o histórico.');
    }
    await row.destroy({ transaction });
  });
  res.status(204).send();
}));

module.exports = router;
