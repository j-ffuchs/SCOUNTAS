const test = require('node:test');
const assert = require('node:assert/strict');
const { PDFDocument } = require('pdf-lib');
const { sequelize, Atividade, Ramo, Sessao, Associado, Usuario, Categoria, PrestacaoContas, SolCredito } = require('../models');
const { linhas } = require('../services/caixaDados');
const cadastro = require('../services/autorizacaoAtividadeService');
const documentos = require('../services/autorizacaoDocumentos');
const pdf = require('../services/autorizacaoPdf');
const config = require('../services/autorizacaoConfiguracao');
const atividades = require('../services/atividadeService');
const { dadosDaAtividade } = require('../services/autorizacaoDados');
const { atividadeAlterada } = require('../services/autorizacaoCompartilhada');
const atividadeSecoes = require('../services/atividadeSecoes');

const isolado = /^scountas_aae_teste_[a-z0-9]+$/.test(sequelize.config.database)
  && ['localhost', '127.0.0.1', '::1'].includes(sequelize.config.host);

test('Autorizações compartilhadas em banco vazio', { skip: !isolado && 'Use um banco local vazio scountas_aae_teste_*.' }, async (t) => {
  t.after(() => sequelize.close());
  await sequelize.ensureDatabase();
  const [banco] = await linhas(`SELECT to_regclass('public."SESSAO"') AS tabela`);
  assert.equal(banco.tabela, null);
  await sequelize.sync();
  await require('../migrate')();
  await require('../services/migrarCaixas')();
  await require('../services/migrarAutorizacoes')();
  await require('../services/migrarAutorizacoes')();
  // Mantém os cenários de autorização compartilhada do fluxo legado.
  await linhas('ALTER TABLE "AUTORIZACAOATIVIDADE" ALTER COLUMN fluxo_guiado SET DEFAULT false');

  const categorias = {};
  for (const nome of ['Beneficiário', 'Chefe de Seção', 'Assistente', 'Dirigente']) {
    const [cat] = await Categoria.findOrCreate({ where: { CAT_NOME: nome }, defaults: { CAT_DIRIGENTE: nome === 'Dirigente' } });
    categorias[nome] = cat.ID_CATEGORIA;
  }
  const escoteiro = await Ramo.create({ RAM_NOME: 'Escoteiro' });
  const lobinho = await Ramo.create({ RAM_NOME: 'Lobinho' });
  const secao = async (nome, ramo = lobinho) => (await Sessao.create({ SES_NOME: nome, SES_FK_RAMO: ramo.ID_RAMO })).ID_SESSAO;
  const tropa = await secao('Tropa Fênix', escoteiro);
  const seonee = await secao('Alcateia Seonee');
  const waigunga = await secao('Alcateia Waigunga');
  const roca = await secao('Alcateia Roca');
  const semChefia = await secao('Alcateia sem chefia');
  async function pessoa(nome, categoria, sessaoId, comConta = false, ativo = true) {
    const a = await Associado.create({
      ASS_INSCRICAO_UEB: nome, ASS_NOME: nome, ASS_FK_SESSAO: sessaoId,
      ASS_FK_CATEGORIA: categorias[categoria], ASS_ATIVO: ativo,
    });
    const associadoId = a.ID_ASSOCIADO;
    if (!comConta) return associadoId;
    const u = await Usuario.create({ USU_LOGIN: nome, USU_NOME: nome, USU_PERFIL: 'ASSOCIADO', USU_FK_ASSOCIADO: associadoId });
    return { id: u.ID_USUARIO, nome, associadoId, sessaoId, categoria, perfil: 'ASSOCIADO',
      dirigente: categoria === 'Dirigente', menus: [config.MENU, 'atividades'] };
  }
  const chefe = await pessoa('Chefe Fênix', 'Chefe de Seção', tropa, true);
  const chefeB = await pessoa('Chefe Seonee', 'Chefe de Seção', seonee, true);
  const chefeC = await pessoa('Chefe Waigunga', 'Chefe de Seção', waigunga, true);
  await pessoa('Outra chefia Waigunga', 'Chefe de Seção', waigunga, true);
  await pessoa('Chefe Roca', 'Chefe de Seção', roca, true);
  const dirigente = await pessoa('Presidente', 'Dirigente', tropa, true);
  const metodos = await pessoa('Métodos', 'Dirigente', tropa, true);
  const jovem = await pessoa('Patrulheiro', 'Beneficiário', tropa);
  const jovemB = await pessoa('Lobinho 1', 'Beneficiário', seonee);
  const substitutoB = await pessoa('Lobinho 2', 'Beneficiário', seonee);
  const inativo = await pessoa('Lobinho inativo', 'Beneficiário', seonee, false, false);
  const jovemC = await pessoa('Lobinho Waigunga', 'Beneficiário', waigunga);
  const adultoB = await pessoa('Assistente Seonee', 'Assistente', seonee);
  const admin = { id: (await Usuario.create({ USU_LOGIN: 'ADMIN', USU_NOME: 'Admin', USU_PERFIL: 'ADMIN' })).ID_USUARIO,
    perfil: 'ADMIN', nome: 'Admin' };
  const req = (user = chefe) => ({ user, get: () => null });
  await config.salvar({ ...await config.ler(), presidente: { associadoId: dirigente.associadoId },
    metodos: { associadoId: metodos.associadoId } }, req(admin));
  const dia = new Date(config.hoje());
  dia.setUTCDate(dia.getUTCDate() + 6 - dia.getUTCDay());
  const data = dia.toISOString().slice(0, 10);
  const base = { descricao: 'Acampamento Encano', secaoId: tropa, chefeId: chefe.associadoId, municipioId: 4202404,
    emSede: true, endereco: 'Rua do Grupo, 1', dataInicio: data, dataFim: data, horaInicio: '14:30', horaFim: '17:30',
    horarioDescritivo: 'Das 14h30 às 17h30', transporte: 'Ônibus', objetivo: 'Atividade conjunta',
    emergenciaNome: 'Contato da tropa', emergenciaTelefone: '000-000', secoes: [], participantes: [jovem], assistentes: [] };
  const conviteB = { id: seonee, participantes: [jovemB] };
  const conviteC = { id: waigunga, responsavelId: chefeC.id, participantes: [jovemC] };
  const conviteD = { id: roca, somenteAdultos: true };
  const criar = (secoes, usuario = chefe, extra) => cadastro.gravar(null, { ...base, ...extra, secoes }, req(usuario));
  const operar = (doc, acao, user = chefe, body = {}) => documentos.operar(doc.id, acao, { versao: doc.versao, ...body }, req(user));
  const deferir = (doc) => operar(doc, 'parecer', dirigente, { decisao: 'DEFERIDA' });
  const editar = (doc, mudancas, user = chefe) => cadastro.gravar(doc.id, { ...doc, ...doc.selecao, ...mudancas }, req(user));
  const pdfBase = await PDFDocument.create();
  pdfBase.addPage();
  const bytes = Buffer.from(await pdfBase.save());
  let falharEmissao = false;
  const gerarPdf = pdf.gerar;
  t.mock.method(pdf, 'gerar', async (entrada) => {
    if (falharEmissao) throw new Error('Falha simulada da emissão');
    if (process.env.TESTAR_PDF_COMPARTILHADO === '1') return gerarPdf(entrada);
    const { doc, modelo } = entrada;
    return { nome: `${doc.numero || 'Rascunho'}_${modelo}.pdf`, conteudo: bytes, tipo: 'application/pdf' };
  });

  await t.test('escopo de lookup, duplicidade, ramos, elegibilidade e validação de convites', async () => {
    const filtros = { organizadoraId: tropa, secaoId: seonee };
    const candidatos = await cadastro.opcoesParticipantes(chefe, filtros, true);
    assert.deepEqual(candidatos.jovens.map((p) => p.id), [jovemB, substitutoB]);
    assert.deepEqual(Object.keys(candidatos.jovens[0]).sort(), ['id', 'nome', 'situacao', 'ueb']);
    await assert.rejects(cadastro.opcoesParticipantes(chefeB, filtros, true), { status: 403 });
    await assert.rejects(criar([{ id: tropa }]), /distintas/);
    await assert.rejects(criar([conviteB, conviteB]), /distintas/);
    await assert.rejects(criar([{ ...conviteB, participantes: [jovemC] }]), { status: 403 });
    await assert.rejects(criar([{ ...conviteB, participantes: [inativo] }]), { status: 403 });
    await assert.rejects(criar([{ ...conviteB, responsavelId: chefeC.id }]), { status: 400 });
    for (const user of [chefe, admin, dirigente]) {
      const doc = await criar([conviteB], user);
      assert.equal(doc.secoes[0].responsavelId, chefeB.id);
      assert.equal(doc.secoes[0].ramo, 'Lobinho');
      assert.equal(doc.grupo.jovensDistintos, 2);
    }
    for (const [convite, erro] of [
      [{ id: semChefia }, /chefe responsável/],
      [{ id: waigunga, participantes: [jovemC] }, /chefe responsável/],
      [{ id: seonee }, /Selecione jovens/],
    ]) await assert.rejects(operar(await deferir(await criar([convite])), 'finalizar'), erro);
  });

  let origem;
  let derivadaB;
  let derivadaC;
  let atividade;
  await t.test('finalização concorrente é idempotente e rollback conserva a origem e as finanças', async () => {
    atividade = await Atividade.create({ ATI_DESCRICAO: base.descricao, ATI_FK_SESSAO: tropa, ATI_DATA_INI: data,
      ATI_DATA_FIN: data, ATI_HORA_INI: base.horaInicio, ATI_HORA_FIN: base.horaFim,
      ATI_MUNICIPIO_IBGE: base.municipioId, ATI_EM_SEDE: true, ATI_CUSTO_INDIV: 0 });
    const [movimentos] = await linhas('SELECT count(*)::int AS n FROM "CAIXAOPERACAO"');
    const rascunho = await deferir(await criar([conviteB, conviteC], chefe, { atividadeId: atividade.ID_ATIVIDADE }));
    falharEmissao = true;
    await assert.rejects(operar(rascunho, 'finalizar'), /Falha simulada/);
    const aposFalha = await cadastro.detalhar(rascunho.id, chefe);
    assert.equal(aposFalha.situacao, 'RASCUNHO');
    assert.equal(aposFalha.grupo.vinculadas.length, 1);
    assert.equal(aposFalha.pdfs.length, 0);
    falharEmissao = false;
    const [finalizada, repetida] = await Promise.all([operar(rascunho, 'finalizar'), operar(rascunho, 'finalizar')]);
    origem = finalizada;
    assert.equal(origem.numero, repetida.numero);
    assert.deepEqual(origem.grupo.vinculadas, repetida.grupo.vinculadas);
    assert.equal(origem.grupo.vinculadas.length, 3);
    assert.equal(origem.grupo.regularizada, false);
    assert.ok((await PDFDocument.load((await documentos.baixar(origem.id, 'padrao', chefe)).conteudo)).getPageCount() >= 1);
    assert.ok((await PDFDocument.load((await documentos.baixar(origem.id, 'detalhado', chefe)).conteudo)).getPageCount() >= 1);
    for (const [id, user, jovemId] of [[seonee, chefeB, jovemB], [waigunga, chefeC, jovemC]]) {
      const registro = origem.grupo.vinculadas.find((a) => a.secaoId === id);
      assert.equal(registro.podeConsultar, false);
      await assert.rejects(cadastro.detalhar(registro.id, chefe), { status: 404 });
      const doc = await cadastro.detalhar(registro.id, user);
      assert.equal(doc.situacao, 'RASCUNHO');
      assert.equal(doc.origemGeradora.numero, origem.numero);
      assert.equal(doc.atividadeId, atividade.ID_ATIVIDADE);
      assert.equal(doc.emergenciaNome, undefined);
      assert.deepEqual(doc.selecao.participantes, [jovemId]);
      assert.deepEqual(doc.secoes, []);
      assert.deepEqual(doc.signatarios, []);
      assert.deepEqual(doc.pdfs, []);
      assert.equal(doc.grupo.vinculadas[0].podeConsultar, false);
      const [notificacao] = await linhas(`SELECT count(*)::int AS n FROM "NOTIFICACAO_CREDITO"
        WHERE "NTC_FK_USUARIO" = $usuario AND "NTC_DADOS"->>'autorizacaoId' = $id AND "NTC_DADOS"->>'situacao' = 'DERIVADA_GERADA'`,
      { usuario: user.id, id: String(doc.id) });
      assert.equal(notificacao.n, 1);
      if (id === seonee) derivadaB = doc;
      else derivadaC = doc;
    }
    const [n] = await linhas('SELECT count(*)::int AS n FROM "CAIXAOPERACAO"');
    assert.equal(n.n, movimentos.n);
    assert.equal(await Atividade.count(), 1);
    assert.equal(await PrestacaoContas.count(), 0);
    assert.equal(await SolCredito.count(), 0);
  });

  await t.test('participantes efetivos, parecer, numeração e conferências são independentes', async () => {
    assert.equal(origem.parecer.decisao, 'DEFERIDA');
    assert.equal(derivadaB.parecer, null);
    assert.equal(derivadaB.origemId, origem.id);
    await assert.rejects(editar(derivadaB, { transporte: 'Van' }, chefeB), /dados gerais/);
    await assert.rejects(editar(derivadaB, { secoes: [conviteC] }, chefeB), /Somente a autorização de origem/);
    derivadaB = await editar(derivadaB, { participantes: [substitutoB], assistentes: [adultoB], emergenciaNome: 'Chefia local' }, chefeB);
    assert.ok(origem.secoes.find((s) => s.id === seonee).participantes.includes(jovemB));
    const relatorioAtual = await cadastro.detalhar(origem.id, chefe);
    assert.ok(relatorioAtual.grupo.participantesEfetivos.some((p) => p.id === substitutoB));
    assert.ok(!relatorioAtual.grupo.participantesEfetivos.some((p) => p.id === jovemB));
    await assert.rejects(operar(derivadaB, 'finalizar'), { status: 404 });
    derivadaB = await operar(await deferir(derivadaB), 'finalizar', chefeB);
    assert.notEqual(derivadaB.numero, origem.numero);
    assert.equal(derivadaB.grupo.vinculadas.length, 3);
    assert.equal(derivadaB.signatarios[0].nome, chefeB.nome);
    derivadaB = await documentos.modificarPdf(derivadaB.id,
      { versao: derivadaB.versao, nome: 'assinado.pdf', tipo: 'application/pdf', conteudo: bytes }, req(chefeB));
    assert.ok(derivadaB.pdfs.some((p) => p.tipo === 'ASSINADO'));
    const origemAtual = await cadastro.detalhar(origem.id, chefe);
    assert.ok(!origemAtual.pdfs.some((p) => p.tipo === 'ASSINADO'));
    assert.deepEqual(origemAtual.parecer, origem.parecer);
    assert.equal((await cadastro.listar(chefeB, { tipo: 'DERIVADA', organizadoraId: tropa, derivadasPendentes: '1' })).length, 1);
  });

  await t.test('revisão atualiza rascunhos, preserva assinados e gera somente a nova seção', async () => {
    const revisao = await operar(origem, 'revisar', chefe, { motivo: 'Alterar o transporte' });
    const rascunho = await editar(revisao, { transporte: 'Van', secoes: [...revisao.secoes, conviteD] });
    const C = await cadastro.detalhar(derivadaC.id, chefeC);
    const B = await cadastro.detalhar(derivadaB.id, chefeB);
    assert.equal(C.transporte, 'Van');
    assert.equal(B.transporte, 'Ônibus');
    assert.equal(B.grupo.divergente, true);
    assert.deepEqual((await documentos.baixar(B.id, 'assinado', chefeB)).conteudo, bytes);
    assert.ok((await cadastro.historico(C.id, chefeC)).some((h) => h.tipo === 'DADOS_COMPARTILHADOS_ATUALIZADOS'));
    await assert.rejects(editar(rascunho, { secoes: rascunho.secoes.filter((s) => s.id !== seonee) }), /Cancele a autorização/);
    origem = await operar(await deferir(rascunho), 'finalizar');
    assert.equal(origem.grupo.vinculadas.length, 4);
    assert.ok(origem.grupo.vinculadas.some((a) => a.id === B.id));
    const nova = await cadastro.detalhar(origem.grupo.vinculadas.find((a) => a.secaoId === roca).id, admin);
    assert.equal(nova.somenteAdultos, true);
    assert.deepEqual(nova.selecao.participantes, []);
    const removida = await operar(B, 'cancelar', chefeB, { motivo: 'Seção desistiu' });
    assert.equal(removida.situacao, 'CANCELADA');
    assert.notEqual((await cadastro.detalhar(origem.id, chefe)).situacao, 'CANCELADA');
    const novaRevisao = await operar(origem, 'revisar', chefe, { motivo: 'Retirar seção cancelada' });
    origem = await editar(novaRevisao, { secoes: novaRevisao.secoes.filter((s) => s.id !== seonee) });
    assert.ok((await cadastro.historico(origem.id, chefe)).some((h) => h.tipo === 'SECAO_REMOVIDA'));
    assert.equal((await cadastro.detalhar(B.id, chefeB)).situacao, 'CANCELADA');
  });

  await t.test('prontidão documental só é concluída após autorizar todas as seções exigidas', async () => {
    origem = await operar(await deferir(origem), 'finalizar');
    async function autorizar(doc, user) {
      doc = await documentos.modificarPdf(doc.id, { versao: doc.versao, nome: 'assinado.pdf',
        tipo: 'application/pdf', conteudo: bytes }, req(user));
      const arquivo = doc.pdfs.find((p) => p.tipo === 'ASSINADO');
      const ref = { documentoId: arquivo.id, sha256: arquivo.sha256 };
      for (const papel of ['CHEFE', 'METODOS', 'PRESIDENTE']) {
        doc = await operar(doc, 'conferir', metodos, { ...ref, papel, conferida: true, confirmado: true });
      }
      return operar(doc, 'autorizar', dirigente, { ...ref, conferenciaFinal: true });
    }
    origem = await autorizar(origem, chefe);
    assert.equal(origem.grupo.regularizada, false);
    const C = await cadastro.detalhar(derivadaC.id, chefeC);
    const docRoca = origem.grupo.vinculadas.find((a) => a.secaoId === roca);
    const D = await cadastro.detalhar(docRoca.id, admin);
    await autorizar(await operar(await deferir(C), 'finalizar', chefeC), chefeC);
    const ultima = await autorizar(await operar(await deferir(D), 'finalizar', admin), admin);
    assert.equal(ultima.grupo.regularizada, true);
    assert.equal((await cadastro.detalhar(origem.id, chefe)).grupo.regularizada, true);
  });

  await t.test('alteração no cadastro da atividade sinaliza revisão sem sobrescrever documentos', async () => {
    const original = await documentos.baixar(origem.id, 'original', chefe);
    const atividadeId = atividade.ID_ATIVIDADE;
    await sequelize.transaction(async (transaction) => {
      const atual = await Atividade.findByPk(atividadeId, { transaction, lock: transaction.LOCK.UPDATE });
      const secoes = await atividadeSecoes.listar([atividadeId], transaction);
      const antes = dadosDaAtividade(atual, secoes);
      await atual.update({ ATI_HORA_INI: '14:45' }, { transaction });
      await atividadeAlterada(atividadeId, antes, dadosDaAtividade(atual, secoes), req(), transaction);
    });
    const divergente = await cadastro.detalhar(origem.id, chefe);
    assert.equal(divergente.divergenciaAtividade, true);
    assert.equal(divergente.grupo.regularizada, false);
    assert.deepEqual((await documentos.baixar(origem.id, 'original', chefe)).conteudo, original.conteudo);
    const [indicador] = (await require('../services/autorizacaoIntegracaoAtividade').indicadores(
      [await Atividade.findByPk(atividadeId)], chefe, [],
    )).values();
    assert.equal(indicador.documentacaoCompartilhadaRegularizada, false);
    assert.equal(indicador.divergencia, true);
  });

  await t.test('cancelamento da atividade identifica impactos e encerra autorizações com auditoria', async () => {
    const impacto = await atividades.impactoCancelamento(atividade.ID_ATIVIDADE, chefe);
    assert.equal(impacto.autorizacoes.length, 3);
    assert.equal(impacto.creditos, 0);
    await atividades.cancelar(atividade.ID_ATIVIDADE, 'Atividade cancelada', chefe);
    assert.equal((await cadastro.detalhar(origem.id, chefe)).grupo.vinculadas.every((a) => a.situacao === 'CANCELADA'), true);
    assert.equal((await atividades.cancelar(atividade.ID_ATIVIDADE, 'Reenvio', chefe).catch((e) => e)).status, 409);
    assert.ok((await cadastro.historico(origem.id, chefe)).some((h) => h.tipo === 'ATIVIDADE_CANCELADA'));
  });

  await t.test('atividade sem cadastro vinculado também permite cancelar o grupo com justificativa', async () => {
    const doc = await operar(await deferir(await criar([conviteB])), 'finalizar');
    assert.equal(doc.grupo.podeCancelarAtividade, true);
    await assert.rejects(operar(doc, 'cancelar-atividade'), { status: 400 });
    const cancelada = await operar(doc, 'cancelar-atividade', chefe, { motivo: 'Programação cancelada.' });
    assert.ok(cancelada.grupo.vinculadas.every((a) => a.situacao === 'CANCELADA'));
  });
});
