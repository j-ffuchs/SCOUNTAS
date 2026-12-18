const { createHash } = require('node:crypto');
const { PDFDocument } = require('pdf-lib');
const { Associado, sequelize } = require('../models');
const { linhas } = require('./caixaDados');
const { fail } = require('./httpError');
const { validarArquivo } = require('./prestacaoContasAnexos');
const cadastro = require('./autorizacaoAtividadeService');
const dados = require('./autorizacaoDados');
const config = require('./autorizacaoConfiguracao');
const { exigirPrazo } = require('./autorizacaoObrigatoriedade');
const pdf = require('./autorizacaoPdf');
const avisos = require('./autorizacaoNotificacoes');
const compartilhada = require('./autorizacaoCompartilhada');
const workflow = require('./autorizacaoWorkflow');
const revisoes = require('./autorizacaoRevisoes');
const { verificarContinuidade } = require('./autorizacaoIntegridadePdf');
const { assinantes: signatarios } = workflow;

const { TABELA, auditar } = cadastro;
const DOCS = '"AUTORIZACAOATIVIDADEDOCUMENTO"';
const SIGNATARIOS = '"AUTORIZACAOATIVIDADESIGNATARIO"';
const { RASCUNHO, AGUARDANDO, EM_ASSINATURA, CONCLUIDAS, AUTORIZADA, CANCELADA, DEFERIDA, INDEFERIDA, DEVOLVIDA_PARA_AJUSTES } = dados;
const papeis = ['CHEFE', 'METODOS', 'PRESIDENTE'];
const metadados = `id, nome, tamanho, sha256, revisao_dados AS "revisaoDados", versao_padrao AS "versaoPadrao",
  revisao_autorizacao AS "revisaoAutorizacao", original_id AS "originalId",
  versao_documento AS "versaoDocumento", base_id AS "baseId", definitivo, declaracao`;

async function vigente(id, tipo, transaction, binario = false) {
  const [arquivo] = await linhas(`SELECT ${metadados}${binario ? ', conteudo' : ''} FROM ${DOCS}
    WHERE autorizacao_id = $id AND tipo = $tipo AND retirado_em IS NULL`, { id, tipo }, transaction);
  return arquivo;
}

async function gravarPdf(doc, tipo, arquivo, autor, transaction, { identidade = null,
  versaoPadrao = null, originalId = null, substituiId = null, baseId = null, motivo = null, declaracao = null } = {}) {
  const original = tipo === 'ORIGINAL';
  const [salvo] = await linhas(`INSERT INTO ${DOCS}
    (autorizacao_id, tipo, nome, tamanho, sha256, conteudo, autor_id, modelo, modelo_versao, identidade,
      revisao_autorizacao, revisao_dados, versao_padrao, original_id, substitui_id, versao_documento, base_id, etapa_fluxo, motivo, declaracao)
    VALUES ($id, $tipo, $nome, $tamanho, $sha256, $conteudo, $autor,
      $modelo, $modeloVersao, $identidade, $revisao, $revisaoDados, $versaoPadrao, $originalId, $substituiId,
      (SELECT coalesce(max(versao_documento), 0) + 1 FROM ${DOCS} WHERE autorizacao_id = $id),
      $baseId, $etapa, $motivo, $declaracao)
    RETURNING ${metadados}, modelo, modelo_versao AS "modeloVersao"`, {
    id: doc.id, tipo, nome: arquivo.nome, tamanho: arquivo.conteudo.length, conteudo: arquivo.conteudo,
    sha256: createHash('sha256').update(arquivo.conteudo).digest('hex'), autor,
    revisao: doc.revisao, revisaoDados: versaoPadrao ? doc.revisao_dados : null, versaoPadrao, originalId, substituiId,
    modelo: original ? pdf.PADRAO : null, modeloVersao: original ? pdf.VERSAO_PADRAO : null,
    identidade: identidade ? JSON.stringify(identidade) : null, baseId, etapa: doc.etapa_fluxo, motivo,
    declaracao: declaracao ? JSON.stringify(declaracao) : null,
  }, transaction);
  return salvo;
}

async function preparar(doc, ctx, transaction) {
  const campos = doc.dados;
  const membros = await cadastro.membrosDe(doc.id, transaction);
  const selecionados = cadastro.selecaoDe(doc, membros);
  if (dados.guiado(doc)) {
    const vinculadas = doc.origem_id ? [] : (await compartilhada.derivadas(compartilhada.familia(doc), transaction))
      .map((a) => ({ tipo: 'DERIVADA', secaoId: a.secao_id }));
    const arquivos = await workflow.consultar(doc.id, transaction);
    const contexto = await workflow.contextoDocumental(doc, ctx, arquivos, transaction);
    const pendencias = workflow.pendenciasDados(doc, ctx.config, selecionados, vinculadas, contexto);
    if (pendencias.length) fail(409, pendencias.map(([, descricao]) => descricao).join(' '));
  } else {
    const pendentes = dados.camposPendentesEmissao(campos);
    if (pendentes.length) fail(400, `Preencha ${new Intl.ListFormat('pt-BR').format(pendentes)} para emitir o PDF oficial.`);
    if (campos.horarioRevisar) fail(400, 'Revise o horário descritivo antes de emitir o PDF oficial.');
  }
  const emitido = new Date();
  const hoje = config.hoje(emitido);
  const avaliacao = exigirPrazo(campos, ctx.config, hoje);
  if (!doc.compartilhada && doc.secoes.some((secao) => !secao.concordouEm)) fail(409, 'Aguarde a concordância das chefias das seções participantes.');
  if (!dados.guiado(doc) && !doc.parecer) fail(409, 'Registre o parecer administrativo antes de emitir o documento oficial.');
  const selecao = await cadastro.validarSelecao(doc, selecionados, doc.secao_id, doc.chefe_id, transaction);
  if (doc.origem_id && !selecionados.participantes.length && !doc.dados.somenteAdultos) {
    fail(400, 'Selecione pelo menos um jovem para a seção.');
  }
  const origem = doc.origem_id ? await compartilhada.exigirOrigem(doc, transaction) : null;
  const atividade = doc.atividade_id
    ? await dados.atividadeVinculavel(doc.atividade_id, origem?.secao_id ?? doc.secao_id, ctx.user,
      origem ? { amplo: true } : ctx.alcance, transaction, true) : null;
  dados.exigirPeriodoDaAtividade({ ...campos, emSede: avaliacao.avaliado.emSede }, atividade);
  const assinantes = await signatarios(selecao.chefe, ctx.config, true, transaction);
  const retrato = {
    ...campos, ...dados.retratoSelecao(selecao),
    distrito: ctx.config.distrito || '',
    emSede: avaliacao.avaliado.emSede, avaliacao,
  };
  const mudaramDados = workflow.mudouPadrao(doc, { ...doc, dados: retrato }, membros, selecao.membros, selecao.secoes);
  return { selecao, origem, atividade, assinantes, retrato, emitido, mudaramDados, ano: Number(hoje.slice(0, 4)) };
}

