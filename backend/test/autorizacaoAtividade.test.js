const test = require('node:test');
const assert = require('node:assert/strict');
const { sequelize, Associado, Usuario, Ramo, Sessao, Categoria, Atividade, PrestacaoContas, PrestacaoParticipante } = require('../models');
const { linhas } = require('../services/caixaDados');
const cadastro = require('../services/autorizacaoAtividadeService');
const configuracao = require('../services/autorizacaoConfiguracao');
const atividadeSecoes = require('../services/atividadeSecoes');
const documentos = require('../services/autorizacaoDocumentos');
const { PDFDocument } = require('pdf-lib');
const { createHash } = require('node:crypto');
const { once } = require('node:events');
const { criarEscopo } = require('../services/userAccessScope');
const { createSession, cookieName } = require('../services/sessionService');
const { allowedOrigin } = require('../middleware/originCheck');
const avisos = require('../services/autorizacaoNotificacoes');
const integracao = require('../services/autorizacaoIntegracaoAtividade');

const isolado = /^scountas_aae_teste_[a-z0-9]+$/.test(sequelize.config.database)
  && ['localhost', '127.0.0.1', '::1'].includes(sequelize.config.host);

test('Autorizações externas no PostgreSQL', { skip: !isolado && 'Use um banco local vazio scountas_aae_teste_*.' }, async (t) => {
  t.after(() => sequelize.close());
  await sequelize.ensureDatabase();
  const [banco] = await linhas(`SELECT to_regclass('public."SESSAO"') AS tabela`);
  assert.equal(banco.tabela, null);
  await sequelize.sync();
  await require('../migrate')();
  await require('../services/migrarCaixas')();
  await require('../services/migrarAutorizacoes')();
  await require('../services/migrarAutorizacoes')();
  // Exercita o contrato das emissões anteriores ao workflow guiado.
  await linhas('ALTER TABLE "AUTORIZACAOATIVIDADE" ALTER COLUMN fluxo_guiado SET DEFAULT false');

  const categorias = new Map();
  for (const nome of ['Beneficiário', 'Chefe de Seção', 'Assistente', 'Dirigente']) {
    const [cat] = await Categoria.findOrCreate({ where: { CAT_NOME: nome }, defaults: { CAT_DIRIGENTE: nome === 'Dirigente' } });
    categorias.set(nome, cat.ID_CATEGORIA);
  }
  const ramo = await Ramo.create({ RAM_NOME: 'Escoteiro' });
  const novaSecao = async (nome) => (await Sessao.create({ SES_NOME: nome, SES_FK_RAMO: ramo.ID_RAMO })).ID_SESSAO;
  const secaoA = await novaSecao('Fênix');
  const secaoB = await novaSecao('Águia');
  async function pessoa(nome, categoria, secao, comConta = false) {
    const associado = await Associado.create({
      ASS_INSCRICAO_UEB: nome, ASS_NOME: nome, ASS_FK_SESSAO: secao, ASS_FK_CATEGORIA: categorias.get(categoria),
    });
    const id = associado.ID_ASSOCIADO;
    if (!comConta) return id;
    const conta = await Usuario.create({ USU_LOGIN: nome, USU_NOME: nome, USU_PERFIL: 'ASSOCIADO', USU_FK_ASSOCIADO: id });
    return { id: conta.ID_USUARIO, associadoId: id, nome, perfil: 'ASSOCIADO', sessaoId: secao, categoria,
      dirigente: categoria === 'Dirigente', menus: [configuracao.MENU] };
  }
  const chefe = await pessoa('Chefe A', 'Chefe de Seção', secaoA, true);
  const outraChefia = await pessoa('Chefe B', 'Chefe de Seção', secaoB, true);
  const jovem = await pessoa('Jovem A', 'Beneficiário', secaoA);
  const jovemB = await pessoa('Jovem B', 'Beneficiário', secaoB);
  const assistente = await pessoa('Assistente A', 'Assistente', secaoA);
  await Associado.update({ ASS_NOME_USUAL: 'Ana Maria' }, { where: { ID_ASSOCIADO: assistente } });
  const presidente = await pessoa('Diretora Presidente', 'Dirigente', secaoA, true);
  const metodos = await pessoa('Diretor de Métodos', 'Dirigente', secaoB, true);
  const contaAdmin = await Usuario.create({ USU_LOGIN: 'ADMIN', USU_NOME: 'Admin', USU_PERFIL: 'ADMIN' });
  const admin = { id: contaAdmin.ID_USUARIO, nome: 'Admin', perfil: 'ADMIN' };
  const req = (user = chefe) => ({ user, get: () => null });
  const base = { descricao: 'Atividade regular', secaoId: secaoA, chefeId: chefe.associadoId,
    municipioId: 4202404, emSede: true, endereco: 'Rua do grupo, 1', dataInicio: '2026-12-12', dataFim: '2026-12-12',
    horaInicio: '14:30', horaFim: '17:30', horarioDescritivo: 'Das 14h30 às 17h30', transporte: 'Pais levam e buscam',
    participantes: [jovem], assistentes: [assistente], secoes: [] };
  const config = await configuracao.ler();
  await configuracao.salvar({ ...config, presidente: { associadoId: presidente.associadoId },
    metodos: { associadoId: metodos.associadoId } }, req(admin));
  let simples;
  let conjunta;

  await t.test('cadastro de rascunho voluntário e seleção própria', async () => {
    const opcoes = await cadastro.opcoes(chefe);
    assert.equal(opcoes.chefeInicial, chefe.associadoId);
    assert.equal(opcoes.sedeId, config.sedeId);
    assert.deepEqual(opcoes.horarios, config.horarios.filter((item) => item.ativo));
    assert.deepEqual(opcoes.secoes.map((s) => s.id), [secaoA]);
    assert.ok((await cadastro.candidatos(chefe, { secaoId: secaoA })).some((p) => p.id === jovem));
    simples = await cadastro.gravar(null, base, req());
    assert.equal(simples.situacao, 'RASCUNHO');
    assert.equal(simples.parecer, null);
    assert.deepEqual(simples.signatarios, []);
    assert.equal(simples.numero, null);
    assert.equal(simples.avaliacao.obrigatoria, false);
    assert.deepEqual(simples.selecao.participantes, [jovem]);
    assert.deepEqual((await cadastro.historico(simples.id, chefe)).map((h) => h.tipo),
      ['ASSISTENTE_INCLUIDO', 'PARTICIPANTE_INCLUIDO', 'CRIACAO']);
    assert.equal((await cadastro.listar(chefe, { municipioId: 4202404 })).length, 1);
  });

  await t.test('escopo, duplicidade e dupla contagem são verificados no servidor', async () => {
    await assert.rejects(cadastro.candidatos(chefe, { secaoId: secaoB }), { status: 403 });
    await assert.rejects(cadastro.gravar(null, { ...base, participantes: [jovemB] }, req()), { status: 403 });
    await assert.rejects(cadastro.gravar(null, { ...base, participantes: [jovem, jovem] }, req()), /uma vez/);
    await assert.rejects(cadastro.gravar(null, { ...base, assistentes: [chefe.associadoId] }, req()), /não pode/);
    await assert.rejects(cadastro.detalhar(simples.id, outraChefia), { status: 404 });
    const salva = await cadastro.gravar(simples.id, { ...base, descricao: 'Atividade revisada', versao: simples.versao }, req());
    await assert.rejects(cadastro.gravar(simples.id, { ...base, versao: simples.versao }, req()), { status: 409 });
    simples = salva;
  });

  await t.test('atividade conjunta tem responsável designado e confirmação por versão', async () => {
    const body = { ...base, secoes: [{ id: secaoB, responsavelId: outraChefia.id }], participantes: [jovem, jovemB] };
    await assert.rejects(cadastro.gravar(null, body, req()), { status: 403 });
    const legado = await cadastro.gravar(null, base, req(admin));
    await linhas('UPDATE "AUTORIZACAOATIVIDADE" SET compartilhada = false WHERE id = $id', { id: legado.id });
    await assert.rejects(cadastro.gravar(legado.id, { ...body, versao: legado.versao }, req()), { status: 403 });
    conjunta = await cadastro.gravar(legado.id, { ...body, versao: legado.versao }, req(admin));
    assert.equal(conjunta.selecao.participantes.length, 2);
    assert.equal((await cadastro.detalhar(conjunta.id, outraChefia)).acoes.concordar, true);
    await sequelize.transaction(async (transaction) => {
      const ctx = await cadastro.contexto(outraChefia, transaction);
      const doc = await cadastro.carregar(conjunta.id, ctx, transaction, true);
      cadastro.exigir(doc, 'concordar', conjunta.versao);
      await cadastro.concordar(doc, req(outraChefia), transaction);
    });
    conjunta = await cadastro.detalhar(conjunta.id, admin);
    assert.ok(conjunta.secoes[0].concordouEm);
    conjunta = await cadastro.gravar(conjunta.id, { ...body, versao: conjunta.versao, transporte: 'Van' }, req(admin));
    assert.equal(conjunta.secoes[0].concordouEm, null);
  });

  const operar = (doc, acao, body = {}, user = chefe) =>
    documentos.operar(doc.id, acao, { versao: doc.versao, ...body }, req(user));
  const sha = (b) => createHash('sha256').update(b).digest('hex');
  const novoPdf = async (paginas) => {
    const pdf = await PDFDocument.create();
    for (let i = 0; i < paginas; i += 1) pdf.addPage();
    return Buffer.from(await pdf.save());
  };
  const anexar = (doc, conteudo, opcoes = {}, user = chefe) => documentos.modificarPdf(doc.id,
    { versao: doc.versao, nome: 'Assinado.pdf', tipo: 'application/pdf', conteudo, ...opcoes }, req(user));
  const atual = (doc) => doc.pdfs.find((pdf) => pdf.tipo === 'ASSINADO');
  const referencia = (doc) => ({ documentoId: atual(doc).id, sha256: atual(doc).sha256, confirmado: true });
  const conferir = (doc, papel) => operar(doc, 'conferir', { ...referencia(doc), papel, conferida: true }, metodos);
  const deferir = (doc) => operar(doc, 'parecer', { decisao: 'DEFERIDA' }, presidente);
  let original;
  let vinculada;

  await t.test('finalização valida dados e concordância antes de emitir', async () => {
    const incompleta = await cadastro.gravar(null, { ...base, transporte: '' }, req());
    assert.deepEqual(incompleta.camposPendentesEmissao, ['Transporte']);
    assert.deepEqual((await cadastro.detalhar(incompleta.id, chefe)).camposPendentesEmissao, ['Transporte']);
    await assert.rejects(operar(incompleta, 'finalizar'), /Preencha Transporte/);
    await assert.rejects(anexar(incompleta, await novoPdf(1)), { status: 403 });
    const corrigida = await cadastro.gravar(incompleta.id, { ...base, versao: incompleta.versao }, req());
    assert.deepEqual(corrigida.camposPendentesEmissao, []);
    await assert.rejects(operar(corrigida, 'finalizar'), /parecer administrativo/);
    await assert.rejects(operar(conjunta, 'finalizar', {}, admin), /Aguarde/);
    await assert.rejects(operar(simples, 'finalizar'), /parecer administrativo/);
    await assert.rejects(operar(simples, 'parecer', { decisao: 'DEFERIDA' }), { status: 403 });
    await assert.rejects(operar(simples, 'parecer', { decisao: 'INDEFERIDA' }, metodos), { status: 400 });
    const previa = await documentos.baixar(simples.id, 'padrao', chefe);
    assert.equal((await PDFDocument.load(previa.conteudo)).getPageCount(), 1);
    assert.deepEqual(await cadastro.detalhar(simples.id, chefe), simples);
    await cadastro.excluir(corrigida.id, corrigida.versao, req());
    await assert.rejects(cadastro.detalhar(incompleta.id, chefe), { status: 404 });
  });

  await t.test('PDF oficial, numeração concorrente e conteúdo imutável', async () => {
    conjunta = await operar(conjunta, 'concordar', {}, outraChefia);
    simples = await deferir(simples);
    conjunta = await deferir(conjunta);
    const { saveGrupo } = require('../services/creditoService');
    await saveGrupo({ nome: 'Grupo da emissão' });
    const documentosEmitidos = await Promise.all([operar(simples, 'finalizar'), operar(conjunta, 'finalizar', {}, admin)]);
    [simples, conjunta] = documentosEmitidos;
    assert.notEqual(simples.numero, conjunta.numero);
    assert.deepEqual(documentosEmitidos.map((doc) => Number(doc.numero.split('-').at(-1))).sort(), [1, 2]);
    assert.equal(simples.situacao, 'AGUARDANDO_ASSINATURAS');
    assert.equal(simples.signatarios.length, 3);
    original = await documentos.baixar(simples.id, 'original', chefe);
    const metadados = simples.pdfs.find((pdf) => pdf.tipo === 'ORIGINAL');
    assert.equal(sha(original.conteudo), metadados.sha256);
    assert.equal(metadados.modelo, 'PADRAO');
    assert.equal(metadados.modeloVersao, 5);
    assert.equal((await PDFDocument.load(original.conteudo)).getPageCount(), 1);
    assert.deepEqual(simples.signatarios.map(({ ueb }) => ueb), ['Chefe A', 'Diretor de Métodos', 'Diretora Presidente']);
    await assert.rejects(documentos.baixar(simples.id, 'original', outraChefia), { status: 404 });
    await assert.rejects(cadastro.gravar(simples.id, { ...base, versao: simples.versao }, req()), { status: 403 });
    await assert.rejects(cadastro.excluir(simples.id, simples.versao, req()), { status: 403 });
    await Associado.update({ ASS_NOME: 'Presidência renomeada' }, { where: { ID_ASSOCIADO: presidente.associadoId } });
    await saveGrupo({ nome: 'Grupo alterado após a emissão' });
    assert.equal((await cadastro.detalhar(simples.id, chefe)).signatarios.at(-1).nome, 'Diretora Presidente');
    assert.deepEqual((await documentos.baixar(simples.id, 'padrao', chefe)).conteudo, original.conteudo);
    const [snapshot] = await linhas(`SELECT identidade FROM "AUTORIZACAOATIVIDADEDOCUMENTO" WHERE id = $id`, { id: metadados.id });
    assert.equal(snapshot.identidade.nome, 'Grupo da emissão');
    assert.equal(simples.membros.find((m) => m.id === assistente).nomeUsual, 'Ana Maria');
    const detalhada = await documentos.baixar(simples.id, 'detalhado', chefe);
    assert.match(detalhada.nome, /_Detalhada\.pdf$/);
    assert.notEqual(sha(detalhada.conteudo), sha(original.conteudo));
    assert.deepEqual(await cadastro.detalhar(simples.id, chefe), simples);
  });

  await t.test('PDF assinado permanece íntegro e troca exige nova conferência', async () => {
    const primeiro = await novoPdf(1);
    const segundo = await novoPdf(2);
    await assert.rejects(anexar(simples, Buffer.from('%PDF-1.7\nIsto não é um PDF\n%%EOF')), { status: 400 });
    simples = await anexar(simples, primeiro);
    assert.equal(simples.situacao, 'AGUARDANDO_ASSINATURAS');
    assert.ok(simples.signatarios.every((s) => !s.conferidoEm));
    assert.deepEqual((await documentos.baixar(simples.id, 'assinado', chefe)).conteudo, primeiro);
    assert.equal(atual(simples).sha256, sha(primeiro));
    const referenciaAntiga = referencia(simples);
    simples = await conferir(simples, 'CHEFE');
    assert.equal(simples.situacao, 'EM_ASSINATURA');
    await assert.rejects(anexar(simples, segundo), /motivo/);
    const troca = { confirmado: true, motivo: 'PDF reúne mais assinaturas' };
    await assert.rejects(anexar(simples, Buffer.from('invalido'), troca), { status: 400 });
    assert.deepEqual((await documentos.baixar(simples.id, 'assinado', chefe)).conteudo, primeiro);
    assert.equal((await cadastro.detalhar(simples.id, chefe)).signatarios[0].hashConferido, sha(primeiro));
    simples = await anexar(simples, segundo, troca, presidente);
    assert.equal(simples.situacao, 'AGUARDANDO_ASSINATURAS');
    assert.ok(simples.signatarios.every((s) => !s.conferidoEm));
    assert.deepEqual((await documentos.baixar(simples.id, 'assinado', chefe)).conteudo, segundo);
    await assert.rejects(operar(simples, 'conferir', { ...referenciaAntiga, papel: 'CHEFE', conferida: true }, metodos), { status: 409 });
    assert.ok((await cadastro.historico(simples.id, chefe)).some((item) =>
      item.tipo === 'PDF_SUBSTITUIDO' && item.anterior.sha256 === sha(primeiro) && item.atual.sha256 === sha(segundo)));
  });

  await t.test('autorização exige três conferências e confirmação final com permissão específica', async () => {
    await assert.rejects(operar(simples, 'autorizar', { ...referencia(simples), conferenciaFinal: true }, presidente), { status: 403 });
    await assert.rejects(operar(simples, 'conferir', { ...referencia(simples), papel: 'CHEFE', conferida: true }), { status: 403 });
    const parecer = simples.parecer;
    for (const papel of ['PRESIDENTE', 'CHEFE', 'METODOS']) simples = await conferir(simples, papel);
    assert.equal(simples.situacao, 'ASSINATURAS_CONCLUIDAS');
    assert.deepEqual(simples.parecer, parecer);
    const historico = await cadastro.historico(simples.id, chefe);
    const repetida = await conferir(simples, 'METODOS');
    assert.equal(repetida.versao, simples.versao);
    assert.deepEqual(await cadastro.historico(simples.id, chefe), historico);
    await assert.rejects(operar(simples, 'autorizar', { ...referencia(simples), conferenciaFinal: true }, metodos), { status: 403 });
    await assert.rejects(operar(simples, 'autorizar', referencia(simples), presidente), { status: 409 });
    simples = await operar(simples, 'autorizar', { ...referencia(simples), conferenciaFinal: true }, presidente);
    assert.equal(simples.situacao, 'AUTORIZADA');
    await assert.rejects(anexar(simples, await novoPdf(1), {}, presidente), { status: 403 });
  });

  await t.test('remoção desativa o PDF vigente sem alterar os bytes arquivados', async () => {
    const arquivo = await novoPdf(1);
    conjunta = await anexar(conjunta, arquivo, {}, admin);
    conjunta = await conferir(conjunta, 'METODOS');
    const ref = atual(conjunta);
    await assert.rejects(documentos.modificarPdf(conjunta.id, { versao: conjunta.versao, motivo: 'Arquivo incorreto' },
      req(admin), true), /Confirme/);
    conjunta = await documentos.modificarPdf(conjunta.id, { versao: conjunta.versao, motivo: 'Arquivo incorreto', confirmado: true },
      req(admin), true);
    await assert.rejects(documentos.baixar(conjunta.id, 'assinado', admin), { status: 404 });
    assert.equal(conjunta.situacao, 'AGUARDANDO_ASSINATURAS');
    assert.ok(conjunta.signatarios.every((s) => !s.conferidoEm));
    const [retirado] = await linhas(`SELECT conteudo, retirado_em FROM "AUTORIZACAOATIVIDADEDOCUMENTO" WHERE id = $id`, { id: ref.id });
    assert.deepEqual(retirado.conteudo, arquivo);
    assert.ok(retirado.retirado_em);
  });

  await t.test('cancelamento e nova revisão preservam os documentos e recolhem assinaturas próprias', async () => {
    const atividade = await sequelize.transaction(async (transaction) => {
      const row = await Atividade.create({ ATI_DESCRICAO: base.descricao, ATI_FK_SESSAO: secaoA,
        ATI_DATA_INI: base.dataInicio, ATI_DATA_FIN: base.dataFim, ATI_CUSTO_INDIV: 0 }, { transaction });
      await atividadeSecoes.gravar(row.ID_ATIVIDADE, secaoA, [{ id: secaoA, financeira: true,
        responsavelId: null, participantes: null, convidados: null, observacoes: null }], transaction);
      return row;
    });
    vinculada = await cadastro.gravar(null, { ...base, atividadeId: atividade.ID_ATIVIDADE }, req());
    const vinculos = await atividadeSecoes.listar([atividade.ID_ATIVIDADE]);
    const statusDaAtividade = async () => (await integracao.indicadores([atividade], chefe, vinculos)).get(atividade.ID_ATIVIDADE);
    assert.equal((await statusDaAtividade()).situacao, 'EM_ELABORACAO');
    await assert.rejects(cadastro.gravar(null, { ...base, atividadeId: atividade.ID_ATIVIDADE }, req()), { status: 409 });
    vinculada = await operar(await deferir(vinculada), 'finalizar');
    assert.equal(vinculada.divergenciaAtividade, false);
    await atividade.update({ ATI_DESCRICAO: 'Mudança posterior' });
    assert.equal((await cadastro.detalhar(vinculada.id, chefe)).divergenciaAtividade, true);
    assert.equal((await statusDaAtividade()).divergencia, true);
    await assert.rejects(operar(vinculada, 'cancelar'), /motivo/);
    const cancelada = await operar(vinculada, 'cancelar', { motivo: 'Reprogramação' });
    assert.equal(cancelada.situacao, 'CANCELADA');
    const nova = await operar(cancelada, 'revisar', { motivo: 'Atualizar os dados' });
    assert.equal(nova.anteriorId, cancelada.id);
    assert.equal(nova.revisao, 2);
    assert.equal(nova.atividadeId, cancelada.atividadeId);
    assert.deepEqual(nova.signatarios, []);
    assert.equal(nova.parecer, null);
    const emitida = await operar(await deferir(nova), 'finalizar');
    assert.notEqual(emitida.numero, cancelada.numero);
    assert.equal(emitida.signatarios.at(-1).nome, 'Presidência renomeada');
    assert.ok((await documentos.baixar(cancelada.id, 'original', chefe)).conteudo.length);
  });

  await t.test('indeferimento tem justificativa, pode ser assinado e impede autorização', async () => {
    let doc = await cadastro.gravar(null, { ...base, descricaoParticipantes: 'Grupo de caminhada' }, req());
    doc = await deferir(doc);
    doc = await cadastro.gravar(doc.id, { ...base, descricao: 'Mudança da atividade', versao: doc.versao }, req());
    assert.equal(doc.parecer, null);
    assert.equal(doc.descricaoParticipantes, 'Grupo de caminhada');
    doc = await operar(doc, 'parecer', { decisao: 'INDEFERIDA', justificativa: 'Dados da atividade insuficientes.' }, metodos);
    assert.equal(doc.parecer.usuarioId, metodos.id);
    const decisao = (await cadastro.historico(doc.id, chefe)).find((evento) => evento.tipo === 'PARECER');
    assert.equal(decisao.usuarioId, metodos.id);
    assert.equal(decisao.motivo, 'Dados da atividade insuficientes.');
    assert.ok(decisao.data instanceof Date);
    assert.equal(doc.situacao, 'RASCUNHO');
    doc = await operar(doc, 'finalizar');
    const bytes = (await documentos.baixar(doc.id, 'original', chefe)).conteudo;
    doc = await anexar(doc, await novoPdf(1));
    for (const papel of ['CHEFE', 'METODOS', 'PRESIDENTE']) doc = await conferir(doc, papel);
    assert.equal(doc.situacao, 'ASSINATURAS_CONCLUIDAS');
    await assert.rejects(operar(doc, 'autorizar', { ...referencia(doc), conferenciaFinal: true }, presidente), { status: 403 });
    await assert.rejects(deferir(doc), { status: 403 });
    assert.deepEqual((await documentos.baixar(doc.id, 'padrao', chefe)).conteudo, bytes);
  });

  await t.test('emissão legada conserva PDF original, PDF assinado, data e conferências', async () => {
    const originalLegado = (await documentos.baixar(simples.id, 'detalhado', chefe)).conteudo;
    const assinadoLegado = (await documentos.baixar(simples.id, 'assinado', chefe)).conteudo;
    const [legado] = await linhas(`INSERT INTO "AUTORIZACAOATIVIDADE"
        (secao_id, chefe_id, criador_id, numero, situacao, dados, emitida_em, emissor_id)
      SELECT secao_id, chefe_id, criador_id, 'AAE-LEGADA', 'ASSINATURAS_CONCLUIDAS',
        dados - 'chefeUeb' - 'descricaoParticipantes', emitida_em, emissor_id
      FROM "AUTORIZACAOATIVIDADE" WHERE id = $id RETURNING id`, { id: simples.id });
    for (const [tipo, conteudo] of [['ORIGINAL', originalLegado], ['ASSINADO', assinadoLegado]]) {
      await linhas(`INSERT INTO "AUTORIZACAOATIVIDADEDOCUMENTO"
        (autorizacao_id, tipo, nome, tamanho, sha256, conteudo, autor_id, revisao_autorizacao)
        VALUES ($id, $tipo, $nome, $tamanho, $sha256, $conteudo, $autor, 1)`,
      { id: legado.id, tipo, nome: `${tipo}.pdf`, tamanho: conteudo.length, sha256: sha(conteudo), conteudo, autor: chefe.id });
    }
    await linhas(`INSERT INTO "AUTORIZACAOATIVIDADESIGNATARIO"
        (autorizacao_id, papel, nome, funcao, documento_id, hash_conferido, conferido_em, conferente_id)
      SELECT $id, s.papel, s.nome, s.funcao, p.id, p.sha256, s.conferido_em, s.conferente_id
      FROM "AUTORIZACAOATIVIDADESIGNATARIO" s CROSS JOIN "AUTORIZACAOATIVIDADEDOCUMENTO" p
      WHERE s.autorizacao_id = $fonte AND p.autorizacao_id = $id AND p.tipo = 'ASSINADO'`,
    { id: legado.id, fonte: simples.id });
    const antes = await cadastro.detalhar(legado.id, chefe);
    assert.equal(antes.pdfs.find((item) => item.tipo === 'ORIGINAL').modelo, 'LEGADO');
    assert.equal(antes.parecer, null);
    assert.ok(antes.signatarios.every((item) => item.conferidoEm));
    const complementar = await documentos.baixar(legado.id, 'padrao', chefe);
    assert.match(complementar.nome, /_Padrao_Consulta\.pdf$/);
    assert.notEqual(sha(complementar.conteudo), sha(originalLegado));
    assert.deepEqual((await documentos.baixar(legado.id, 'original', chefe)).conteudo, originalLegado);
    assert.deepEqual((await documentos.baixar(legado.id, 'assinado', chefe)).conteudo, assinadoLegado);
    assert.deepEqual(await cadastro.detalhar(legado.id, chefe), antes);
    await assert.rejects(operar(antes, 'autorizar', { ...referencia(antes), conferenciaFinal: true }, presidente), { status: 403 });
    assert.deepEqual(await cadastro.detalhar(legado.id, chefe), antes);
  });

  await t.test('avisos por destinatário e data são deduplicados, inclusive em consultas simultâneas', async () => {
    const hoje = configuracao.hoje();
    const proximoSabado = new Date(hoje);
    proximoSabado.setUTCDate(proximoSabado.getUTCDate() + (6 - proximoSabado.getUTCDay()));
    const data = proximoSabado.toISOString().slice(0, 10);
    const proxima = await cadastro.gravar(null, { ...base, dataInicio: data, dataFim: data }, req());
    await Promise.all([avisos.notificarPrazos(chefe), avisos.notificarPrazos(chefe), avisos.notificarPrazos(outraChefia)]);
    const notificacoes = require('../services/notificacaoCreditoService');
    const registros = async (user) => (await notificacoes.listar(null, undefined, user.id, user)).itens;
    const secao = await Sessao.findByPk(secaoA);
    chefe.escopoAcesso = criarEscopo(chefe, { ...secao.get(), Ramo: ramo });
    const recebidas = await registros(chefe);
    assert.equal(recebidas.filter((item) => item.autorizacaoId === proxima.id && item.situacao === 'PRAZO').length, 1);
    assert.equal(recebidas.filter((item) => item.autorizacaoId === simples.id && item.situacao === 'FINALIZADA').length, 1);
    assert.equal(recebidas.filter((item) => item.autorizacaoId === simples.id && item.situacao === 'PDF_ANEXADO').length, 2);
    assert.equal(recebidas.filter((item) => item.autorizacaoId === simples.id && item.situacao === 'AUTORIZADA').length, 1);
    assert.equal((await registros(outraChefia)).filter((item) => item.autorizacaoId === proxima.id).length, 0);
    assert.equal((await registros(presidente)).filter((item) => item.autorizacaoId === simples.id && item.situacao === 'ASSINATURAS_CONCLUIDAS').length, 1);
    assert.equal((await registros({ ...chefe, menus: [] })).length, 0);
  });

  await t.test('importação usa apenas a lista nominal existente e respeita o escopo e o acesso à prestação', async () => {
    const id = vinculada.atividadeId;
    const agora = new Date();
    const pco = await PrestacaoContas.create({ PCO_FK_ATIVIDADE: id, PCO_FK_SESSAO: secaoA, PCO_FK_RESPONSAVEL: chefe.id,
      PCO_VALOR_INDIVIDUAL: 0, PCO_CABECALHO: {}, PCO_RESUMO: {}, PCO_DIVERGENCIAS: [], PCO_REGULARIZACAO: {},
      PCO_CRIADA_EM: agora, PCO_ALTERADA_EM: agora, PCO_VERSAO: 1 });
    for (const [associadoId, participou] of [[jovem, true], [jovemB, true], [assistente, false]]) {
      await PrestacaoParticipante.create({ PCP_FK_PRESTACAO: pco.ID_PRESTACAOCONTAS, PCP_FK_ASSOCIADO: associadoId,
        PCP_DADOS: { participou } });
    }
    assert.deepEqual(await integracao.participantes(id, chefe, { secaoId: secaoA }), []);
    const menuPrestacao = { ...chefe, menus: [...chefe.menus, 'prestacao-contas'] };
    assert.deepEqual(await integracao.participantes(id, menuPrestacao, { secaoId: secaoA }), [jovem]);
    await assert.rejects(integracao.participantes(id, menuPrestacao, { secaoId: secaoA, adicionais: String(secaoB) }), { status: 403 });
    assert.equal(await PrestacaoParticipante.count(), 3);
  });

  await t.test('rotas autenticadas protegem PDFs e expõem o indicador no cadastro de atividades', async (rotas) => {
    const { app } = require('../index');
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    rotas.after(() => new Promise((resolve) => server.close(resolve)));
    const url = 'http://127.0.0.1:' + server.address().port + '/api';
    const cookies = new Map();
    async function autenticar(user) {
      const { token } = await createSession(await Usuario.findByPk(user.id), { get: () => '' });
      cookies.set(user.id, `${cookieName()}=${token}`);
    }
    for (const user of [chefe, outraChefia, admin]) await autenticar(user);
    const get = (path, user) => fetch(url + path, { headers: { origin: allowedOrigin(), ...(user && { cookie: cookies.get(user.id) }) } });
    const enviar = (path, method, body, user = admin) => fetch(url + path, {
      method, headers: { origin: allowedOrigin(), cookie: cookies.get(user.id), 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    await rotas.test('a chefia consulta candidatos de outra seção com os dados mínimos', async () => {
      const rota = `/autorizacoes-atividades/secoes-participantes/${secaoB}/jovens?organizadoraId=${secaoA}`;
      assert.equal((await get(rota)).status, 401);
      assert.equal((await get(rota, outraChefia)).status, 403);
      const resposta = await get(rota, chefe);
      assert.equal(resposta.status, 200, await resposta.clone().text());
      const { jovens, chefes } = await resposta.json();
      assert.deepEqual(jovens, [{ id: jovemB, nome: 'Jovem B', ueb: 'Jovem B', situacao: 'Ativo' }]);
      assert.deepEqual(chefes, [{ id: outraChefia.id, nome: outraChefia.nome }]);
    });
    await rotas.test('cadastro recebe o município sede e somente os horários regulares ativos', async () => {
      const antes = await configuracao.ler();
      await configuracao.salvar({ ...antes, horarios: [...antes.horarios,
        { dia: 0, inicio: '09:00', fim: '11:00', ativo: false }] }, req(admin), 'atividades');
      try {
        const resposta = await get('/atividades/padroes', chefe);
        assert.equal(resposta.status, 200, await resposta.clone().text());
        assert.deepEqual(await resposta.json(), { sedeId: antes.sedeId, horarios: antes.horarios.filter((item) => item.ativo) });
      } finally {
        await configuracao.salvar(antes, req(admin), 'atividades');
      }
    });

    await rotas.test('chefia organizadora escolhe o responsável e acrescenta seções sem editar vínculos financeiros', async () => {
      const segundoChefe = await pessoa('Segundo chefe da Fênix', 'Chefe de Seção', secaoA, true);
      const contaAssistente = await pessoa('Assistente com conta', 'Assistente', secaoA, true);
      const secaoC = await novaSecao('Lobo');
      await autenticar(segundoChefe);
      await autenticar(contaAssistente);
      const opcoes = await get('/atividades/responsaveis', chefe);
      assert.equal(opcoes.status, 200, await opcoes.clone().text());
      assert.deepEqual((await opcoes.json()).map((item) => item.id), [chefe.id, segundoChefe.id]);
      assert.equal((await get('/atividades/responsaveis', contaAssistente)).status, 403);

      const atividade = { descricao: 'Atividade com seções pela chefia', sessaoId: secaoB, custo: 0, emSede: true,
        municipioId: base.municipioId, dataIni: base.dataInicio, dataFin: base.dataFim, horaInicio: base.horaInicio, horaFim: base.horaFim };
      const criada = await enviar('/atividades', 'POST', { ...atividade, responsavelId: chefe.id, secoesAdicionadas: [secaoB] }, chefe);
      assert.equal(criada.status, 201, await criada.clone().text());
      const { id, sessaoId, secoes } = await criada.json();
      assert.equal(sessaoId, secaoA);
      assert.equal(secoes.find((s) => s.id === secaoA).responsavelId, chefe.id);
      assert.equal(secoes.find((s) => s.id === secaoB).financeira, false);

      const rota = `/atividades/${id}`;
      const dados = { ...atividade, sessaoId: secaoA };
      const antigas = { id: secaoB, financeira: true, responsavelId: outraChefia.id, participantes: 5, convidados: 2, observacoes: 'Apoio' };
      const daGestao = await enviar(rota, 'PUT', { ...dados, secoes: [{ id: secaoA, responsavelId: chefe.id }, antigas] });
      assert.equal(daGestao.status, 200, await daGestao.clone().text());
      const alteracoes = { ...dados, responsavelId: segundoChefe.id, secoesAdicionadas: [secaoC] };
      assert.equal((await enviar(rota, 'PUT', alteracoes, outraChefia)).status, 403);
      assert.equal((await enviar(rota, 'PUT', alteracoes, contaAssistente)).status, 403);
      assert.equal((await enviar(rota, 'PUT', { ...dados, secoes: [{ id: secaoA }, { id: secaoC }] }, chefe)).status, 403);
      for (const responsavelId of [outraChefia.id, contaAssistente.id]) {
        const negada = await enviar(rota, 'PUT', { ...alteracoes, responsavelId }, chefe);
        assert.equal(negada.status, 400);
        assert.match((await negada.json()).message, /chefe de seção com conta ativa na própria seção/);
      }
      assert.equal((await atividadeSecoes.listar([id])).length, 2);

      for (const usuario of [segundoChefe, chefe]) {
        const salva = await enviar(rota, 'PUT', alteracoes, usuario);
        assert.equal(salva.status, 200, await salva.clone().text());
        const vinculos = (await salva.json()).secoes;
        assert.equal(vinculos.length, 3);
        assert.equal(vinculos.find((s) => s.id === secaoA).responsavelId, segundoChefe.id);
        assert.equal(vinculos.find((s) => s.id === secaoC).financeira, false);
        const existente = vinculos.find((s) => s.id === secaoB);
        for (const [campo, valor] of Object.entries(antigas)) assert.equal(existente[campo], valor);
      }
    });

    await rotas.test('cargos institucionais oferecem e aceitam apenas novos vínculos com dirigentes', async () => {
      const rota = '/configuracoes/atividades-autorizacoes';
      const resposta = await get(rota, admin);
      assert.equal(resposta.status, 200, await resposta.clone().text());
      const { valores, pessoas } = await resposta.json();
      assert.deepEqual(new Set(pessoas.map(({ id }) => id)), new Set([presidente.associadoId, metodos.associadoId]));
      for (const cargo of ['presidente', 'metodos']) {
        const alteracao = await enviar(rota + '?secao=responsaveis', 'PUT',
          { ...valores, [cargo]: { associadoId: chefe.associadoId } });
        assert.equal(alteracao.status, 400);
        assert.match((await alteracao.json()).message, /categoria Dirigente/);
      }
    });

    await rotas.test('cadastro exige o prazo e a autorização sinaliza prazo vencido no rascunho', async () => {
      const diaFuturo = (dias) => {
        const data = new Date(configuracao.hoje());
        data.setUTCDate(data.getUTCDate() + dias);
        return data.toISOString().slice(0, 10);
      };
      const limite = diaFuturo(21);
      const cedoDemais = diaFuturo(20);
      const externa = { ...base, emSede: false, municipioId: 4209102 };
      const cadastroAtividade = { descricao: 'Fora do distrito', sessaoId: secaoA, custo: 0, emSede: false,
        municipioId: externa.municipioId, horaInicio: externa.horaInicio, horaFim: externa.horaFim };
      const atividadeAtrasada = { ...cadastroAtividade, dataIni: cedoDemais, dataFin: cedoDemais };
      const negada = await enviar('/atividades', 'POST', atividadeAtrasada);
      assert.equal(negada.status, 400);
      assert.match((await negada.json()).message, /21 dias/);
      assert.equal(await Atividade.count({ where: { ATI_DESCRICAO: cadastroAtividade.descricao } }), 0);
      const criada = await enviar('/atividades', 'POST', { ...cadastroAtividade, dataIni: limite, dataFin: limite });
      assert.equal(criada.status, 201, await criada.clone().text());
      const { id: atividadeId } = await criada.json();
      assert.equal((await enviar('/atividades/' + atividadeId, 'PUT', atividadeAtrasada)).status, 400);
      assert.equal((await Atividade.findByPk(atividadeId)).ATI_DATA_INI, limite);

      const foraDoPrazo = await enviar('/autorizacoes-atividades', 'POST', { ...externa, dataInicio: cedoDemais, dataFim: cedoDemais });
      assert.equal(foraDoPrazo.status, 201);
      assert.match((await foraDoPrazo.json()).avaliacao.erroGravacao, /21 dias/);
      const autorizacao = await enviar('/autorizacoes-atividades', 'POST', { ...externa, atividadeId, dataInicio: limite, dataFim: limite });
      assert.equal(autorizacao.status, 201, await autorizacao.clone().text());
      const doc = await autorizacao.json();
      const mudanca = await enviar('/autorizacoes-atividades/' + doc.id, 'PUT', { ...externa, atividadeId, versao: doc.versao,
        dataInicio: diaFuturo(22), dataFim: diaFuturo(22) });
      assert.equal(mudanca.status, 400);
      assert.match((await mudanca.json()).message, /atividade vinculada/);
      await linhas(`UPDATE "AUTORIZACAOATIVIDADE" SET dados = dados || $periodo::jsonb WHERE id = $id`,
        { id: doc.id, periodo: JSON.stringify({ dataInicio: cedoDemais, dataFim: cedoDemais }) });
      const finalizacao = await enviar(`/autorizacoes-atividades/${doc.id}/acoes/finalizar`, 'POST', { versao: doc.versao });
      assert.equal(finalizacao.status, 400);
      assert.match((await finalizacao.json()).message, /21 dias/);
      assert.equal((await cadastro.detalhar(doc.id, admin)).situacao, 'RASCUNHO');
    });

    await rotas.test('Financeiro e responsáveis salvam separadamente e os dois logotipos compõem o cabeçalho', async () => {
      const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j8v0AAAAASUVORK5CYII=';
      const logo = 'data:image/png;base64,' + png;
      const invalida = await enviar('/configuracoes', 'PUT', { logo: 'data:image/png;base64,iVBORw==' });
      assert.equal(invalida.status, 400);
      const identidade = { nome: 'Casa do Grupo', cep: '89000-000', telefone: '(47) 3000-0000', email: 'grupo@exemplo.org' };
      const salva = await enviar('/configuracoes', 'PUT', { grupo: identidade, logo, logoUeb: logo });
      assert.equal(salva.status, 200, await salva.clone().text());
      const fin = await enviar('/configuracoes', 'PUT', { percentual: 12, impedirAutoaprovacao: true });
      assert.equal(fin.status, 200, await fin.clone().text());
      const dadosGrupo = (await fin.json()).grupo;
      for (const [campo, valor] of Object.entries(identidade)) assert.equal(dadosGrupo[campo], valor);
      for (const campo of ['entidade', 'regiao', 'site']) assert.equal(Object.hasOwn(dadosGrupo, campo), false);
      assert.equal(dadosGrupo.temLogo, true);
      assert.equal(dadosGrupo.temLogoUeb, true);
      const imagem = await get('/grupo/logo-ueb', admin);
      assert.equal(imagem.status, 200);
      assert.deepEqual(Buffer.from(await imagem.arrayBuffer()), Buffer.from(png, 'base64'));

      const grupo = await require('../services/creditoService').grupoDoRelatorio();
      const montar = require('../../frontend/src/components/relatorio/montarCabecalhoRelatorio');
      const h = require('react').createElement;
      const html = require('react-dom/server').renderToStaticMarkup(montar(h, { titulo: 'Relatório', grupo, logoUrl: grupo.logoUrl, emitido: 'hoje' }));
      assert.match(html, /class="relatorio-logo relatorio-logo-ueb"/);
      assert.match(html, /alt="União dos Escoteiros do Brasil"/);
      const removida = await enviar('/configuracoes', 'PUT', { logoUeb: null });
      assert.equal(removida.status, 200);
      assert.equal((await removida.json()).grupo.temLogo, true);
      assert.equal((await get('/grupo/logo-ueb', admin)).status, 204);

      const antes = await configuracao.ler();
      const responsaveis = await enviar('/configuracoes/atividades-autorizacoes?secao=responsaveis', 'PUT',
        { presidente: { nome: 'Presidente' }, metodos: { nome: 'Métodos' } });
      assert.equal(responsaveis.status, 200, await responsaveis.clone().text());
      assert.deepEqual(await responsaveis.json(), { ...antes,
        presidente: { associadoId: null, nome: 'Presidente', ueb: '', funcao: 'Diretor Presidente' },
        metodos: { associadoId: null, nome: 'Métodos', ueb: '', funcao: 'Diretor de Métodos Educativos' } });
      await configuracao.salvar(antes, req(admin));
    });

    await rotas.test('protege os PDFs e expõe o indicador da atividade', async () => {
      const rotaPdf = `/autorizacoes-atividades/${simples.id}/pdf/original`;
      assert.equal((await get(rotaPdf)).status, 401);
      assert.equal((await get(rotaPdf, outraChefia)).status, 404);
      const resposta = await get(rotaPdf, chefe);
      assert.equal(resposta.status, 200);
      assert.match(resposta.headers.get('cache-control'), /no-store/);
      assert.deepEqual(Buffer.from(await resposta.arrayBuffer()), original.conteudo);
      for (const modelo of ['padrao', 'detalhado']) {
        const rota = `/autorizacoes-atividades/${simples.id}/pdf/${modelo}`;
        assert.equal((await get(rota)).status, 401);
        assert.equal((await get(rota, outraChefia)).status, 404);
        const relatorio = await get(rota + '?visualizar=1', chefe);
        assert.equal(relatorio.status, 200);
        assert.match(relatorio.headers.get('content-disposition'), /^inline/);
        await relatorio.arrayBuffer();
      }
      const conteudo = await novoPdf(2);
      const envio = await fetch(url + `/autorizacoes-atividades/${conjunta.id}/pdf/assinado?versao=${conjunta.versao}`, {
        method: 'POST', headers: { origin: allowedOrigin(), cookie: cookies.get(admin.id), 'Content-Type': 'application/pdf',
          'X-Nome-Arquivo': encodeURIComponent('Versão assinada.pdf') }, body: conteudo,
      });
      assert.equal(envio.status, 200, await envio.clone().text());
      assert.equal(atual(await envio.json()).sha256, sha(conteudo));
      const atividade = await (await get('/atividades/' + vinculada.atividadeId, chefe)).json();
      assert.equal(atividade.autorizacao.situacao, 'AGUARDANDO_ASSINATURAS');
      assert.equal(atividade.autorizacao.autorizacaoId > vinculada.id, true);
      const municipios = await (await get('/municipios', chefe)).json();
      assert.ok(municipios.some((m) => m.id === 4205902));
      assert.equal((await get('/configuracoes/atividades-autorizacoes', chefe)).status, 403);
      assert.equal((await get('/configuracoes/atividades-autorizacoes', admin)).status, 200);
      const sininho = await (await get('/notificacoes', chefe)).json();
      assert.ok(sininho.itens.some((item) => item.autorizacaoId === simples.id && item.situacao === 'AUTORIZADA'));
    });
  });
});
