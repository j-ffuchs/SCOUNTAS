const { AcessoMenu, Associado, Categoria, Sessao, Usuario, sequelize } = require('../models');
const { fail } = require('./httpError');
const { Op } = require('sequelize');
const { isAdmin, isDirigente } = require('./accessPolicy');
const { recordAudit } = require('./auditService');
const { MENUS_CAIXAS } = require('../constants/caixas');

const CATEGORIAS_CONFIGURAVEIS = ['Chefe de Seção', 'Assistente', 'Chefe Assistente'];

const MENUS = [
  { id: 'inicio', label: 'Início', grupo: 'Geral', caminho: '/', sempre: true, padraoEquipe: true, padraoResponsavel: true },
  { id: 'dashboard', label: 'Dashboard gerencial', grupo: 'Geral', caminho: '/dashboard', padraoEquipe: true },
  { id: 'ramos', label: 'Ramos', grupo: 'Geral', caminho: '/ramos', padraoEquipe: true },
  { id: 'sessoes', label: 'Seções', grupo: 'Geral', caminho: '/sessoes', padraoEquipe: true },
  { id: 'associados', label: 'Cadastro', grupo: 'Associado', caminho: '/associados', padraoEquipe: true },
  { id: 'historico-associado', label: 'Consultar Histórico', grupo: 'Associado', caminho: '/associados/historico' },
  { id: 'responsaveis', label: 'Responsáveis', grupo: 'Geral', caminho: '/responsaveis', padraoEquipe: true },
  { id: 'eventos', label: 'Eventos', grupo: 'Geral', caminho: '/eventos', padraoEquipe: true },
  { id: 'atividades', label: 'Cadastro', grupo: 'Atividades', caminho: '/atividades', padraoEquipe: true },
  { id: 'autorizacoes-atividades', label: 'Autorizações de Atividades Externas', grupo: 'Atividades', caminho: '/atividades/autorizacoes', padraoChefia: true },
  { id: 'prestacao-contas', label: 'Prestação de contas', grupo: 'Atividades', caminho: '/atividades/prestacoes', padraoEquipe: true },
  { id: 'lancamentos', label: 'Lançamento de créditos', grupo: 'Créditos', caminho: '/lancamentos' },
  { id: 'lancamentos-lote', label: 'Lançamento em lote', grupo: 'Créditos', caminho: '/lancamentos-lote' },
  { id: 'solicitacoes', label: 'Solicitação de créditos', grupo: 'Créditos', caminho: '/solicitacoes', padraoEquipe: true, padraoResponsavel: true },
  { id: 'solicitacoes-ramo', label: 'Solicitação por ramo', grupo: 'Créditos', caminho: '/solicitacoes-ramo', padraoEquipe: true },
  { id: 'baixas', label: 'Baixa de créditos', grupo: 'Créditos', caminho: '/baixas' },
  { id: MENUS_CAIXAS.POSICAO, label: 'Posição dos Caixas', grupo: 'Caixas', caminho: '/caixas/posicao', padraoChefia: true },
  { id: MENUS_CAIXAS.EXTRATO, label: 'Extrato de Movimentações', grupo: 'Caixas', caminho: '/caixas/extrato', padraoChefia: true },
  { id: MENUS_CAIXAS.DOACOES, label: 'Lançamento de Doações', grupo: 'Caixas', caminho: '/caixas/doacoes', padraoChefia: true },
  { id: MENUS_CAIXAS.SOLICITACOES, label: 'Solicitação de Recursos', grupo: 'Caixas', caminho: '/caixas/solicitacoes', padraoChefia: true },
  { id: MENUS_CAIXAS.AUTORIZACAO, label: 'Autorização e Baixa', grupo: 'Caixas', caminho: '/caixas/autorizacao' },
  { id: MENUS_CAIXAS.TRANSFERENCIAS, label: 'Transferências entre Caixas', grupo: 'Caixas', caminho: '/caixas/transferencias' },
  { id: MENUS_CAIXAS.EVENTOS, label: 'Prestação de Contas de Eventos', grupo: 'Caixas', caminho: '/caixas/prestacao-eventos' },
  { id: 'configuracoes', label: 'Configurações gerais', grupo: 'Geral', caminho: '/configuracoes' },
  { id: 'usuarios', label: 'Usuários', grupo: 'Segurança', caminho: '/usuarios' },
  { id: 'importacao-paxtu', label: 'Importação de Associados do PAXTU', grupo: 'Ferramentas', caminho: '/ferramentas/importacao-paxtu', somenteAdmin: true },
  { id: 'acesso-menus', label: 'Controle de acesso de usuários', grupo: 'Segurança', caminho: '/acesso-menus', somenteAdmin: true },
  { id: 'conta-acessos', label: 'Acessos', grupo: 'Segurança', caminho: '/conta/acessos', pessoal: true, padraoEquipe: true, padraoResponsavel: true },
  { id: 'conta-senha', label: 'Alterar minha senha', grupo: 'Segurança', caminho: '/conta/senha', pessoal: true, padraoEquipe: true, padraoResponsavel: true },
];