async function emitir(doc, ctx, req, transaction) {
  const guiado = dados.guiado(doc);
  const { selecao, origem, atividade, assinantes, retrato, emitido, ano, mudaramDados } = await preparar(doc, ctx, transaction);
  let numero = doc.numero;
  if (!numero) {
    const [{ ultimo }] = await linhas(`
      INSERT INTO "AUTORIZACAOATIVIDADESEQUENCIA" AS seq (ano, ultimo) VALUES ($ano, 1)
      ON CONFLICT (ano) DO UPDATE SET ultimo = seq.ultimo + 1 RETURNING ultimo`, { ano }, transaction);
    numero = `${ctx.config.prefixo}-${ano}-${String(ultimo).padStart(ctx.config.digitos, '0')}`;
  }
  const anterior = await vigente(doc.id, 'ORIGINAL', transaction);
  let versaoPadrao = null;
  let revisaoDados = doc.revisao_dados;
  if (guiado) {
    const [{ ultima }] = await linhas(`SELECT coalesce(max(versao_padrao), 0) AS ultima FROM ${DOCS}
      WHERE autorizacao_id = $id AND tipo = 'ORIGINAL'`, { id: doc.id }, transaction);
    versaoPadrao = ultima + 1;
    if (anterior) {
      const arquivos = await workflow.consultar(doc.id, transaction);
      const { mudaram } = await workflow.contextoDocumental(doc, ctx, arquivos, transaction);
      if (anterior.revisaoDados === revisaoDados && (mudaram || mudaramDados)) {
        revisaoDados++;
        await workflow.registrarDesatualizacao(doc, 'Alteração de dados da seção, dos participantes ou dos signatários desde a emissão.',
          req, transaction, workflow.evidencia(doc, arquivos));
      }
      await linhas(`UPDATE ${DOCS} SET retirado_em = clock_timestamp() WHERE autorizacao_id = $id AND retirado_em IS NULL`,
        { id: doc.id }, transaction);
      await workflow.invalidarConferencias(doc, req, transaction);
    }
  } else {
    await compartilhada.gerar({ ...doc, numero, dados: retrato }, selecao, req, transaction);
  }
  const identidade = await pdf.carregarIdentidade(ctx.config, transaction);
  const arquivo = await pdf.gerar({
    doc: { ...retrato, numero, revisao: doc.revisao, secoes: selecao.secoes, parecer: guiado ? null : doc.parecer, versaoPadrao,
      tipoCompartilhada: doc.compartilhada, organizadora: origem?.dados.secao },
    grupo: identidade, signatarios: assinantes, membros: selecao.membros, emitido, modelo: pdf.PADRAO,
  });
  const [ultimaVia] = await linhas(`SELECT id FROM ${DOCS} WHERE autorizacao_id = $id ORDER BY id DESC LIMIT 1`, { id: doc.id }, transaction);
  const original = await gravarPdf({ ...doc, revisao_dados: revisaoDados }, 'ORIGINAL', arquivo, req.user.id, transaction,
    { identidade, versaoPadrao, substituiId: ultimaVia?.id, motivo: ultimaVia ? 'Reemissão do padrão' : 'Emissão do padrão' });
  await linhas(`INSERT INTO ${SIGNATARIOS} (autorizacao_id, papel, nome, funcao, ueb, associado_id, usuario_id)
    SELECT $id, v->>'papel', v->>'nome', v->>'funcao', v->>'ueb', (v->>'associadoId')::int, (v->>'usuarioId')::int
      FROM jsonb_array_elements($signatarios::jsonb) v
    ON CONFLICT (autorizacao_id, papel) DO UPDATE SET nome = EXCLUDED.nome, funcao = EXCLUDED.funcao,
      ueb = EXCLUDED.ueb, associado_id = EXCLUDED.associado_id, usuario_id = EXCLUDED.usuario_id`,
  { id: doc.id, signatarios: JSON.stringify(assinantes) }, transaction);
  await linhas(`UPDATE "AUTORIZACAOATIVIDADEMEMBRO" m SET dados = p
    FROM jsonb_array_elements($membros::jsonb) p WHERE m.autorizacao_id = $id AND m.associado_id = (p->>'id')::int`,
  { id: doc.id, membros: JSON.stringify(selecao.membros) }, transaction);
  await linhas(`UPDATE "AUTORIZACAOATIVIDADESECAO" s SET dados = p
    FROM jsonb_array_elements($secoes::jsonb) p WHERE s.autorizacao_id = $id AND s.secao_id = (p->>'id')::int`,
  { id: doc.id, secoes: JSON.stringify(selecao.secoes) }, transaction);
  await linhas(`UPDATE ${TABELA} SET numero = $numero, situacao = $situacao, emitida_em = $emitido, emissor_id = $emissor,
    fluxo_guiado = $guiado, dados = $retrato, atividade_emitida = $atividade, revisao_dados = $revisaoDados, preparo_assinatura = NULL,
    versao = versao + 1 WHERE id = $id`, {
    id: doc.id, numero, situacao: guiado ? doc.situacao : AGUARDANDO, emitido, emissor: req.user.id, guiado,
    retrato: JSON.stringify(retrato), atividade: atividade ? JSON.stringify(atividade) : null, revisaoDados,
  }, transaction);
  await auditar(doc, 'PDF_GERADO', ultimaVia ? 'PDF padrão reemitido e arquivado.' : 'PDF padrão emitido e arquivado.', req, transaction,
    { anterior, atual: original, numero, revisaoAnterior: doc.revisao_dados, revisaoDados, signatarios: assinantes, emitidoEm: emitido });
  if (guiado) {
    await avisos.notificar(doc, [assinantes[0].usuarioId], 'PDF_EMITIDO', original.id, transaction);
    return;
  }
  await auditar(doc, 'FINALIZACAO', 'Autorização finalizada para assinaturas.', req, transaction,
    { numero, anterior: RASCUNHO, atual: AGUARDANDO });
  await avisos.notificar(doc, assinantes.map((s) => s.usuarioId), 'FINALIZADA', numero, transaction);
}

