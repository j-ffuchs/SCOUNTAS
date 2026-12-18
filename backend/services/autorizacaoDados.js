const { isDeepStrictEqual } = require('node:util');
const { Atividade } = require('../models');
const { linhas } = require('./caixaDados');
const { fail } = require('./httpError');
const { idDoFiltro } = require('./userAccessScope');
const { dataValida, horaValida, normalizarEmSede } = require('./autorizacaoObrigatoriedade');
const { texto, pessoas, chefia, funcoesAssistentes, MENU } = require('./autorizacaoConfiguracao');
const { municipioId, municipio } = require('./municipiosIbge');
const atividadeSecoes = require('./atividadeSecoes');
const { menusDoUsuario } = require('./menuAcessoService');

const RASCUNHO = 'RASCUNHO';
const AGUARDANDO = 'AGUARDANDO_ASSINATURAS';
const EM_ASSINATURA = 'EM_ASSINATURA';
const CONCLUIDAS = 'ASSINATURAS_CONCLUIDAS';
const AUTORIZADA = 'AUTORIZADA';
const CANCELADA = 'CANCELADA';
const AGUARDANDO_PARECER = 'AGUARDANDO_PARECER';
const AGUARDANDO_CONFERENCIA = 'AGUARDANDO_CONFERENCIA';
const DEVOLVIDA = 'DEVOLVIDA';
const DEVOLVIDA_PARA_AJUSTES = 'DEVOLVIDA_PARA_AJUSTES';
const DEFERIDA = 'DEFERIDA';
const INDEFERIDA = 'INDEFERIDA';
const assinaturaAberta = [AGUARDANDO, EM_ASSINATURA, CONCLUIDAS];
const situacoes = [RASCUNHO, DEVOLVIDA, DEVOLVIDA_PARA_AJUSTES, AGUARDANDO_PARECER, ...assinaturaAberta, AGUARDANDO_CONFERENCIA,
  AUTORIZADA, INDEFERIDA, CANCELADA];
const editavel = (doc) => [RASCUNHO, DEVOLVIDA, DEVOLVIDA_PARA_AJUSTES].includes(doc.situacao);
const guiado = (doc) => doc.fluxo_guiado ?? (editavel(doc) && !doc.numero);

const camposObrigatoriosEmissao = {
  descricao: 'Descrição da atividade',
  municipioId: 'Município',
  endereco: 'Endereço completo',
  dataInicio: 'Data inicial',
  dataFim: 'Data final',
  horaInicio: 'Hora inicial',
  horaFim: 'Hora final',
  horarioDescritivo: 'Horário descritivo',
  transporte: 'Transporte',
};

function camposPendentesEmissao(campos) {
  return Object.entries(camposObrigatoriosEmissao).filter(([chave]) => !campos[chave]).map(([, rotulo]) => rotulo);
}

function idObrigatorio(valor, campo) {
  const id = idDoFiltro(valor, campo);
  if (!id) fail(400, `Selecione ${campo}.`);
  return id;
}

const dataOuHora = (valor, campo, valida) => {
  if (valor == null || valor === '') return null;
  if (!valida(valor)) fail(400, `Confira ${campo}.`);
  return valor;
};

function periodo(body) {
  const dataInicio = dataOuHora(body.dataInicio, 'a data inicial', dataValida);
  const dataFim = dataOuHora(body.dataFim, 'a data final', dataValida);
  const horaInicio = dataOuHora(body.horaInicio, 'a hora inicial', horaValida);
  const horaFim = dataOuHora(body.horaFim, 'a hora final', horaValida);
  if (dataInicio && dataFim && (dataFim < dataInicio
      || (dataInicio === dataFim && horaInicio && horaFim && horaInicio >= horaFim))) {
    fail(400, 'O término deve ser posterior ao início.');
  }
  return { dataInicio, dataFim, horaInicio, horaFim };
}

function criterios(body) {
  return { ...periodo(body), municipioId: municipioId(body.municipioId), emSede: normalizarEmSede(body.emSede) };
}