const chavesDoEscopo = {
  CATEGORIA: 'ACM_FK_CATEGORIA',
  ASSOCIADO: 'ACM_FK_ASSOCIADO',
  USUARIO: 'ACM_FK_USUARIO',
};

const fixoParaDirigente = (item) => item.sempre || item.pessoal;

function padraoDeEquipe(item, user) {
  if (user?.perfil === 'RESPONSAVEL') return !!item.padraoResponsavel;
  return !!(item.padraoEquipe || (item.padraoChefia && user?.categoria === 'Chefe de Seção'));
}

function idsPadrao(user) {
  return MENUS.filter((item) => item.sempre || padraoDeEquipe(item, user)).map((item) => item.id);
}

function aplicarLinhas(rows, user) {
  const gravado = new Map(rows.map((row) => [row.ACM_MENU, !!row.ACM_PERMITIDO]));
  const ids = [];
  MENUS.forEach((item) => {
    if (item.somenteAdmin) return;
    if (item.sempre) {
      ids.push(item.id);
      return;
    }
    const permitido = gravado.has(item.id)
      ? gravado.get(item.id) === true
      : padraoDeEquipe(item, user);
    if (permitido) ids.push(item.id);
  });
  return ids;
}

async function linhasDoAlvo(escopo, id, transaction) {
  if (!id) return [];
  return AcessoMenu.findAll({
    where: { ACM_ESCOPO: escopo, [chavesDoEscopo[escopo]]: id },
    attributes: ['ACM_MENU', 'ACM_PERMITIDO'],
    transaction,
  });
}

async function menusDoUsuario(user, transaction) {
  if (!user) return [];
  if (isAdmin(user)) return MENUS.map((item) => item.id);
  if (isDirigente(user)) {
    const rows = await linhasDoAlvo('USUARIO', user.id, transaction);
    return montarLista(rows, () => false, true).menus.filter((item) => item.permitido).map((item) => item.id);
  }
  if (user.perfil === 'RESPONSAVEL' || !CATEGORIAS_CONFIGURAVEIS.includes(user.categoria)) {
    return idsPadrao(user);
  }
  const individual = await linhasDoAlvo('ASSOCIADO', user.associadoId, transaction);
  if (individual.length) return aplicarLinhas(individual, user);
  const daCategoria = await linhasDoAlvo('CATEGORIA', user.categoriaId, transaction);
  if (daCategoria.length) return aplicarLinhas(daCategoria, user);
  return idsPadrao(user);
}

function apresentar(item, permitido, dirigente) {
  const sempreDisponivel = dirigente ? fixoParaDirigente(item) : item.sempre;
  let observacao = '';
  if (sempreDisponivel) observacao = 'Sempre disponível.';
  else if (item.somenteAdmin) observacao = 'Somente administração.';
  return {
    id: item.id,
    label: item.label,
    grupo: item.grupo,
    caminho: item.caminho,
    permitido: !!(sempreDisponivel || (!item.somenteAdmin && permitido)),
    fixo: !!(sempreDisponivel || item.somenteAdmin),
    observacao,
  };
}

function montarLista(rows, origemPadrao, dirigente = false) {
  const personalizado = rows.length > 0;
  const gravado = new Map(rows.map((row) => [row.ACM_MENU, !!row.ACM_PERMITIDO]));
  return {
    personalizado,
    menus: MENUS.map((item) => apresentar(
      item,
      personalizado && gravado.has(item.id) ? gravado.get(item.id) === true : origemPadrao(item),
      dirigente,
    )),
  };
}

async function categoriaConfiguravel(id, transaction) {
  validarId(id, 'Categoria');
  const row = await Categoria.findByPk(id, { transaction, lock: transaction?.LOCK.UPDATE });
  if (!row || row.CAT_DIRIGENTE || !CATEGORIAS_CONFIGURAVEIS.includes(row.CAT_NOME)) {
    fail(400, 'O acesso personalizado vale para Chefe de Seção e Assistente.');
  }
  return row;
}