async function finalizar(doc, ctx, req, transaction, ajustes = null) {
  if (!dados.guiado(doc)) return emitir(doc, ctx, req, transaction);
  const correcao = workflow.correcaoDocumental(doc);
  const e = await exigirDocumentoAtual(doc, ctx, transaction);
  const preparo = correcao ? null : await preparar(doc, ctx, transaction);
  if (preparo?.mudaramDados) fail(409, workflow.mensagemDesatualizado);
  const motivo = workflow.motivoPdfAssinado(e);
  if (motivo) fail(409, motivo);
  if (workflow.sequencial(doc)) {
    if (!workflow.chefiaAssinou(e, req.user)) {
      fail(409, 'Anexe e confirme a via assinada pela chefia antes de enviar.');
    }
    const deferida = correcao && doc.parecer?.decisao === DEFERIDA;
    if (ajustes) await revisoes.registrarReenvio(doc, { descricao: ajustes, revisao: doc.revisao,
      usuario: req.user.nome, usuarioId: req.user.id, funcao: 'Chefe de seção', registradoEm: new Date() }, transaction);
    await linhas(`UPDATE ${TABELA} SET finalizada_em = clock_timestamp(), finalizador_id = $autor,
      versao_finalizacao = $versao, devolucao = NULL WHERE id = $id`,
    { id: doc.id, autor: req.user.id, versao: doc.versao }, transaction);
    if (preparo) await compartilhada.gerar(doc, preparo.selecao, req, transaction);
    await workflow.mover(doc, deferida ? workflow.METODOS : workflow.DIRETORIA, deferida ? AGUARDANDO : dados.AGUARDANDO_PARECER,
      ajustes ? 'REENVIO_AJUSTES' : 'FINALIZACAO', ajustes ? 'Autorização reenviada para novo parecer.'
        : 'Solicitação finalizada e encaminhada.', req, transaction,
      { arquivo: e.assinado, originalId: e.original.id, revisaoDados: doc.revisao_dados, ajustes });
    const destinatarios = deferida ? await avisos.signatarios(doc.id, transaction, ['METODOS'])
      : await avisos.dirigentes(ctx.config, true, transaction, true);
    await avisos.notificar(doc, destinatarios, ajustes ? 'REENVIADA_PARA_PARECER' : deferida ? 'METODOS_PENDENTE' : 'AGUARDANDO_PARECER',
      ajustes ? doc.revisao : doc.versao, transaction);
    return;
  }
  await linhas(`UPDATE ${TABELA} SET finalizada_em = clock_timestamp(), finalizador_id = $autor,
    versao_finalizacao = $versao, parecer = NULL WHERE id = $id`,
  { id: doc.id, autor: req.user.id, versao: doc.versao }, transaction);
  if (preparo) await compartilhada.gerar(doc, preparo.selecao, req, transaction);
  await auditar(doc, 'FINALIZACAO', 'Solicitação finalizada e encaminhada à diretoria.', req, transaction,
    { revisaoDados: doc.revisao_dados, original: e.original, assinado: e.assinado, parecerAnterior: doc.parecer });
  await workflow.recalcular(doc.id, req, transaction);
  await avisos.notificar(doc, await avisos.dirigentes(ctx.config, true, transaction, true), 'AGUARDANDO_PARECER', doc.versao, transaction);
}

async function baixar(id, tipo, user) {
  if (!['original', 'assinado', 'padrao', 'detalhado'].includes(tipo)) fail(404, 'Documento indisponível.');
  const resultado = await sequelize.transaction({ isolationLevel: 'REPEATABLE READ', readOnly: true }, async (transaction) => {
    const ctx = await cadastro.contexto(user, transaction);
    const doc = await cadastro.carregar(id, ctx, transaction);
    const rascunho = dados.editavel(doc);
    if (!doc.acoes.pdf) fail(404, 'Documento indisponível.');
    if (tipo === 'assinado' || tipo === 'original') {
      if (rascunho && dados.guiado(doc)) {
        const e = await exigirDocumentoAtual(doc, ctx, transaction);
        if (tipo === 'assinado' && (!e.assinadoAtual || (workflow.sequencial(doc) && !e.inicial))) {
          fail(404, 'PDF assinado vigente indisponível.');
        }
      }
      const arquivo = await vigente(doc.id, tipo.toUpperCase(), transaction, true);
      if (!arquivo) fail(404, 'Documento indisponível.');
      return { ...arquivo, tipo: 'application/pdf' };
    }
    const modelo = tipo === 'padrao' ? pdf.PADRAO : pdf.DETALHADO;
    const [original] = await linhas(`SELECT id, modelo, identidade, revisao_dados FROM ${DOCS}
      WHERE autorizacao_id = $id AND tipo = 'ORIGINAL' AND retirado_em IS NULL`, { id: doc.id }, transaction);
    if (!rascunho && !original && !dados.guiado(doc)) fail(404, 'Documento indisponível.');
    if (dados.guiado(doc) && !doc.dados.descricao && modelo === pdf.DETALHADO) fail(409, 'Preencha a descrição da atividade para emitir o relatório.');
    if (modelo === pdf.PADRAO && original?.modelo === pdf.PADRAO
      && (!rascunho || !dados.guiado(doc) || original.revisao_dados === doc.revisao_dados)) {
      const arquivo = await vigente(doc.id, 'ORIGINAL', transaction, true);
      return { ...arquivo, tipo: 'application/pdf' };
    }
    let membros = await cadastro.membrosDe(doc.id, transaction);
    if (modelo === pdf.DETALHADO) membros = await compartilhada.membrosDoRelatorio(doc, membros, transaction);
    const origem = doc.origem_id && await compartilhada.atual(compartilhada.familia(doc), transaction);
    const chefia = { id: doc.chefe_id, nome: doc.dados.chefe, ueb: doc.dados.chefeUeb, usuarioId: doc.dados.chefeUsuarioId };
    if (rascunho && modelo === pdf.PADRAO && !chefia.ueb) {
      const associado = await Associado.findByPk(chefia.id, { attributes: ['ASS_INSCRICAO_UEB'], transaction });
      chefia.ueb = associado?.ASS_INSCRICAO_UEB;
    }
    const assinantes = rascunho ? await signatarios(chefia, ctx.config, false, transaction)
      : await linhas(`SELECT papel, nome, funcao, ueb FROM ${SIGNATARIOS} WHERE autorizacao_id = $id
          ORDER BY array_position(ARRAY['CHEFE','METODOS','PRESIDENTE'], papel)`, { id: doc.id }, transaction);
    const grupo = rascunho || !original ? await pdf.carregarIdentidade(ctx.config, transaction) : original.identidade || {};
    return { relatorio: {
      doc: { ...dados.resumo(doc), chefeUeb: chefia.ueb, secoes: doc.secoes, tipoCompartilhada: doc.compartilhada,
        organizadora: origem?.dados.secao, ramoOrganizadora: origem?.dados.ramo,
        distrito: rascunho ? ctx.config.distrito : doc.dados.distrito },
      grupo, signatarios: assinantes, membros, emitido: doc.emitida_em || new Date(), modelo,
      complementar: !rascunho && modelo === pdf.PADRAO,
    } };
  });
  return resultado.relatorio ? pdf.gerar(resultado.relatorio) : resultado;
}

async function baixarVersao(id, documentoId, user) {
  const doc = await cadastro.carregar(id, await cadastro.contexto(user));
  if (!doc.acoes.pdf) fail(404, 'Documento indisponível.');
  documentoId = dados.idObrigatorio(documentoId, 'o documento');
  const [arquivo] = await linhas(`SELECT ${metadados}, conteudo FROM ${DOCS}
    WHERE autorizacao_id = $id AND id = $documentoId`, { id: doc.id, documentoId });
  if (!arquivo) fail(404, 'Documento indisponível.');
  return { ...arquivo, tipo: 'application/pdf' };
}

async function exigirDocumentoAtual(doc, ctx, transaction) {
  if (doc.origem_id) await compartilhada.exigirOrigem(doc, transaction);
  else await compartilhada.exigirAtividadeAtual(doc, transaction);
  const arquivos = await workflow.consultar(doc.id, transaction);
  const e = workflow.evidencia(doc, arquivos);
  const { mudaram } = await workflow.contextoDocumental(doc, ctx, arquivos, transaction);
  if (!e.original) fail(409, 'Emita a autorização padrão antes de prosseguir.');
  if (!e.originalAtual || mudaram) fail(409, workflow.mensagemDesatualizado);
  return e;
}

