const { linhas } = require('./caixaDados');
const { fail } = require('./httpError');
const dados = require('./autorizacaoDados');
const config = require('./autorizacaoConfiguracao');
const { avaliar } = require('./autorizacaoObrigatoriedade');
const avisos = require('./autorizacaoNotificacoes');
const revisoes = require('./autorizacaoRevisoes');

const { RASCUNHO, DEVOLVIDA, DEVOLVIDA_PARA_AJUSTES, AGUARDANDO_PARECER, AGUARDANDO, AGUARDANDO_CONFERENCIA,
  AUTORIZADA, CANCELADA, DEFERIDA, INDEFERIDA } = dados;
const estadosFinais = [AUTORIZADA, CANCELADA, INDEFERIDA];
const analise = [AGUARDANDO_PARECER, AGUARDANDO, AGUARDANDO_CONFERENCIA];
const papeis = ['CHEFE', 'METODOS', 'PRESIDENTE'];
const cargosDiretoria = [
  ['METODOS', 'Diretor de Métodos Educativos', 'metodos'],
  ['PRESIDENTE', 'Diretor Presidente', 'presidente'],
];
const configuracaoDiretoria = 'Configurações gerais → Responsáveis institucionais';
const TABELA = '"AUTORIZACAOATIVIDADE"';
const DOCS = '"AUTORIZACAOATIVIDADEDOCUMENTO"';
const SIGNATARIOS = '"AUTORIZACAOATIVIDADESIGNATARIO"';
const mensagemDesatualizado = 'Os dados da autorização foram alterados após a emissão do PDF. Emita uma nova versão do documento.';
const mensagemEmitir = 'Confira os dados da autorização e emita o PDF padrão.';
const mensagemDocumentoAtual = 'O PDF padrão está atualizado. Você ainda pode alterar os dados da autorização antes de enviá-la à diretoria.';
const mensagemAssinar = 'Baixe o PDF padrão, assine o documento e anexe a versão assinada.';
const mensagemEnviar = 'A autorização está pronta para ser encaminhada à diretoria.';
const mensagemEnviada = 'A autorização foi encaminhada à diretoria e está aguardando análise.';
const acaoEnvio = 'Finalizar e Enviar para a Diretoria';
const acaoReenvio = 'Reenviar para a Diretoria';
const ELABORACAO = 'ELABORACAO';
const DIRETORIA = 'ANALISE_DIRETORIA';
const METODOS = 'ASSINATURA_METODOS';
const PRESIDENCIA = 'ASSINATURA_PRESIDENCIA';
const CONCLUIDA = 'CONCLUIDA';
const REVISAO = 'REVISAO_ADMINISTRATIVA';
const etapasFluxo = [ELABORACAO, DIRETORIA, METODOS, PRESIDENCIA, CONCLUIDA];
const rotulosEtapas = ['Elaboração', 'Parecer da diretoria', 'Diretor de Métodos Educativos', 'Diretor Presidente', 'Autorizada'];
const papelDaEtapa = { [ELABORACAO]: 'CHEFE', [METODOS]: 'METODOS', [PRESIDENCIA]: 'PRESIDENTE' };
const etapaDoPapel = { CHEFE: ELABORACAO, METODOS, PRESIDENTE: PRESIDENCIA };
const sequencial = (doc) => doc.etapa_fluxo === REVISAO || Boolean(dados.guiado(doc) && doc.etapa_fluxo);
const correcaoDocumental = (doc) => doc.situacao === DEVOLVIDA && doc.devolucao?.tipo === 'DOCUMENTAL';
const etapaDe = (doc) => sequencial(doc) ? doc.etapa_fluxo : doc.situacao === AUTORIZADA ? CONCLUIDA : null;
const situacaoDe = (doc) => doc.situacao === DEVOLVIDA ? 'DEVOLVIDA_PARA_CORRECAO'
  : doc.situacao === AGUARDANDO_PARECER && doc.reenvio_ajustes ? AGUARDANDO_PARECER
  : analise.includes(doc.situacao) || [dados.EM_ASSINATURA, dados.CONCLUIDAS].includes(doc.situacao) ? 'EM_TRAMITACAO' : doc.situacao;
const parecerDe = (doc) => doc.parecer?.decisao || 'PENDENTE';
const papelAnterior = (doc) => ({ [METODOS]: 'CHEFE', [PRESIDENCIA]: 'METODOS' }[doc.etapa_fluxo]);

function motivoPdfAssinado(evidencia) {
  if (evidencia.rejeitada) return 'Regularize a assinatura rejeitada no PDF vigente.';
  return evidencia.assinadoAtual ? null
    : 'Antes de enviar a autorização para a diretoria, assine a autorização padrão pelo GOV.BR e anexe o PDF assinado.';
}

function chefiaAssinou(e, user) {
  return e.uploadEtapa?.declaracao.usuarioId === user.id && !e.rejeitada;
}

function podeDevolverParaAjustes(doc, alcance) {
  if (!alcance.conferir || !dados.guiado(doc) || !doc.finalizada_em || doc.autorizada_em
    || doc.parecer?.decisao === INDEFERIDA || estadosFinais.includes(doc.situacao)) return false;
  return sequencial(doc) ? [DIRETORIA, METODOS, PRESIDENCIA].includes(doc.etapa_fluxo)
    : [...analise, dados.EM_ASSINATURA, dados.CONCLUIDAS].includes(doc.situacao);
}

function funcaoDiretoria(doc, alcance) {
  if (alcance.admin) return 'Administrador';
  if (alcance.presidente && (!alcance.metodos || doc.etapa_fluxo !== METODOS)) return cargosDiretoria[1][1];
  return cargosDiretoria[0][1];
}

function acoes(doc, user, alcance) {
  const devolverAjustes = podeDevolverParaAjustes(doc, alcance);
  if (sequencial(doc)) {
    const base = dados.acoes(dados.editavel(doc) ? { ...doc, situacao: RASCUNHO } : doc, user, alcance);
    const etapa = doc.etapa_fluxo;
    const aberta = !estadosFinais.includes(doc.situacao);
    const chefia = user.perfil === 'ASSOCIADO' && config.chefia.includes(user.categoria) && user.associadoId === doc.chefe_id;
    const diretor = user.perfil === 'ASSOCIADO' && (etapa === METODOS ? alcance.metodos : etapa === PRESIDENCIA && alcance.presidente);
    const elabora = dados.editavel(doc) && etapa === ELABORACAO && (!doc.finalizada_em || correcaoDocumental(doc));
    const podeAssinar = aberta && (elabora && chefia || diretor);
    const analisa = aberta && etapa === DIRETORIA && alcance.conferir;
    return { ...base, pdf: true, alterar: elabora && !correcaoDocumental(doc) && base.alterar,
      excluir: elabora && base.excluir && !doc.numero, concordar: elabora && base.concordar && !correcaoDocumental(doc),
      emitir: elabora && !correcaoDocumental(doc) && (chefia || base.alterar), finalizar: elabora && chefia,
      parecer: analisa, devolver: analisa || aberta && diretor, 'devolver-para-ajustes': devolverAjustes,
      anexar: podeAssinar, removerPdf: false,
      conferir: aberta && diretor, autorizar: aberta && etapa === PRESIDENCIA && diretor,
      encaminhar: aberta && etapa === METODOS && diretor, 'preparar-assinatura': podeAssinar,
      regularizar: aberta && etapa === REVISAO && alcance.admin };
  }
  if (!dados.guiado(doc)) return dados.acoes(doc, user, alcance);
  const rascunho = dados.editavel(doc);
  const base = dados.acoes(rascunho ? { ...doc, situacao: RASCUNHO } : doc, user, alcance);
  const responsavel = dados.acoes({ ...doc, situacao: RASCUNHO }, user, alcance).finalizar;
  const emAnalise = Boolean(doc.finalizada_em) && analise.includes(doc.situacao);
  const aposParecer = emAnalise && doc.parecer?.decisao === DEFERIDA;
  return {
    ...base,
    pdf: true,
    excluir: base.excluir && !doc.numero,
    emitir: rascunho && responsavel,
    finalizar: rascunho && responsavel,
    parecer: doc.situacao === AGUARDANDO_PARECER && Boolean(doc.finalizada_em) && alcance.conferir,
    devolver: emAnalise && alcance.conferir,
    'devolver-para-ajustes': devolverAjustes,
    anexar: (rascunho && (responsavel || alcance.diretor)) || (emAnalise && alcance.conferir) || (aposParecer && responsavel),
    conferir: emAnalise && alcance.conferir,
    autorizar: false,
  };
}