async function associadoConfiguravel(id, transaction) {
  validarId(id, 'Associado');
  const row = await Associado.findByPk(id, {
    include: [{ model: Categoria, required: true }],
    transaction,
    lock: transaction && { level: transaction.LOCK.UPDATE, of: Associado },
  });
  const nome = row && row.Categoria ? row.Categoria.CAT_NOME : '';
  if (!row || !row.ASS_ATIVO || row.Categoria.CAT_DIRIGENTE || !CATEGORIAS_CONFIGURAVEIS.includes(nome)) {
    fail(400, 'Escolha um associado ativo de Chefe de Seção ou Assistente.');
  }
  return row;
}

function contaValida(usuario, associado) {
  return usuario?.USU_FK_ASSOCIADO === associado.ID_ASSOCIADO
    && usuario.USU_LOGIN === associado.ASS_INSCRICAO_UEB;
}

function validarId(id, tipo) {
  if (!Number.isSafeInteger(id) || id < 1 || id > 2147483647) fail(400, 'Identificador inválido para ' + tipo + '.');
}

async function dirigenteConfiguravel(id, transaction) {
  validarId(id, 'usuário');
  const usuario = await Usuario.findByPk(id, {
    attributes: ['ID_USUARIO', 'USU_LOGIN', 'USU_FK_ASSOCIADO', 'USU_PERFIL', 'USU_ATIVO'],
    transaction,
    lock: transaction?.LOCK.UPDATE,
  });
  const associado = usuario?.USU_FK_ASSOCIADO && await Associado.findByPk(usuario.USU_FK_ASSOCIADO, {
    include: [{ model: Categoria, required: true }],
    transaction,
  });
  if (!associado?.ASS_ATIVO || !usuario.USU_ATIVO || !contaValida(usuario, associado)
    || !isDirigente({ perfil: usuario.USU_PERFIL, dirigente: associado.Categoria.CAT_DIRIGENTE })) {
    fail(400, 'Selecione um Dirigente ativo com usuário de acesso válido.');
  }
  return { usuario, associado };
}

async function listarAlvos() {
  const configuraveis = { [Op.or]: [{ CAT_NOME: CATEGORIAS_CONFIGURAVEIS }, { CAT_DIRIGENTE: true }] };
  const categorias = await Categoria.findAll({
    where: configuraveis,
    order: [['CAT_NOME', 'ASC']],
  });
  const associados = await Associado.findAll({
    where: { ASS_ATIVO: true },
    include: [
      { model: Categoria, where: configuraveis, required: true },
      Sessao,
    ],
    order: [[{ model: Categoria }, 'CAT_NOME', 'ASC'], ['ASS_NOME', 'ASC'], ['ID_ASSOCIADO', 'ASC']],
  });
  const dirigentes = associados.filter((row) => row.Categoria.CAT_DIRIGENTE);
  const usuarios = dirigentes.length ? await Usuario.findAll({
    where: {
      USU_LOGIN: dirigentes.map((row) => row.ASS_INSCRICAO_UEB),
      USU_ATIVO: true,
      USU_PERFIL: 'ASSOCIADO',
    },
    attributes: ['ID_USUARIO', 'USU_LOGIN', 'USU_FK_ASSOCIADO'],
  }) : [];
  const contas = new Map(usuarios.map((row) => [row.USU_LOGIN, row]));
  return {
    categorias: categorias.map((row) => ({
      id: row.ID_CATEGORIA, nome: row.CAT_NOME, somenteIndividual: row.CAT_DIRIGENTE,
    })),
    associados: associados.map((row) => {
      const dirigente = row.Categoria.CAT_DIRIGENTE;
      const conta = contas.get(row.ASS_INSCRICAO_UEB);
      return {
        id: row.ID_ASSOCIADO,
        nome: row.ASS_NOME,
        inscricao: row.ASS_INSCRICAO_UEB,
        categoria: row.Categoria.CAT_NOME,
        categoriaId: row.ASS_FK_CATEGORIA,
        sessao: row.Sessao ? row.Sessao.SES_NOME : '',
        ...(dirigente && { usuarioId: contaValida(conta, row) ? conta.ID_USUARIO : null }),
      };
    }),
  };
}