function exigirPeriodoDaAtividade(campos, atividade) {
  if (atividade && ['dataInicio', 'dataFim', 'horaInicio', 'horaFim', 'municipioId', 'emSede']
    .some((campo) => atividade[campo] != null && atividade[campo] !== campos[campo])) {
    fail(400, 'Use o município, o local e o período do cadastro da atividade vinculada. Corrija o cadastro da atividade se necessário.');
  }
}

function campos(body) {
  return {
    descricao: texto(body.descricao, 'descrição da atividade', 160),
    descricaoParticipantes: texto(body.descricaoParticipantes, 'descrição dos participantes', 1000) || null,
    ...criterios(body),
    endereco: texto(body.endereco, 'endereço completo', 400),
    local: texto(body.local, 'nome do local', 160),
    referencia: texto(body.referencia, 'complemento ou referência', 200),
    horarioDescritivo: texto(body.horarioDescritivo, 'horário descritivo', 400),
    horarioRevisar: body.horarioRevisar === true,
    transporte: texto(body.transporte, 'transporte', 1000),
    objetivo: texto(body.objetivo, 'objetivo', 1000),
    observacoes: texto(body.observacoes, 'observações', 2000),
    ...(body.somenteAdultos === true && { somenteAdultos: true }),
    ...(body.observacoesSecao !== undefined && { observacoesSecao: texto(body.observacoesSecao, 'observações da seção', 2000) }),
    emergenciaNome: texto(body.emergenciaNome, 'nome do contato de emergência', 120),
    emergenciaTelefone: texto(body.emergenciaTelefone, 'telefone de emergência', 50),
  };
}

const chavesCompartilhadas = [
  'descricao', 'dataInicio', 'dataFim', 'horaInicio', 'horaFim', 'municipioId', 'municipio', 'emSede',
  'endereco', 'local', 'referencia', 'horarioDescritivo', 'horarioRevisar', 'transporte', 'objetivo', 'observacoes',
];
const camposCompartilhados = (dados) => Object.fromEntries(chavesCompartilhadas.map((chave) => [chave, dados[chave] ?? null]));
async function chefesElegiveis(ids, transaction, ativos) {
  const candidatos = (ativos ?? await pessoas({ secoes: ids }, transaction)).filter((p) => p.usuarioId && chefia.includes(p.funcao));
  const validos = [];
  for (const p of candidatos) {
    const menus = await menusDoUsuario({ perfil: 'ASSOCIADO', id: p.usuarioId, associadoId: p.id,
      categoria: p.funcao, categoriaId: p.categoriaId, dirigente: p.dirigente }, transaction);
    if (menus.includes(MENU)) validos.push(p);
  }
  return validos;
}

function idsPessoas(lista) {
  if (!Array.isArray(lista) || lista.length > 2000) fail(400, 'Confira a seleção de associados.');
  return lista.map((id) => idObrigatorio(id, 'o associado'));
}