function conteudoPadrao(doc, membros, secoes) {
  const { descricao, municipioId, endereco, dataInicio, dataFim, horaInicio, horaFim, horarioDescritivo, transporte,
    ramo, secao, chefe, chefeUeb, descricaoParticipantes, somenteAdultos, emSede, local, referencia, objetivo } = doc.dados;
  return {
    descricao, municipioId, endereco, dataInicio, dataFim, horaInicio, horaFim, horarioDescritivo, transporte, ramo, secao, chefe, chefeUeb,
    local: local || '', referencia: referencia || '', objetivo: objetivo || '', emSede: emSede ?? null,
    descricaoParticipantes: descricaoParticipantes || null, somenteAdultos: Boolean(somenteAdultos),
    atividadeId: doc.atividade_id ?? null, chefeId: doc.chefe_id, secaoId: doc.secao_id,
    membros: membros.map(({ id, tipo, nomeUsual, nome }) => [id, tipo, tipo === 'ASSISTENTE' ? nomeUsual?.trim() || nome : ''])
      .sort((a, b) => a[0] - b[0]),
    secoes: secoes.map((s) => [s.id, s.nome, s.ramo, s.chefeId ?? null, s.responsavelId ?? null,
      s.responsavel ?? null, s.ueb ?? null, Boolean(s.somenteAdultos), [...(s.participantes ?? [])].sort((a, b) => a - b)])
      .sort((a, b) => a[0] - b[0]),
  };
}

function mudouPadrao(antes, depois, membrosAntes, membrosDepois, secoesDepois) {
  return !dados.isDeepStrictEqual(conteudoPadrao(antes, membrosAntes, antes.secoes),
    conteudoPadrao(depois, membrosDepois, secoesDepois));
}

async function assinantes(chefe, configuracao, obrigatorio, transaction) {
  const vinculados = [configuracao.metodos?.associadoId, configuracao.presidente?.associadoId].filter(Boolean);
  const pessoas = vinculados.length ? await config.pessoas({ ids: vinculados, diretores: true }, transaction) : [];
  return [
    { papel: 'CHEFE', funcao: 'Chefe responsável pela atividade', nome: chefe.nome, ueb: chefe.ueb,
      associadoId: chefe.id, usuarioId: chefe.usuarioId ?? null },
    ...cargosDiretoria.map(([papel, cargo, campo]) => {
      const vinculo = configuracao[campo];
      const pessoa = pessoas.find(({ id }) => id === vinculo?.associadoId);
      const nome = vinculo?.associadoId ? pessoa?.nome : vinculo?.nome;
      const ueb = vinculo?.associadoId ? pessoa?.ueb : vinculo?.ueb;
      if (obrigatorio && (!nome || !ueb)) fail(400, `Configure o nome e o registro UEB de um signatário ativo para ${cargo}.`);
      return { papel, funcao: vinculo?.funcao || cargo, nome: nome || 'A definir', ueb,
        associadoId: pessoa?.id ?? null, usuarioId: pessoa?.usuarioId ?? null };
    }),
  ];
}

function pendenciaDoDiretor(assinante, cargo, vinculo, precisaConta) {
  if (precisaConta && !vinculo?.associadoId) {
    return `Vincule um dirigente ao cargo de ${cargo} em ${configuracaoDiretoria}.`;
  }
  if (vinculo?.associadoId && !assinante.associadoId) {
    return `Revise o vínculo do cargo de ${cargo} em ${configuracaoDiretoria}. Selecione um dirigente ativo.`;
  }
  if (!assinante.ueb || (!vinculo?.associadoId && !vinculo?.nome)) {
    return vinculo?.associadoId ? `Preencha o registro UEB de ${cargo} no cadastro do associado.`
      : `Confira o nome e o registro UEB do cargo de ${cargo} em ${configuracaoDiretoria}.`;
  }
  if (precisaConta && !assinante.usuarioId) {
    return `O dirigente vinculado ao cargo de ${cargo} precisa de uma conta ativa. Peça que entre no SCOUNTAS com a inscrição UEB e defina a senha se for o primeiro acesso.`;
  }
  return null;
}

async function consultar(id, transaction) {
  return (await consultarVarios([id], transaction)).get(id);
}

async function consultarVarios(ids, transaction) {
  if (!ids.length) return new Map();
  const pdfs = await linhas(`SELECT p.autorizacao_id AS "autorizacaoId", p.id, p.tipo, p.nome, p.tamanho, p.sha256, p.criado_em AS "criadoEm",
    p.retirado_em AS "retiradoEm", p.revisao_dados AS "revisaoDados", p.versao_padrao AS "versaoPadrao",
    p.revisao_autorizacao AS "revisaoAutorizacao",
    p.original_id AS "originalId", p.substitui_id AS "substituiId", p.autor_id AS "autorId", u."USU_NOME" AS autor,
    p.versao_documento AS "versaoDocumento", p.base_id AS "baseId", p.etapa_fluxo AS etapa, p.motivo,
    p.declaracao, p.definitivo,
    CASE WHEN p.tipo = 'ORIGINAL' THEN coalesce(p.modelo, 'LEGADO') END AS modelo, p.modelo_versao AS "modeloVersao"
    FROM ${DOCS} p LEFT JOIN "USUARIO" u ON u."ID_USUARIO" = p.autor_id
    WHERE p.autorizacao_id = ANY($ids::int[]) ORDER BY p.id DESC`, { ids }, transaction);
  const signatarios = await linhas(`SELECT s.autorizacao_id AS "autorizacaoId", s.papel, s.nome, s.funcao, s.ueb, s.associado_id AS "associadoId",
    s.usuario_id AS "usuarioId", s.hash_conferido AS "hashConferido", s.documento_id AS "documentoId",
    s.conferido_em AS "conferidoEm", s.conferente_id AS "conferenteId", s.rejeicao, s.observacao,
    u."USU_NOME" AS conferente
    FROM ${SIGNATARIOS} s LEFT JOIN "USUARIO" u ON u."ID_USUARIO" = s.conferente_id
    WHERE s.autorizacao_id = ANY($ids::int[]) ORDER BY array_position(ARRAY['CHEFE','METODOS','PRESIDENTE'], s.papel)`,
  { ids }, transaction);
  const documentos = Map.groupBy(pdfs, (p) => p.autorizacaoId);
  const assinantes = Map.groupBy(signatarios, (s) => s.autorizacaoId);
  return new Map(ids.map((id) => {
    const versoes = documentos.get(id) || [];
    return [id, { pdfs: versoes.filter((p) => !p.retiradoEm), versoesDocumentais: versoes, signatarios: assinantes.get(id) || [] }];
  }));
}