async function prepararAssinatura(doc, body, ctx, req, transaction) {
  const e = await exigirDocumentoAtual(doc, ctx, transaction);
  const anterior = workflow.papelAnterior(doc);
  if (anterior && !e.signatarios.some((s) => s.papel === anterior && s.conferida)) {
    fail(409, 'Registre a conferência da assinatura anterior antes de baixar a via para assinatura.');
  }
  if (!e.baseAssinatura || e.baseAssinatura.id !== body.documentoId || e.uploadEtapa || e.rejeitada) {
    fail(409, 'Abra a via vigente indicada para esta etapa.');
  }
  const preparo = { documentoId: body.documentoId, usuarioId: req.user.id, etapa: doc.etapa_fluxo, registradoEm: new Date() };
  await linhas(`UPDATE ${TABELA} SET preparo_assinatura = $preparo, versao = versao + 1 WHERE id = $id`,
    { id: doc.id, preparo: JSON.stringify(preparo) }, transaction);
  await auditar(doc, 'PDF_DISPONIBILIZADO_ASSINATURA', 'Via disponibilizada ao responsável para assinatura.',
    req, transaction, { etapaAtual: doc.etapa_fluxo, arquivo: e.baseAssinatura });
}

async function anexarSequencial(doc, entrada, ctx, req, transaction) {
  const e = await exigirDocumentoAtual(doc, ctx, transaction);
  const preparo = doc.preparo_assinatura;
  const anterior = workflow.papelAnterior(doc);
  if (!e.baseAssinatura || entrada.baseId !== e.baseAssinatura.id || entrada.originalId !== e.original.id
    || preparo?.usuarioId !== req.user.id || preparo?.etapa !== doc.etapa_fluxo || preparo?.documentoId !== entrada.baseId) {
    fail(409, 'Baixe novamente a via indicada para a etapa e anexe o PDF assinado a partir dela.');
  }
  if (anterior && !e.signatarios.some((s) => s.papel === anterior && s.conferida) || e.rejeitada) {
    fail(409, 'Regularize a conferência anterior antes de anexar.');
  }
  if (entrada.confirmado !== true || entrada.assinaturaPropria !== true || entrada.integridadeConfirmada !== true) {
    fail(400, 'Confirme sua assinatura e a preservação dos dados e das assinaturas anteriores.');
  }
  const nome = await validarPdf(entrada, ctx.config.limitePdfMb);
  const hash = createHash('sha256').update(entrada.conteudo).digest('hex');
  const [existe] = await linhas(`SELECT id FROM ${DOCS} WHERE autorizacao_id = $id AND sha256 = $hash LIMIT 1`,
    { id: doc.id, hash }, transaction);
  if (existe) fail(409, 'Anexe uma nova via assinada. Este arquivo já consta no histórico desta autorização.');
  const [base] = await linhas(`SELECT conteudo FROM ${DOCS} WHERE autorizacao_id = $id AND id = $base`,
    { id: doc.id, base: entrada.baseId }, transaction);
  let modalidade;
  try {
    const conferirHistorico = doc.revisao > 1 ? async (novas) => {
      const assinaturas = JSON.stringify(novas.map(({ id, fimAssinado }) => ({ id, fimAssinado })));
      const [anterior] = await linhas(`SELECT p.id FROM ${DOCS} p
        CROSS JOIN jsonb_array_elements($assinaturas::jsonb) assinatura
        WHERE p.autorizacao_id = $id AND p.tipo = 'ASSINADO' AND p.revisao_autorizacao < $revisao
          AND encode(sha256(substring(p.conteudo FOR (assinatura->>'fimAssinado')::int)), 'hex') = assinatura->>'id'
        LIMIT 1`, { id: doc.id, revisao: doc.revisao, assinaturas }, transaction);
      return Boolean(anterior);
    } : undefined;
    modalidade = await verificarContinuidade(base.conteudo, entrada.conteudo, entrada.validacaoExterna, conferirHistorico);
  } catch (erro) {
    if (erro.status !== 422) throw erro;
    const [registrado] = await linhas(`SELECT 1 FROM "AUDITORIA" WHERE "AUD_ACAO" = 'autorizacao_atividade'
      AND "AUD_DADOS" @> $dados::jsonb LIMIT 1`, { dados: JSON.stringify({ autorizacaoId: String(doc.id), tipo: 'PDF_RECUSADO',
      sha256: hash, motivo: erro.message, baseId: entrada.baseId }) }, transaction);
    if (!registrado) await auditar(doc, 'PDF_RECUSADO', 'O PDF enviado falhou na conferência de integridade.', req, transaction,
      { sha256: hash, motivo: erro.message, baseId: entrada.baseId, arquivo: e.baseAssinatura });
    return erro;
  }
  const motivo = config.texto(entrada.motivo, 'motivo da correção do PDF', 1000, Boolean(e.uploadEtapa));
  const papel = workflow.papelDaEtapa[doc.etapa_fluxo];
  const declaracao = { papel, usuarioId: req.user.id, usuario: req.user.nome, registradaEm: new Date(),
    modalidade, assinaturaPropria: true, integridadeConfirmada: true, validacaoExterna: entrada.validacaoExterna === true };
  const [ultimaVia] = await linhas(`SELECT id FROM ${DOCS} WHERE autorizacao_id = $id ORDER BY id DESC LIMIT 1`, { id: doc.id }, transaction);
  await linhas(`UPDATE ${DOCS} SET retirado_em = clock_timestamp() WHERE autorizacao_id = $id
    AND tipo = 'ASSINADO' AND retirado_em IS NULL AND NOT definitivo`, { id: doc.id }, transaction);
  const atual = await gravarPdf(doc, 'ASSINADO', { nome, conteudo: entrada.conteudo }, req.user.id, transaction,
    { versaoPadrao: e.original.versaoPadrao, originalId: e.original.id, baseId: entrada.baseId,
      substituiId: ultimaVia?.id, motivo: motivo || 'Acréscimo da assinatura da etapa', declaracao });
  await linhas(`UPDATE ${TABELA} SET versao = versao + 1 WHERE id = $id`, { id: doc.id }, transaction);
  await auditar(doc, e.assinado ? 'PDF_SUBSTITUIDO' : 'PDF_ANEXADO', 'Via assinada arquivada como nova versão.', req, transaction,
    { atual, anterior: e.assinado, base: e.baseAssinatura, papel, motivo, declaracao, etapaAtual: doc.etapa_fluxo });
}

async function validarPdf(entrada, limite) {
  if (entrada.tipo !== 'application/pdf' || !/\.pdf$/i.test(entrada.nome)) fail(400, 'Envie um arquivo PDF.');
  const nome = validarArquivo(entrada.nome, entrada.tipo, entrada.conteudo, limite * 1024 * 1024);
  try {
    const documento = await PDFDocument.load(entrada.conteudo, { throwOnInvalidObject: true, updateMetadata: false });
    if (!documento.getPageCount() || !documento.context.trailerInfo.Root) throw new Error('PDF sem páginas.');
  } catch {
    fail(400, 'O arquivo não contém um PDF legível.');
  }
  return nome;
}

