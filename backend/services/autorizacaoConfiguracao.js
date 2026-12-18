const { Parametro, sequelize } = require('../models');
const { isAdmin, hasMenu, hasManagementScope } = require('./accessPolicy');
const { idDoFiltro } = require('./userAccessScope');
const { recordAudit } = require('./auditService');
const { fail } = require('./httpError');
const { linhas } = require('./caixaDados');
const { municipioId } = require('./municipiosIbge');
const { hoje, validarHorarios } = require('./autorizacaoObrigatoriedade');

const CHAVE = 'AUTORIZACOES_ATIVIDADES';
const MENU = 'autorizacoes-atividades';
const LIMITE_MAXIMO_MB = 32;
const chefia = ['Chefe de Seção'];
const funcoesAssistentes = ['Chefe de Seção', 'Assistente', 'Chefe Assistente'];
const alcances = (user, config) => {
  const autorizado = hasMenu(user, MENU) && user.perfil !== 'RESPONSAVEL' && user.categoria !== 'Beneficiário';
  const presidente = autorizado && user.associadoId != null && config.presidente?.associadoId === user.associadoId;
  const metodos = autorizado && user.associadoId != null && config.metodos?.associadoId === user.associadoId;
  const admin = isAdmin(user);
  const gestao = autorizado && hasManagementScope(user, MENU);
  return {
    autorizado, amplo: gestao || presidente || metodos, gestao,
    criar: gestao || (autorizado && chefia.includes(user.categoria) && !!user.sessaoId),
    presidencia: admin || presidente, conferir: admin || presidente || metodos,
    diretor: presidente || metodos, presidente, metodos, admin,
  };
};

function texto(valor, campo, max, obrigatorio = false) {
  if (valor != null && typeof valor !== 'string') fail(400, `Confira o campo ${campo}.`);
  const limpo = (valor || '').trim();
  if (limpo.length > max || limpo.includes('\0') || (obrigatorio && !limpo)) fail(400, `Confira o campo ${campo}.`);
  return limpo;
}

function inteiro(valor, campo, minimo, maximo) {
  if (!Number.isInteger(valor) || valor < minimo || valor > maximo) fail(400, `${campo} deve ficar entre ${minimo} e ${maximo}.`);
  return valor;
}

function url(valor, campo) {
  const raw = texto(valor, campo, 400, true);
  const link = URL.canParse(raw) && new URL(raw);
  if (!link || link.protocol !== 'https:' || link.username || link.password) fail(400, `Informe uma URL HTTPS para ${campo}.`);
  return link.href;
}

async function ler(transaction) {
  const row = await Parametro.findOne({ where: { PAR_CHAVE: CHAVE }, transaction });
  return row ? JSON.parse(row.PAR_VALOR) : {};
}

async function pessoas({ secoes = null, ids = null, diretores = false } = {}, transaction) {
  return linhas(`SELECT a."ID_ASSOCIADO" AS id, a."ASS_NOME" AS nome, a."ASS_INSCRICAO_UEB" AS ueb,
     a."ASS_NOME_USUAL" AS "nomeUsual",
     s."ID_SESSAO" AS "secaoId", s."SES_NOME" AS secao, r."ID_RAMO" AS "ramoId", r."RAM_NOME" AS ramo,
     c."CAT_NOME" AS funcao, c."ID_CATEGORIA" AS "categoriaId", c."CAT_DIRIGENTE" AS dirigente, u."ID_USUARIO" AS "usuarioId"
   FROM "ASSOCIADO" a JOIN "CATEGORIA" c ON c."ID_CATEGORIA" = a."ASS_FK_CATEGORIA"
   JOIN "SESSAO" s ON s."ID_SESSAO" = a."ASS_FK_SESSAO"
   JOIN "RAMO" r ON r."ID_RAMO" = s."SES_FK_RAMO"
   LEFT JOIN "USUARIO" u ON u."USU_FK_ASSOCIADO" = a."ID_ASSOCIADO" AND u."USU_ATIVO"
     AND u."USU_LOGIN" = a."ASS_INSCRICAO_UEB" AND u."USU_PERFIL" = 'ASSOCIADO'
   WHERE a."ASS_ATIVO" AND ($diretores::boolean OR (s."SES_ATIVO" AND r."RAM_ATIVO"))
     AND ($secoes::int[] IS NULL OR s."ID_SESSAO" = ANY($secoes))
     AND ($ids::int[] IS NULL OR a."ID_ASSOCIADO" = ANY($ids))
     AND (NOT $diretores OR c."CAT_DIRIGENTE" OR c."CAT_NOME" = ANY($funcoes::text[]))
   ORDER BY a."ASS_NOME", a."ID_ASSOCIADO"`, { secoes, ids, diretores, funcoes: funcoesAssistentes }, transaction);
}