function evidencia(doc, arquivos) {
  const original = arquivos.pdfs.find((p) => p.tipo === 'ORIGINAL');
  const assinado = arquivos.pdfs.find((p) => p.tipo === 'ASSINADO');
  const originalAtual = Boolean(original && original.revisaoAutorizacao === doc.revisao
    && original.revisaoDados === doc.revisao_dados && original.modelo === 'PADRAO');
  const assinadoAtual = Boolean(originalAtual && assinado?.originalId === original.id
    && assinado.revisaoAutorizacao === doc.revisao && assinado.revisaoDados === doc.revisao_dados);
  if (sequencial(doc)) return evidenciaSequencial(doc, arquivos, { original, assinado, originalAtual, assinadoAtual });
  const signatarios = arquivos.signatarios.map((s) => {
    const conferida = assinadoAtual && s.documentoId === assinado.id && s.hashConferido === assinado.sha256 && Boolean(s.conferidoEm);
    const rejeicao = assinadoAtual && s.rejeicao?.documentoId === assinado.id ? s.rejeicao : null;
    const situacao = rejeicao ? 'Assinatura rejeitada' : conferida ? 'Assinatura conferida'
      : assinadoAtual && doc.finalizada_em ? 'Aguardando conferência'
        : assinadoAtual && s.papel === 'CHEFE' ? 'PDF assinado anexado' : 'Aguardando assinatura';
    return { ...s, conferida, rejeicao, situacao, obrigatoria: true,
      etapa: s.papel === 'CHEFE' ? 'Envio à diretoria' : 'Análise da diretoria', versaoPadrao: assinadoAtual ? assinado.versaoPadrao : null,
      secao: s.papel === 'CHEFE' ? doc.dados.secao : 'Diretoria' };
  });
  const conferidas = signatarios.filter((s) => s.conferida && !s.rejeicao);
  return {
    original, assinado, originalAtual, assinadoAtual, signatarios,
    inicial: signatarios.some((s) => s.papel === 'CHEFE' && s.conferida && !s.rejeicao),
    total: conferidas.length,
    completas: papeis.every((papel) => conferidas.some((s) => s.papel === papel)),
    rejeitada: signatarios.some((s) => s.rejeicao),
  };
}

function evidenciaSequencial(doc, arquivos, e) {
  const versoes = new Map(arquivos.versoesDocumentais.map((p) => [p.id, p]));
  const cadeia = new Map();
  for (let via = e.assinadoAtual && e.assinado; via?.declaracao && via.originalId === e.original.id;
    via = versoes.get(via.baseId)) {
    if (cadeia.has(via.id) || via.baseId >= via.id) break;
    cadeia.set(via.id, via);
  }
  const assinaturas = new Map([...cadeia.values()].reverse().map((via) => [via.declaracao.papel, via]));
  const papel = papelDaEtapa[doc.etapa_fluxo];
  const uploadEtapa = assinaturas.get(papel);
  const baseAssinatura = uploadEtapa ? versoes.get(uploadEtapa.baseId) : papel === 'CHEFE' ? e.original : e.assinado;
  const signatarios = arquivos.signatarios.map((s) => {
    const assinatura = assinaturas.get(s.papel);
    const conferidaEm = cadeia.get(s.documentoId);
    const conferida = Boolean(assinatura && conferidaEm && conferidaEm.id >= assinatura.id && s.conferidoEm
      && s.hashConferido === conferidaEm.sha256 && s.conferenteId !== assinatura.declaracao.usuarioId);
    const rejeicao = e.assinadoAtual && s.rejeicao?.documentoId === e.assinado.id ? s.rejeicao : null;
    const situacao = rejeicao ? 'Assinatura com irregularidade' : conferida ? 'Assinatura conferida'
      : assinatura && s.papel === 'PRESIDENTE' ? 'Assinatura autoconfirmada'
        : assinatura ? 'Aguardando conferência' : s.papel === papel ? 'Aguardando assinatura' : 'Aguardando etapa anterior';
    return { ...s, assinatura: assinatura?.declaracao, versaoAssinatura: assinatura?.versaoDocumento,
      modalidade: conferida ? 'Conferência independente manual' : assinatura?.declaracao.modalidade,
      versaoConferida: conferidaEm?.versaoDocumento, situacao, conferida, rejeicao, obrigatoria: true,
      etapa: etapaDoPapel[s.papel], secao: s.papel === 'CHEFE' ? doc.dados.secao : 'Diretoria' };
  });
  const conferidas = signatarios.filter((s) => s.conferida && !s.rejeicao);
  return { ...e, signatarios, uploadEtapa, baseAssinatura, assinaturas,
    inicial: assinaturas.has('CHEFE'), total: conferidas.length,
    completas: papeis.every((p) => assinaturas.has(p)) && ['CHEFE', 'METODOS'].every((p) => conferidas.some((s) => s.papel === p)),
    rejeitada: signatarios.some((s) => s.rejeicao) };
}

function podeConferir(doc, e, user) {
  const s = e.signatarios.find(({ papel }) => papel === papelAnterior(doc));
  return Boolean(s?.assinatura && !s.conferida && !s.rejeicao
    && user.id !== s.assinatura.usuarioId && user.associadoId !== s.associadoId);
}

function proximidade(doc, e, acoes, user) {
  const etapa = doc.etapa_fluxo;
  if (etapa === REVISAO) return ['regularizar', 'Revisar tramitação anterior', 'ADMIN'];
  if (estadosFinais.includes(doc.situacao)) return [doc.situacao === AUTORIZADA ? 'CONCLUIDA' : 'ENCERRADA',
    doc.situacao === AUTORIZADA ? 'Atividade autorizada' : doc.situacao === INDEFERIDA ? 'Solicitação indeferida' : 'Autorização cancelada'];
  const papel = papelDaEtapa[etapa];
  const responsavel = e.signatarios.find((s) => s.papel === papel)?.nome
    || (etapa === ELABORACAO ? doc.dados.chefe : rotulosEtapas[etapasFluxo.indexOf(etapa)]);
  if (etapa === DIRETORIA) return ['parecer', doc.reenvio_ajustes ? 'Analisar os ajustes e registrar novo parecer'
    : 'Analisar a solicitação e registrar parecer', 'Diretoria'];
  if (etapa === ELABORACAO && !e.originalAtual) return ['emitir', e.original ? 'Reemitir PDF padrão' : 'Emitir PDF padrão', responsavel];
  if (papelAnterior(doc) && !e.signatarios.some(({ papel: p, conferida }) => p === papelAnterior(doc) && conferida)) {
    return ['conferir', etapa === METODOS ? 'Conferir a assinatura da chefia' : 'Conferir a assinatura de Métodos Educativos', responsavel];
  }
  if (e.uploadEtapa) return etapa === ELABORACAO
    ? ['finalizar', doc.situacao === DEVOLVIDA_PARA_AJUSTES ? acaoReenvio : acaoEnvio, responsavel]
    : etapa === METODOS ? ['encaminhar', 'Concluir e Encaminhar ao Diretor Presidente', responsavel]
      : ['autorizar', 'Concluir e Autorizar Atividade', responsavel];
  if (doc.preparo_assinatura?.documentoId !== e.baseAssinatura?.id || doc.preparo_assinatura?.etapa !== etapa
    || acoes['preparar-assinatura'] && doc.preparo_assinatura?.usuarioId !== user.id) {
    return ['preparar-assinatura', 'Baixar PDF para assinar', responsavel];
  }
  return ['anexar', 'Anexar PDF assinado', responsavel];
}