async function invalidar(doc, arquivo, req, transaction) {
  const conferencias = await linhas(`UPDATE ${SIGNATARIOS}
    SET documento_id = NULL, hash_conferido = NULL, conferido_em = NULL, conferente_id = NULL
    WHERE autorizacao_id = $id AND documento_id = $documento RETURNING papel`,
  { id: doc.id, documento: arquivo.id }, transaction);
  if (conferencias.length) await auditar(doc, 'CONFERENCIAS_INVALIDADAS', 'Conferências do PDF anterior invalidadas.',
    req, transaction, { anterior: arquivo, papeis: conferencias.map((item) => item.papel) });
}

async function modificarPdf(id, entrada, req, remover = false) {
  const erro = await sequelize.transaction(async (transaction) => {
    const ctx = await cadastro.contexto(req.user, transaction);
    const doc = await cadastro.carregar(id, ctx, transaction, true);
    cadastro.exigir(doc, 'anexar', entrada.versao);
    if (workflow.sequencial(doc)) {
      if (remover) fail(403, 'Use a devolução para regularizar o PDF desta etapa.');
      return anexarSequencial(doc, entrada, ctx, req, transaction);
    }
    const guiado = dados.guiado(doc);
    const e = guiado ? await exigirDocumentoAtual(doc, ctx, transaction) : null;
    if (!guiado && !remover) {
      if (doc.origem_id) await compartilhada.exigirOrigem(doc, transaction);
      else if (doc.secoes.length) await compartilhada.exigirAtividadeAtual(doc, transaction);
    }
    const anterior = await vigente(doc.id, 'ASSINADO', transaction);
    if (guiado && !remover && (entrada.originalId !== e.original.id || entrada.confirmado !== true)) {
      fail(409, 'Confirme que o PDF assinado corresponde à autorização padrão vigente.');
    }
    if (remover && !anterior) fail(404, 'Nenhum PDF assinado vigente.');
    const motivo = config.texto(entrada.motivo, 'motivo', 1000, Boolean(anterior));
    if (anterior && entrada.confirmado !== true) fail(400, 'Confirme a substituição ou remoção do PDF assinado.');
    const nome = remover ? null : await validarPdf(entrada, ctx.config.limitePdfMb);
    if (guiado && !remover) {
      const hash = createHash('sha256').update(entrada.conteudo).digest('hex');
      if (hash === e.original.sha256) fail(400, 'Envie a via assinada. O arquivo selecionado é o PDF original.');
      if (hash === anterior?.sha256 || hash === doc.parecer?.hashInicial) fail(409, 'Selecione o novo PDF com as assinaturas atualizadas.');
    }
    if (anterior) {
      await linhas(`UPDATE ${DOCS} SET retirado_em = clock_timestamp() WHERE id = $id`, { id: anterior.id }, transaction);
      if (guiado) await workflow.invalidarConferencias(doc, req, transaction);
      else await invalidar(doc, anterior, req, transaction);
    }
    const atual = remover ? null : await gravarPdf(doc, 'ASSINADO', { nome, conteudo: entrada.conteudo }, req.user.id, transaction,
      { versaoPadrao: e?.original.versaoPadrao, originalId: e?.original.id, substituiId: anterior?.id });
    const situacao = guiado ? await workflow.recalcular(doc.id, req, transaction) : AGUARDANDO;
    if (!guiado) await cadastro.alterarSituacao(doc, situacao, transaction);
    const tipo = remover ? 'PDF_REMOVIDO' : anterior ? 'PDF_SUBSTITUIDO' : 'PDF_ANEXADO';
    const descricao = remover ? 'PDF assinado removido.' : anterior ? 'PDF assinado substituído.' : 'PDF assinado anexado.';
    await auditar(doc, tipo, descricao, req, transaction, { anterior, atual, motivo,
      situacaoAnterior: doc.situacao, situacaoAtual: situacao });
    if (atual && (!guiado || doc.finalizada_em)) {
      const destinatarios = guiado ? await avisos.dirigentes(ctx.config, true, transaction, true)
        : await avisos.signatarios(doc.id, transaction);
      await avisos.notificar(doc, destinatarios, guiado ? 'CONFERENCIA_PENDENTE' : 'PDF_ANEXADO', atual.id, transaction);
    }
  });
  if (erro) throw erro;
  return cadastro.detalhar(id, req.user);
}

async function documentoConferido(doc, body, transaction) {
  const arquivo = await vigente(doc.id, 'ASSINADO', transaction);
  if (!arquivo) fail(409, 'Anexe o PDF assinado vigente antes de conferir.');
  if (arquivo.id !== body.documentoId || arquivo.sha256 !== body.sha256) fail(409, 'Confirme o PDF assinado vigente.');
  return arquivo;
}

async function conferir(doc, body, ctx, req, transaction) {
  if (workflow.sequencial(doc)) return conferirSequencial(doc, body, ctx, req, transaction);
  if (dados.guiado(doc)) return conferirGuiado(doc, body, ctx, req, transaction);
  const arquivo = await documentoConferido(doc, body, transaction);
  if (!papeis.includes(body.papel) || typeof body.conferida !== 'boolean' || body.confirmado !== true) {
    fail(400, 'Informe o signatário e confirme o resultado da conferência manual.');
  }
  const [assinante] = await linhas(`SELECT * FROM ${SIGNATARIOS} WHERE autorizacao_id = $id AND papel = $papel`,
    { id: doc.id, papel: body.papel }, transaction);
  if (Boolean(assinante.conferido_em) === body.conferida) return;
  await linhas(`UPDATE ${SIGNATARIOS} SET
    documento_id = $documento, hash_conferido = $hash, conferente_id = $usuario,
    conferido_em = CASE WHEN $conferida::boolean THEN clock_timestamp() ELSE NULL END
    WHERE autorizacao_id = $id AND papel = $papel`, {
    id: doc.id, papel: body.papel, documento: body.conferida ? arquivo.id : null,
    hash: body.conferida ? arquivo.sha256 : null, usuario: body.conferida ? req.user.id : null,
    conferida: body.conferida,
  }, transaction);
  const n = await totalConferido(doc, arquivo, transaction);
  const situacao = n === 3 ? CONCLUIDAS : n > 0 ? EM_ASSINATURA : AGUARDANDO;
  await cadastro.alterarSituacao(doc, situacao, transaction);
  await auditar(doc, body.conferida ? 'ASSINATURA_CONFERIDA' : 'CONFERENCIA_REVOGADA',
    `Conferência de ${assinante.funcao} ${body.conferida ? 'registrada' : 'revogada'}.`, req, transaction,
    { papel: body.papel, arquivo, conferidas: n, situacaoAnterior: doc.situacao, situacaoAtual: situacao });
  if (n === 3) {
    const destinatarios = await avisos.dirigentes(ctx.config, true, transaction);
    const indeferida = doc.parecer?.decisao === INDEFERIDA;
    if (indeferida) destinatarios.push(await avisos.chefia(doc, transaction));
    await avisos.notificar(doc, destinatarios, indeferida ? 'INDEFERIMENTO_CONFERIDO' : 'ASSINATURAS_CONCLUIDAS', arquivo.id, transaction);
  }
}