async function lerAcesso({ escopo, categoriaId, associadoId, usuarioId }, transaction) {
  if (escopo === 'usuario') {
    const { usuario, associado } = await dirigenteConfiguravel(usuarioId, transaction);
    const rows = await linhasDoAlvo('USUARIO', usuario.ID_USUARIO, transaction);
    const lista = montarLista(rows, () => false, true);
    return {
      escopo,
      usuarioId: usuario.ID_USUARIO,
      associadoId: associado.ID_ASSOCIADO,
      nome: associado.ASS_NOME,
      categoria: associado.Categoria.CAT_NOME,
      origem: lista.personalizado ? 'usuario' : 'sem-concessoes',
      ...lista,
    };
  }
  if (escopo === 'categoria') {
    const categoria = await categoriaConfiguravel(categoriaId, transaction);
    const rows = await linhasDoAlvo('CATEGORIA', categoria.ID_CATEGORIA, transaction);
    const lista = montarLista(rows, (item) => padraoDeEquipe(item, { categoria: categoria.CAT_NOME }));
    return {
      escopo,
      categoriaId: categoria.ID_CATEGORIA,
      nome: categoria.CAT_NOME,
      origem: lista.personalizado ? 'categoria' : 'padrao',
      personalizado: lista.personalizado,
      menus: lista.menus,
    };
  }
  if (escopo === 'associado') {
    const associado = await associadoConfiguravel(associadoId, transaction);
    const individual = await linhasDoAlvo('ASSOCIADO', associado.ID_ASSOCIADO, transaction);
    if (individual.length) {
      const lista = montarLista(individual, (item) => padraoDeEquipe(item, { categoria: associado.Categoria.CAT_NOME }));
      return {
        escopo,
        associadoId: associado.ID_ASSOCIADO,
        nome: associado.ASS_NOME,
        categoria: associado.Categoria.CAT_NOME,
        origem: 'associado',
        personalizado: true,
        menus: lista.menus,
      };
    }
    const daCategoria = await linhasDoAlvo('CATEGORIA', associado.ASS_FK_CATEGORIA, transaction);
    const lista = montarLista(daCategoria, (item) => padraoDeEquipe(item, { categoria: associado.Categoria.CAT_NOME }));
    return {
      escopo,
      associadoId: associado.ID_ASSOCIADO,
      nome: associado.ASS_NOME,
      categoria: associado.Categoria.CAT_NOME,
      origem: daCategoria.length ? 'categoria' : 'padrao',
      personalizado: false,
      menus: lista.menus,
    };
  }
  fail(400, 'Escolha categoria, associado ou usuário.');
}

function registros(escopo, id, menus) {
  const informado = new Map(menus.map((item) => [item.id, item.permitido]));
  return MENUS.filter((item) => !item.somenteAdmin && (escopo !== 'USUARIO' || !fixoParaDirigente(item))).map((item) => ({
    ACM_ESCOPO: escopo,
    [chavesDoEscopo[escopo]]: id,
    ACM_MENU: item.id,
    ACM_PERMITIDO: item.sempre ? true : informado.get(item.id) === true,
  }));
}

async function alterarAcesso(alvo, req, restaurar) {
  if (!restaurar && (!Array.isArray(alvo.menus) || alvo.menus.some((item) => (
    typeof item?.permitido !== 'boolean' || !MENUS.some((menu) => menu.id === item.id)
  )))) {
    fail(400, 'Informe permissões válidas.');
  }
  return sequelize.transaction(async (transaction) => {
    const antes = await lerAcesso(alvo, transaction);
    const escopo = antes.escopo.toUpperCase();
    const id = antes[antes.escopo + 'Id'];
    const where = { ACM_ESCOPO: escopo, [chavesDoEscopo[escopo]]: id };
    await AcessoMenu.destroy({ where, transaction });
    if (!restaurar) await AcessoMenu.bulkCreate(registros(escopo, id, alvo.menus), { transaction });
    const depois = await lerAcesso(alvo, transaction);
    const mudancas = antes.menus.flatMap((menu, index) => {
      const novo = depois.menus[index].permitido;
      return menu.permitido === novo ? [] : [{ menu: menu.id, anterior: menu.permitido, novo }];
    });
    await recordAudit(restaurar ? 'menu_acesso_restaurado' : 'menu_acesso_salvo', req, req.user.id, {
      transaction,
      dados: {
        escopo,
        categoriaId: depois.categoriaId,
        associadoId: depois.associadoId,
        usuarioId: depois.usuarioId,
        origemAnterior: antes.origem,
        origemNova: depois.origem,
        mudancas,
      },
    });
    return depois;
  });
}

module.exports = {
  MENUS,
  CATEGORIAS_CONFIGURAVEIS,
  menusDoUsuario,
  listarAlvos,
  lerAcesso,
  alterarAcesso,
};