function publicarSequencia(doc, ctx, e, pendencias, documentoAtual, desatualizado) {
  const acoes = { ...doc.acoes };
  const etapa = doc.etapa_fluxo;
  const anterior = papelAnterior(doc);
  const conferenciaAnterior = !anterior || e.signatarios.some((s) => s.papel === anterior && s.conferida && !s.rejeicao);
  const podePreparar = documentoAtual && conferenciaAnterior && Boolean(e.baseAssinatura) && !e.rejeitada;
  acoes.emitir &&= pendencias.length === 0;
  acoes['preparar-assinatura'] &&= podePreparar && !e.uploadEtapa;
  acoes.anexar &&= podePreparar && doc.preparo_assinatura?.documentoId === e.baseAssinatura?.id
    && doc.preparo_assinatura?.etapa === etapa && doc.preparo_assinatura?.usuarioId === ctx.user.id;
  acoes.conferir &&= documentoAtual && podeConferir(doc, e, ctx.user);
  acoes.finalizar &&= documentoAtual && chefiaAssinou(e, ctx.user) && pendencias.length === 0;
  acoes.encaminhar &&= podePreparar && Boolean(e.uploadEtapa) && parecerDe(doc) === DEFERIDA;
  acoes.autorizar &&= podePreparar && e.completas && Boolean(e.uploadEtapa) && parecerDe(doc) === DEFERIDA;
  const [codigo, titulo, responsavel] = desatualizado && !dados.editavel(doc) && !estadosFinais.includes(doc.situacao) && etapa !== REVISAO
    ? ['devolver', 'Devolver para regularizar o documento padrão', 'Responsável da etapa']
    : proximidade(doc, { ...e, originalAtual: documentoAtual }, acoes, ctx.user);
  const [falta, descricao, area] = pendencias[0] || [];
  const editar = falta && !['REVISAO', 'DIRETORIA'].includes(falta) && acoes.alterar;
  const orientacao = etapa === ELABORACAO ? {
    emitir: desatualizado ? mensagemDesatualizado : doc.situacao === DEVOLVIDA_PARA_AJUSTES
      ? 'Realize os ajustes solicitados e emita novamente o PDF padrão.' : mensagemEmitir,
    'preparar-assinatura': mensagemAssinar, anexar: mensagemAssinar, finalizar: mensagemEnviar,
  }[codigo] : etapa === DIRETORIA && !acoes.parecer ? mensagemEnviada : undefined;
  const proximaAcao = falta && etapa === ELABORACAO ? { codigo: falta, titulo: descricao, area, responsavel, disponivel: Boolean(editar) }
    : { codigo, titulo, responsavel, area: 'documentos', disponivel: Boolean(acoes[codigo]),
      descricao: orientacao || (!estadosFinais.includes(doc.situacao) && !acoes[codigo] && responsavel
        ? `Aguardando ação de ${responsavel}.` : undefined) };
  const indice = etapasFluxo.indexOf(etapa);
  const encerrada = [CANCELADA, INDEFERIDA].includes(doc.situacao);
  const etapas = etapasFluxo.map((codigo, i) => ({ codigo, titulo: rotulosEtapas[i], area: codigo === ELABORACAO ? 'dados' : 'documentos',
    estado: i < indice || codigo === CONCLUIDA && doc.situacao === AUTORIZADA ? 'concluida'
      : i === indice ? encerrada || e.rejeitada || desatualizado || correcaoDocumental(doc) ? 'inconsistente' : 'atual'
        : encerrada || etapa === REVISAO ? 'naoAplicavel' : 'pendente' }));
  const faltas = [...pendencias];
  if (desatualizado && !estadosFinais.includes(doc.situacao)) faltas.push(['ORIGINAL', mensagemDesatualizado, 'documentos']);
  if (etapa === REVISAO) faltas.push(['REVISAO_ADMINISTRATIVA', 'A tramitação anterior requer revisão administrativa.', 'documentos']);
  if (doc.devolucao && doc.situacao === DEVOLVIDA) faltas.push(['DEVOLUCAO', doc.devolucao.motivo, 'documentos']);
  return { sequencial: true, situacao: situacaoDe(doc), parecer: parecerDe(doc), etapaAtual: etapa,
    inicioEtapa: doc.etapa_iniciada_em, responsavel,
    minhaPendencia: doc.situacao === DEVOLVIDA_PARA_AJUSTES ? doc.acoes.finalizar
      : proximaAcao.disponivel && (etapa !== ELABORACAO || doc.acoes.finalizar), proximaAcao, etapas,
    pendencias: faltas.map(([codigo, descricao, area]) => ({ codigo, descricao, area, impeditiva: true })),
    motivosAcoes: { emitir: pendencias.map(([, descricao]) => descricao), finalizar: pendencias.map(([, descricao]) => descricao) },
    finalizacao: { permitida: doc.acoes.finalizar, podeEnviar: acoes.finalizar,
      motivo: !documentoAtual ? desatualizado ? mensagemDesatualizado : mensagemEmitir
        : !chefiaAssinou(e, ctx.user) ? mensagemAssinar : null },
    assinaturas: { obrigatorias: 3, declaradas: e.assinaturas.size, conferidas: e.total },
    documento: { vigente: documentoAtual, desatualizado, versao: e.original?.versaoPadrao, revisao: doc.revisao_dados,
      situacao: desatualizado ? 'DESATUALIZADO' : !e.original ? 'NAO_EMITIDO'
        : e.assinaturas.has('CHEFE') ? 'ASSINADO' : 'ATUALIZADO',
      orientacao: etapa === ELABORACAO && documentoAtual && acoes.alterar ? mensagemDocumentoAtual : undefined,
      vigenteId: (documentoAtual || e.assinado?.definitivo) ? (e.assinadoAtual && e.assinado.declaracao ? e.assinado.id : e.original?.id) : undefined,
      baseAssinaturaId: documentoAtual ? e.baseAssinatura?.id : undefined },
    acoesPermitidas: acoes, signatarios: e.signatarios.map((s) => ({ ...s,
      podeConferir: acoes.conferir && s.papel === anterior })),
    destinosDevolucao: etapa === PRESIDENCIA ? ['METODOS', 'CHEFE'] : ['CHEFE'] };
}

async function contextoDocumental(doc, ctx, arquivos, transaction) {
  if (estadosFinais.includes(doc.situacao)) return { mudaram: false };
  const [chefeAtual] = await config.pessoas({ ids: [doc.chefe_id] }, transaction);
  const chefe = chefeAtual || { id: doc.chefe_id, nome: doc.dados.chefe, ueb: doc.dados.chefeUeb, usuarioId: doc.dados.chefeUsuarioId };
  const atuais = await assinantes(chefe, ctx.config, false, transaction);
  const comparar = ({ papel, nome, ueb, funcao, associadoId, usuarioId }) =>
    [papel, nome, ueb ?? null, funcao, associadoId, ...(sequencial(doc) ? [usuarioId] : [])];
  const exigeConta = sequencial(doc);
  const pendenciasDiretoria = cargosDiretoria.map(([papel, cargo, campo]) =>
    pendenciaDoDiretor(atuais.find((s) => s.papel === papel), cargo, ctx.config[campo], exigeConta)).filter(Boolean);
  const funcoesAcumuladas = exigeConta && !pendenciasDiretoria.length
    && new Set(atuais.map((s) => s.associadoId).filter(Boolean)).size !== papeis.length;
  const mudaram = arquivos.signatarios.length > 0
    && !dados.isDeepStrictEqual(arquivos.signatarios.map(comparar), atuais.map(comparar));
  return { pendenciasDiretoria, funcoesAcumuladas,
    faltaChefia: !chefeAtual?.ueb || !config.chefia.includes(chefeAtual.funcao) || sequencial(doc) && !chefeAtual.usuarioId,
    mudaram: mudaram || !chefeAtual };
}

