const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const {
  sequelize, Ramo, Sessao, Categoria, Associado, Evento, Atividade, Usuario,
  LanCredito, SolCreditoDoc, SolCredito, UsoCredito, BaixaCredito, NotificacaoCredito, HistAssociado,
} = require('../models');
const { FATOS, ORIGENS } = require('../constants/historicoAssociado');
const docs = require('../services/solicitacaoService');
const baixa = require('../services/baixaService');
const atividades = require('../services/atividadeService');
const migrar = require('../services/migrarSolicitacoes');
const migrarCancelamento = require('../services/migrarCancelamentoAtividade');
const { saldoAssociado, reservarCredito } = require('../services/creditoService');
const { criarEscopo } = require('../services/userAccessScope');

const isolado = /^scountas_documentos_teste_[a-z0-9]+$/.test(sequelize.config.database)
  && ['localhost', '127.0.0.1', '::1'].includes(sequelize.config.host);
const testeIsolado = (name, fn) => test(name, { skip: !isolado && 'Use um banco PostgreSQL local scountas_documentos_teste_* vazio.' }, fn);
const gestor = { perfil: 'ADMIN' };
const erro = (status) => (error) => error.status === status;

testeIsolado('Documentos preservam o histórico e reservam, decidem e baixam atomicamente', async (t) => {
  t.after(() => sequelize.close());
  await sequelize.sync();
  await require('../services/migrarCaixas')();
  await require('../services/migrarAutorizacoes')();
  await NotificacaoCredito.sync();
  const ramo = await Ramo.create({ RAM_NOME: 'Escoteiro' });
  const sessao = await Sessao.create({ SES_NOME: 'Teste', SES_FK_RAMO: ramo.ID_RAMO });
  const cat = await Categoria.create({ CAT_NOME: 'Beneficiário' });
  const catChefe = await Categoria.create({ CAT_NOME: 'Chefe de Seção' });
  const associado = (nome, categoria = cat) => Associado.create({
    ASS_INSCRICAO_UEB: nome, ASS_NOME: nome, ASS_FK_SESSAO: sessao.ID_SESSAO,
    ASS_FK_CATEGORIA: categoria.ID_CATEGORIA, ASS_ATIVO: true, ASS_RECEBE_CREDITO: true,
  });
  const chefe = await associado('Chefe teste', catChefe);
  const ana = await associado('Ana teste');
  const bia = await associado('Bia teste');
  const caio = await associado('Caio teste');
  const atividade = (descricao) => Atividade.create({
    ATI_FK_SESSAO: sessao.ID_SESSAO, ATI_DESCRICAO: descricao,
    ATI_DATA_INI: '2026-01-01', ATI_DATA_FIN: '2099-12-31', ATI_CUSTO_INDIV: 100,
  });
  const primeira = await atividade('Primeira');
  const segunda = await atividade('Segunda');
  const terceira = await atividade('Terceira');
  const quarta = await atividade('Quarta');
  const usuario = await Usuario.create({ USU_LOGIN: 'ADMIN', USU_NOME: 'Gestor teste', USU_PERFIL: 'ADMIN' });
  gestor.id = usuario.ID_USUARIO;
  const evento = await Evento.create({ EVE_DESCRICAO: 'Evento teste', EVE_DATA_REAL: '2026-01-01', EVE_VALOR: 100, EVE_PERCENTUAL: 100 });
  const lancar = (pessoa, valor, data) => LanCredito.create({
    LCR_FK_ASSOCIADO: pessoa.ID_ASSOCIADO, LCR_FK_EVENTO: evento.ID_EVENTO, LCR_DATA: data,
    LCR_VALOR: valor, LCR_VALOR_TOTAL: valor, LCR_PERCENTUAL: 100,
  });
  const origem = await lancar(ana, 100, '2026-01-01');
  await lancar(ana, 40, '2026-02-01');
  await lancar(bia, 90, '2026-01-01');
  await lancar(caio, 50, '2026-01-01');
  const chefeId = chefe.ID_ASSOCIADO;
  const item = (pessoa, valor) => ({ associadoId: pessoa.ID_ASSOCIADO, valor });
  const payload = (atv, itens) => ({ chefeId, atividadeId: atv.ID_ATIVIDADE, data: '2026-01-01', itens, valorTotal: 1 });
  const saldo = (pessoa) => saldoAssociado(pessoa.ID_ASSOCIADO);
  const parcelas = (id, situacao = 'RESERVADO') =>
    UsoCredito.findAll({ where: { UCS_FK_SOLCREDITO: id, UCS_SITUACAO: situacao }, order: [['ID_USOCREDITO', 'ASC']] });

  // Recria o formato legado somente neste banco isolado recém-criado.
  await sequelize.query('ALTER TABLE "SOLCREDITO" DROP COLUMN "SCR_FK_DOCUMENTO"');
  const [[legado]] = await sequelize.query(`
    INSERT INTO "SOLCREDITO" ("SCR_DATA", "SCR_FK_CHEFESESSAO", "SCR_FK_ASSOCIADO", "SCR_FK_ATIVIDADE", "SCR_VALOR", "SCR_SITUACAO")
    VALUES ('2026-01-01', :chefeId, :associadoId, :atividadeId, 5, 'ABERTA') RETURNING "ID_SOLCREDITO"
  `, { replacements: { chefeId, associadoId: ana.ID_ASSOCIADO, atividadeId: quarta.ID_ATIVIDADE } });
  await sequelize.transaction((transaction) => reservarCredito({
    associadoId: ana.ID_ASSOCIADO, solicitacaoId: legado.ID_SOLCREDITO, valor: 5, transaction,
  }));
  const [legadoUso] = await parcelas(legado.ID_SOLCREDITO);
  await migrar();
  await migrar();
  await sequelize.query('ALTER TABLE "ATIVIDADE" DROP COLUMN "ATI_SITUACAO"');
  await sequelize.transaction(migrarCancelamento);
  await sequelize.transaction(migrarCancelamento);
  assert.equal((await primeira.reload()).ATI_SITUACAO, 'ABERTA');
  const antigo = await docs.detalhar(legado.ID_SOLCREDITO, gestor);
  assert.equal(antigo.itens[0].id, legado.ID_SOLCREDITO);
  assert.equal(antigo.itens[0].usos[0].id, legadoUso.ID_USOCREDITO);
  assert.equal(await saldo(ana), 135);

  await assert.rejects(docs.gravar(null, payload(primeira, [item(ana, 20), item(ana, 20)]), gestor), erro(400));
  await assert.rejects(docs.gravar(null, payload(primeira, [item(ana, 20), item(bia, 1000)]), gestor), erro(400));
  assert.equal(await SolCreditoDoc.count(), 1);
  assert.equal(await saldo(ana), 135);

  const nova = await docs.gravar(null, payload(primeira, [item(ana, 30), item(bia, 40)]), gestor);
  assert.equal(nova.valor, 70);
  assert.equal(nova.situacao, 'ABERTA');
  assert.equal(nova.quantidade, 2);
  assert.equal(await saldo(ana), 105);
  assert.equal(await saldo(bia), 50);
  const idAna = nova.itens[0].id;
  const idBia = nova.itens[1].id;
  const [reservaAna] = await parcelas(idAna);
  const [reservaBia] = await parcelas(idBia);
  await assert.rejects(docs.gravar(null, payload(segunda, [item(ana, 106)]), gestor), erro(400));
  await assert.rejects(docs.gravar(null, payload(primeira, [item(ana, 1)]), gestor), erro(409));

  const editada = await docs.gravar(nova.id, payload(primeira, [item(ana, 50), item(bia, 15)]), gestor);
  assert.equal(editada.valor, 65);
  assert.deepEqual((await parcelas(idAna)).map((p) => [p.UCS_FK_LANCREDITO, Number(p.UCS_VALOR)]), [[origem.ID_LANCREDITO, 30], [origem.ID_LANCREDITO, 20]]);
  assert.equal((await parcelas(idAna))[0].ID_USOCREDITO, reservaAna.ID_USOCREDITO);
  assert.equal((await parcelas(idBia))[0].ID_USOCREDITO, reservaBia.ID_USOCREDITO);
  assert.equal(Number((await parcelas(idBia, 'LIBERADO'))[0].UCS_VALOR), 25);
  const contexto = await docs.contexto(chefeId, nova.id, gestor);
  assert.equal(contexto.associados.find((row) => row.id === ana.ID_ASSOCIADO).saldo, 135);
  await assert.rejects(docs.gravar(nova.id, payload(primeira, [item(ana, 60), item(bia, 999)]), gestor), erro(400));
  assert.equal((await docs.detalhar(nova.id, gestor)).valor, 65);
  assert.equal(await saldo(ana), 85);

  const removida = await docs.gravar(null, payload(segunda, [item(ana, 40), item(bia, 45)]), gestor);
  const semBia = await docs.gravar(removida.id, payload(segunda, [item(ana, 40)]), gestor);
  assert.equal(semBia.quantidade, 1);
  assert.equal(await saldo(bia), 75);
  await docs.excluir(removida.id, gestor);
  assert.equal(await saldo(ana), 85);
  assert.equal((await docs.detalhar(removida.id, gestor)).situacao, 'CANCELADA');

  const disputas = await Promise.allSettled([
    docs.gravar(null, payload(segunda, [item(caio, 40)]), gestor),
    docs.gravar(null, payload(terceira, [item(caio, 40)]), gestor),
  ]);
  assert.equal(disputas.filter((result) => result.status === 'fulfilled').length, 1);
  await docs.excluir(disputas.find((result) => result.status === 'fulfilled').value.id, gestor);
  assert.equal(await saldo(caio), 50);

  await t.test('Decisão e baixa operam sobre o documento completo', async () => {
    const rejeitada = await docs.gravar(null, payload(segunda, [item(ana, 20), item(bia, 15)]), gestor);
    await baixa.rejeitar([rejeitada.id], { usuarioId: gestor.id, motivo: 'Teste rejeição integral' });
    const historico = await docs.detalhar(rejeitada.id, gestor);
    assert.equal(historico.motivo, 'Teste rejeição integral');
    assert.equal(historico.decisor, 'Gestor teste');
    assert.equal(historico.situacao, 'REJEITADA');
    assert.ok(historico.decisaoEm);
    assert.equal(await saldo(ana), 85);
    assert.equal(await saldo(bia), 75);
    await assert.rejects(docs.excluir(rejeitada.id, gestor), erro(409));

    await baixa.autorizar([nova.id], { usuarioId: gestor.id });
    assert.equal((await parcelas(idAna)).length, 2);
    assert.equal(await saldo(ana), 85);
    await assert.rejects(docs.gravar(nova.id, payload(primeira, [item(ana, 20)]), gestor), erro(409));
    await assert.rejects(docs.excluir(nova.id, gestor), erro(409));

    const entrada = { solicitacaoIds: [nova.id], data: '2026-01-02', usuarioId: gestor.id };
    assert.equal(await NotificacaoCredito.count(), 2);
    const criarNotificacoes = NotificacaoCredito.bulkCreate;
    NotificacaoCredito.bulkCreate = async function simularFalha(rows, options) {
      await criarNotificacoes.call(this, rows, options);
      throw new Error('Falha simulada após registrar a notificação');
    };
    try {
      await assert.rejects(baixa.baixar(entrada), /Falha simulada/);
    } finally {
      NotificacaoCredito.bulkCreate = criarNotificacoes;
    }
    assert.equal(await BaixaCredito.count(), 0);
    assert.equal(await NotificacaoCredito.count(), 2);
    assert.equal((await docs.detalhar(nova.id, gestor)).situacao, 'AUTORIZADA');
    assert.equal((await parcelas(idAna, 'CONSUMIDO')).length, 0);
    assert.equal((await parcelas(idAna)).length, 2);
    assert.equal(await saldo(ana), 85);
    const tentativas = await Promise.allSettled([
      baixa.baixar(entrada),
      baixa.baixar(entrada),
      docs.gravar(null, payload(terceira, [item(ana, 86)]), gestor),
    ]);
    assert.equal(tentativas.slice(0, 2).filter((result) => result.status === 'fulfilled').length, 1);
    assert.equal(tentativas[2].status, 'rejected');
    assert.equal(tentativas[2].reason.status, 400);
    assert.equal(await BaixaCredito.count(), 1);
    assert.equal(await NotificacaoCredito.count(), 3);
    const final = await docs.detalhar(nova.id, gestor);
    assert.equal(final.situacao, 'BAIXADA');
    assert.equal(final.responsavelBaixa, 'Gestor teste');
    assert.equal(final.itens.length, 2);
    assert.equal(final.itens[0].usos.filter((uso) => uso.situacao === 'CONSUMIDO').length, 2);
    assert.equal(await saldo(ana), 85);
    assert.equal(await saldo(bia), 75);
    await assert.rejects(docs.excluir(nova.id, gestor), erro(409));
    await baixa.estornar({ baixaId: final.baixaId, usuarioId: gestor.id });
    assert.equal((await docs.detalhar(nova.id, gestor)).situacao, 'ESTORNADA');
    assert.equal(await saldo(ana), 135);
    assert.equal(await saldo(bia), 90);
  });

  await t.test('A API preserva leituras legadas e proíbe operações sobre parte do documento', async (api) => {
    const auth = require('../middleware/requireAuth');
    const { allowedOrigin } = require('../middleware/originCheck');
    const { once } = require('node:events');
    const contaChefe = await Usuario.create({
      USU_LOGIN: 'CHEFE-TESTE', USU_NOME: 'Chefe teste', USU_PERFIL: 'ASSOCIADO', USU_FK_ASSOCIADO: chefeId,
    });
    const chefeUser = {
      id: contaChefe.ID_USUARIO, perfil: 'ASSOCIADO', categoria: 'Chefe de Seção',
      associadoId: chefeId, sessaoId: sessao.ID_SESSAO, menus: ['solicitacoes-ramo', 'historico-associado'],
    };
    chefeUser.escopoAcesso = criarEscopo(chefeUser, { ...sessao.get(), Ramo: ramo });
    const outroChefe = await associado('Outro chefe', catChefe);
    const secaoExterna = await Sessao.create({ SES_NOME: 'Seção fora do escopo', SES_FK_RAMO: ramo.ID_RAMO });
    const outroEscopo = criarEscopo(chefeUser, { ...secaoExterna.get(), Ramo: ramo });
    const perfis = {
      chefe: chefeUser,
      outro: { ...chefeUser, id: 201, associadoId: outroChefe.ID_ASSOCIADO },
      semMenu: { ...chefeUser, menus: [] },
      outraSecao: { ...chefeUser, sessaoId: secaoExterna.ID_SESSAO, escopoAcesso: outroEscopo },
      origens: { ...chefeUser, menus: ['historico-associado', 'lancamentos', 'atividades'] },
      origensOutraSecao: { ...chefeUser, sessaoId: secaoExterna.ID_SESSAO, escopoAcesso: outroEscopo,
        menus: ['historico-associado', 'lancamentos', 'atividades'] },
    };
    function autenticar(req, res, next) {
      req.user = perfis[req.get('x-test-profile')] || gestor;
      next();
    }
    api.mock.method(auth, 'requireAuth', autenticar);
    api.mock.method(auth, 'requireAuthPassivo', autenticar);
    const { app } = require('../index');
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    api.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
    const url = 'http://127.0.0.1:' + server.address().port + '/api';
    const request = (path, method = 'GET', body, profile = 'admin', headers = {}) => fetch(url + path, {
      method, headers: { 'content-type': 'application/json', origin: allowedOrigin(), 'x-test-profile': profile, ...headers },
      body: body && JSON.stringify(body),
    });
    perfis.financeiro = { ...chefeUser, categoria: 'Dirigente', dirigente: true, menus: ['baixas'] };
    perfis.financeiro.escopoAcesso = criarEscopo(perfis.financeiro, { ...sessao.get(), Ramo: ramo });
    async function conferirPendencias() {
      const grupos = await (await request('/notificacoes/pendencias')).json();
      for (const situacao of ['ABERTA', 'AUTORIZADA']) {
        const grade = await (await request('/baixas/solicitacoes?formato=documento&situacao=' + situacao)).json();
        const grupo = grupos.find((g) => g.situacao === situacao);
        assert.equal(grupo?.quantidade || 0, grade.length);
        assert.equal(Math.round(Number(grupo?.valor || 0) * 100),
          grade.reduce((total, row) => total + Math.round(row.valor * 100), 0));
      }
      assert.deepEqual(await (await request('/notificacoes/pendencias', 'GET', undefined, 'financeiro')).json(), grupos);
    }
    assert.equal((await request('/notificacoes/pendencias', 'GET', undefined, 'semMenu')).status, 403);
    perfis.semMenu.menus = ['baixas'];
    assert.equal((await request('/notificacoes/pendencias', 'GET', undefined, 'semMenu')).status, 200);
    perfis.semMenu.menus = [];
    assert.equal((await request('/notificacoes/pendencias', 'GET', undefined, 'semMenu')).status, 403);
    await conferirPendencias();
    const dadosPedido = payload(terceira, [item(ana, 10), item(bia, 20)]);
    const chavePedido = { 'Idempotency-Key': randomUUID() };
    const response = await request('/solicitacoes', 'POST', dadosPedido, 'chefe', chavePedido);
    assert.equal(response.status, 201);
    const doc = await response.json();
    const repeticao = await request('/solicitacoes', 'POST', dadosPedido, 'chefe', chavePedido);
    assert.equal(repeticao.status, 201);
    assert.equal((await repeticao.json()).id, doc.id);
    await conferirPendencias();
    const pacote = { formato: 'documento', ids: [doc.id] };
    const itemId = doc.itens[0].id;
    assert.ok((await (await request('/solicitacoes?formato=documento', 'GET', undefined, 'chefe')).json())
      .some((row) => row.id === doc.id && row.quantidade === 2 && row.sessaoId === sessao.ID_SESSAO
        && row.sessaoNome === 'Teste' && row.ramoNome === 'Escoteiro'));
    assert.ok((await (await request('/solicitacoes')).json()).some((row) => row.id === itemId && row.associadoId));
    assert.equal((await request('/solicitacoes/' + itemId, 'DELETE')).status, 409);
    assert.equal((await request('/baixas/autorizar', 'POST', { ids: [itemId] })).status, 409);
    assert.equal((await request('/baixas/autorizar', 'POST', pacote, 'chefe')).status, 403);
    assert.equal((await request('/baixas/autorizar', 'POST', pacote)).status, 200);
    await conferirPendencias();
    assert.equal((await request('/baixas/reabrir', 'POST', pacote)).status, 409);
    assert.equal((await request('/solicitacoes/' + doc.id + '?formato=documento', 'DELETE')).status, 409);
    assert.equal((await request('/baixas', 'POST', { solicitacaoIds: [itemId] })).status, 409);
    assert.equal((await request('/baixas', 'POST', { formato: 'documento', solicitacaoIds: [doc.id], data: '2026-01-02' })).status, 201);
    await conferirPendencias();
    const consulta = await (await request('/baixas/solicitacoes/' + doc.id)).json();
    assert.equal(consulta.situacao, 'BAIXADA');
    assert.ok(consulta.itens.every((row) => row.usos.some((uso) => uso.situacao === 'CONSUMIDO')));

    const buscarAvisos = async (profile, query = '') =>
      (await request('/notificacoes' + query, 'GET', undefined, profile)).json();
    const marcarLida = (aviso, profile) => request(`/notificacoes/${aviso.id}/lida`, 'PUT', undefined, profile);
    const avisos = await buscarAvisos('chefe');
    assert.deepEqual(avisos.itens.map((aviso) => aviso.situacao), ['PAGA', 'AUTORIZADA', 'PAGA', 'AUTORIZADA', 'REJEITADA']);
    const [paga, autorizada] = avisos.itens;
    const origem = '/solicitacoes/' + autorizada.solicitacaoId;
    const documentoAtual = await (await request(origem, 'GET', undefined, 'chefe')).json();
    assert.equal(documentoAtual.situacao, 'BAIXADA');
    assert.equal((await request(origem, 'GET', undefined, 'outro')).status, 403);
    assert.equal((await request(origem, 'GET', undefined, 'semMenu')).status, 403);
    assert.deepEqual({
      solicitacaoId: paga.solicitacaoId, dataSolicitacao: paga.dataSolicitacao,
      atividadeDescricao: paga.atividadeDescricao, chefeNome: paga.chefeNome,
      quantidade: paga.quantidade, valor: paga.valor, decisor: paga.decisor, dataPagamento: paga.dataPagamento,
    }, {
      solicitacaoId: doc.id, dataSolicitacao: '2026-01-01', atividadeDescricao: 'Terceira', chefeNome: 'Chefe teste',
      quantidade: 2, valor: 30, decisor: 'Gestor teste', dataPagamento: '2026-01-02',
    });
    assert.equal(paga.decisaoEm, autorizada.decisaoEm);
    assert.ok(paga.decisaoEm);
    assert.equal(avisos.itens.at(-1).motivo, 'Teste rejeição integral');
    assert.deepEqual(await buscarAvisos('outro'), { itens: [], proximaPagina: null });
    assert.deepEqual(await buscarAvisos('outro', '/nao-lidas'), { total: 0 });
    assert.equal((await marcarLida(paga, 'outro')).status, 204);
    assert.deepEqual(await buscarAvisos('chefe', '/nao-lidas'), { total: 5 });
    assert.equal((await marcarLida(paga, 'chefe')).status, 204);
    assert.equal((await marcarLida(paga, 'chefe')).status, 204);
    assert.deepEqual(await buscarAvisos('chefe', '/nao-lidas'), { total: 4 });
    assert.equal((await request('/notificacoes/lidas', 'PUT', undefined, 'outro')).status, 204);
    assert.deepEqual(await buscarAvisos('chefe', '/nao-lidas'), { total: 4 });
    assert.equal((await request('/notificacoes/lidas', 'PUT', undefined, 'chefe')).status, 204);
    assert.deepEqual(await buscarAvisos('chefe', '/nao-lidas'), { total: 0 });
    assert.equal((await buscarAvisos('chefe')).itens[0].lida, true);
    assert.equal((await buscarAvisos('chefe', `?antesDe=${paga.id}`)).itens[0].id, autorizada.id);

    const antigoId = legado.ID_SOLCREDITO;
    assert.equal((await request('/baixas/autorizar', 'POST', { ids: [antigoId] })).status, 200);
    assert.equal((await request('/baixas/reabrir', 'POST', { ids: [antigoId] })).status, 200);
    assert.equal((await docs.detalhar(antigoId, gestor)).situacao, 'ABERTA');

    await api.test('Consulta auditável e paginada com permissão e escopo de seção', async () => {
      const base = '/historico-associado/associados';
      const opcoes = '/historico-associado/sessoes';
      const path = base + '/' + ana.ID_ASSOCIADO;
      const externa = await Sessao.create({ SES_NOME: 'Outra seção', SES_FK_RAMO: ramo.ID_RAMO, SES_ATIVO: false });
      const anaExterna = await Associado.create({
        ASS_INSCRICAO_UEB: '0007/3', ASS_NOME: 'Ana externa', ASS_FK_SESSAO: externa.ID_SESSAO,
        ASS_FK_CATEGORIA: cat.ID_CATEGORIA, ASS_ATIVO: false,
      });
      assert.equal((await request(base, 'GET', undefined, 'semMenu')).status, 403);
      assert.equal((await request(opcoes, 'GET', undefined, 'semMenu')).status, 403);
      const sessoesChefe = await (await request(opcoes, 'GET', undefined, 'chefe')).json();
      assert.deepEqual(sessoesChefe, [{ id: sessao.ID_SESSAO, nome: 'Teste', ramoNome: 'Escoteiro' }]);
      const sessoesAdmin = await (await request(opcoes)).json();
      assert.ok(sessoesAdmin.some((opcao) => opcao.id === externa.ID_SESSAO));
      assert.equal((await request(path + '/ocorrencias', 'GET', undefined, 'outraSecao')).status, 404);
      assert.equal((await request(path + '/resumo', 'GET', undefined, 'outraSecao')).status, 404);
      assert.equal((await request(path + '/ocorrencias', 'POST', {})).status, 404);
      const chefePath = base + '/' + chefeId;
      for (const sufixo of ['/resumo', '/ocorrencias', '/operadores', '/exportacao']) {
        assert.equal((await request(chefePath + sufixo)).status, 404);
      }
      const categoriaManipulada = await (await request(base + '?categoriaId=' + catChefe.ID_CATEGORIA + '&tamanho=1')).json();
      assert.equal(categoriaManipulada.total, await Associado.count({ where: { ASS_FK_CATEGORIA: cat.ID_CATEGORIA } }));
      assert.deepEqual(categoriaManipulada.linhas.map((row) => row.categoria), ['Beneficiário']);
      const busca = encodeURIComponent(JSON.stringify([{ valor: 'Ana', negativa: false }]));
      const filtrosLista = `${base}?busca=${busca}&ordenar=ramo&tamanho=1`;
      const lista = await (await request(`${filtrosLista}&ativo=sim&sessaoId=${sessao.ID_SESSAO}`, 'GET', undefined, 'chefe')).json();
      assert.equal(lista.total, 1);
      const [{ saldoDisponivel, ...cadastro }] = lista.linhas;
      assert.equal(cadastro.id, ana.ID_ASSOCIADO);
      assert.equal(cadastro.inscricao, ana.ASS_INSCRICAO_UEB);
      assert.equal(cadastro.ativo, true);
      const filtroExterna = `${filtrosLista}&ativo=nao&sessaoId=${externa.ID_SESSAO}`;
      const outraLista = await (await request(filtroExterna)).json();
      assert.equal(outraLista.total, 1);
      assert.equal(outraLista.linhas[0].id, anaExterna.ID_ASSOCIADO);
      assert.equal(outraLista.linhas[0].inscricao, '0007/3');
      assert.equal(outraLista.linhas[0].ativo, false);
      assert.equal(outraLista.linhas[0].saldoDisponivel, 0);
      assert.deepEqual(await (await request(filtroExterna, 'GET', undefined, 'chefe')).json(), { total: 0, linhas: [] });
      assert.equal((await request(base + '?sessaoId=invalida')).status, 400);
      const resumo = await (await request(path + '/resumo')).json();
      assert.deepEqual(resumo.associado, cadastro);
      assert.equal(resumo.financeiro.creditos, 140);
      assert.equal(saldoDisponivel, resumo.financeiro.disponivel);
      assert.equal(resumo.financeiro.disponivel, await saldo(ana));
      assert.equal(resumo.financeiro.disponivel, 140 - resumo.financeiro.reservado - resumo.financeiro.utilizado);
      const usos = await UsoCredito.findAll({
        where: { UCS_FK_LANCREDITO: (await LanCredito.findAll({
          where: { LCR_FK_ASSOCIADO: ana.ID_ASSOCIADO },
        })).map((row) => row.ID_LANCREDITO) },
      });
      const totalUso = (situacao) => usos.filter((uso) => uso.UCS_SITUACAO === situacao)
        .reduce((total, uso) => total + Number(uso.UCS_VALOR), 0);
      assert.equal(resumo.financeiro.reservado, totalUso('RESERVADO'));
      assert.equal(resumo.financeiro.utilizado, totalUso('CONSUMIDO') + totalUso('ESTORNO'));
      assert.ok(resumo.financeiro.estornado > 0);
      assert.equal(resumo.financeiro.estornado, -totalUso('ESTORNO'));
      assert.equal(resumo.financeiro.solicitado,
        Number(await SolCredito.sum('SCR_VALOR', { where: { SCR_FK_ASSOCIADO: ana.ID_ASSOCIADO } })));
      const inativos = await (await request(`${base}?busca=${busca}&ativo=nao&sessaoId=${sessao.ID_SESSAO}`)).json();
      assert.equal(inativos.total, 0);

      const filtros = new URLSearchParams({ fato: FATOS.SOLICITACAO_CREDITO, contaId: contaChefe.ID_USUARIO, tamanho: 1 });
      const leitura = await (await request(path + '/ocorrencias?' + filtros)).json();
      assert.equal(leitura.total, 1);
      assert.equal(leitura.linhas.length, 1);
      const [solicitacao] = leitura.linhas;
      assert.deepEqual(solicitacao.origem, { tipo: ORIGENS.SOLICITACAO, id: doc.id });
      assert.equal(solicitacao.usuarioAssociadoId, chefeId);
      assert.equal(solicitacao.dados.valor, 10);
      assert.equal(solicitacao.dados.beneficiario, 'Ana teste');
      assert.deepEqual(solicitacao.dados.partes.filter((parte) => parte.negrito)
        .map((parte) => parte.texto.replace(/\s/g, ' ')), ['R$ 10,00', 'Chefe teste', 'Terceira']);
      const dia = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date(solicitacao.dataHora));
      filtros.set('de', dia);
      filtros.set('ate', dia);
      assert.equal((await (await request(path + '/ocorrencias?' + filtros)).json()).total, 1);
      filtros.set('pagina', '2');
      assert.deepEqual((await (await request(path + '/ocorrencias?' + filtros)).json()).linhas, []);
      const exportacao = await (await request(path + '/exportacao?' + filtros)).json();
      assert.equal(exportacao.associado, 'Ana teste');
      assert.deepEqual(exportacao.linhas.map((row) => [row.fato, row.valor, row.usuario, row.texto]),
        [[solicitacao.fato, 10, solicitacao.usuario, solicitacao.texto]]);
      assert.equal((await request(path + '/ocorrencias?de=2026-02-30')).status, 400);
      const operadores = await (await request(path + '/operadores')).json();
      assert.ok(operadores.some((op) => op.id === gestor.id && op.nome === 'Gestor teste'));
      assert.ok(operadores.some((op) => op.id === contaChefe.ID_USUARIO && op.nome === 'Chefe teste'));

      const pagamentos = await (await request(path + '/ocorrencias?fato=' + FATOS.BAIXA_CREDITO)).json();
      const pagamento = pagamentos.linhas.find((row) => row.dados.solicitacaoId === doc.id);
      assert.equal(pagamento.dados.valor, 10);
      assert.equal(pagamento.usuarioAssociadoId, null);
      assert.equal(pagamento.origem.tipo, ORIGENS.BAIXA);
      assert.equal((await request('/baixas/' + pagamento.origem.id)).status, 200);
      const atividadePath = '/atividades/' + terceira.ID_ATIVIDADE;
      assert.equal((await request(atividadePath, 'GET', undefined, 'chefe')).status, 403);
      assert.equal((await request(atividadePath, 'GET', undefined, 'origensOutraSecao')).status, 404);
      assert.equal((await (await request(atividadePath, 'GET', undefined, 'origens')).json()).descricao, 'Terceira');
      await contaChefe.update({ USU_NOME: 'Nome de conta atualizado' });
      const preservado = await (await request(path + '/ocorrencias?contaId=' + contaChefe.ID_USUARIO)).json();
      assert.equal(preservado.linhas[0].usuario, 'Chefe teste');
    });

    await api.test('Lançamentos individuais e em lote guardam a origem e aceitam repetição concorrente', async () => {
      const leo = await associado('Leo teste');
      const lia = await associado('Lia teste');
      const dados = { associadoId: leo.ID_ASSOCIADO, eventoId: evento.ID_EVENTO, tickets: 3 };
      const enviar = (path, body, chave) => request(path, 'POST', body, 'admin', { 'Idempotency-Key': chave });
      const chave = randomUUID();
      const respostas = await Promise.all([enviar('/lancamentos', dados, chave), enviar('/lancamentos', dados, chave)]);
      assert.deepEqual(respostas.map((r) => r.status), [201, 201]);
      const [lancamento, repetido] = await Promise.all(respostas.map((r) => r.json()));
      assert.equal(lancamento.id, repetido.id);
      const lancamentoPath = '/lancamentos/' + lancamento.id;
      assert.equal((await request(lancamentoPath, 'GET', undefined, 'chefe')).status, 403);
      assert.equal((await request(lancamentoPath, 'GET', undefined, 'origensOutraSecao')).status, 404);
      const documentoOrigem = await (await request(lancamentoPath, 'GET', undefined, 'origens')).json();
      assert.equal(documentoOrigem.id, lancamento.id);
      assert.equal(documentoOrigem.evento, 'Evento teste');
      assert.equal((await enviar('/lancamentos', { ...dados, tickets: 4 }, chave)).status, 409);
      const lote = { eventoId: evento.ID_EVENTO, itens: [
        { associadoId: leo.ID_ASSOCIADO, tickets: 1, valorTotal: 100 },
        { associadoId: lia.ID_ASSOCIADO, tickets: 2, valorTotal: 200 },
      ] };
      const chaveLote = randomUUID();
      const criado = await (await enviar('/lancamentos/lote', lote, chaveLote)).json();
      assert.deepEqual(await (await enviar('/lancamentos/lote', lote, chaveLote)).json(), criado);
      const registros = await HistAssociado.findAll({
        where: { HAS_FK_ASSOCIADO: [leo.ID_ASSOCIADO, lia.ID_ASSOCIADO], HAS_FATO_GERADOR: FATOS.LANCAMENTO_CREDITO },
        order: [['ID', 'ASC']],
      });
      assert.deepEqual(registros.map((row) => row.HAS_DADOS.valor), [300, 100, 200]);
      assert.deepEqual(registros.map((row) => row.HAS_DADOS.tickets), [3, 1, 2]);
      assert.deepEqual(registros.map((row) => row.HAS_FK_ORIGEM), [lancamento.id, criado[0].id, criado[0].id]);
      assert.deepEqual(registros.map((row) => row.HAS_DADOS.lancamentoId), [lancamento.id, criado[0].id, criado[1].id]);
    });
  });

  await t.test('Cancela solicitações mistas e estorna só as parcelas da atividade na baixa agrupada', async () => {
    const alvo = await atividade('Cancelar');
    const outra = await atividade('Atividade independente');
    const atividadeId = alvo.ID_ATIVIDADE;
    const motivo = 'Local indisponível';
    const pedido = (pessoa, valor) => docs.gravar(null, payload(alvo, [item(pessoa, valor)]), gestor);
    const opcoes = { usuarioId: gestor.id };
    const saldos = await Promise.all([saldo(ana), saldo(bia), saldo(caio)]);
    const rejeitada = await pedido(bia, 3);
    await baixa.rejeitar([rejeitada.id], { ...opcoes, motivo: 'Teste' });
    const antesRejeitada = await docs.detalhar(rejeitada.id, gestor);
    const cancelada = await pedido(ana, 2);
    await docs.excluir(cancelada.id, gestor);
    const antesCancelada = await docs.detalhar(cancelada.id, gestor);
    const aberta = await pedido(ana, 7);
    const autorizada = await pedido(bia, 8);
    const baixada = await pedido(caio, 11);
    const independente = await docs.gravar(null, payload(outra, [item(ana, 12)]), gestor);
    await baixa.autorizar([autorizada.id, baixada.id, independente.id], opcoes);
    const transferencia = await baixa.baixar({ ...opcoes, solicitacaoIds: [baixada.id, independente.id], data: '2026-01-02' });
    const antes = await docs.detalhar(baixada.id, gestor);
    const antesLancamento = (await LanCredito.findByPk(antes.itens[0].usos[0].lancamentoId)).get({ plain: true });
    assert.equal(transferencia.valorTotal, 23);
    assert.equal(alvo.ATI_SITUACAO, 'ABERTA');

    await assert.rejects(atividades.cancelar(atividadeId, '', gestor), erro(400));
    await assert.rejects(atividades.cancelar(atividadeId, motivo, { ...gestor, perfil: 'ASSOCIADO', sessaoId: 0 }), erro(403));
    assert.equal((await atividades.cancelar(atividadeId, motivo, gestor)).ATI_SITUACAO, 'CANCELADA');
    await assert.rejects(atividades.cancelar(atividadeId, motivo, gestor), erro(409));
    await assert.rejects(pedido(caio, 1), /atividade cancelada/);
    const editavel = await docs.gravar(null, payload(outra, [item(bia, 1)]), gestor);
    await assert.rejects(docs.gravar(editavel.id, payload(alvo, [item(bia, 1)]), gestor), /atividade cancelada/);
    await docs.excluir(editavel.id, gestor);
    assert.ok(!(await docs.contexto(chefeId, null, gestor)).atividades.some((row) => row.id === atividadeId));

    assert.deepEqual(await docs.detalhar(rejeitada.id, gestor), antesRejeitada);
    assert.deepEqual(await docs.detalhar(cancelada.id, gestor), antesCancelada);
    for (const doc of [aberta, autorizada]) {
      const depois = await docs.detalhar(doc.id, gestor);
      assert.equal(depois.situacao, 'CANCELADA');
      assert.deepEqual(depois.itens[0].usos, doc.itens[0].usos.map((uso) => ({ ...uso, situacao: 'LIBERADO' })));
      assert.equal(depois.cancelamentoAtividade.motivo, motivo);
    }
    const estornada = await docs.detalhar(baixada.id, gestor);
    assert.equal(estornada.situacao, 'ESTORNADA');
    assert.equal(estornada.dataBaixa, '2026-01-02');
    assert.ok(estornada.estornadaEm);
    assert.equal(estornada.responsavelEstorno, 'Gestor teste');
    assert.equal(estornada.cancelamentoAtividade.usuarioId, gestor.id);
    assert.equal(estornada.cancelamentoAtividade.motivo, motivo);
    const [consumo] = antes.itens[0].usos;
    const movimentos = estornada.itens[0].usos;
    assert.deepEqual(movimentos.find((uso) => uso.situacao === 'CONSUMIDO'), consumo);
    const devolucao = movimentos.find((uso) => uso.situacao === 'ESTORNO');
    assert.equal(devolucao.usoOrigemId, consumo.id);
    assert.equal(devolucao.lancamentoId, consumo.lancamentoId);
    assert.equal(devolucao.valor, -11);
    assert.deepEqual((await LanCredito.findByPk(consumo.lancamentoId)).get({ plain: true }), antesLancamento);
    assert.deepEqual(await Promise.all([saldo(ana), saldo(bia), saldo(caio)]), [saldos[0] - 12, saldos[1], saldos[2]]);

    const estorno = await baixa.detalhar(estornada.estornoId);
    assert.equal(estorno.origemId, transferencia.id);
    assert.equal(estorno.chefeNome, transferencia.chefeNome);
    assert.equal(estorno.valorTotal, 11);
    assert.deepEqual(estorno.solicitacoes.map((row) => row.id), [baixada.itens[0].id]);
    const cancelamentos = await HistAssociado.findAll({
      where: { HAS_FATO_GERADOR: FATOS.ATIVIDADE_CANCELADA, HAS_FK_ORIGEM: atividadeId },
      order: [['HAS_FK_ASSOCIADO', 'ASC']],
    });
    assert.deepEqual(cancelamentos.map((row) => row.HAS_FK_ASSOCIADO),
      [ana.ID_ASSOCIADO, bia.ID_ASSOCIADO, caio.ID_ASSOCIADO]);
    assert.deepEqual(cancelamentos[0].HAS_DADOS.solicitacaoIds, [cancelada.id, aberta.id]);
    const estornos = await HistAssociado.findAll({
      where: { HAS_FATO_GERADOR: FATOS.CREDITO_ESTORNADO, HAS_FK_ORIGEM: estorno.id },
    });
    assert.deepEqual(estornos.map((row) => [row.HAS_FK_ASSOCIADO, row.HAS_DADOS.valor, row.HAS_DADOS.baixaId]),
      [[caio.ID_ASSOCIADO, 11, transferencia.id]]);
    const recusa = await HistAssociado.findOne({
      where: { HAS_FATO_GERADOR: FATOS.CREDITO_REJEITADO, HAS_FK_ORIGEM: rejeitada.id },
    });
    assert.equal(recusa.HAS_DADOS.motivo, 'Teste');
    const aprovacao = await HistAssociado.findOne({
      where: { HAS_FATO_GERADOR: FATOS.CREDITO_AUTORIZADO, HAS_FK_ORIGEM: autorizada.id },
    });
    assert.equal(aprovacao.HAS_DADOS.valor, 8);
    assert.equal((await baixa.detalhar(transferencia.id)).valorTotal, 23);
    assert.equal((await docs.detalhar(independente.id, gestor)).situacao, 'BAIXADA');
    for (const [situacao, ids] of [['ESTORNADA', [baixada.id]], ['BAIXADA', []], ['CANCELADA', [autorizada.id, aberta.id, cancelada.id]]]) {
      const lista = await docs.listar({ situacao, atividadeId }, gestor, { financeiro: true });
      assert.deepEqual(lista.map((row) => row.id), ids);
    }
    await assert.rejects(baixa.baixar({ ...opcoes, solicitacaoIds: [baixada.id] }), erro(409));
    const restante = await baixa.estornar({ ...opcoes, baixaId: transferencia.id });
    assert.equal(restante.valorTotal, 12);
    assert.deepEqual(restante.solicitacoes.map((row) => row.id), [independente.itens[0].id]);
    await assert.rejects(baixa.estornar({ ...opcoes, baixaId: transferencia.id }), erro(409));
    assert.equal((await baixa.detalhar(transferencia.id)).situacao, 'ESTORNADA');
    assert.equal(await saldo(ana), saldos[0]);
  });

  await t.test('Reverte tudo quando falha após gravar movimentos financeiros', async (subtest) => {
    const alvo = await atividade('Teste rollback');
    const aberta = await docs.gravar(null, payload(alvo, [item(ana, 3)]), gestor);
    const baixaDoc = await docs.gravar(null, payload(alvo, [item(caio, 5)]), gestor);
    await baixa.autorizar([baixaDoc.id], { usuarioId: gestor.id });
    await baixa.baixar({ solicitacaoIds: [baixaDoc.id], usuarioId: gestor.id });
    const antes = await Promise.all([docs.detalhar(aberta.id, gestor), docs.detalhar(baixaDoc.id, gestor)]);
    const total = await BaixaCredito.count();
    const totalHistorico = await HistAssociado.count();
    const saldos = await Promise.all([saldo(ana), saldo(caio)]);
    const update = subtest.mock.method(Atividade.prototype, 'update', async () => { throw new Error('falha final simulada'); });
    await assert.rejects(atividades.cancelar(alvo.ID_ATIVIDADE, 'Teste', gestor), /falha final simulada/);
    update.mock.restore();
    assert.equal((await alvo.reload()).ATI_SITUACAO, 'ABERTA');
    assert.deepEqual(await Promise.all([docs.detalhar(aberta.id, gestor), docs.detalhar(baixaDoc.id, gestor)]), antes);
    assert.deepEqual(await Promise.all([saldo(ana), saldo(caio)]), saldos);
    assert.equal(await BaixaCredito.count(), total);
    assert.equal(await HistAssociado.count(), totalHistorico);
    const inserir = HistAssociado.bulkCreate.bind(HistAssociado);
    const falha = subtest.mock.method(HistAssociado, 'bulkCreate', (rows, options) => {
      if (rows.some((row) => row.HAS_FATO_GERADOR === FATOS.CREDITO_ESTORNADO)) throw new Error('falha ao gravar histórico');
      return inserir(rows, options);
    });
    await assert.rejects(atividades.cancelar(alvo.ID_ATIVIDADE, 'Teste', gestor), /falha ao gravar histórico/);
    falha.mock.restore();
    assert.equal(await BaixaCredito.count(), total);
    assert.equal(await HistAssociado.count(), totalHistorico);
    assert.equal((await alvo.reload()).ATI_SITUACAO, 'ABERTA');
    assert.deepEqual(await Promise.all([saldo(ana), saldo(caio)]), saldos);
  });

  await t.test('Serializa baixas e cancelamentos concorrentes', async () => {
    const alvo = await atividade('Concorrência');
    const saldoInicial = await saldo(bia);
    const doc = await docs.gravar(null, payload(alvo, [item(bia, 4)]), gestor);
    await baixa.autorizar([doc.id], { usuarioId: gestor.id });
    const cancelar = () => atividades.cancelar(alvo.ID_ATIVIDADE, 'Teste', gestor);
    const [pagamento, ...cancelamentos] = await Promise.allSettled([
      baixa.baixar({ solicitacaoIds: [doc.id], usuarioId: gestor.id }), cancelar(), cancelar(),
    ]);
    assert.equal(cancelamentos.filter((resultado) => resultado.status === 'fulfilled').length, 1);
    assert.ok(cancelamentos.some((resultado) => resultado.reason?.status === 409));
    const consulta = await docs.detalhar(doc.id, gestor);
    assert.equal(consulta.situacao, pagamento.status === 'fulfilled' ? 'ESTORNADA' : 'CANCELADA');
    assert.equal(consulta.itens[0].usos.filter((uso) => uso.situacao === 'ESTORNO').length,
      pagamento.status === 'fulfilled' ? 1 : 0);
    assert.equal(await saldo(bia), saldoInicial);
  });
});