async function selecaoCompartilhada(body, secaoId, chefeId, transaction) {
  const adicionais = body.secoes ?? [];
  if (!Array.isArray(adicionais) || adicionais.length > 99) fail(400, 'Confira as seções participantes.');
  const vinculos = adicionais.map((item) => ({
    id: idObrigatorio(item?.id, 'a seção participante'),
    responsavelId: idDoFiltro(item?.responsavelId, 'Responsável da seção'),
    participantes: idsPessoas(item?.participantes ?? []),
    somenteAdultos: item?.somenteAdultos === true,
  }));
  const ids = [secaoId, ...vinculos.map(({ id }) => id)];
  if (ids.length !== new Set(ids).size) fail(400, 'Selecione seções distintas da seção organizadora.');
  const secoes = await secoesAtivas(ids, transaction);
  if (secoes.length !== ids.length) fail(400, 'Selecione apenas seções ativas.');
  const elegiveis = vinculos.length ? await chefesElegiveis(ids.slice(1), transaction) : [];
  const secoesComChefia = vinculos.map((vinculo) => {
    const candidatos = elegiveis.filter((p) => p.secaoId === vinculo.id);
    const responsavel = vinculo.responsavelId
      ? candidatos.find((p) => p.usuarioId === vinculo.responsavelId)
      : candidatos.length === 1 ? candidatos[0] : null;
    if (vinculo.responsavelId && !responsavel) fail(400, 'Selecione um chefe de seção ativo com conta na própria seção.');
    if (vinculo.somenteAdultos && vinculo.participantes.length) fail(400, 'Uma participação exclusivamente de adultos deve ficar sem jovens.');
    return {
      ...secoes.find(({ id }) => id === vinculo.id), ...vinculo,
      responsavelId: responsavel?.usuarioId ?? null, chefeId: responsavel?.id ?? null,
      responsavel: responsavel?.nome ?? null, ueb: responsavel?.ueb ?? null,
    };
  });
  const selecoes = [
    { secaoId, ids: idsPessoas(body.participantes), tipo: 'PARTICIPANTE' },
    { secaoId, ids: idsPessoas(body.assistentes), tipo: 'ASSISTENTE' },
    ...vinculos.map((s) => ({ secaoId: s.id, ids: s.participantes, tipo: 'PARTICIPANTE' })),
  ];
  const selecionados = selecoes.flatMap((s) => s.ids);
  if (new Set(selecionados).size !== selecionados.length) fail(400, 'Cada associado só pode aparecer uma vez.');
  const ativos = new Map((await pessoas({ secoes: ids, ids: [chefeId, ...selecionados] }, transaction)).map((p) => [p.id, p]));
  const chefe = ativos.get(chefeId);
  if (chefe?.secaoId !== secaoId || !chefia.includes(chefe.funcao)) fail(400, 'Selecione um chefe de seção ativo da seção responsável.');
  const membros = selecoes.flatMap((s) => s.ids.map((id) => {
    const pessoa = ativos.get(id);
    if (pessoa?.secaoId !== s.secaoId) fail(403, 'Selecione associados ativos da seção correspondente.');
    if (s.tipo === 'PARTICIPANTE' ? pessoa.funcao !== 'Beneficiário' : !funcoesAssistentes.includes(pessoa.funcao) || id === chefeId) {
      fail(400, 'Confira a função do associado. O chefe responsável não pode ser selecionado como assistente.');
    }
    const { categoriaId, ...retrato } = pessoa;
    return { ...retrato, tipo: s.tipo };
  }));
  return { chefe, secoes: secoesComChefia, membros, organizadora: secoes.find((s) => s.id === secaoId) };
}

async function secoesAtivas(ids, transaction) {
  return linhas(`SELECT s."ID_SESSAO" AS id, s."SES_NOME" AS nome, r."ID_RAMO" AS "ramoId", r."RAM_NOME" AS ramo
    FROM "SESSAO" s JOIN "RAMO" r ON r."ID_RAMO" = s."SES_FK_RAMO"
    WHERE s."SES_ATIVO" AND r."RAM_ATIVO" AND ($ids::int[] IS NULL OR s."ID_SESSAO" = ANY($ids))
    ORDER BY s."SES_NOME", s."ID_SESSAO"`, { ids }, transaction);
}