function pendenciasDados(doc, cfg, selecao, vinculadas, contexto) {
  const campos = dados.camposPendentesEmissao(doc.dados);
  const prazo = avaliar(doc.dados, cfg).erroGravacao;
  const links = (doc.secoes || []).filter((s) => !vinculadas?.some((a) => a.tipo === 'DERIVADA' && a.secaoId === s.id));
  return [
    campos.length && ['DADOS', `Preencha ${new Intl.ListFormat('pt-BR').format(campos)}.`, 'dados'],
    doc.dados.horarioRevisar && ['HORARIO', 'Revise o horário descritivo da atividade.', 'dados'],
    !campos.length && prazo && ['PRAZO', prazo, 'dados'],
    (!doc.chefe_id || contexto.faltaChefia) && ['CHEFIA', 'Defina um chefe responsável ativo com registro UEB.', 'dados'],
    !selecao.participantes.length && !doc.dados.somenteAdultos &&
      ['PARTICIPANTES', 'Selecione os jovens ou marque a participação exclusivamente de adultos.', 'participantes'],
    contexto.pendenciaSelecao && ['SELECAO', contexto.pendenciaSelecao, 'participantes'],
    ...(contexto.pendenciasDiretoria ?? []).map((descricao) => ['DIRETORIA', descricao, 'documentos']),
    contexto.funcoesAcumuladas && ['DIRETORIA', 'Configure pessoas distintas para as três funções. A conferência precisa ser independente.', 'documentos'],
    ...links.filter((s) => doc.compartilhada ? !s.chefeId || (!s.somenteAdultos && !s.participantes?.length) : !s.concordouEm)
      .map((s) => ['SECAO', doc.compartilhada ? `Confira a chefia e os participantes de ${s.nome}.`
        : `Aguarde a concordância da chefia de ${s.nome}.`, 'secoes']),
  ].filter(Boolean);
}