async function conferirSequencial(doc, body, ctx, req, transaction) {
  const e = await exigirDocumentoAtual(doc, ctx, transaction);
  const arquivo = await documentoConferido(doc, body, transaction);
  const papel = workflow.papelAnterior(doc);
  if (body.papel !== papel || !workflow.podeConferir(doc, e, req.user)) {
    fail(403, 'Esta etapa permite apenas a conferência independente da assinatura anterior.');
  }
  if (typeof body.conferida !== 'boolean' || body.confirmado !== true) fail(400, 'Confirme o resultado da conferência.');
  const observacao = config.texto(body.observacao, 'observação da conferência', 1000, !body.conferida);
  const assinante = e.signatarios.find((s) => s.papel === papel);
  if (!body.conferida) {
    await auditar(doc, 'ASSINATURA_REJEITADA', `Irregularidade na assinatura de ${assinante.nome}.`, req, transaction,
      { papel, arquivo, observacao, etapaAtual: doc.etapa_fluxo, motivo: observacao, modalidade: 'MANUAL' });
    return workflow.devolverSequencial(doc, { tipo: 'DOCUMENTAL', destino: papel, motivo: observacao }, req, transaction, e);
  }
  await linhas(`UPDATE ${SIGNATARIOS} SET documento_id = $documento, hash_conferido = $hash, conferente_id = $usuario,
    conferido_em = clock_timestamp(), rejeicao = NULL, observacao = $observacao WHERE autorizacao_id = $id AND papel = $papel`,
  { id: doc.id, papel, documento: arquivo.id, hash: arquivo.sha256, usuario: req.user.id, observacao }, transaction);
  await linhas(`UPDATE ${TABELA} SET versao = versao + 1 WHERE id = $id`, { id: doc.id }, transaction);
  await auditar(doc, 'ASSINATURA_CONFERIDA', `Conferência independente da assinatura de ${assinante.nome} registrada.`, req, transaction,
    { papel, arquivo, observacao, etapaAtual: doc.etapa_fluxo, modalidade: 'MANUAL' });
}

async function conferirGuiado(doc, body, ctx, req, transaction) {
  const e = await exigirDocumentoAtual(doc, ctx, transaction);
  if (!e.assinadoAtual) fail(409, 'Anexe o PDF assinado da versão vigente antes de conferir.');
  const arquivo = await documentoConferido(doc, body, transaction);
  const { papel, conferida } = body;
  const assinante = e.signatarios.find((s) => s.papel === papel);
  if (!assinante || typeof conferida !== 'boolean' || body.confirmado !== true) {
    fail(400, 'Informe o signatário e confirme o resultado da conferência manual.');
  }
  if (papel === 'PRESIDENTE' && !ctx.alcance.presidencia) fail(403, 'A conferência da Presidência é restrita à Presidência ou ao ADMIN.');
  if (papel === 'PRESIDENTE' && conferida && e.signatarios.some((s) => s.papel !== papel && (!s.conferida || s.rejeicao))) {
    fail(409, 'Confira as assinaturas da chefia e de Métodos Educativos antes da conferência final da Presidência.');
  }
  const observacao = config.texto(body.observacao, 'observação da conferência', 1000, !conferida);
  const rejeicao = conferida ? null : { documentoId: arquivo.id, sha256: arquivo.sha256, versaoPadrao: arquivo.versaoPadrao,
    motivo: observacao, usuario: req.user.nome, usuarioId: req.user.id, registradaEm: new Date() };
  if (assinante.conferida === conferida && (conferida || assinante.rejeicao?.motivo === observacao)) return;
  await linhas(`UPDATE ${SIGNATARIOS} SET documento_id = $documento, hash_conferido = $hash, conferente_id = $usuario,
    conferido_em = CASE WHEN $conferida::boolean THEN clock_timestamp() ELSE NULL END, rejeicao = $rejeicao, observacao = $observacao
    WHERE autorizacao_id = $id AND papel = $papel`, {
    id: doc.id, papel, documento: conferida ? arquivo.id : null, hash: conferida ? arquivo.sha256 : null,
    usuario: conferida ? req.user.id : null, conferida, rejeicao: rejeicao ? JSON.stringify(rejeicao) : null, observacao,
  }, transaction);
  await auditar(doc, conferida ? 'ASSINATURA_CONFERIDA' : 'ASSINATURA_REJEITADA',
    `Assinatura de ${assinante.funcao} ${conferida ? 'conferida' : 'rejeitada'}.`, req, transaction,
    { papel, arquivo, observacao, motivo: rejeicao?.motivo, anterior: assinante, rejeicao });
  await workflow.recalcular(doc.id, req, transaction);
  if (!conferida) await avisos.notificar(doc, [await avisos.chefia(doc, transaction), assinante.usuarioId],
    'ASSINATURA_REJEITADA', `${arquivo.id}-${papel}-${doc.versao}`, transaction);
}

async function totalConferido(doc, arquivo, transaction) {
  const [{ n }] = await linhas(`SELECT count(*)::int AS n FROM ${SIGNATARIOS} WHERE autorizacao_id = $id
    AND documento_id = $arquivo AND hash_conferido = $hash AND conferido_em IS NOT NULL`,
  { id: doc.id, arquivo: arquivo.id, hash: arquivo.sha256 }, transaction);
  return n;
}

async function autorizar(doc, body, req, transaction) {
  const arquivo = await documentoConferido(doc, body, transaction);
  const original = await vigente(doc.id, 'ORIGINAL', transaction);
  if (!original || !doc.emitida_em) fail(409, 'Consulte o diagnóstico administrativo. O PDF original da emissão legada está indisponível.');
  if (body.conferenciaFinal !== true || await totalConferido(doc, arquivo, transaction) !== 3) {
    fail(409, 'Confirme a revisão final das três assinaturas no PDF assinado vigente.');
  }
  await cadastro.alterarSituacao(doc, AUTORIZADA, transaction);
  await linhas(`UPDATE ${TABELA} SET autorizada_em = clock_timestamp() WHERE id = $id`, { id: doc.id }, transaction);
  await auditar(doc, 'AUTORIZACAO', 'Conferência final registrada e atividade autorizada.', req, transaction,
    { arquivo, anterior: doc.situacao, atual: AUTORIZADA });
  await avisos.notificar(doc, [await avisos.chefia(doc, transaction)], 'AUTORIZADA', doc.numero, transaction);
}

async function concluirEtapa(doc, body, ctx, req, transaction, final) {
  const e = await exigirDocumentoAtual(doc, ctx, transaction);
  const arquivo = await documentoConferido(doc, body, transaction);
  const anterior = workflow.papelAnterior(doc);
  if (doc.parecer?.decisao !== DEFERIDA || doc.parecer.revisaoDados !== doc.revisao_dados || !doc.finalizada_em
    || e.uploadEtapa?.id !== arquivo.id || e.uploadEtapa.declaracao.usuarioId !== req.user.id || e.rejeitada
    || !e.signatarios.some((s) => s.papel === anterior && s.conferida) || final && (!e.completas || body.conferenciaFinal !== true)) {
    fail(409, 'Conclua a conferência anterior e anexe a via assinada desta etapa antes de prosseguir.');
  }
  if (final) await linhas(`UPDATE ${DOCS} SET definitivo = true WHERE id = $id`, { id: arquivo.id }, transaction);
  await linhas(`UPDATE ${TABELA} SET devolucao = NULL WHERE id = $id`, { id: doc.id }, transaction);
  await workflow.mover(doc, final ? workflow.CONCLUIDA : workflow.PRESIDENCIA, final ? AUTORIZADA : AGUARDANDO,
    final ? 'AUTORIZACAO' : 'ENCAMINHAMENTO', final ? 'Atividade autorizada e PDF definitivo arquivado.'
      : 'Etapa de Métodos Educativos concluída e encaminhada à Presidência.', req, transaction,
    { arquivo, papel: workflow.papelDaEtapa[doc.etapa_fluxo], autoconfirmacao: final });
  const destinatarios = final ? [await avisos.chefia(doc, transaction), ...await avisos.signatarios(doc.id, transaction, ['METODOS'])]
    : await avisos.signatarios(doc.id, transaction, ['PRESIDENTE']);
  await avisos.notificar(doc, destinatarios, final ? 'AUTORIZADA' : 'PRESIDENCIA_PENDENTE', arquivo.id, transaction);
}