async function selecao(body, secaoId, chefeId, transaction) {
  const adicionais = body.secoes || [];
  if (!Array.isArray(adicionais) || adicionais.length > 99) fail(400, 'Confira as seções participantes.');
  const vinculos = adicionais.map((item) => ({
    id: idObrigatorio(item?.id, 'a seção participante'), responsavelId: idObrigatorio(item?.responsavelId, 'o responsável da seção'),
  }));
  const ids = [secaoId, ...vinculos.map(({ id }) => id)];
  if (ids.length !== new Set(ids).size) fail(400, 'Selecione seções distintas.');
  const secoes = await secoesAtivas(ids, transaction);
  if (secoes.length !== ids.length) fail(400, 'Selecione apenas seções ativas.');
  const vinculosAtivos = vinculos.length ? await atividadeSecoes.responsaveis(transaction, true) : [];
  for (const vinculo of vinculos) {
    const pessoa = vinculosAtivos.find(({ id, secaoId }) => id === vinculo.responsavelId && secaoId === vinculo.id);
    if (!pessoa) fail(400, 'O responsável adicional precisa ter conta ativa na seção participante.');
    vinculo.responsavel = pessoa.nome;
    vinculo.ueb = pessoa.ueb;
    const secao = secoes.find(({ id }) => id === vinculo.id);
    vinculo.nome = secao.nome;
    vinculo.ramo = secao.ramo;
  }
  const [participantes, assistentes] = [body.participantes, body.assistentes].map((lista) => {
    if (!Array.isArray(lista) || lista.length > 2000) fail(400, 'Confira as listas de participantes e chefes assistentes.');
    return lista.map((id) => idObrigatorio(id, 'o associado'));
  });
  const selecionados = [...participantes, ...assistentes];
  if (new Set(selecionados).size !== selecionados.length) fail(400, 'Cada associado só pode aparecer uma vez.');
  const pessoasAtivas = await pessoas({ secoes: ids, ids: [chefeId, ...selecionados] }, transaction);
  const chefe = pessoasAtivas.find((p) => p.id === chefeId && p.secaoId === secaoId && chefia.includes(p.funcao));
  if (!chefe) fail(400, 'Selecione um chefe de seção ativo da seção organizadora.');
  const adicionaisIds = new Set(vinculos.map(({ responsavelId }) => responsavelId));
  if (assistentes.includes(chefeId)) fail(400, 'O chefe responsável não pode ser incluído como assistente.');
  const membros = selecionados.map((id) => {
    const pessoa = pessoasAtivas.find((item) => item.id === id);
    const jovem = participantes.includes(id);
    if (!pessoa) fail(403, 'Selecione associados ativos das seções autorizadas.');
    if (jovem ? pessoa.funcao !== 'Beneficiário' : (!funcoesAssistentes.includes(pessoa.funcao)
      || adicionaisIds.has(pessoa.usuarioId))) fail(400, 'Confira a função do associado selecionado. Responsáveis têm contagem própria.');
    return { ...pessoa, tipo: jovem ? 'PARTICIPANTE' : 'ASSISTENTE' };
  });
  return { chefe, secoes: vinculos, membros, organizadora: secoes.find(({ id }) => id === secaoId) };
}

function podeLer(doc, user, alcance) {
  return alcance.autorizado && (alcance.amplo || doc.secao_id === user.sessaoId
    || (!doc.compartilhada && Boolean(doc.secoes?.some((item) => item.id === user.sessaoId && item.responsavelId === user.id))));
}

function acoes(doc, user, alcance) {
  const edita = alcance.gestao || (alcance.criar && doc.secao_id === user.sessaoId
    && ((!doc.origem_id && doc.criador_id === user.id) || doc.chefe_id === user.associadoId));
  const rascunho = doc.situacao === RASCUNHO;
  const assinando = assinaturaAberta.includes(doc.situacao);
  const adicionais = doc.secoes || [];
  const chefaAdicional = adicionais.some((s) => s.id === user.sessaoId && s.responsavelId === user.id && !s.concordouEm);
  return {
    alterar: edita && rascunho && (doc.compartilhada || alcance.gestao || !adicionais.length),
    excluir: edita && rascunho && !doc.origem_id && (!doc.anterior_id || !doc.compartilhada),
    finalizar: edita && rascunho,
    parecer: rascunho && alcance.conferir,
    duplicar: alcance.criar && (alcance.gestao || doc.secao_id === user.sessaoId),
    concordar: rascunho && !doc.compartilhada && chefaAdicional,
    pdf: rascunho || Boolean(doc.numero), anexar: assinando && (edita || alcance.diretor),
    conferir: assinando && alcance.conferir,
    autorizar: doc.situacao === CONCLUIDAS && alcance.presidencia && doc.parecer?.decisao === DEFERIDA,
    cancelar: doc.situacao !== CANCELADA && (alcance.gestao || alcance.presidencia || (edita && doc.situacao !== AUTORIZADA)),
    revisar: Boolean(doc.numero || ((doc.origem_id || doc.anterior_id) && doc.situacao === CANCELADA))
      && (alcance.gestao || (edita && (doc.compartilhada || !adicionais.length)))
      && (doc.situacao !== AUTORIZADA || alcance.presidencia),
  };
}