function apresentar(doc, ctx, arquivos, selecao, grupo, contexto, divergenciaAtividade) {
  const e = evidencia(doc, arquivos);
  const editavel = dados.editavel(doc);
  const parecer = doc.finalizada_em ? doc.parecer?.decisao ?? 'PENDENTE' : 'PENDENTE';
  const atividadesDivergentes = Boolean(divergenciaAtividade || grupo?.divergente || grupo?.atividadeDivergente);
  const origemPendente = Boolean(doc.origem_id && (grupo?.origem?.situacao === CANCELADA || !grupo?.origem?.finalizada));
  const conflito = origemPendente || atividadesDivergentes;
  const pendencias = editavel && !correcaoDocumental(doc) && doc.etapa_fluxo !== REVISAO
    ? pendenciasDados(doc, ctx.config, selecao, grupo?.vinculadas, contexto) : [];
  if (conflito && !estadosFinais.includes(doc.situacao)) pendencias.push(['REVISAO',
    origemPendente ? 'Aguarde a finalização da autorização de origem.' : 'Os dados da atividade mudaram. Regularize a revisão antes de prosseguir.',
    doc.origem_id ? 'vinculadas' : 'dados']);
  const desatualizado = Boolean(e.original && (!e.originalAtual || contexto.mudaram));
  const documentoAtual = e.originalAtual && !contexto.mudaram && !conflito;
  if (sequencial(doc)) {
    const evidencias = desatualizado ? evidenciaSequencial(doc, arquivos, { ...e, assinadoAtual: false }) : e;
    return publicarSequencia(doc, ctx, evidencias, pendencias, documentoAtual, desatualizado);
  }
  const podeEmitir = doc.acoes.emitir && pendencias.length === 0;
  const podeFinalizar = doc.acoes.finalizar && pendencias.length === 0 && documentoAtual;
  const orientarAnexo = motivoPdfAssinado(e);
  const chefia = doc.dados.chefe || 'Chefia responsável';
  const conferencia = 'Diretoria responsável pela conferência ou ADMIN';
  const diretoria = 'Presidência, Diretoria de Métodos Educativos ou ADMIN';
  const proxima = (codigo, titulo, area, responsavel, disponivel, descricao) =>
    ({ codigo, titulo, area, responsavel, disponivel: Boolean(disponivel), descricao });
  const assinaturaPendente = e.signatarios.find((s) => !s.conferida || s.rejeicao);
  let proximaAcao;
  if (doc.situacao === AUTORIZADA && atividadesDivergentes) proximaAcao = proxima('revisar',
    'Revisar a autorização', 'documentos', chefia, doc.acoes.revisar, 'Os dados da atividade mudaram após a autorização.');
  else if (doc.situacao === AUTORIZADA) proximaAcao = proxima('CONCLUIDA',
    'Atividade autorizada. Todas as assinaturas obrigatórias foram conferidas e o parecer foi deferido.', 'documentos');
  else if (estadosFinais.includes(doc.situacao)) proximaAcao = proxima('ENCERRADA',
    doc.situacao === INDEFERIDA ? 'Solicitação indeferida' : 'Autorização cancelada', 'historico');
  else if (pendencias.length) {
    const [codigo, descricao, area] = pendencias[0];
    const responsavel = codigo === 'DIRETORIA' ? diretoria : codigo === 'REVISAO' && doc.origem_id ? 'Chefia da seção organizadora' : chefia;
    proximaAcao = proxima(codigo, descricao, area, responsavel, doc.acoes.alterar && !['REVISAO', 'DIRETORIA'].includes(codigo));
  } else if (editavel && !documentoAtual) proximaAcao = proxima('emitir', 'Emitir autorização padrão', 'documentos',
    chefia, podeEmitir, desatualizado ? mensagemDesatualizado : undefined);
  else if (editavel && !e.assinadoAtual) proximaAcao = proxima('anexar', 'Anexar PDF assinado', 'documentos',
    chefia, doc.acoes.anexar, 'Assine a autorização pelo GOV.BR e anexe o PDF assinado.');
  else if (editavel) proximaAcao = proxima('finalizar', 'Revise os dados e envie a autorização para a diretoria.',
    'documentos', chefia, podeFinalizar);
  else if (parecer === 'PENDENTE' && doc.finalizada_em && !ctx.alcance.conferir) {
    proximaAcao = proxima('ENVIADA', 'Sua autorização foi enviada para a diretoria. Aguarde a análise e a conclusão das assinaturas.',
      'documentos', diretoria);
  } else if (!documentoAtual) proximaAcao = proxima('devolver', 'Regularizar o documento padrão',
    'documentos', diretoria, doc.acoes.devolver, desatualizado ? mensagemDesatualizado : 'O documento padrão está indisponível.');
  else if (parecer === 'PENDENTE') proximaAcao = proxima('parecer', 'Analisar a solicitação e registrar parecer.',
    'documentos', diretoria, doc.acoes.parecer);
  else if (!e.assinadoAtual || e.rejeitada || e.assinado.id === doc.parecer?.documentoInicialId && !e.completas) {
    proximaAcao = proxima('anexar', e.assinadoAtual ? 'Substituir PDF assinado' : 'Anexar PDF assinado', 'documentos',
      e.signatarios.filter((s) => s.papel !== 'CHEFE').map((s) => s.nome).join(' e '),
      doc.acoes.anexar, e.rejeitada ? 'Confira a justificativa na grade, corrija o PDF e anexe o novo arquivo.'
        : 'Use o último PDF assinado para coletar as assinaturas restantes e anexe a nova via. Se todas as assinaturas já estiverem no arquivo, registre as conferências.');
  } else if (!e.completas) {
    const presidente = assinaturaPendente?.papel === 'PRESIDENTE';
    proximaAcao = proxima('conferir', 'Conferir assinaturas', 'documentos', presidente ? 'Presidência ou ADMIN' : conferencia,
      doc.acoes.conferir && (!presidente || ctx.alcance.presidencia));
  } else proximaAcao = proxima('REVISAO', 'Revisar as pendências da autorização', 'documentos', diretoria);

  const lista = (codigo, titulo, concluido, area) => ({ codigo, titulo, concluido: Boolean(concluido), area });
  const checklist = [
    lista('DADOS', 'Dados obrigatórios preenchidos', !pendencias.some(([c]) => ['DADOS', 'HORARIO', 'PRAZO'].includes(c)), 'dados'),
    ...(!doc.dados.somenteAdultos ? [lista('PARTICIPANTES', 'Participantes selecionados', selecao.participantes.length, 'participantes')] : []),
    lista('CHEFIA', 'Chefia definida', doc.chefe_id, 'assistentes'),
    ...(doc.secoes?.length ? [lista('SECOES', 'Seções participantes conferidas', !pendencias.some(([c]) => c === 'SECAO'), 'secoes')] : []),
    lista('RASCUNHO', 'Rascunho salvo', true, 'dados'),
    lista('ORIGINAL', 'Autorização padrão emitida e vigente', documentoAtual, 'documentos'),
    lista('ASSINADO', 'PDF assinado anexado', documentoAtual && e.assinadoAtual, 'documentos'),
    lista('FINALIZACAO', doc.finalizada_em ? 'Enviada para a diretoria' : acaoEnvio, doc.finalizada_em, 'documentos'),
    lista('PARECER', 'Parecer registrado', parecer !== 'PENDENTE', 'documentos'),
    ...(parecer !== INDEFERIDA && doc.situacao !== CANCELADA ? [
      ...(doc.finalizada_em ? [lista('TODAS', 'Assinaturas obrigatórias conferidas', documentoAtual && e.completas, 'documentos')] : []),
      lista('FINAL', 'Documento final regularizado', doc.situacao === AUTORIZADA && documentoAtual, 'documentos'),
    ] : []),
  ];
  const etapas = [
    ['DADOS', 'Dados da atividade', 'dados', ['DADOS']],
    ['PESSOAS', 'Participantes e chefia', 'participantes', ['PARTICIPANTES', 'CHEFIA', 'SECOES']],
    ['DOCUMENTO', 'Emissão e assinatura do documento', 'documentos', ['RASCUNHO', 'ORIGINAL', 'ASSINADO']],
    ['FINALIZACAO', 'Envio para a diretoria', 'documentos', ['FINALIZACAO']],
    ['PARECER', 'Parecer e assinaturas', 'documentos', ['PARECER', 'TODAS']],
    ['FINAL', 'Autorização concluída', 'documentos', ['FINAL']],
  ].map(([codigo, titulo, area, requisitos]) => {
    const itens = checklist.filter((item) => requisitos.includes(item.codigo));
    return { codigo, titulo, area, estado: itens.length && itens.every((item) => item.concluido) ? 'concluida' : 'pendente' };
  });
  const etapaAtual = etapas.find((e) => e.estado === 'pendente');
  if (etapaAtual && !estadosFinais.includes(doc.situacao)) etapaAtual.estado = 'atual';
  if (desatualizado || !editavel && e.rejeitada || conflito) {
    etapas.find((item) => item.codigo === (editavel ? 'DOCUMENTO' : 'PARECER')).estado = 'inconsistente';
  }
  if ([CANCELADA, INDEFERIDA].includes(doc.situacao)) etapas.filter((item) => item.estado === 'pendente')
    .forEach((item) => { item.estado = 'naoAplicavel'; });
  const faltasDocumento = [
    !documentoAtual && ['ORIGINAL', desatualizado ? mensagemDesatualizado : 'Emita a autorização padrão vigente.', 'documentos'],
    documentoAtual && orientarAnexo && ['ASSINADO', orientarAnexo, 'documentos'],
  ].filter(Boolean);
  const faltasAnalise = [
    parecer === 'PENDENTE' && ['PARECER', 'Aguarde o parecer da diretoria.', 'documentos'],
    parecer === DEFERIDA && !documentoAtual && ['ORIGINAL', mensagemDesatualizado, 'documentos'],
    e.rejeitada && ['REJEITADA', 'Há uma assinatura rejeitada no PDF vigente.', 'documentos'],
    parecer === DEFERIDA && (!e.assinadoAtual || e.assinado.id === doc.parecer?.documentoInicialId && !e.completas) &&
      ['ASSINADO', e.rejeitada ? 'Substitua o PDF com assinatura rejeitada.' : 'Anexe a via com as assinaturas restantes.', 'documentos'],
    parecer === DEFERIDA && e.assinadoAtual && !e.rejeitada && !e.completas &&
      ['CONFERENCIA', `Aguardando a conferência de ${e.signatarios.filter((s) => !s.conferida).map((s) => s.nome).join(', ')}.`, 'documentos'],
  ].filter(Boolean);
  const faltas = estadosFinais.includes(doc.situacao) ? [] : [...pendencias, ...(editavel ? faltasDocumento : faltasAnalise)];
  return {
    situacao: doc.situacao, parecer, etapaAtual: etapaAtual?.codigo ?? 'FINAL', etapas, checklist, proximaAcao,
    pendencias: faltas.map(([codigo, descricao, area]) => ({ codigo, descricao, area, impeditiva: true })),
    motivosAcoes: {
      emitir: doc.acoes.emitir && !podeEmitir ? pendencias.map(([, descricao]) => descricao) : [],
      finalizar: doc.acoes.finalizar && !podeFinalizar
        ? [...pendencias, ...faltasDocumento.filter(([codigo]) => codigo === 'ORIGINAL')].map(([, descricao]) => descricao) : [],
    },
    pendenciasInformativas: grupo?.vinculadas.length > 1 && !grupo.regularizada
      ? ['Acompanhe a documentação das seções vinculadas.'] : [],
    assinaturaInicial: e.inicial,
    finalizacao: { permitida: doc.acoes.finalizar, podeEnviar: podeFinalizar && !orientarAnexo, motivo: orientarAnexo },
    assinaturas: { obrigatorias: papeis.length, conferidas: e.total },
    documento: { vigente: documentoAtual, desatualizado, versao: e.original?.versaoPadrao, revisao: doc.revisao_dados },
    acoesPermitidas: { ...doc.acoes, emitir: podeEmitir, finalizar: podeFinalizar && !orientarAnexo,
      anexar: doc.acoes.anexar && documentoAtual, conferir: doc.acoes.conferir && documentoAtual && e.assinadoAtual },
    signatarios: e.signatarios.map((s) => ({ ...s, podeConferir: doc.acoes.conferir && documentoAtual && e.assinadoAtual
      && (s.papel !== 'PRESIDENTE' || ctx.alcance.presidencia && e.total >= 2) })),
  };
}

function situacaoCalculada(doc, e) {
  if (estadosFinais.includes(doc.situacao) || dados.editavel(doc) && !doc.finalizada_em) return doc.situacao;
  if (!doc.finalizada_em) return RASCUNHO;
  if (doc.parecer?.decisao === INDEFERIDA) return INDEFERIDA;
  if (doc.parecer?.decisao !== DEFERIDA || doc.parecer.revisaoDados !== doc.revisao_dados) return AGUARDANDO_PARECER;
  if (!e.assinadoAtual || e.rejeitada) return AGUARDANDO;
  if (e.completas) return AUTORIZADA;
  return e.assinado.id === doc.parecer.documentoInicialId ? AGUARDANDO : AGUARDANDO_CONFERENCIA;
}