async function registrarParecer(doc, body, ctx, req, transaction) {
  const { decisao } = body;
  if (![DEFERIDA, INDEFERIDA].includes(decisao)) fail(400, 'Selecione o parecer da diretoria.');
  const justificativa = config.texto(body.justificativa, 'justificativa do parecer', 1000, decisao === INDEFERIDA);
  const observacao = config.texto(body.observacao, 'observação do parecer', 1000);
  const guiado = dados.guiado(doc);
  const e = guiado && decisao === DEFERIDA ? await exigirDocumentoAtual(doc, ctx, transaction) : null;
  const arquivo = e?.assinadoAtual ? e.assinado : null;
  if (workflow.sequencial(doc) && decisao === DEFERIDA && !e.inicial) fail(409, 'A via assinada pela chefia está indisponível.');
  const funcao = workflow.funcaoDiretoria(doc, ctx.alcance);
  const parecer = { decisao, justificativa, observacao, revisao: doc.revisao,
    usuarioId: req.user.id, usuario: req.user.nome, funcao, registradoEm: new Date(),
    ...(guiado && { revisaoDados: doc.revisao_dados, documentoInicialId: arquivo?.id, hashInicial: arquivo?.sha256 }) };
  await linhas(`UPDATE ${TABELA} SET parecer = $parecer, versao = versao + $incremento WHERE id = $id`,
    { id: doc.id, parecer: JSON.stringify(parecer), incremento: guiado ? 0 : 1 }, transaction);
  if (workflow.sequencial(doc)) {
    const deferida = decisao === DEFERIDA;
    await workflow.mover(doc, deferida ? workflow.METODOS : workflow.DIRETORIA, deferida ? AGUARDANDO : INDEFERIDA,
      'PARECER', deferida ? 'Parecer deferido. Solicitação encaminhada a Métodos Educativos.' : 'Solicitação indeferida.',
      req, transaction, { parecer, arquivo, motivo: justificativa, funcao });
    const destinatarios = deferida ? await avisos.signatarios(doc.id, transaction, ['METODOS'])
      : [await avisos.chefia(doc, transaction)];
    await avisos.notificar(doc, destinatarios, deferida ? 'METODOS_PENDENTE' : 'INDEFERIDA', doc.versao, transaction);
    return;
  }
  await auditar(doc, 'PARECER', 'Parecer administrativo registrado.', req, transaction,
    { parecer, parecerAnterior: doc.parecer, motivo: justificativa, funcao });
  if (decisao === INDEFERIDA && doc.parecer?.decisao !== INDEFERIDA) {
    await avisos.notificar(doc, [await avisos.chefia(doc, transaction)], 'INDEFERIDA', doc.versao, transaction);
  }
  if (guiado) {
    const situacao = await workflow.recalcular(doc.id, req, transaction);
    if (decisao === DEFERIDA && situacao !== AUTORIZADA) await avisos.notificar(doc, await avisos.signatarios(doc.id, transaction, ['METODOS', 'PRESIDENTE']),
      'ASSINATURA_PENDENTE', doc.versao, transaction);
  }
}

async function devolver(doc, body, req, transaction) {
  const motivo = config.texto(body.motivo, 'justificativa da devolução', 1000, true);
  const devolucao = { motivo, registradoEm: new Date(), usuario: req.user.nome, usuarioId: req.user.id };
  await workflow.invalidarConferencias(doc, req, transaction, ['METODOS', 'PRESIDENTE']);
  await linhas(`UPDATE ${TABELA} SET situacao = $situacao, finalizada_em = NULL, finalizador_id = NULL,
    versao_finalizacao = NULL, parecer = NULL, devolucao = $devolucao, versao = versao + 1 WHERE id = $id`,
  { id: doc.id, situacao: dados.DEVOLVIDA, devolucao: JSON.stringify(devolucao) }, transaction);
  await auditar(doc, 'DEVOLUCAO', 'Solicitação devolvida para correção.', req, transaction,
    { motivo, devolucao, parecerAnterior: doc.parecer, anterior: doc.situacao, atual: dados.DEVOLVIDA, finalizadaEm: doc.finalizada_em });
  await avisos.notificar(doc, [await avisos.chefia(doc, transaction)], 'DEVOLVIDA', doc.versao, transaction);
}

async function cancelar(doc, motivo, ctx, req, transaction, evento = 'CANCELADA', referencia = doc.versao) {
  await cadastro.alterarSituacao(doc, CANCELADA, transaction);
  await auditar(doc, 'CANCELAMENTO', 'Autorização cancelada.', req, transaction, { motivo, anterior: doc.situacao, atual: CANCELADA });
  const chefia = await avisos.chefia(doc, transaction);
  const assinantes = await avisos.signatarios(doc.id, transaction);
  const dirigentes = await avisos.dirigentes(ctx.config, false, transaction);
  const representantesLegados = doc.compartilhada ? [] : (doc.secoes ?? []).map((s) => s.responsavelId);
  await avisos.notificar(doc, [chefia, ...assinantes, ...dirigentes, ...representantesLegados], evento, referencia, transaction);
}

async function cancelarDaAtividade(atividadeId, motivo, req, transaction) {
  const docs = await linhas(`SELECT * FROM ${TABELA} WHERE atividade_id = $atividadeId AND situacao <> 'CANCELADA'
    ORDER BY id FOR UPDATE`, { atividadeId }, transaction);
  const ctx = { config: await config.ler(transaction) };
  for (const doc of docs) {
    await cancelar(doc, motivo, ctx, req, transaction, 'ATIVIDADE_CANCELADA', atividadeId);
    await auditar(doc, 'ATIVIDADE_CANCELADA', 'Autorização cancelada pelo cancelamento da atividade.', req, transaction, { atividadeId, motivo });
  }
}