async function dirigentes(transaction) {
  return (await pessoas({ diretores: true }, transaction)).filter((pessoa) => pessoa.dirigente);
}

function diretor(entrada, opcoes, campo, anterior) {
  const associadoId = idDoFiltro(entrada?.associadoId, campo);
  const pessoa = opcoes.find((item) => item.id === associadoId);
  if (associadoId && !pessoa) {
    if (associadoId === anterior?.associadoId) return anterior;
    fail(400, `Selecione um associado ativo da categoria Dirigente para ${campo}.`);
  }
  return {
    associadoId, nome: pessoa?.nome || texto(entrada?.nome, campo, 120),
    ...(associadoId ? {} : { ueb: texto(entrada?.ueb ?? (anterior?.associadoId ? '' : anterior?.ueb), 'registro UEB', 40) }),
    funcao: texto(entrada?.funcao ?? anterior?.funcao, 'cargo', 120) || campo,
  };
}

async function salvar(body, req, secao) {
  if (!hasManagementScope(req.user, 'configuracoes')) fail(403, 'Apenas a gestão altera estas configurações.');
  if (secao !== undefined && !['atividades', 'responsaveis', 'grupo'].includes(secao)) fail(400, 'Confira a aba de configurações.');
  return sequelize.transaction(async (transaction) => {
    const row = await Parametro.findOne({ where: { PAR_CHAVE: CHAVE }, transaction, lock: transaction.LOCK.UPDATE });
    const anterior = JSON.parse(row.PAR_VALOR);
    const config = { ...anterior };
    if (secao === 'grupo' || secao === undefined || (secao === 'atividades' && Object.hasOwn(body, 'sedeId'))) {
      Object.assign(config, { sedeId: municipioId(body.sedeId), distrito: texto(body.distrito, 'distrito', 120) });
    }
    if (secao === 'atividades' || secao === undefined) {
      if (!Array.isArray(body.municipiosDistrito) || body.municipiosDistrito.length > 6000) fail(400, 'Confira os municípios do distrito.');
      const prefixo = texto(body.prefixo, 'prefixo', 8, true).toUpperCase();
      if (!/^[A-Z]+$/.test(prefixo)) fail(400, 'Use somente letras no prefixo da numeração.');
      Object.assign(config, {
        municipiosDistrito: [...new Set(body.municipiosDistrito.map(municipioId).filter(Boolean))],
        horarios: validarHorarios(body.horarios),
        antecedenciaDias: inteiro(body.antecedenciaDias, 'Antecedência', 0, 365),
        limitePdfMb: inteiro(body.limitePdfMb, 'Limite do PDF em MB', 1, LIMITE_MAXIMO_MB),
        assinadorUrl: url(body.assinadorUrl, 'assinador'),
        validadorUrl: url(body.validadorUrl, 'validador'),
        prefixo, digitos: inteiro(body.digitos, 'Dígitos da sequência', 3, 9),
      });
    }
    if (secao === 'responsaveis' || secao === undefined) {
      const opcoes = await dirigentes(transaction);
      config.presidente = diretor(body.presidente, opcoes, 'Diretor Presidente', anterior.presidente);
      config.metodos = diretor(body.metodos, opcoes, 'Diretor de Métodos Educativos', anterior.metodos);
    }
    await row.update({ PAR_VALOR: JSON.stringify(config) }, { transaction });
    await recordAudit('config_autorizacoes_atividade', req, req.user.id, { transaction, dados: { anterior, atual: config } });
    return config;
  });
}

module.exports = { MENU, LIMITE_MAXIMO_MB, alcances, hoje, pessoas, dirigentes, ler, salvar, texto, chefia, funcoesAssistentes };