function resumirFila(doc, user, alcance, configuracao, grupo) {
  const permissoes = acoes(doc, user, alcance);
  if (sequencial(doc)) {
    const e = evidencia(doc, doc.arquivosFila);
    const pendencias = dados.editavel(doc) && !correcaoDocumental(doc) && doc.etapa_fluxo !== REVISAO
      ? pendenciasDados(doc, configuracao, { participantes: { length: doc.participantesProprios } }, grupo?.vinculadas, {}) : [];
    const conflito = grupo?.atividadeDivergente || (doc.origem_id && !grupo?.origem.finalizada);
    if (conflito && !estadosFinais.includes(doc.situacao)) pendencias.unshift(['REVISAO', 'Aguarde a regularização da atividade vinculada.', 'vinculadas']);
    const estado = publicarSequencia({ ...doc, acoes: permissoes }, { user }, e, pendencias, e.originalAtual && !conflito,
      Boolean(e.original && !e.originalAtual));
    return { acoes: estado.acoesPermitidas, proximaAcao: estado.proximaAcao.titulo,
      responsavelProximaAcao: estado.responsavel, minhaPendencia: estado.minhaPendencia, conferidas: e.total };
  }
  if (dados.guiado(doc)) {
    permissoes.anexar = permissoes.anexar && doc.temOriginal;
    permissoes.conferir = permissoes.conferir && doc.temAssinado;
    permissoes.finalizar = permissoes.finalizar && doc.temOriginal && doc.temAssinado && !dados.camposPendentesEmissao(doc.dados).length
      && !doc.dados.horarioRevisar && (doc.participantes > 0 || Boolean(doc.dados.somenteAdultos));
  }
  const chefia = doc.dados.chefe || 'Chefia responsável';
  const diretoria = 'Diretoria ou ADMIN';
  const confe = ['Conferir assinaturas', diretoria, permissoes.conferir];
  const anexo = [doc.temRejeicao || doc.temAssinado ? 'Substituir PDF assinado' : 'Anexar PDF assinado', chefia, permissoes.anexar];
  const parecer = ['Registrar parecer', diretoria, permissoes.parecer];
  let proxima;
  if (doc.situacao === AUTORIZADA) proxima = ['Processo concluído'];
  else if ([CANCELADA, INDEFERIDA].includes(doc.situacao) || !dados.guiado(doc) && doc.parecer?.decisao === INDEFERIDA) proxima = ['Processo encerrado'];
  else if (doc.situacao === AGUARDANDO_PARECER) proxima = alcance.conferir ? parecer : ['Aguardar análise da diretoria', diretoria, false];
  else if (dados.editavel(doc)) {
    if (!dados.guiado(doc)) proxima = doc.parecer ? ['Emitir PDF oficial', chefia, permissoes.finalizar] : parecer;
    else if (doc.situacao === DEVOLVIDA && !doc.temOriginal) proxima = ['Corrigir autorização', chefia, permissoes.alterar];
    else if (dados.camposPendentesEmissao(doc.dados).length) proxima = ['Preencher dados', chefia, permissoes.alterar];
    else if (!doc.participantes && !doc.dados.somenteAdultos) proxima = ['Selecionar participantes', chefia, permissoes.alterar];
    else if (!doc.temOriginal) proxima = ['Emitir autorização padrão', chefia, permissoes.emitir];
    else if (!doc.temAssinado) proxima = anexo;
    else proxima = [acaoEnvio, chefia, permissoes.finalizar];
  } else if (doc.situacao === dados.CONCLUIDAS) {
    proxima = doc.parecer?.decisao === DEFERIDA ? ['Conferência final', 'Presidência ou ADMIN', permissoes.autorizar]
      : ['Revisar parecer legado', 'ADMIN', false];
  } else if (doc.situacao === AGUARDANDO && dados.guiado(doc) || !doc.temAssinado || doc.temRejeicao) {
    proxima = doc.parecer?.decisao === DEFERIDA && dados.guiado(doc)
      ? [anexo[0], 'Diretoria e Presidência', permissoes.anexar] : anexo;
  } else {
    proxima = dados.guiado(doc) && doc.conferidas === 2 ? [confe[0], 'Presidência ou ADMIN', alcance.presidencia] : confe;
  }
  const [proximaAcao, responsavelProximaAcao, minhaPendencia] = proxima;
  return { acoes: permissoes, proximaAcao, responsavelProximaAcao, minhaPendencia: Boolean(minhaPendencia) };
}

async function recalcular(id, req, transaction) {
  const cadastro = require('./autorizacaoAtividadeService');
  const [doc] = await linhas(`SELECT * FROM ${TABELA} WHERE id = $id`, { id }, transaction);
  const e = evidencia(doc, await consultar(id, transaction));
  const situacao = situacaoCalculada(doc, e);
  await linhas(`UPDATE ${TABELA} SET situacao = $situacao, versao = versao + 1,
    autorizada_em = CASE WHEN $situacao = 'AUTORIZADA' THEN coalesce(autorizada_em, clock_timestamp()) ELSE autorizada_em END
    WHERE id = $id`, { id, situacao }, transaction);
  if (situacao === doc.situacao) return situacao;
  await cadastro.auditar(doc, situacao === AUTORIZADA ? 'AUTORIZACAO' : 'SITUACAO_ALTERADA',
    situacao === AUTORIZADA ? 'Atividade autorizada após a conferência do PDF vigente.' : 'Situação da autorização atualizada.',
    req, transaction, { anterior: doc.situacao, atual: situacao, arquivo: e.assinado, revisaoDados: doc.revisao_dados });
  if (situacao === AUTORIZADA) await avisos.notificar(doc, [await avisos.chefia(doc, transaction)], 'AUTORIZADA', e.assinado.id, transaction);
  return situacao;
}

async function mover(doc, etapa, situacao, tipo, descricao, req, transaction, detalhes = {}) {
  await linhas(`UPDATE ${TABELA} SET etapa_fluxo = $etapa, situacao = $situacao,
    etapa_iniciada_em = CASE WHEN etapa_fluxo IS DISTINCT FROM $etapa OR situacao IS DISTINCT FROM $situacao
      THEN clock_timestamp() ELSE etapa_iniciada_em END,
    preparo_assinatura = NULL, versao = versao + 1,
    autorizada_em = CASE WHEN $situacao = 'AUTORIZADA' THEN clock_timestamp() ELSE autorizada_em END,
    autorizador_id = CASE WHEN $situacao = 'AUTORIZADA' THEN $usuario ELSE autorizador_id END
    WHERE id = $id`, { id: doc.id, etapa, situacao, usuario: req.user.id }, transaction);
  const { auditar } = require('./autorizacaoAtividadeService');
  await auditar(doc, tipo, descricao, req, transaction, { etapaAnterior: doc.etapa_fluxo, etapaAtual: etapa,
    situacaoAnterior: doc.situacao, situacaoAtual: situacao, ...detalhes });
}