async function operar(id, acao, body, req) {
  const acoes = ['duplicar', 'revisar', 'concordar', 'parecer', 'emitir', 'finalizar', 'conferir', 'autorizar', 'devolver',
    'cancelar', 'cancelar-atividade', 'preparar-assinatura', 'encaminhar', 'regularizar', 'devolver-para-ajustes'];
  if (!acoes.includes(acao)) fail(404, 'Ação não encontrada.');
  const resultado = await sequelize.transaction(async (transaction) => {
    const ctx = await cadastro.contexto(req.user, transaction);
    const doc = await cadastro.carregar(id, ctx, transaction, true);
    const aliasParecer = acao === 'parecer' && body.decisao === 'DEVOLVER_PARA_AJUSTES';
    const aliasDados = acao === 'devolver' && body.tipo === 'DADOS' && workflow.sequencial(doc);
    if (acao === 'devolver-para-ajustes' || aliasParecer || aliasDados) {
      const motivo = config.texto(body.motivo, 'motivo da devolução', 1000, true);
      const anterior = doc.devolucao;
      const revisao = aliasDados ? body.revisao ?? anterior?.revisaoAnterior ?? doc.revisao : body.revisao;
      if (doc.situacao === DEVOLVIDA_PARA_AJUSTES && ctx.alcance.conferir && anterior?.usuarioId === req.user.id
        && anterior.versaoOrigem === body.versao && anterior.revisaoAnterior === revisao && anterior.motivo === motivo) return doc.id;
      cadastro.exigir(doc, 'devolver-para-ajustes', body.versao);
      if (doc.revisao !== revisao) fail(409, 'A revisão da autorização mudou. Recarregue antes de continuar.');
      await workflow.devolverParaAjustes(doc, motivo, ctx, req, transaction);
      return doc.id;
    }
    if (acao === 'finalizar' && (doc.situacao === DEVOLVIDA_PARA_AJUSTES || body.ajustes !== undefined)) {
      const ajustes = config.texto(body.ajustes, 'descrição dos ajustes realizados', 1000, true);
      if (doc.revisao !== body.revisao) fail(409, 'A revisão da autorização mudou. Recarregue antes de continuar.');
      if (doc.reenvio_ajustes && doc.situacao !== CANCELADA && doc.finalizador_id === req.user.id
        && doc.versao_finalizacao === body.versao && doc.finalizada_em) {
        if (ajustes !== await revisoes.descricaoDoReenvio(doc, transaction)) fail(409, 'Esta revisão já foi reenviada com outra descrição.');
        return doc.id;
      }
      cadastro.exigir(doc, 'finalizar', body.versao);
      if (doc.situacao !== DEVOLVIDA_PARA_AJUSTES) fail(409, 'A autorização não está devolvida para ajustes.');
      await finalizar(doc, ctx, req, transaction, ajustes);
      return doc.id;
    }
    // A versão submetida identifica a finalização mesmo depois de outros eventos no fluxo.
    if (acao === 'finalizar' && doc.situacao !== CANCELADA
      && (dados.guiado(doc) ? doc.finalizada_em && body.versao === doc.versao_finalizacao
        : doc.numero && body.versao + 1 === doc.versao)
      && workflow.acoes({ ...doc, situacao: RASCUNHO }, ctx.user, ctx.alcance).finalizar) return doc.id;
    if (acao === 'finalizar' && workflow.sequencial(doc) && doc.finalizador_id === req.user.id
      && doc.versao_finalizacao === body.versao && doc.finalizada_em && ![CANCELADA, dados.DEVOLVIDA].includes(doc.situacao)) return doc.id;
    cadastro.exigir(doc, acao === 'cancelar-atividade' ? 'cancelar' : acao, body.versao);
    if (acao === 'cancelar-atividade') {
      if (!doc.compartilhada || doc.origem_id || doc.atividade_id || (await compartilhada.atual(compartilhada.familia(doc), transaction)).id !== doc.id) {
        fail(409, 'Use a autorização de origem vigente ou o cadastro da atividade vinculada.');
      }
      const filhas = await compartilhada.derivadas(compartilhada.familia(doc), transaction);
      if (!filhas.length) fail(409, 'A autorização não possui seções vinculadas.');
      const motivo = config.texto(body.motivo, 'motivo do cancelamento', 1000, true);
      for (const afetada of [doc, ...filhas].filter((a) => a.situacao !== CANCELADA)) {
        await cancelar(afetada, motivo, ctx, req, transaction, 'ATIVIDADE_CANCELADA', doc.id);
        await auditar(afetada, 'ATIVIDADE_CANCELADA', 'Atividade compartilhada cancelada.', req, transaction, { origemId: doc.id, motivo });
      }
      return doc.id;
    }
    if (acao === 'autorizar' || (acao === 'conferir' && body.conferida && !dados.guiado(doc))) {
      if (doc.origem_id) await compartilhada.exigirOrigem(doc, transaction);
      else if (doc.secoes.length) await compartilhada.exigirAtividadeAtual(doc, transaction);
    }
    if (acao === 'duplicar') return cadastro.copiar(doc, ctx, req, transaction);
    if (acao === 'revisar') {
      const motivo = config.texto(body.motivo, 'motivo da revisão', 1000, true);
      const [existente] = await linhas(`SELECT id FROM ${TABELA} WHERE anterior_id = $id`, { id: doc.id }, transaction);
      if (existente) fail(409, 'Já existe uma revisão vinculada a esta autorização.');
      if (doc.situacao !== CANCELADA) await cancelar(doc, motivo, ctx, req, transaction);
      const novo = await cadastro.copiar(doc, ctx, req, transaction, true);
      await auditar(doc, 'REVISAO_CRIADA', 'Documento substituto em elaboração.', req, transaction, { novo, motivo });
      await auditar({ id: novo }, 'REVISAO', 'Rascunho criado como revisão de documento anterior.', req, transaction,
        { anteriorId: doc.id, numeroAnterior: doc.numero, motivo });
      return novo;
    }
    if (acao === 'concordar') await cadastro.concordar(doc, req, transaction);
    if (acao === 'parecer') await registrarParecer(doc, body, ctx, req, transaction);
    if (acao === 'emitir') await emitir(doc, ctx, req, transaction);
    if (acao === 'finalizar') await finalizar(doc, ctx, req, transaction);
    if (acao === 'conferir') await conferir(doc, body, ctx, req, transaction);
    if (acao === 'preparar-assinatura') await prepararAssinatura(doc, body, ctx, req, transaction);
    if (acao === 'encaminhar' || acao === 'autorizar' && workflow.sequencial(doc)) {
      await concluirEtapa(doc, body, ctx, req, transaction, acao === 'autorizar');
    } else if (acao === 'autorizar') await autorizar(doc, body, req, transaction);
    if (acao === 'regularizar' || acao === 'devolver' && workflow.sequencial(doc)) {
      const e = workflow.evidencia(doc, await workflow.consultar(doc.id, transaction));
      await workflow.devolverSequencial(doc, body, req, transaction, e);
    } else if (acao === 'devolver') await devolver(doc, body, req, transaction);
    if (acao === 'cancelar') {
      const motivo = config.texto(body.motivo, 'motivo do cancelamento', 1000, true);
      await cancelar(doc, motivo, ctx, req, transaction);
      if (doc.compartilhada && !doc.origem_id) {
        for (const filha of await compartilhada.derivadas(compartilhada.familia(doc), transaction)) {
          await auditar(filha, 'ORIGEM_CANCELADA', 'A autorização de origem foi cancelada.', req, transaction, { origemId: doc.id, motivo });
          await avisos.notificar(filha, [await avisos.chefia(filha, transaction)], 'ORIGEM_CANCELADA', doc.id, transaction);
        }
      }
    }
    return doc.id;
  });
  return cadastro.detalhar(resultado, req.user);
}

module.exports = { baixar, baixarVersao, modificarPdf, operar, validarPdf, cancelarDaAtividade };
