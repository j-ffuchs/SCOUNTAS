const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createHash } = require('node:crypto');
const { PDFDocument } = require('pdf-lib');
const { sequelize, Usuario, Associado, Categoria, Ramo, Sessao } = require('../models');
const cadastro = require('../services/autorizacaoAtividadeService');
const documentos = require('../services/autorizacaoDocumentos');
const config = require('../services/autorizacaoConfiguracao');
const { diagnosticar } = require('../services/autorizacaoDiagnostico');
const { linhas } = require('../services/caixaDados');

const isolado = /^scountas_aae_teste_[a-z0-9]+$/.test(sequelize.config.database)
  && ['localhost', '127.0.0.1', '::1'].includes(sequelize.config.host);

test('Workflow guiado de autorizações no PostgreSQL', { skip: !isolado && 'Use um banco local vazio scountas_aae_teste_*.' }, async (t) => {
  t.after(() => sequelize.close());
  await sequelize.ensureDatabase();
  const [banco] = await linhas(`SELECT to_regclass('public."SESSAO"') AS tabela`);
  assert.equal(banco.tabela, null);
  await sequelize.sync();
  await require('../migrate')();
  await require('../services/migrarCaixas')();
  await require('../services/migracoesSql')('MIGRACAO_AUTORIZACOES', 2, [
    '010-autorizacoes-atividades.sql', '011-atividade-em-sede.sql', '012-modelos-autorizacao.sql',
    '013-autorizacoes-compartilhadas.sql', '014-workflow-autorizacoes.sql', '015-integridade-workflow-autorizacoes.sql',
  ]);
  if (process.env.TESTAR_PDF_WORKFLOW !== '1') {
    t.mock.method(require('../services/autorizacaoPdf'), 'gerar', async ({ doc, modelo }) => {
      const pdf = await PDFDocument.create();
      pdf.setSubject(`${doc.numero} · ${doc.versaoPadrao} · ${modelo}`);
      pdf.addPage();
      return { nome: `${doc.numero}${modelo === 'DETALHADO' ? '_Detalhada' : ''}.pdf`,
        conteudo: Buffer.from(await pdf.save()), tipo: 'application/pdf' };
    });
  }

  const categorias = new Map();
  for (const nome of ['Beneficiário', 'Chefe de Seção', 'Assistente', 'Dirigente']) {
    const [categoria] = await Categoria.findOrCreate({ where: { CAT_NOME: nome }, defaults: { CAT_DIRIGENTE: nome === 'Dirigente' } });
    categorias.set(nome, categoria.ID_CATEGORIA);
  }
  const ramo = await Ramo.create({ RAM_NOME: 'Escoteiro' });
  const novaSecao = async (nome) => (await Sessao.create({ SES_NOME: nome, SES_FK_RAMO: ramo.ID_RAMO })).ID_SESSAO;
  const secaoA = await novaSecao('Fênix');
  const secaoB = await novaSecao('Águia');
  async function pessoa(nome, categoria, sessaoId, comConta = false) {
    const associado = await Associado.create({ ASS_INSCRICAO_UEB: nome, ASS_NOME: nome, ASS_FK_SESSAO: sessaoId,
      ASS_FK_CATEGORIA: categorias.get(categoria) });
    const associadoId = associado.ID_ASSOCIADO;
    if (!comConta) return associadoId;
    const conta = await Usuario.create({ USU_LOGIN: nome, USU_NOME: nome, USU_PERFIL: 'ASSOCIADO', USU_FK_ASSOCIADO: associadoId });
    return { id: conta.ID_USUARIO, associadoId, nome, perfil: 'ASSOCIADO', sessaoId, categoria,
      dirigente: categoria === 'Dirigente', menus: [config.MENU] };
  }
  const chefe = await pessoa('Chefe da Fênix', 'Chefe de Seção', secaoA, true);
  const outraChefia = await pessoa('Chefe da Águia', 'Chefe de Seção', secaoB, true);
  const presidente = await pessoa('Diretora Presidente', 'Dirigente', secaoB, true);
  const metodos = await pessoa('Diretor de Métodos', 'Dirigente', secaoB, true);
  const dirigenteSemAtribuicao = await pessoa('Outro dirigente', 'Dirigente', secaoB, true);
  const jovem = await pessoa('Jovem da Fênix', 'Beneficiário', secaoA);
  const jovemB = await pessoa('Jovem da Águia', 'Beneficiário', secaoB);
  const assistente = await pessoa('Assistente', 'Assistente', secaoA);
  const conta = await Usuario.create({ USU_LOGIN: 'ADMIN', USU_NOME: 'Admin', USU_PERFIL: 'ADMIN' });
  const admin = { id: conta.ID_USUARIO, nome: conta.USU_NOME, perfil: 'ADMIN' };
  const req = (user = chefe) => ({ user, get: () => null });
  const valores = await config.ler();
  await config.salvar({ ...valores, presidente: { associadoId: presidente.associadoId },
    metodos: { associadoId: metodos.associadoId } }, req(admin));
  const sabado = new Date(config.hoje());
  sabado.setUTCDate(sabado.getUTCDate() + (6 - sabado.getUTCDay()) + 14);
  const dataInicial = sabado.toISOString().slice(0, 10);
  sabado.setUTCDate(sabado.getUTCDate() + 7);
  const dataCorrigida = sabado.toISOString().slice(0, 10);
  const minimo = { chefeId: chefe.associadoId, secaoId: secaoA };
  const base = { ...minimo, descricao: 'Dia de campo', dataInicio: dataInicial, dataFim: dataInicial,
    municipioId: 4202404, emSede: true, endereco: 'Rua da sede, 1', horaInicio: '14:30', horaFim: '17:30',
    transporte: 'Famílias', horarioDescritivo: 'Das 14h30 às 17h30', participantes: [jovem], assistentes: [assistente], secoes: [] };
  const migracao = await linhas(`INSERT INTO "AUTORIZACAOATIVIDADE"
    (secao_id, chefe_id, criador_id, numero, situacao, dados, emitida_em, fluxo_guiado)
    VALUES ($secao, $chefe, $usuario, 'LEGADO-ATIVO', 'AGUARDANDO_ASSINATURAS', $dados, clock_timestamp(), true),
           ($secao, $chefe, $usuario, 'LEGADO-CONCLUIDO', 'AUTORIZADA', $dados, clock_timestamp(), true) RETURNING id`,
  { secao: secaoA, chefe: chefe.associadoId, usuario: chefe.id, dados: JSON.stringify(base) });
  const [rascunhoLegado] = await linhas(`INSERT INTO "AUTORIZACAOATIVIDADE"
    (secao_id, chefe_id, criador_id, dados, fluxo_guiado) VALUES ($secao, $chefe, $usuario, $dados, false) RETURNING id`,
  { secao: secaoA, chefe: chefe.associadoId, usuario: chefe.id, dados: JSON.stringify(base) });
  const pdfLegado = await PDFDocument.create();
  pdfLegado.addPage();
  const conteudoLegado = Buffer.from(await pdfLegado.save());
  const hashLegado = createHash('sha256').update(conteudoLegado).digest('hex');
  const [rascunhoEmitido, jaEnviado] = await linhas(`INSERT INTO "AUTORIZACAOATIVIDADE"
    (secao_id, chefe_id, criador_id, numero, situacao, dados, emitida_em, fluxo_guiado)
    VALUES ($secao, $chefe, $usuario, 'RASCUNHO-EMITIDO', 'RASCUNHO', $dados, clock_timestamp(), true),
           ($secao, $chefe, $usuario, 'JA-ENVIADO', 'AGUARDANDO_PARECER', $dados, clock_timestamp(), true)
    RETURNING id`, { secao: secaoA, chefe: chefe.associadoId, usuario: chefe.id, dados: JSON.stringify(base) });
  await linhas(`UPDATE "AUTORIZACAOATIVIDADE" SET finalizada_em = clock_timestamp() WHERE id = $id`, { id: jaEnviado.id });
  await linhas(`INSERT INTO "AUTORIZACAOATIVIDADEDOCUMENTO"
    (autorizacao_id, tipo, nome, tamanho, sha256, conteudo, autor_id, modelo, modelo_versao, revisao_dados, versao_padrao)
    VALUES ($id, 'ORIGINAL', 'Padrão anterior.pdf', octet_length($bytes::bytea), $hash, $bytes, $usuario, 'PADRAO', 3, 1, 1)`,
  { id: rascunhoEmitido.id, bytes: conteudoLegado, hash: hashLegado, usuario: chefe.id });
  const viasLegadas = await linhas(`INSERT INTO "AUTORIZACAOATIVIDADEDOCUMENTO"
    (autorizacao_id, tipo, nome, tamanho, sha256, conteudo, autor_id)
    SELECT id, 'ASSINADO', 'Assinado legado.pdf', octet_length($bytes::bytea), $hash, $bytes, $usuario
    FROM "AUTORIZACAOATIVIDADE" WHERE id = ANY($ids::int[]) RETURNING id, autorizacao_id`,
  { ids: migracao.map((r) => r.id), bytes: conteudoLegado, hash: hashLegado, usuario: chefe.id });
  const viaAntiga = viasLegadas.find((p) => p.autorizacao_id === migracao[0].id);
  await linhas(`INSERT INTO "AUTORIZACAOATIVIDADESIGNATARIO"
    (autorizacao_id, papel, nome, funcao, documento_id, hash_conferido, conferido_em, conferente_id)
    VALUES ($id, 'CHEFE', $nome, 'Chefe de Seção', $via, $hash, clock_timestamp(), $conferente)`,
  { id: migracao[0].id, nome: chefe.nome, via: viaAntiga.id, hash: hashLegado, conferente: metodos.id });
  await require('../services/migrarAutorizacoes')();
  await require('../services/migrarAutorizacoes')();
  await linhas(`ALTER TABLE "AUTORIZACAOATIVIDADE" ALTER COLUMN etapa_fluxo DROP DEFAULT`);
  const operar = (doc, acao, campos = {}, user = chefe) => documentos.operar(doc.id, acao, { versao: doc.versao, ...campos }, req(user));
  const salvar = (doc, campos) => cadastro.gravar(doc.id, { ...doc, ...doc.selecao, ...campos }, req());
  const original = (doc) => doc.pdfs.find((p) => p.tipo === 'ORIGINAL');
  const assinado = (doc) => doc.pdfs.find((p) => p.tipo === 'ASSINADO');
  async function arquivoDeTeste(doc, marcador) {
    const arquivo = await documentos.baixar(doc.id, 'original', chefe);
    const pdf = await PDFDocument.load(arquivo.conteudo);
    // Simula arquivos distintos para os testes de conferência manual.
    pdf.setSubject(marcador);
    return Buffer.from(await pdf.save());
  }
  async function anexar(doc, rotulo, user = chefe, campos = {}) {
    const conteudo = campos.conteudo ?? await arquivoDeTeste(doc, rotulo);
    return documentos.modificarPdf(doc.id, { versao: doc.versao, confirmado: true, originalId: original(doc).id,
      nome: `${rotulo}.pdf`, tipo: 'application/pdf', conteudo, motivo: 'Nova via para conferência', ...campos }, req(user));
  }
  function conferir(doc, papel, user = metodos, resultado = true, observacao) {
    const arquivo = assinado(doc);
    return operar(doc, 'conferir', { papel, documentoId: arquivo.id, sha256: arquivo.sha256,
      conferida: resultado, confirmado: true, observacao }, user);
  }
  let doc;
  let primeiraVia;
  let primeiraAssinada;
  let enviada;
  let vinculada;

  await t.test('salva e reabre rascunho mínimo, valida escopo e preserva a seleção de pessoas e seções', async () => {
    doc = await cadastro.gravar(null, minimo, req());
    assert.equal(doc.situacao, 'RASCUNHO');
    assert.equal(doc.workflow.proximaAcao.codigo, 'DADOS');
    assert.equal(doc.workflow.proximaAcao.disponivel, true);
    assert.equal(doc.acoes.finalizar, false);
    await assert.rejects(cadastro.detalhar(doc.id, outraChefia), { status: 404 });
    await assert.rejects(operar(doc, 'emitir'), /Preencha/);
    await assert.rejects(operar(doc, 'parecer', { decisao: 'DEFERIDA' }, admin), { status: 403 });
    doc = await salvar(await cadastro.detalhar(doc.id, chefe), { ...base,
      secoes: [{ id: secaoB, responsavelId: outraChefia.id, participantes: [jovemB] }] });
    assert.deepEqual(doc.selecao.participantes, [jovem]);
    assert.deepEqual(doc.selecao.assistentes, [assistente]);
    assert.deepEqual(doc.selecao.secoes[0].participantes, [jovemB]);
    assert.equal(doc.workflow.proximaAcao.codigo, 'emitir');
    assert.equal(doc.acoes.finalizar, false);
    await assert.rejects(operar(doc, 'finalizar'), /Emita a autorização padrão/);
  });

  await t.test('emite o padrão em rascunho e gera o detalhado para consulta sem alterar o fluxo', async () => {
    doc = await operar(doc, 'emitir');
    assert.equal(doc.situacao, 'RASCUNHO');
    assert.equal(doc.workflow.proximaAcao.codigo, 'anexar');
    assert.equal(doc.acoes.finalizar, false);
    assert.equal(doc.workflow.finalizacao.podeEnviar, false);
    assert.deepEqual(doc.workflow.motivosAcoes.finalizar, []);
    assert.match(doc.workflow.finalizacao.motivo, /GOV.BR.*anexe o PDF assinado/);
    await assert.rejects(operar(doc, 'finalizar'), { status: 409, message: doc.workflow.finalizacao.motivo });
    assert.equal(doc.grupo.vinculadas.length, 1);
    primeiraVia = original(doc);
    assert.equal(primeiraVia.versaoPadrao, 1);
    const detalhado = await documentos.baixar(doc.id, 'detalhado', metodos);
    assert.match(detalhado.nome, /_Detalhada.pdf$/);
    assert.equal((await cadastro.detalhar(doc.id, chefe)).versao, doc.versao);
    assert.match((await documentos.baixar(doc.id, 'original', chefe)).conteudo.subarray(0, 8).toString(), /^%PDF/);
    await assert.rejects(anexar(doc, 'inválido', chefe, { conteudo: Buffer.from('%PDF-1.7') }), { status: 400 });
    await assert.rejects(anexar(doc, 'outro-original', chefe, { originalId: primeiraVia.id + 100 }), { status: 409 });
    const puro = await documentos.baixar(doc.id, 'original', chefe);
    await assert.rejects(anexar(doc, 'sem assinatura', chefe, { conteudo: puro.conteudo }), /PDF original/);
  });

  await t.test('anexa e substitui a via assinada em rascunho, liberando o envio antes de qualquer conferência', async () => {
    doc = await anexar(doc, 'assinatura inicial');
    primeiraAssinada = assinado(doc);
    assert.equal(primeiraAssinada.originalId, primeiraVia.id);
    assert.equal(doc.workflow.assinaturas.conferidas, 0);
    assert.equal(doc.workflow.proximaAcao.codigo, 'finalizar');
    assert.equal(doc.workflow.proximaAcao.disponivel, true);
    assert.equal(doc.workflow.finalizacao.podeEnviar, true);
    assert.equal(doc.workflow.etapaAtual, 'FINALIZACAO');
    assert.equal(doc.workflow.checklist.find((item) => item.codigo === 'ASSINADO').concluido, true);
    assert.equal(doc.workflow.checklist.some((item) => ['INICIAIS', 'TODAS'].includes(item.codigo)), false);
    assert.equal(doc.workflow.pendencias.length, 0);
    assert.equal((await cadastro.listar(chefe, { minhasPendencias: '1' })).find((a) => a.id === doc.id).proximaAcao,
      'Finalizar e Enviar para a Diretoria');
    await assert.rejects(conferir(doc, 'CHEFE', chefe), { status: 403 });
    await assert.rejects(conferir(doc, 'CHEFE'), { status: 403 });
    const comObservacao = await salvar(doc, { observacoes: 'Informação administrativa' });
    assert.equal(comObservacao.revisaoDados, doc.revisaoDados);
    assert.equal(comObservacao.workflow.finalizacao.podeEnviar, true);
    doc = await anexar(comObservacao, 'substituição inicial');
    assert.equal(doc.workflow.assinaturaInicial, false);
    assert.equal(assinado(doc).substituiId, primeiraAssinada.id);
    assert.ok(doc.versoesDocumentais.find((p) => p.id === primeiraAssinada.id).retiradoEm);
    assert.equal((await documentos.baixarVersao(doc.id, primeiraAssinada.id, chefe)).sha256, primeiraAssinada.sha256);
    await assert.rejects(documentos.baixarVersao(doc.id, primeiraAssinada.id, outraChefia), { status: 404 });
  });

  await t.test('muda a data, sinaliza a versão antiga e exige reemissão e anexo', async () => {
    const revisao = doc.revisaoDados;
    const alteracoes = { dataInicio: dataCorrigida, dataFim: dataCorrigida };
    await assert.rejects(salvar(doc, alteracoes), { status: 409, dadosPublicos: { codigo: 'CONFIRMAR_DESATUALIZACAO_PDF' } });
    doc = await salvar(doc, { ...alteracoes, confirmarDesatualizacao: true });
    assert.equal(doc.revisaoDados, revisao + 1);
    assert.equal(doc.workflow.documento.desatualizado, true);
    assert.equal(doc.workflow.assinaturaInicial, false);
    assert.equal(doc.acoes.finalizar, false);
    await assert.rejects(operar(doc, 'finalizar'), /Emita uma nova versão do documento/);
    doc = await operar(doc, 'emitir');
    assert.equal(original(doc).versaoPadrao, 2);
    assert.equal(assinado(doc), undefined);
    assert.equal(doc.acoes.finalizar, false);
    assert.equal(doc.workflow.finalizacao.podeEnviar, false);
    assert.equal(doc.versoesDocumentais.find((p) => p.id === primeiraVia.id).retiradoEm instanceof Date, true);
    doc = await anexar(doc, 'nova revisão assinada');
    assert.equal(doc.acoes.finalizar, true);
    assert.equal(doc.workflow.assinaturas.conferidas, 0);
  });

  await t.test('finalizações concorrentes geram uma única derivada e bloqueiam a edição', async () => {
    const resultados = await Promise.all([operar(doc, 'finalizar'), operar(doc, 'finalizar')]);
    enviada = resultados[0];
    assert.equal(enviada.situacao, 'AGUARDANDO_PARECER');
    assert.ok(enviada.finalizadaEm);
    assert.equal(enviada.finalizadorId, chefe.id);
    assert.equal(enviada.parecer, null);
    assert.equal(enviada.acoes.alterar, false);
    assert.equal(enviada.workflow.etapaAtual, 'PARECER');
    assert.equal(enviada.workflow.etapas.find(({ codigo }) => codigo === 'FINALIZACAO').estado, 'concluida');
    assert.equal(enviada.workflow.checklist.find(({ codigo }) => codigo === 'TODAS').concluido, false);
    assert.equal(enviada.workflow.proximaAcao.codigo, 'ENVIADA');
    assert.equal(enviada.workflow.proximaAcao.disponivel, false);
    for (const user of [admin, metodos, presidente]) {
      const detalhe = await cadastro.detalhar(doc.id, user);
      assert.equal(detalhe.workflow.proximaAcao.codigo, 'parecer');
      assert.equal(detalhe.workflow.proximaAcao.disponivel, true);
      assert.equal(detalhe.acoes.parecer, true);
    }
    assert.deepEqual(resultados[1].grupo.vinculadas, enviada.grupo.vinculadas);
    const [derivada] = enviada.grupo.vinculadas.filter((a) => a.tipo === 'DERIVADA');
    vinculada = await cadastro.detalhar(derivada.id, outraChefia);
    assert.equal(vinculada.situacao, 'RASCUNHO');
    assert.equal(vinculada.parecer, null);
    assert.deepEqual(vinculada.signatarios, []);
    assert.deepEqual(vinculada.pdfs, []);
    assert.equal(vinculada.origemId, enviada.id);
    assert.equal(vinculada.secaoId, secaoB);
    assert.equal(vinculada.chefeId, outraChefia.associadoId);
    assert.equal(vinculada.ramo, enviada.ramo);
    assert.deepEqual(vinculada.selecao.participantes, [jovemB]);
    assert.equal(vinculada.dataInicio, dataCorrigida);
    assert.deepEqual((await cadastro.historico(doc.id, chefe)).filter((h) => h.tipo === 'FINALIZACAO').length, 1);
    await assert.rejects(salvar(enviada, { descricao: 'Manipulação' }), { status: 403 });
    await assert.rejects(operar(enviada, 'parecer', { decisao: 'DEFERIDA' }, chefe), { status: 403 });
    await assert.rejects(operar(enviada, 'parecer', { decisao: 'DEFERIDA' }, dirigenteSemAtribuicao), { status: 403 });
    await assert.rejects(operar(enviada, 'autorizar', {}, admin), { status: 403 });
    assert.ok((await cadastro.listar(admin, { minhasPendencias: '1' })).some((a) => a.id === doc.id && a.proximaAcao === 'Registrar parecer'));
  });

  await t.test('devolve com justificativa, reabre a edição e aceita nova finalização sem duplicar vínculos', async () => {
    enviada = await conferir(enviada, 'CHEFE');
    await assert.rejects(operar(enviada, 'devolver', {}, metodos), { status: 400 });
    doc = await operar(enviada, 'devolver', { motivo: 'Confirme o telefone de emergência.' }, metodos);
    assert.equal(doc.situacao, 'DEVOLVIDA');
    assert.equal(doc.acoes.alterar, true);
    assert.equal(doc.acoes.parecer, false);
    assert.equal(doc.finalizadaEm, null);
    assert.equal(doc.workflow.assinaturaInicial, true);
    doc = await salvar(doc, { emergenciaTelefone: '4700000000' });
    doc = await operar(doc, 'finalizar');
    assert.equal(doc.situacao, 'AGUARDANDO_PARECER');
    assert.equal(doc.grupo.vinculadas.find((a) => a.tipo === 'DERIVADA').id, vinculada.id);
  });

  await t.test('deferimento aguarda as assinaturas, rejeição impede conclusão e a última conferência autoriza', async () => {
    doc = await operar(doc, 'parecer', { decisao: 'DEFERIDA', observacao: 'Aprovada pela diretoria.' }, metodos);
    assert.equal(doc.situacao, 'AGUARDANDO_ASSINATURAS');
    assert.equal(doc.parecer.revisaoDados, doc.revisaoDados);
    const antiga = assinado(doc);
    const bytesIniciais = (await documentos.baixar(doc.id, 'assinado', chefe)).conteudo;
    await assert.rejects(anexar(doc, 'mesma via', presidente, { conteudo: bytesIniciais }), /novo PDF/);
    doc = await anexar(doc, 'assinaturas restantes', presidente);
    assert.equal(assinado(doc).originalId, antiga.originalId);
    assert.equal(doc.situacao, 'AGUARDANDO_CONFERENCIA');
    assert.equal(doc.workflow.assinaturas.conferidas, 0);
    await assert.rejects(conferir(doc, 'PRESIDENTE', presidente), { status: 409 });
    await assert.rejects(conferir(doc, 'CHEFE', metodos, false), { status: 400 });
    doc = await conferir(doc, 'CHEFE', metodos, false, 'A assinatura não pertence à chefia.');
    assert.equal(doc.situacao, 'AGUARDANDO_ASSINATURAS');
    assert.equal(doc.workflow.proximaAcao.codigo, 'anexar');
    assert.equal(doc.signatarios[0].rejeicao.motivo, 'A assinatura não pertence à chefia.');
    doc = await anexar(doc, 'via final corrigida', presidente);
    doc = await conferir(doc, 'CHEFE');
    doc = await conferir(doc, 'METODOS');
    assert.equal(doc.situacao, 'AGUARDANDO_CONFERENCIA');
    assert.equal(doc.autorizadaEm, null);
    await assert.rejects(conferir(doc, 'PRESIDENTE'), { status: 403 });
    doc = await conferir(doc, 'PRESIDENTE', admin);
    assert.equal(doc.situacao, 'AUTORIZADA');
    assert.ok(doc.autorizadaEm);
    assert.ok(doc.signatarios.every((s) => s.conferida && s.documentoId === assinado(doc).id && s.hashConferido === assinado(doc).sha256));
    assert.equal(doc.workflow.proximaAcao.codigo, 'CONCLUIDA');
    assert.match(doc.workflow.proximaAcao.titulo, /Atividade autorizada/);
    assert.equal(doc.grupo.regularizada, false);
    const historico = await cadastro.historico(doc.id, chefe);
    for (const evento of ['CONFERENCIAS_INVALIDADAS', 'PDF_SUBSTITUIDO', 'PDF_DESATUALIZADO',
      'DEVOLUCAO', 'ASSINATURA_REJEITADA', 'PARECER', 'AUTORIZACAO']) assert.ok(historico.some((h) => h.tipo === evento), evento);
    const eventos = await linhas(`SELECT "NTC_DADOS"->>'situacao' AS evento FROM "NOTIFICACAO_CREDITO"
      WHERE ("NTC_DADOS"->>'autorizacaoId')::int = $id`, { id: doc.id });
    for (const evento of ['PDF_EMITIDO', 'AGUARDANDO_PARECER', 'DEVOLVIDA', 'ASSINATURA_PENDENTE', 'ASSINATURA_REJEITADA', 'AUTORIZADA']) {
      assert.ok(eventos.some((r) => r.evento === evento), evento);
    }
  });

  await t.test('envia sem seção participante ou PDF detalhado e autoriza quando o deferimento vem por último', async () => {
    let outra = await cadastro.gravar(null, base, req());
    outra = await operar(outra, 'emitir');
    outra = await anexar(outra, 'via de envio');
    outra = await operar(outra, 'finalizar');
    assert.equal(outra.situacao, 'AGUARDANDO_PARECER');
    assert.equal(outra.grupo.vinculadas.length, 1);
    assert.equal(outra.workflow.assinaturas.conferidas, 0);
    await assert.rejects(anexar(outra, 'troca antes do parecer pela chefia'), { status: 403 });
    const inicial = assinado(outra);
    outra = await anexar(outra, 'via assinada pela diretoria', presidente);
    assert.equal(assinado(outra).substituiId, inicial.id);
    assert.equal(assinado(outra).originalId, inicial.originalId);
    outra = await conferir(outra, 'CHEFE');
    outra = await conferir(outra, 'METODOS');
    outra = await conferir(outra, 'PRESIDENTE', presidente);
    assert.equal(outra.situacao, 'AGUARDANDO_PARECER');
    assert.equal(outra.autorizadaEm, null);
    assert.equal(outra.workflow.assinaturas.conferidas, 3);
    outra = await operar(outra, 'parecer', { decisao: 'DEFERIDA' }, admin);
    assert.equal(outra.situacao, 'AUTORIZADA');
    assert.ok(outra.autorizadaEm);
  });

  await t.test('indeferimento exige justificativa, e cancelamento permanece terminal', async () => {
    let outra = await cadastro.gravar(null, base, req());
    outra = await operar(outra, 'emitir');
    outra = await anexar(outra, 'segunda solicitação');
    outra = await operar(outra, 'finalizar');
    await assert.rejects(operar(outra, 'parecer', { decisao: 'INDEFERIDA' }, admin), { status: 400 });
    outra = await operar(outra, 'parecer', { decisao: 'INDEFERIDA', justificativa: 'Justificativa registrada' }, admin);
    assert.equal(outra.situacao, 'INDEFERIDA');
    await assert.rejects(operar(outra, 'parecer', { decisao: 'DEFERIDA' }, admin), { status: 403 });
    await assert.rejects(conferir(outra, 'CHEFE', admin), { status: 403 });
    outra = await operar(outra, 'cancelar', { motivo: 'Atividade encerrada' }, admin);
    assert.equal(outra.situacao, 'CANCELADA');
    await assert.rejects(operar(outra, 'finalizar', {}, admin), { status: 403 });
    await assert.rejects(operar(outra, 'autorizar', {}, admin), { status: 403 });
  });

  await t.test('diagnóstico lista inconsistências legadas sem alterar as evidências', async () => {
    const [legado] = await linhas(`INSERT INTO "AUTORIZACAOATIVIDADE"
      (secao_id, chefe_id, criador_id, numero, situacao, dados, emitida_em, fluxo_guiado)
      VALUES ($secao, $chefe, $usuario, 'LEGADO-INCONSISTENTE', 'AUTORIZADA', '{}', clock_timestamp(), NULL) RETURNING id`,
    { secao: secaoA, chefe: chefe.associadoId, usuario: admin.id });
    const relatorio = await diagnosticar();
    const problema = relatorio.ocorrencias.find((r) => r.id === legado.id);
    assert.ok(problema.motivos.includes('AUTORIZADA_SEM_PARECER_DEFERIDO'));
    const antigo = await cadastro.detalhar(legado.id, admin);
    assert.equal(antigo.situacao, 'AUTORIZADA');
    assert.equal(antigo.parecer, null);
    assert.equal(antigo.fluxoGuiado, false);
    assert.equal(antigo.versao, 1);
  });

  await t.test('rotas do fluxo guiado verificam sessão, permissões e vínculo do anexo', async (rotas) => {
    const { app } = require('../index');
    const { allowedOrigin } = require('../middleware/originCheck');
    const { createSession, cookieName } = require('../services/sessionService');
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    rotas.after(() => new Promise((resolve) => server.close(resolve)));
    const raiz = `http://127.0.0.1:${server.address().port}/api/autorizacoes-atividades`;
    const cookies = new Map();
    for (const user of [chefe, admin, outraChefia]) {
      const { token } = await createSession(await Usuario.findByPk(user.id), { get: () => '' });
      cookies.set(user.id, `${cookieName()}=${token}`);
    }
    const chamar = (path, user, { headers = {}, ...args } = {}) => fetch(raiz + path, {
      ...args, headers: { origin: allowedOrigin(), ...(user && { cookie: cookies.get(user.id) }), ...headers },
    });
    assert.equal((await chamar('/diagnostico')).status, 401);
    assert.equal((await chamar('/diagnostico', chefe)).status, 403);
    const diagnostico = await chamar('/diagnostico', admin);
    assert.equal(diagnostico.status, 200);
    assert.ok((await diagnostico.json()).comInconsistencias > 0);
    const nova = await chamar('', chefe, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(base) });
    assert.equal(nova.status, 201);
    let criada = await nova.json();
    assert.equal(criada.workflow.proximaAcao.codigo, 'emitir');
    const rotaHistorico = `/${criada.id}/historico`;
    assert.equal((await chamar(rotaHistorico)).status, 401);
    assert.equal((await chamar(rotaHistorico, outraChefia)).status, 404);
    const semHistorico = await chamar(`/${rascunhoLegado.id}/historico`, chefe);
    assert.equal(semHistorico.status, 200);
    assert.deepEqual(await semHistorico.json(), []);
    const eventosIniciais = await (await chamar(rotaHistorico, chefe)).json();
    const criacao = eventosIniciais.find((evento) => evento.tipo === 'CRIACAO');
    assert.equal(criacao.usuario, chefe.nome);
    assert.equal(criacao.usuarioId, chefe.id);
    const emitida = await chamar(`/${criada.id}/acoes/emitir`, chefe,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ versao: criada.versao }) });
    assert.equal(emitida.status, 200);
    criada = await emitida.json();
    const arquivo = original(criada);
    assert.equal((await chamar(`/${criada.id}/pdf/versao/${arquivo.id}`, outraChefia)).status, 404);
    const resposta = await chamar(`/${criada.id}/pdf/assinado?originalId=${arquivo.id}&versao=${criada.versao}&confirmado=1`, chefe, {
      method: 'POST', headers: { 'Content-Type': 'application/pdf', 'X-Nome-Arquivo': 'Teste.pdf' },
      body: await arquivoDeTeste(criada, 'Anexo HTTP'),
    });
    assert.equal(resposta.status, 200);
    assert.equal(assinado(await resposta.json()).originalId, arquivo.id);
    const eventos = await (await chamar(rotaHistorico, chefe)).json();
    assert.ok(eventos.some((evento) => evento.tipo === 'PDF_GERADO'));
    assert.ok(eventos.some((evento) => evento.tipo === 'PDF_ANEXADO'));

    // Um registro inserido depois pode representar um acontecimento anterior.
    const amostra = await linhas(`INSERT INTO "AUDITORIA" ("AUD_ACAO", "AUD_DADOS", "createdAt")
      SELECT 'autorizacao_atividade', $dados, data FROM (VALUES
        (TIMESTAMPTZ '2000-01-02 12:00:00+00'), (TIMESTAMPTZ '2000-01-01 12:00:00+00'),
        (TIMESTAMPTZ '2000-01-02 12:00:00+00')) AS eventos(data)
      RETURNING "ID_AUDITORIA" AS id`, { dados: JSON.stringify({ autorizacaoId: String(criada.id), tipo: 'LEGADO' }) });
    const legado = (await (await chamar(rotaHistorico, chefe)).json()).filter((evento) => evento.tipo === 'LEGADO');
    assert.deepEqual(legado.map((evento) => evento.id), [amostra[2].id, amostra[0].id, amostra[1].id]);
    assert.deepEqual(legado.map((evento) => evento.data), [
      '2000-01-02T12:00:00.000Z', '2000-01-02T12:00:00.000Z', '2000-01-01T12:00:00.000Z',
    ]);
    assert.ok(legado.every((evento) => evento.usuario === undefined && evento.funcao === undefined));

    await linhas(`ALTER TABLE "AUTORIZACAOATIVIDADE" ALTER COLUMN etapa_fluxo SET DEFAULT 'ELABORACAO'`);
    const json = (body) => ({ method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
    const novaSequencial = await (await chamar('', chefe, json(base))).json();
    assert.equal(novaSequencial.workflow.sequencial, true);
    const sequencialEmitida = await (await chamar(`/${novaSequencial.id}/acoes/emitir`, chefe, json({ versao: novaSequencial.versao }))).json();
    const baseId = sequencialEmitida.workflow.documento.baseAssinaturaId;
    const preparada = await (await chamar(`/${novaSequencial.id}/acoes/preparar-assinatura`, chefe,
      json({ versao: sequencialEmitida.versao, documentoId: baseId }))).json();
    const url = `/${novaSequencial.id}/pdf/assinado?originalId=${baseId}&baseId=${baseId}&versao=${preparada.versao}`;
    const pacote = { method: 'POST', headers: { 'Content-Type': 'application/pdf', 'X-Nome-Arquivo': 'Seq.pdf' },
      body: await arquivoDeTeste(preparada, 'Anexo sequencial HTTP') };
    assert.equal((await chamar(`${url}&confirmado=1`, chefe, pacote)).status, 400);
    const aceita = await chamar(`${url}&confirmado=1&assinaturaPropria=1&integridadeConfirmada=1`, chefe, pacote);
    assert.equal(aceita.status, 200);
    const assinada = await aceita.json();
    assert.equal(assinada.workflow.finalizacao.podeEnviar, true);
    assert.equal(assinada.parecer, null);
    const rota = `/${assinada.id}`;
    const alterar = (campos) => chamar(rota, chefe, { ...json({
      ...assinada, ...assinada.selecao, ...campos,
    }), method: 'PUT' });
    const recusada = await alterar({ local: 'Novo local' });
    assert.equal(recusada.status, 409);
    assert.equal((await recusada.json()).codigo, 'CONFIRMAR_DESATUALIZACAO_PDF');
    const intacta = await (await chamar(rota, chefe)).json();
    assert.equal(intacta.versao, assinada.versao);
    assert.equal(intacta.workflow.documento.vigenteId, assinado(assinada).id);
    const alterada = await (await alterar({ local: 'Novo local', confirmarDesatualizacao: true })).json();
    assert.equal(alterada.revisaoDados, assinada.revisaoDados + 1);
    assert.equal(alterada.workflow.documento.situacao, 'DESATUALIZADO');
    assert.equal(alterada.workflow.documento.vigenteId, undefined);
    assert.equal(alterada.workflow.assinaturas.declaradas, 0);
    assert.equal(alterada.versoesDocumentais.find((p) => p.id === assinado(assinada).id).vigente, false);
    assert.equal((await chamar(`${rota}/pdf/versao/${assinado(assinada).id}`, chefe)).status, 200);
    assert.equal((await chamar(`${rota}/pdf/assinado`, chefe)).status, 409);
    const envio = await chamar(`${rota}/acoes/finalizar`, chefe, json({ versao: alterada.versao }));
    assert.equal(envio.status, 409);
    assert.match((await envio.json()).message, /Emita uma nova versão do documento/);

    const enviada = await cadastro.gravar(null, base, req());
    const paraAnalise = await operar(enviada, 'emitir');
    const docBaseId = paraAnalise.workflow.documento.baseAssinaturaId;
    const paraAssinar = await operar(paraAnalise, 'preparar-assinatura', { documentoId: docBaseId });
    const comAssinatura = await anexar(paraAssinar, 'Assinatura para devolução HTTP', chefe,
      { baseId: docBaseId, assinaturaPropria: true, integridadeConfirmada: true });
    const submetida = await operar(comAssinatura, 'finalizar');
    const acao = `/${submetida.id}/acoes/parecer`;
    const devolucao = { versao: submetida.versao, revisao: submetida.revisao,
      decisao: 'DEVOLVER_PARA_AJUSTES', motivo: 'Completar endereço no formulário.' };
    assert.equal((await chamar(acao, null, json(devolucao))).status, 401);
    assert.equal((await chamar(acao, outraChefia, json(devolucao))).status, 404);
    assert.equal((await chamar(acao, chefe, json(devolucao))).status, 403);
    assert.equal((await chamar(acao, admin, json(devolucao))).status, 200);
    const pendencias = await chamar('/pendencias-ajustes', chefe);
    assert.equal(pendencias.status, 200);
    assert.deepEqual(await pendencias.json(), { devolvidas: 1, reenviadas: 0 });
  });

  await linhas(`ALTER TABLE "AUTORIZACAOATIVIDADE" ALTER COLUMN etapa_fluxo SET DEFAULT 'ELABORACAO'`);
  const criar = (campos = {}) => cadastro.gravar(null, { ...base, ...campos }, req());
  const preparar = (doc, user) => operar(doc, 'preparar-assinatura', { documentoId: doc.workflow.documento.baseAssinaturaId }, user);
  const upload = (doc, rotulo, user, campos = {}) => anexar(doc, rotulo, user, {
    baseId: doc.workflow.documento.baseAssinaturaId, assinaturaPropria: true, integridadeConfirmada: true, ...campos,
  });
  const concluir = (doc, user, acao, conferenciaFinal = true) => operar(doc, acao, {
    documentoId: assinado(doc)?.id, sha256: assinado(doc)?.sha256, conferenciaFinal,
  }, user);
  const enviar = async (rascunho, rotulo) => {
    const emitida = await operar(rascunho, 'emitir');
    const preparada = await preparar(emitida, chefe);
    const anexada = await upload(preparada, rotulo, chefe);
    return operar(anexada, 'finalizar', rascunho.situacao === 'DEVOLVIDA_PARA_AJUSTES'
      ? { revisao: anexada.revisao, ajustes: rotulo } : {});
  };
  const deferir = (doc) => operar(doc, 'parecer', { decisao: 'DEFERIDA' }, admin);

  await t.test('identifica o cargo preenchido que ainda precisa de uma conta ativa', async () => {
    const rascunho = await criar();
    const contaMetodos = await Usuario.findByPk(metodos.id);
    await contaMetodos.update({ USU_ATIVO: false });
    try {
      const bloqueada = await cadastro.detalhar(rascunho.id, chefe);
      assert.deepEqual(bloqueada.workflow.pendencias.filter((item) => item.codigo === 'DIRETORIA').map((item) => item.descricao), [
        'O dirigente vinculado ao cargo de Diretor de Métodos Educativos precisa de uma conta ativa. Peça que entre no SCOUNTAS com a inscrição UEB e defina a senha se for o primeiro acesso.',
      ]);
      assert.equal(bloqueada.acoes.emitir, false);
      await assert.rejects(operar(bloqueada, 'emitir'), /Métodos Educativos precisa de uma conta ativa/);
    } finally {
      await contaMetodos.update({ USU_ATIVO: true });
    }
    const liberada = await cadastro.detalhar(rascunho.id, chefe);
    assert.equal(liberada.acoes.emitir, true);
  });

  await t.test('migração repetível sinaliza fluxo antigo inconclusivo e preserva situação da concluída', async () => {
    const antigo = await cadastro.detalhar(migracao[0].id, admin);
    const finalizado = await cadastro.detalhar(migracao[1].id, admin);
    const rascunho = await cadastro.detalhar(rascunhoLegado.id, chefe);
    assert.equal(rascunho.workflow.sequencial, true);
    assert.equal(rascunho.workflow.etapaAtual, 'ELABORACAO');
    assert.deepEqual(rascunho.workflow.inicioEtapa, rascunho.criadaEm);
    assert.equal(antigo.workflow.etapaAtual, 'REVISAO_ADMINISTRATIVA');
    assert.equal(antigo.workflow.inicioEtapa, null);
    assert.equal(finalizado.situacao, 'AUTORIZADA');
    assert.equal(finalizado.autorizadorId, null);
    assert.equal(finalizado.versoesDocumentais[0].definitivo, true);
    assert.equal(finalizado.versoesDocumentais[0].declaracao, null);
    assert.equal(antigo.signatarios[0].hashConferido, hashLegado);
    assert.deepEqual((await documentos.baixarVersao(antigo.id, viaAntiga.id, admin)).conteudo, conteudoLegado);
    assert.ok((await diagnosticar()).ocorrencias.find((r) => r.id === antigo.id).motivos.includes('TRAMITACAO_ANTERIOR_REQUER_REVISAO'));
    await assert.rejects(operar(antigo, 'regularizar', { motivo: 'Revisão das evidências' }), { status: 403 });
    const revisada = await operar(antigo, 'regularizar', { motivo: 'Revisão das evidências' }, admin);
    assert.equal(revisada.situacao, 'DEVOLVIDA');
    assert.equal(revisada.workflow.etapaAtual, 'ELABORACAO');
    assert.equal(revisada.revisaoDados, antigo.revisaoDados + 1);
    assert.equal(revisada.versoesDocumentais[0].vigente, false);
    assert.ok((await cadastro.historico(antigo.id, admin)).some((item) => item.tipo === 'CONFERENCIAS_INVALIDADAS'));
  });

  await t.test('recupera só o rascunho guiado emitido e mantém intacto o PDF arquivado', async () => {
    const recuperada = await cadastro.detalhar(rascunhoEmitido.id, chefe);
    const enviada = await cadastro.detalhar(jaEnviado.id, chefe);
    assert.equal(recuperada.workflow.etapaAtual, 'ELABORACAO');
    assert.equal(recuperada.acoes.alterar, true);
    assert.equal(recuperada.acoes.finalizar, false);
    assert.equal(recuperada.parecer, null);
    assert.equal(recuperada.versoesDocumentais[0].sha256, hashLegado);
    assert.deepEqual((await documentos.baixarVersao(recuperada.id, recuperada.versoesDocumentais[0].id, chefe)).conteudo, conteudoLegado);
    assert.equal((await cadastro.historico(recuperada.id, chefe)).filter((a) => a.tipo === 'ELABORACAO_RECUPERADA').length, 1);
    assert.equal(enviada.situacao, 'AGUARDANDO_PARECER');
    assert.equal(enviada.acoes.alterar, false);
  });

  await t.test('salvar sem mudanças preserva a via e mudar a seleção exige reemissão', async () => {
    let individual = await criar();
    await documentos.baixar(individual.id, 'detalhado', chefe);
    await assert.rejects(operar(individual, 'finalizar'), /Emita a autorização padrão/);
    individual = await operar(individual, 'emitir');
    assert.equal(individual.acoes.alterar, true);
    assert.equal(individual.situacao, 'RASCUNHO');
    assert.equal(individual.parecer, null);
    const igual = await salvar(individual, {});
    assert.equal(igual.versao, individual.versao);
    assert.equal(igual.revisaoDados, individual.revisaoDados);
    assert.equal(igual.workflow.documento.vigenteId, original(individual).id);
    const alterada = await salvar(igual, { participantes: [], somenteAdultos: true });
    assert.equal(alterada.workflow.documento.situacao, 'DESATUALIZADO');
    assert.equal(alterada.revisaoDados, igual.revisaoDados + 1);
    await assert.rejects(operar(alterada, 'finalizar'), { status: 409 });
    const reemitida = await operar(alterada, 'emitir');
    assert.equal(reemitida.situacao, 'RASCUNHO');
    assert.equal(reemitida.workflow.documento.situacao, 'ATUALIZADO');
    assert.equal(original(reemitida).versaoPadrao, 2);
    assert.equal(reemitida.acoes.finalizar, false);
  });

  await t.test('fluxo sequencial completa quatro versões com conferências preservadas e pendências por função', async () => {
    let individual = await operar(await criar(), 'emitir');
    assert.equal(individual.acoes.finalizar, false);
    await assert.rejects(operar(individual, 'finalizar'), { status: 409 });
    await assert.rejects(upload(individual, 'Sem baixar', chefe), { status: 409 });
    await assert.rejects(preparar(individual, admin), { status: 403 });
    individual = await preparar(individual, chefe);
    await assert.rejects(upload(individual, 'Sem confirmação de conteúdo', chefe, { integridadeConfirmada: false }), { status: 400 });
    const arquivoErrado = await PDFDocument.create();
    arquivoErrado.addPage(); arquivoErrado.addPage();
    await assert.rejects(upload(individual, 'Páginas alteradas', chefe, { conteudo: Buffer.from(await arquivoErrado.save()) }), /quantidade de páginas/);
    const bytes = await arquivoDeTeste(individual, 'Assinatura da chefia');
    const paralelas = await Promise.allSettled([upload(individual, 'Chefia A', chefe, { conteudo: bytes }), upload(individual, 'Chefia B', chefe, { conteudo: bytes })]);
    assert.equal(paralelas.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal(paralelas.find((r) => r.status === 'rejected').reason.status, 409);
    individual = paralelas.find((r) => r.status === 'fulfilled').value;
    const [viaA, viaB] = await Promise.all([operar(individual, 'finalizar'), operar(individual, 'finalizar')]);
    assert.equal(viaA.versao, viaB.versao);
    individual = viaA;
    await assert.rejects(salvar(individual, { descricao: 'Alteração indevida' }), { status: 403 });
    assert.equal(individual.workflow.etapaAtual, 'ANALISE_DIRETORIA');
    assert.equal(individual.workflow.parecer, 'PENDENTE');
    assert.ok((await cadastro.listar(metodos, { minhasPendencias: '1', etapa: 'ANALISE_DIRETORIA' })).some((d) => d.id === individual.id));
    await assert.rejects(conferir(individual, 'CHEFE', metodos), { status: 403 });
    individual = await deferir(individual);
    const pdfChefia = assinado(individual);
    assert.equal(individual.workflow.situacao, 'EM_TRAMITACAO');
    assert.equal(individual.workflow.etapaAtual, 'ASSINATURA_METODOS');
    assert.equal(individual.autorizadaEm, null);
    for (const semVez of [admin, presidente, dirigenteSemAtribuicao]) {
      await assert.rejects(conferir(individual, 'CHEFE', semVez), { status: 403 });
    }
    await assert.rejects(preparar(individual, metodos), { status: 409 });
    const porEtapa = { etapa: 'ASSINATURA_METODOS', parecer: 'DEFERIDA', situacao: 'EM_TRAMITACAO' };
    assert.ok((await cadastro.listar(metodos, { ...porEtapa, minhasPendencias: '1' })).some((d) => d.id === individual.id));
    assert.ok(!(await cadastro.listar(presidente, { ...porEtapa, minhasPendencias: '1' })).some((d) => d.id === individual.id));
    individual = await conferir(individual, 'CHEFE', metodos, true, 'Via examinada por Métodos');
    await assert.rejects(conferir(individual, 'METODOS', metodos), { status: 403 });
    individual = await preparar(individual, metodos);
    await assert.rejects(upload(individual, 'Base antiga', metodos, { baseId: original(individual).id }), { status: 409 });
    individual = await upload(individual, 'Via de Métodos', metodos);
    const pdfMetodos = assinado(individual);
    assert.equal(individual.signatarios.find((s) => s.papel === 'CHEFE').documentoId, pdfChefia.id);
    assert.equal(individual.signatarios.find((s) => s.papel === 'CHEFE').conferida, true);
    individual = await concluir(individual, metodos, 'encaminhar');
    assert.equal(individual.workflow.etapaAtual, 'ASSINATURA_PRESIDENCIA');
    await assert.rejects(concluir(individual, presidente, 'autorizar'), { status: 409 });
    individual = await conferir(individual, 'METODOS', presidente);
    individual = await preparar(individual, presidente);
    individual = await upload(individual, 'Via da Presidência', presidente);
    await assert.rejects(concluir(individual, presidente, 'autorizar', false), { status: 409 });
    individual = await concluir(individual, presidente, 'autorizar');
    assert.equal(individual.situacao, 'AUTORIZADA');
    assert.equal(individual.autorizadorId, presidente.id);
    assert.equal(individual.signatarios.find((s) => s.papel === 'METODOS').documentoId, pdfMetodos.id);
    assert.equal(individual.signatarios.find((s) => s.papel === 'PRESIDENTE').situacao, 'Assinatura autoconfirmada');
    assert.equal(individual.signatarios.find((s) => s.papel === 'PRESIDENTE').conferida, false);
    assert.deepEqual(individual.versoesDocumentais.map((p) => p.versaoDocumento), [4, 3, 2, 1]);
    assert.equal(individual.versoesDocumentais.filter((p) => p.definitivo).length, 1);
    assert.equal((await documentos.baixarVersao(individual.id, pdfChefia.id, chefe)).id, pdfChefia.id);
    await assert.rejects(upload(individual, 'Após conclusão', presidente), { status: 403 });
    const historico = await cadastro.historico(individual.id, chefe);
    assert.equal(historico.filter((evento) => evento.tipo === 'PDF_RECUSADO').length, 1);
    assert.equal(historico.filter((evento) => evento.tipo === 'AUTORIZACAO').length, 1);
    assert.equal(historico.filter((evento) => evento.tipo === 'FINALIZACAO').length, 1);
    const notificacoes = await linhas(`SELECT "NTC_FK_USUARIO" AS usuario, "NTC_DADOS"->>'situacao' AS evento
      FROM "NOTIFICACAO_CREDITO" WHERE "NTC_DADOS"->>'autorizacaoId' = $id`, { id: String(individual.id) });
    assert.deepEqual(notificacoes.filter((n) => n.evento === 'METODOS_PENDENTE').map((n) => n.usuario), [metodos.id]);
    assert.deepEqual(notificacoes.filter((n) => n.evento === 'PRESIDENCIA_PENDENTE').map((n) => n.usuario), [presidente.id]);
  });

  await t.test('devolução documental refaz Métodos e mantém parecer e conferência da chefia', async () => {
    let doc = await deferir(await enviar(await criar(), 'Chefia para correção'));
    doc = await conferir(doc, 'CHEFE', metodos);
    const idChefia = assinado(doc).id;
    doc = await preparar(doc, metodos);
    doc = await upload(doc, 'Métodos a corrigir', metodos);
    doc = await concluir(doc, metodos, 'encaminhar');
    doc = await conferir(doc, 'METODOS', presidente, false, 'Assinatura de Métodos ilegível');
    assert.equal(doc.workflow.situacao, 'DEVOLVIDA_PARA_CORRECAO');
    assert.equal(doc.workflow.etapaAtual, 'ASSINATURA_METODOS');
    assert.equal(doc.workflow.parecer, 'DEFERIDA');
    assert.equal(assinado(doc).id, idChefia);
    assert.equal(doc.signatarios.find((s) => s.papel === 'CHEFE').conferida, true);
    assert.equal(doc.workflow.proximaAcao.codigo, 'preparar-assinatura');
    await assert.rejects(salvar(doc, { descricao: 'Troca de atividade' }), { status: 403 });
    doc = await preparar(doc, metodos);
    doc = await upload(doc, 'Métodos corrigido', metodos);
    doc = await concluir(doc, metodos, 'encaminhar');
    assert.equal(doc.workflow.etapaAtual, 'ASSINATURA_PRESIDENCIA');
    assert.equal(doc.workflow.proximaAcao.codigo, 'conferir');
  });

  await t.test('correção dos dados reemite original e volta à análise; indeferimento encerra', async () => {
    let doc = await deferir(await enviar(await criar(), 'Chefia inicial'));
    doc = await conferir(doc, 'CHEFE', metodos);
    const revisao = doc.revisaoDados;
    doc = await operar(doc, 'devolver', { tipo: 'DADOS', motivo: 'Corrigir o local da atividade' }, metodos);
    assert.equal(doc.workflow.parecer, 'PENDENTE');
    assert.equal(doc.revisaoDados, revisao + 1);
    assert.equal(doc.pdfs.length, 0);
    assert.equal(doc.situacao, 'DEVOLVIDA_PARA_AJUSTES');
    doc = await salvar(doc, { endereco: 'Novo endereço, 5' });
    doc = await enviar(doc, 'Chefia corrigida');
    assert.equal(doc.workflow.etapaAtual, 'ANALISE_DIRETORIA');
    await assert.rejects(operar(doc, 'parecer', { decisao: 'INDEFERIDA' }, admin), { status: 400 });
    doc = await operar(doc, 'parecer', { decisao: 'INDEFERIDA', justificativa: 'Local sem estrutura suficiente' }, admin);
    assert.equal(doc.situacao, 'INDEFERIDA');
    await assert.rejects(preparar(doc, metodos), { status: 403 });
    assert.ok((await cadastro.historico(doc.id, chefe)).some((e) => e.tipo === 'CONFERENCIAS_INVALIDADAS'));
    await assert.rejects(operar(doc, 'devolver-para-ajustes', { motivo: 'Ajustes', revisao: doc.revisao }, admin), { status: 403 });
  });

  await t.test('devolve antes do parecer e depois de duas assinaturas, com revisões, escopo e reenvio idempotente', async () => {
    const inicial = await enviar(await criar(), 'Chefia da primeira revisão');
    const motivo = { decisao: 'DEVOLVER_PARA_AJUSTES', motivo: 'Corrigir endereço', revisao: inicial.revisao };
    await assert.rejects(operar(inicial, 'parecer', { ...motivo, motivo: '   ' }, presidente), { status: 400 });
    await assert.rejects(operar(inicial, 'parecer', motivo, dirigenteSemAtribuicao), { status: 403 });
    await assert.rejects(operar(inicial, 'parecer', motivo, outraChefia), { status: 404 });
    await assert.rejects(operar(inicial, 'parecer', motivo, chefe), { status: 403 });
    await assert.rejects(operar(inicial, 'parecer', { ...motivo, revisao: 2 }, presidente), { status: 409 });
    const concorrentes = await Promise.allSettled([
      operar(inicial, 'parecer', motivo, presidente), operar(inicial, 'parecer', motivo, metodos),
    ]);
    const [ganhador] = [presidente, metodos].filter((_, i) => concorrentes[i].status === 'fulfilled');
    assert.equal(concorrentes.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal(concorrentes.find((r) => r.status === 'rejected').reason.status, 409);
    let devolvida = await operar(inicial, 'parecer', motivo, ganhador);
    assert.deepEqual([devolvida.id, devolvida.numero, devolvida.revisao], [inicial.id, inicial.numero, 2]);
    assert.equal(devolvida.devolucao.usuarioId, ganhador.id);
    assert.match(devolvida.devolucao.funcao, /^Diretor/);
    assert.equal(devolvida.revisoesAnteriores.length, 1);
    assert.equal(devolvida.pdfs.length, 0);
    assert.equal(devolvida.workflow.assinaturas.declaradas, 0);
    assert.ok(!(await diagnosticar()).ocorrencias.find((r) => r.id === inicial.id).motivos.includes('ORIGINAL_VIGENTE_AUSENTE'));
    const [fila] = await cadastro.listar(chefe, { situacao: 'DEVOLVIDA_PARA_AJUSTES', minhasPendencias: '1' });
    assert.equal(fila.id, inicial.id);
    devolvida = await cadastro.detalhar(inicial.id, chefe);
    devolvida = await salvar(devolvida, { endereco: 'Local corrigido', assistentes: [] });
    devolvida = await operar(devolvida, 'emitir');
    assert.equal(devolvida.situacao, 'DEVOLVIDA_PARA_AJUSTES');
    assert.equal(devolvida.revisao, 2);
    assert.equal(original(devolvida).revisaoAutorizacao, 2);
    devolvida = await preparar(devolvida, chefe);
    const viaAntiga = await documentos.baixarVersao(inicial.id, assinado(inicial).id, chefe);
    await assert.rejects(upload(devolvida, 'Via antiga', chefe, { conteudo: viaAntiga.conteudo }), /já consta no histórico/);
    devolvida = await salvar(devolvida, { endereco: 'Local corrigido, 15' });
    const resposta = { revisao: 2, ajustes: 'Endereço atualizado e seleção de assistentes revisada.' };
    await assert.rejects(operar(devolvida, 'finalizar', resposta), /Emita uma nova versão/);
    devolvida = await operar(devolvida, 'emitir');
    devolvida = await preparar(devolvida, chefe);
    devolvida = await upload(devolvida, 'Chefia da segunda revisão', chefe);
    await assert.rejects(operar(devolvida, 'finalizar', { ...resposta, ajustes: ' ' }), { status: 400 });
    const [reenviada, repetida] = await Promise.all([operar(devolvida, 'finalizar', resposta), operar(devolvida, 'finalizar', resposta)]);
    assert.equal(reenviada.versao, repetida.versao);
    await assert.rejects(operar(devolvida, 'finalizar', { ...resposta, ajustes: 'Outro texto' }), { status: 409 });
    assert.equal(reenviada.acoes.alterar, false);
    assert.equal(reenviada.parecer, null);
    assert.equal(reenviada.comparacao, null);
    const analise = await cadastro.detalhar(reenviada.id, presidente);
    assert.equal(analise.comparacao.ajustes, resposta.ajustes);
    assert.ok(analise.comparacao.alteracoes.some((a) => a.informacao === 'Endereço' && a.depois === 'Local corrigido, 15'));
    assert.ok(analise.comparacao.alteracoes.some((a) => a.informacao === 'Chefes assistentes' && a.mudancas.includes('Remoções')));
    assert.ok((await cadastro.listar(metodos, { reenviadas: '1', minhasPendencias: '1' })).some((item) => item.id === inicial.id));
    assert.ok(!(await cadastro.listar(chefe, { reenviadas: '1', minhasPendencias: '1' })).some((item) => item.id === inicial.id));
    let aprovada = await deferir(reenviada);
    aprovada = await conferir(aprovada, 'CHEFE', metodos);
    aprovada = await preparar(aprovada, metodos);
    aprovada = await upload(aprovada, 'Métodos da segunda revisão', metodos);
    aprovada = await concluir(aprovada, metodos, 'encaminhar');
    const terceira = await operar(aprovada, 'devolver-para-ajustes', { motivo: 'Ajustar a seção local', revisao: 2 }, presidente);
    assert.equal(terceira.devolucao.funcao, 'Diretor Presidente');
    assert.equal(terceira.revisao, 3);
    assert.equal(terceira.parecer, null);
    assert.equal(terceira.revisoesAnteriores.length, 2);
    assert.equal(terceira.revisoesAnteriores[0].parecer.decisao, 'DEFERIDA');
    assert.ok(terceira.revisoesAnteriores[0].signatarios.find((s) => s.papel === 'CHEFE').conferida);
    assert.ok(terceira.revisoesAnteriores[0].signatarios.find((s) => s.papel === 'METODOS').assinatura);
    assert.equal(terceira.workflow.assinaturas.conferidas, 0);
    assert.equal(terceira.workflow.assinaturas.declaradas, 0);
    const eventos = await cadastro.historico(terceira.id, chefe);
    assert.equal(eventos.filter((e) => e.tipo === 'REENVIO_AJUSTES').length, 1);
    assert.deepEqual(eventos.filter((e) => e.tipo === 'DEVOLUCAO_AJUSTES').map((e) => e.motivo), ['Ajustar a seção local', 'Corrigir endereço']);
    const [avisos] = await linhas(`SELECT count(*)::int AS total FROM "NOTIFICACAO_CREDITO"
      WHERE "NTC_FK_USUARIO" = $usuario AND "NTC_DADOS"->>'chave' = $chave`,
    { usuario: chefe.id, chave: `${inicial.id}:DEVOLVIDA_PARA_AJUSTES:2` });
    assert.equal(avisos.total, 1);
    let concluida = await deferir(await enviar(terceira, 'Chefia da terceira revisão'));
    concluida = await conferir(concluida, 'CHEFE', metodos);
    concluida = await preparar(concluida, metodos);
    concluida = await upload(concluida, 'Métodos da terceira revisão', metodos);
    concluida = await concluir(concluida, metodos, 'encaminhar');
    concluida = await conferir(concluida, 'METODOS', presidente);
    concluida = await preparar(concluida, presidente);
    concluida = await upload(concluida, 'Presidente da terceira revisão', presidente);
    concluida = await concluir(concluida, presidente, 'autorizar');
    assert.equal(concluida.parecer.revisao, 3);
    assert.equal(assinado(concluida).revisaoAutorizacao, 3);
    assert.equal(concluida.situacao, 'AUTORIZADA');
    await assert.rejects(operar(concluida, 'devolver-para-ajustes', { motivo: 'Ajustes', revisao: 3 }, admin), { status: 403 });
  });

  await t.test('origem e derivada mantêm versões e pareceres independentes no fluxo sequencial', async () => {
    let origem = await criar({ secoes: [{ id: secaoB, responsavelId: outraChefia.id, participantes: [jovemB] }] });
    origem = await operar(origem, 'emitir');
    assert.equal(origem.grupo.vinculadas.length, 1);
    origem = await salvar(origem, { descricao: 'Descrição revisada antes do envio' });
    origem = await enviar(origem, 'Chefia da origem');
    const filha = origem.grupo.vinculadas.find((a) => a.tipo === 'DERIVADA');
    assert.ok(filha);
    await deferir(origem);
    const derivada = await cadastro.detalhar(filha.id, outraChefia);
    assert.equal(derivada.descricao, origem.descricao);
    assert.deepEqual(derivada.selecao.participantes, [jovemB]);
    assert.equal(derivada.workflow.etapaAtual, 'ELABORACAO');
    assert.equal(derivada.parecer, null);
    assert.deepEqual(derivada.versoesDocumentais, []);
    await assert.rejects(documentos.baixarVersao(derivada.id, assinado(origem).id, outraChefia), { status: 404 });
    origem = await cadastro.detalhar(origem.id, chefe);
    origem = await operar(origem, 'devolver-para-ajustes', { revisao: origem.revisao, motivo: 'Completar dados locais' }, presidente);
    await assert.rejects(salvar(origem, { transporte: 'Ônibus' }), /Águia.*regularização/);
    origem = await salvar(origem, { descricaoParticipantes: 'Participantes confirmados pela chefia' });
    origem = await enviar(origem, 'Origem reenviada');
    assert.deepEqual(origem.grupo.vinculadas.filter((a) => a.tipo === 'DERIVADA').map((a) => a.id), [filha.id]);
    assert.equal((await cadastro.detalhar(filha.id, outraChefia)).versao, derivada.versao);
  });
});