async function devolverParaAjustes(doc, motivo, ctx, req, transaction) {
  const { membrosDe, auditar } = require('./autorizacaoAtividadeService');
  const arquivos = await consultar(doc.id, transaction);
  if (arquivos.pdfs.some((p) => p.definitivo)) fail(409, 'A autorização já possui uma via definitiva.');
  const funcao = funcaoDiretoria(doc, ctx.alcance);
  const devolucao = { motivo, funcao, registradoEm: new Date(), usuario: req.user.nome,
    usuarioId: req.user.id, versaoOrigem: doc.versao, revisaoAnterior: doc.revisao };
  const { signatarios } = evidencia(doc, arquivos);
  await revisoes.arquivar(doc, await membrosDe(doc.id, transaction), { ...arquivos, signatarios }, devolucao, transaction);
  await auditar(doc, 'REVISAO_PRESERVADA', 'Revisão anterior, parecer e evidências preservados.', req, transaction,
    { funcao, parecerAnterior: doc.parecer });
  await linhas(`UPDATE ${DOCS} SET retirado_em = clock_timestamp()
    WHERE autorizacao_id = $id AND retirado_em IS NULL AND NOT definitivo`, { id: doc.id }, transaction);
  await invalidarConferencias(doc, req, transaction);
  await linhas(`UPDATE ${TABELA} SET revisao = revisao + 1, revisao_dados = revisao_dados + 1,
    finalizada_em = NULL, finalizador_id = NULL, versao_finalizacao = NULL,
    parecer = NULL, devolucao = $devolucao WHERE id = $id`,
  { id: doc.id, devolucao: JSON.stringify(devolucao) }, transaction);
  const novaRevisao = doc.revisao + 1;
  await mover(doc, ELABORACAO, DEVOLVIDA_PARA_AJUSTES, 'DEVOLUCAO_AJUSTES',
    'Autorização devolvida para ajustes.', req, transaction, { motivo, devolucao, funcao, novaRevisao });
  await auditar({ ...doc, revisao: novaRevisao, etapa_fluxo: ELABORACAO }, 'REVISAO_INICIADA',
    'Nova revisão iniciada para a chefia responsável.', req, transaction, { funcao, revisaoAnterior: doc.revisao });
  await avisos.notificar(doc, [await avisos.chefia(doc, transaction)], 'DEVOLVIDA_PARA_AJUSTES', novaRevisao, transaction);
}

async function devolverSequencial(doc, body, req, transaction, e) {
  const motivo = config.texto(body.motivo, 'justificativa da devolução', 1000, true);
  const regularizando = doc.etapa_fluxo === REVISAO;
  const tipo = regularizando ? 'DADOS' : body.tipo;
  if (!['DADOS', 'DOCUMENTAL'].includes(tipo)) fail(400, 'Selecione o tipo de correção.');
  const destino = tipo === 'DADOS' ? 'CHEFE' : body.destino;
  const possiveis = doc.etapa_fluxo === PRESIDENCIA ? ['METODOS', 'CHEFE'] : ['CHEFE'];
  if (!possiveis.includes(destino)) fail(400, 'Selecione o responsável pela correção do documento.');
  const restaurado = destino === 'METODOS' ? e.assinaturas.get('CHEFE') : null;
  if (destino === 'METODOS' && !restaurado) fail(409, 'A via assinada pela chefia está indisponível.');
  await linhas(`UPDATE ${DOCS} SET retirado_em = clock_timestamp() WHERE autorizacao_id = $id
    AND retirado_em IS NULL AND NOT definitivo AND (tipo = 'ASSINADO' OR $dados::boolean)`,
  { id: doc.id, dados: tipo === 'DADOS' }, transaction);
  if (restaurado) await linhas(`UPDATE ${DOCS} SET retirado_em = NULL WHERE id = $id`, { id: restaurado.id }, transaction);
  await invalidarConferencias(doc, req, transaction, papeis.slice(papeis.indexOf(destino)));
  const devolucao = { tipo, motivo, destino, registradoEm: new Date(), usuario: req.user.nome, usuarioId: req.user.id };
  await linhas(`UPDATE ${TABELA} SET fluxo_guiado = true, devolucao = $devolucao,
    parecer = CASE WHEN $dados::boolean THEN NULL ELSE parecer END,
    finalizada_em = CASE WHEN $dados::boolean THEN NULL ELSE finalizada_em END,
    finalizador_id = CASE WHEN $dados::boolean THEN NULL ELSE finalizador_id END,
    versao_finalizacao = NULL,
    revisao_dados = revisao_dados + $dados::boolean::int,
    atividade_emitida = CASE WHEN $dados::boolean THEN NULL ELSE atividade_emitida END WHERE id = $id`,
  { id: doc.id, devolucao: JSON.stringify(devolucao), dados: tipo === 'DADOS' }, transaction);
  await mover(doc, etapaDoPapel[destino], DEVOLVIDA, regularizando ? 'REGULARIZACAO_ADMINISTRATIVA' : 'DEVOLUCAO',
    regularizando ? 'Tramitação reaberta para regularização pela chefia.' : 'Solicitação devolvida para correção.',
    req, transaction, { motivo, devolucao, parecerAnterior: doc.parecer, viaAnterior: e?.assinado?.id, viaRestaurada: restaurado?.id });
  const destinatarios = destino === 'CHEFE' ? [await avisos.chefia(doc, transaction)]
    : await avisos.signatarios(doc.id, transaction, [destino]);
  await avisos.notificar(doc, destinatarios, 'DEVOLVIDA', doc.versao, transaction);
}

async function invalidarConferencias(doc, req, transaction, papeisAlvo = papeis) {
  const registros = await linhas(`SELECT papel, documento_id AS "documentoId", hash_conferido AS "sha256",
    conferido_em AS "conferidoEm", conferente_id AS "conferenteId", rejeicao, observacao FROM ${SIGNATARIOS}
    WHERE autorizacao_id = $id AND papel = ANY($papeis::text[]) AND (documento_id IS NOT NULL OR rejeicao IS NOT NULL)`,
  { id: doc.id, papeis: papeisAlvo }, transaction);
  if (!registros.length) return;
  await linhas(`UPDATE ${SIGNATARIOS} SET documento_id = NULL, hash_conferido = NULL, conferido_em = NULL,
    conferente_id = NULL, rejeicao = NULL, observacao = NULL WHERE autorizacao_id = $id AND papel = ANY($papeis::text[])`,
  { id: doc.id, papeis: papeisAlvo }, transaction);
  const { auditar } = require('./autorizacaoAtividadeService');
  await auditar(doc, 'CONFERENCIAS_INVALIDADAS', 'Conferências anteriores arquivadas no histórico.', req, transaction, { registros });
}

async function registrarDesatualizacao(doc, motivo, req, transaction, e = null) {
  e ??= evidencia(doc, await consultar(doc.id, transaction));
  if (!e.originalAtual) return;
  await invalidarConferencias(doc, req, transaction);
  const { auditar } = require('./autorizacaoAtividadeService');
  await auditar(doc, 'PDF_DESATUALIZADO', mensagemDesatualizado, req, transaction, {
    revisaoAnterior: doc.revisao_dados, revisaoAtual: doc.revisao_dados + 1, motivo,
    originalId: e.original.id, assinadoId: e.assinado?.id,
  });
}

module.exports = { acoes, mudouPadrao, assinantes, consultar, evidencia, contextoDocumental,
  pendenciasDados, apresentar, recalcular, situacaoCalculada, invalidarConferencias, registrarDesatualizacao,
  resumirFila, consultarVarios, chefiaAssinou,
  papeis, mensagemDesatualizado, motivoPdfAssinado, estadosFinais, sequencial, correcaoDocumental,
  podeConferir, papelAnterior, papelDaEtapa, mover, devolverSequencial, devolverParaAjustes, funcaoDiretoria, situacaoDe, etapaDe,
  ELABORACAO, DIRETORIA, METODOS, PRESIDENCIA, CONCLUIDA, REVISAO };