function dadosDaAtividade(row, secoes) {
  return {
    descricao: row.ATI_DESCRICAO,
    dataInicio: row.ATI_DATA_INI, dataFim: row.ATI_DATA_FIN,
    horaInicio: row.ATI_HORA_INI?.slice(0, 5) || null, horaFim: row.ATI_HORA_FIN?.slice(0, 5) || null,
    municipioId: row.ATI_MUNICIPIO_IBGE, secaoId: row.ATI_FK_SESSAO,
    ...(row.ATI_EM_SEDE != null && { emSede: row.ATI_EM_SEDE }),
    situacao: row.ATI_SITUACAO,
    responsavelOrganizadorId: secoes.find((s) => s.organizadora)?.responsavelId ?? null,
    secoes: secoes.filter((s) => !s.organizadora).map(({ id, nome, responsavelId }) => ({ id, nome, responsavelId }))
      .sort((a, b) => a.id - b.id),
  };
}

function atualizarDadosDaAtividade(retrato, atividade) {
  const chaves = ['dataInicio', 'dataFim', 'horaInicio', 'horaFim', 'municipioId', 'emSede'];
  const campos = Object.fromEntries(chaves.filter((chave) => atividade[chave] != null)
    .map((chave) => [chave, atividade[chave]]));
  const mudouHorario = chaves.slice(0, 4).some((chave) => campos[chave] != null && campos[chave] !== retrato[chave]);
  return { ...retrato, ...campos, horarioRevisar: retrato.horarioRevisar || mudouHorario };
}

async function atividadeVinculavel(atividadeId, secaoId, user, alcance, transaction, bloquear = false) {
  const row = await Atividade.findByPk(atividadeId, {
    transaction, ...(bloquear && { lock: transaction.LOCK.SHARE }),
  });
  if (!row || (!alcance.amplo && row.ATI_FK_SESSAO !== user.sessaoId)) fail(404, 'Atividade não encontrada.');
  if (secaoId && row.ATI_FK_SESSAO !== secaoId) fail(400, 'A atividade vinculada deve ter a mesma seção organizadora.');
  if (row.ATI_SITUACAO === 'CANCELADA') fail(409, 'A atividade vinculada está cancelada.');
  return dadosDaAtividade(row, await atividadeSecoes.listar([atividadeId], transaction));
}

function resumo(doc) {
  return {
    ...doc.dados, id: doc.id, secaoId: doc.secao_id, chefeId: doc.chefe_id,
    municipio: doc.dados.municipio || municipio(doc.dados.municipioId),
    situacao: doc.situacao, numero: doc.numero, revisao: doc.revisao, versao: doc.versao, anteriorId: doc.anterior_id,
    atividadeId: doc.atividade_id, emitidaEm: doc.emitida_em, criadaEm: doc.criada_em,
    compartilhada: doc.compartilhada, origemId: doc.origem_id,
    parecer: doc.parecer, fluxoGuiado: guiado(doc), revisaoDados: doc.revisao_dados,
    finalizadaEm: doc.finalizada_em, finalizadorId: doc.finalizador_id, autorizadaEm: doc.autorizada_em,
    devolucao: doc.devolucao,
  };
}

function retratoSelecao({ organizadora, chefe }) {
  return { secao: organizadora.nome, ramo: organizadora.ramo, ramoId: organizadora.ramoId,
    chefe: chefe.nome, chefeUsuarioId: chefe.usuarioId, chefeUeb: chefe.ueb };
}

module.exports = {
  MENU, RASCUNHO, AGUARDANDO, EM_ASSINATURA, CONCLUIDAS, AUTORIZADA, CANCELADA, DEFERIDA, INDEFERIDA, situacoes, assinaturaAberta,
  AGUARDANDO_PARECER, AGUARDANDO_CONFERENCIA, DEVOLVIDA, DEVOLVIDA_PARA_AJUSTES, editavel, guiado,
  campos, camposPendentesEmissao, periodo, criterios, exigirPeriodoDaAtividade, secoesAtivas, selecao, selecaoCompartilhada, chefesElegiveis,
  camposCompartilhados, idObrigatorio,
  podeLer, acoes, dadosDaAtividade, atualizarDadosDaAtividade, atividadeVinculavel, resumo, retratoSelecao, isDeepStrictEqual,
};
