const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { sequelize, Ramo, Sessao, Associado, Categoria, Usuario, Atividade, SolCreditoDoc } = require('../models');
const { allowedOrigin } = require('../middleware/originCheck');
const { hashPassword } = require('../services/passwordService');
const { linhas } = require('../services/caixaDados');

const isolado = /^scountas_caixas_teste_[a-z0-9]+$/.test(sequelize.config.database)
  && ['localhost', '127.0.0.1', '::1'].includes(sequelize.config.host);

test('Movimentações básicas autenticadas preservam escopo, finalidade e razão', {
  skip: !isolado && 'Use um PostgreSQL local e um banco scountas_caixas_teste_* vazio.',
}, async (t) => {
  const senha = randomUUID();
  process.env.ADMIN_INITIAL_PASSWORD = senha;
  process.env.PORT = '0';
  await require('../database').ensureDatabase();
  const [existente] = await linhas("SELECT to_regclass('public.\"CAIXA\"') AS tabela");
  assert.equal(existente.tabela, null, 'Execute o teste em um banco vazio.');
  const server = await require('../index').start();
  t.after(async () => {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await sequelize.close();
  });
  const raiz = 'http://127.0.0.1:' + server.address().port + '/api';
  const competencia = '2026-01-05';
  const prova = { competencia, confirmado: true, documento: 'Comprovante sintético', justificativa: 'Conferência de teste' };
  const http = (caminho, { cookie, method = 'GET', body, chave = randomUUID(), arquivo } = {}) => fetch(raiz + caminho, {
    method, headers: {
      Origin: allowedOrigin(), 'Idempotency-Key': chave, ...(cookie && { Cookie: cookie }),
      ...(arquivo ? { 'Content-Type': 'application/pdf', 'X-Nome-Arquivo': 'comprovante.pdf' } : { 'Content-Type': 'application/json' }),
    },
    body: arquivo || (body !== undefined && JSON.stringify(body)) || undefined,
  });
  async function json(resposta, status) {
    const corpo = await resposta.json();
    assert.equal(resposta.status, status, JSON.stringify(corpo));
    return corpo;
  }
  async function login(inscricao) {
    const res = await http('/auth/login', { method: 'POST', body: { inscricao, senha } });
    assert.equal(res.status, 200);
    return res.headers.get('set-cookie').split(';')[0];
  }
  const admin = await login('ADMIN');
  const ramo = await Ramo.create({ RAM_NOME: 'Ramo sintético' });
  const secao = (nome) => Sessao.create({ SES_NOME: nome, SES_FK_RAMO: ramo.ID_RAMO });
  const seonee = await secao('Seonee sintética');
  const waigunga = await secao('Waigunga sintética');
  const categoria = await Categoria.findOne({ where: { CAT_NOME: 'Chefe de Seção' } });
  const chefe = await Associado.create({
    ASS_INSCRICAO_UEB: '935001', ASS_NOME: 'Chefia de teste', ASS_FK_SESSAO: seonee.ID_SESSAO,
    ASS_FK_CATEGORIA: categoria.ID_CATEGORIA,
  });
  await Usuario.create({
    USU_LOGIN: chefe.ASS_INSCRICAO_UEB, USU_NOME: chefe.ASS_NOME, USU_PERFIL: 'ASSOCIADO',
    USU_FK_ASSOCIADO: chefe.ID_ASSOCIADO, USU_SENHA_HASH: await hashPassword(senha),
  });
  const chefia = await login(chefe.ASS_INSCRICAO_UEB);
  const posicao = await json(await http('/caixas', { cookie: admin }), 200);
  const a = posicao.registros.find((item) => item.secaoId === seonee.ID_SESSAO).id;
  const b = posicao.registros.find((item) => item.secaoId === waigunga.ID_SESSAO).id;
  const g = posicao.registros.find((item) => item.tipo === 'GERAL').id;
  const criar = (recurso, cookie, body, chave) =>
    http('/caixas/' + recurso, { method: 'POST', cookie, chave, body: { competencia, ...body } });
  const abrir = async (recurso, doc, cookie = admin) =>
    json(await http(`/caixas/${recurso}/${doc.id}`, { cookie }), 200);
  const decidir = (recurso, doc, acao, body = prova, cookie = admin, chave) =>
    http(`/caixas/${recurso}/${doc.id}/acoes/${acao}`, { method: 'POST', body, cookie, chave });
  const extrato = async (id, cookie = admin) => json(await http(`/caixas/${id}/extrato`, { cookie }), 200);
  const implantar = async (id, valor) => json(await http(`/caixas/${id}/saldo-inicial`, {
    method: 'POST', cookie: admin, body: { ...prova, valor },
  }), 201);
  await implantar(g, '500,00');
  await implantar(a, '30,00');

  const dadosDoacao = { caixaId: a, restrita: true, finalidade: 'Educação ambiental', valor: '80,00', meio: 'PIX', anonima: true };
  const tokenDoacao = randomUUID();
  const doacao = await json(await criar('doacoes', chefia, dadosDoacao, tokenDoacao), 201);
  assert.equal((await json(await criar('doacoes', chefia, dadosDoacao, tokenDoacao), 200)).id, doacao.id);
  await json(await criar('doacoes', chefia, { ...dadosDoacao, caixaId: b }), 403);
  await json(await decidir('doacoes', doacao, 'confirmar', prova, chefia), 403);
  assert.equal((await extrato(a)).saldo.saldoTotal, 3000);
  const arquivo = Buffer.from('%PDF-1.4\n%%EOF');
  const urlAnexo = `/caixas/doacoes/${doacao.id}/anexos`;
  const anexo = await json(await http(urlAnexo, { cookie: chefia, method: 'POST', arquivo }), 201);
  assert.equal((await json(await http(urlAnexo, { cookie: chefia, method: 'POST', arquivo }), 201)).id, anexo.id);
  assert.deepEqual(Buffer.from(await (await http(urlAnexo + '/' + anexo.id, { cookie: chefia })).arrayBuffer()), arquivo);
  await json(await decidir('doacoes', doacao, 'confirmar'), 200);
  const totalAvisos = (cookie, situacao) => http('/notificacoes', { cookie }).then((res) => json(res, 200))
    .then((p) => p.itens.filter((n) => n.situacao === situacao && n.documentoId === doacao.id).length);
  assert.equal(await totalAvisos(admin, 'DOACAO_AGUARDANDO_CONFERENCIA'), 1);
  assert.equal(await totalAvisos(chefia, 'DOACAO_RECEBIDA'), 1);
  assert.deepEqual([...(await extrato(a)).movimentos.map((row) => row.fato)], ['SALDO_INICIAL', 'DOACAO']);
  assert.equal((await extrato(a)).saldo.saldoLivre, 3000);
  assert.equal((await abrir('doacoes', doacao, chefia)).dados.doador, '');

  const solicitar = (finalidade, itens, cookie = chefia) => criar('solicitacoes', cookie, {
    finalidade, secaoId: seonee.ID_SESSAO, itens, exigePrestacao: true, prazo: '2099-02-01',
  });
  await json(await solicitar('Transporte', [{ caixaId: a, valor: '40,00', restricaoId: doacao.id }]), 409);
  await json(await solicitar('Material', [{ caixaId: b, valor: '1,00' }]), 403);
  const doc = await json(await solicitar(dadosDoacao.finalidade, [
    { caixaId: a, valor: '40,00', restricaoId: doacao.id }, { caixaId: g, valor: '50,00' },
  ]), 201);
  await json(await http('/caixas/solicitacoes?modo=financeiro', { cookie: chefia }), 403);
  await json(await decidir('solicitacoes', doc, 'autorizar', prova, chefia), 403);
  const chaveAutorizacao = randomUUID();
  await json(await decidir('solicitacoes', doc, 'autorizar', prova, admin, chaveAutorizacao), 200);
  await json(await decidir('solicitacoes', doc, 'autorizar', prova, admin, chaveAutorizacao), 200);
  assert.equal((await extrato(a)).saldo.saldoReservado, 4000);
  assert.equal((await extrato(g)).saldo.saldoReservado, 5000);
  const comReservas = await abrir('solicitacoes', doc);
  assert.deepEqual(comReservas.itens.map(({ disponivel, projetado }) => [disponivel, projetado]), [[45000, 45000], [4000, 4000]]);
  assert.equal((await abrir('solicitacoes', doc, chefia)).itens.find((i) => i.caixaId === g).disponivel, undefined);
  const baixa = { ...prova, beneficiario: 'Favorecido sintético', meio: 'PIX' };
  await json(await decidir('solicitacoes', doc, 'baixar', { ...baixa, confirmado: false }), 400);
  await json(await decidir('solicitacoes', doc, 'baixar', baixa), 200);
  assert.equal((await extrato(a)).saldo.saldoReservado, 0);
  assert.equal((await extrato(g)).saldo.saldoTotal, 45000);
  await json(await decidir('doacoes', doacao, 'estornar'), 409);
  const parcelaGeral = (await abrir('solicitacoes', doc)).itens.find(({ caixaId }) => caixaId === g);
  await json(await decidir('solicitacoes', doc, 'devolver', { ...prova, itemId: parcelaGeral.id, valor: '10,00' }), 200);
  await json(await decidir('solicitacoes', doc, 'utilizar', { ...prova, itemId: parcelaGeral.id, valor: '40,00' }), 200);
  assert.equal((await abrir('solicitacoes', doc)).pendente, 4000);
  await json(await decidir('solicitacoes', doc, 'estornar'), 409);

  const cancelavel = await json(await solicitar('Reserva a liberar', [{ caixaId: a, valor: '15,00' }]), 201);
  await json(await decidir('solicitacoes', cancelavel, 'autorizar'), 200);
  const insuficiente = await json(await solicitar('Saldo livre insuficiente', [{ caixaId: a, valor: '16,00' }]), 201);
  await json(await decidir('solicitacoes', insuficiente, 'autorizar'), 409);
  assert.equal((await abrir('solicitacoes', insuficiente)).situacao, 'ABERTA');
  await json(await decidir('solicitacoes', cancelavel, 'cancelar'), 200);
  assert.equal((await extrato(a)).saldo.saldoLivre, 3000);
  const semSaldoEmUmaParcela = await json(await solicitar('Duas fontes', [
    { caixaId: a, valor: '10,00' }, { caixaId: b, valor: '1,00' },
  ], admin), 201);
  await json(await decidir('solicitacoes', semSaldoEmUmaParcela, 'autorizar'), 409);
  assert.equal((await extrato(a)).saldo.saldoReservado, 0);
  assert.equal((await abrir('solicitacoes', semSaldoEmUmaParcela)).situacao, 'ABERTA');

  const reversivel = await json(await solicitar('Liberação a devolver', [{ caixaId: a, valor: '15,00' }]), 201);
  await json(await decidir('solicitacoes', reversivel, 'autorizar'), 200);
  await json(await decidir('solicitacoes', reversivel, 'baixar', baixa), 200);
  await json(await decidir('solicitacoes', reversivel, 'estornar'), 200);
  assert.equal((await extrato(a)).saldo.saldoLivre, 3000);
  assert.equal((await extrato(a)).saldo.saldoReservado, 0);

  const simular = async (body) => json(await http('/caixas/transferencias/simular', { method: 'POST', cookie: admin, body }), 200);
  const bloqueada = await simular({ origemId: a, valor: '30,01', destinos: [{ caixaId: b }] });
  assert.equal(bloqueada.podeConfirmar, false);
  const entrada = { origemId: g, valor: '1,01', criterio: 'IGUALITARIO', finalidade: 'Distribuição sintética',
    destinos: [{ caixaId: b }, { caixaId: a }] };
  const proporcional = await simular({ ...entrada, criterio: 'ASSOCIADOS_ATIVOS' });
  assert.deepEqual(proporcional.destinos.map(({ base, valor }) => [base, valor]), [[1, 101], [0, 0]]);
  const manual = await simular({ ...entrada, criterio: 'VALOR', destinos: [{ caixaId: a, valor: '0,33' }, { caixaId: b, valor: '0,68' }] });
  assert.deepEqual(manual.destinos.map(({ valor }) => valor), [33, 68]);
  const previa = await simular(entrada);
  assert.deepEqual(previa.destinos.map(({ valor }) => valor), [51, 50]);
  const transf = await json(await criar('transferencias', admin, { ...entrada, revisao: previa.revisao }), 201);
  await json(await criar('transferencias', admin, { ...entrada, revisao: previa.revisao }), 409);
  assert.equal((await extrato(b)).saldo.saldoTotal, 50);
  assert.equal((await extrato(b)).movimentos[0].documentoFluxoId, transf.id);
  await json(await decidir('transferencias', transf, 'estornar'), 200);
  assert.equal((await extrato(b)).saldo.saldoTotal, 0);

  const dadosIndependentes = { finalidade: 'Material da seção', modalidade: 'CUSTEIO',
    rascunho: true, prazo: '2026-01-06', itens: [{ caixaId: a, valor: '20,00' }] };
  await json(await criar('solicitacoes', chefia, { ...dadosIndependentes, utilizacaoPrevista: '2026-01-07' }), 400);
  const independente = await json(await criar('solicitacoes', chefia, { ...dadosIndependentes, utilizacaoPrevista: '2026-01-06' }), 201);
  let recurso = await abrir('solicitacoes', independente);
  assert.equal(recurso.atividadeId, null);
  assert.equal(recurso.situacao, 'RASCUNHO');
  assert.equal(recurso.reservado, 0);
  const saldoAntes = (await extrato(a)).saldo.saldoLivre;
  assert.deepEqual([recurso.itens[0].disponivel, recurso.itens[0].projetado], [saldoAntes, saldoAntes - 2000]);
  assert.equal(recurso.podeExcluirAnexo, true);
  const anexosRascunho = `/caixas/solicitacoes/${independente.id}/anexos`;
  await json(await http(anexosRascunho, { cookie: chefia, method: 'POST', arquivo: Buffer.from('inválido') }), 400);
  const primeiroArquivo = await json(await http(anexosRascunho, { cookie: chefia, method: 'POST', arquivo }), 201);
  assert.ok(primeiroArquivo.criadoEm);
  const anexoRascunho = `${anexosRascunho}/${primeiroArquivo.id}`;
  await json(await http(anexoRascunho), 401);
  await json(await http(anexoRascunho, { method: 'DELETE' }), 401);
  await json(await http(`${anexosRascunho}/${anexo.id}`, { cookie: chefia, method: 'DELETE' }), 404);
  assert.equal((await http(anexoRascunho, { cookie: chefia, method: 'DELETE' })).status, 204);
  assert.equal((await http(anexoRascunho, { cookie: chefia, method: 'DELETE' })).status, 204);
  await json(await http(anexoRascunho, { cookie: chefia }), 404);
  assert.deepEqual((await abrir('solicitacoes', independente)).anexos, []);
  const [auditoria] = await linhas('SELECT 1 FROM "CAIXAANEXOEXCLUSAO" WHERE anexo_id = $id', { id: primeiroArquivo.id });
  assert.ok(auditoria);
  const mantido = await json(await http(anexosRascunho, { cookie: chefia, method: 'POST', arquivo }), 201);
  assert.notEqual(mantido.id, primeiroArquivo.id);
  await json(await decidir('solicitacoes', independente, 'abrir', prova, chefia), 200);
  assert.equal((await abrir('solicitacoes', independente)).podeExcluirAnexo, false);
  await json(await http(`${anexosRascunho}/${mantido.id}`, { cookie: chefia, method: 'DELETE' }), 409);
  const baixado = await http(`${anexosRascunho}/${mantido.id}`, { cookie: chefia });
  assert.equal(baixado.status, 200);
  assert.equal(baixado.headers.get('content-type'), 'application/pdf');
  assert.deepEqual(Buffer.from(await baixado.arrayBuffer()), arquivo);
  const parcela = recurso.itens[0].id;
  await json(await decidir('solicitacoes', independente, 'autorizar', { ...prova, itemId: parcela, valor: '15,00', justificativa: '' }), 400);
  await json(await decidir('solicitacoes', independente, 'autorizar', { ...prova, itemId: parcela, valor: '15,00' }), 200);
  const chaveParcial = randomUUID();
  for (let n = 0; n < 2; n++) {
    await json(await decidir('solicitacoes', independente, 'baixar', { ...baixa, itemId: parcela, valor: '6,00',
      formaLiberacao: 'AO_FORNECEDOR' }, admin, chaveParcial), 200);
  }
  recurso = await abrir('solicitacoes', independente);
  assert.deepEqual([recurso.valor, recurso.autorizado, recurso.liberado, recurso.reservado, recurso.pendente], [2000, 1500, 600, 900, 600]);
  const saldoParcial = (await extrato(a)).saldo;
  assert.deepEqual([saldoParcial.saldoTotal, saldoParcial.saldoReservado, saldoParcial.saldoLivre], [6400, 900, 1500]);
  await json(await decidir('solicitacoes', independente, 'cancelar'), 409);
  await json(await decidir('solicitacoes', independente, 'baixar', baixa), 200);
  await json(await http(`/caixas/solicitacoes/${independente.id}/anexos`, { cookie: chefia, method: 'POST', arquivo }), 201);
  for (const valorUnitario of ['5,00', '7,00']) {
    await json(await decidir('solicitacoes', independente, 'comprovar', { ...prova, itemId: parcela, descricao: 'Material',
      quantidade: '1', valorUnitario }, chefia), 200);
  }
  const comprovacoes = (await abrir('solicitacoes', independente)).historico.filter((h) => h.acao === 'SOLICITACAO_COMPROVAR');
  for (const { id } of comprovacoes) {
    await json(await decidir('solicitacoes', independente, 'aprovarComprovacao', { ...prova, eventoId: id }), 200);
    await json(await decidir('solicitacoes', independente, 'aprovarComprovacao', { ...prova, eventoId: id }), 409);
  }
  assert.equal((await abrir('solicitacoes', independente)).pendente, 300);
  const avisos = await json(await http('/notificacoes', { cookie: chefia }), 200);
  assert.equal(avisos.itens.filter((n) => n.caixaSolicitacaoId === independente.id && n.situacao === 'PARCIALMENTE_LIBERADA').length, 1);
  for (let n = 0; n < 2; n++) await json(await http('/notificacoes/nao-lidas', { cookie: chefia }), 200);
  const vencimentos = await json(await http('/notificacoes', { cookie: chefia }), 200);
  assert.equal(vencimentos.itens.filter((n) => n.caixaSolicitacaoId === independente.id && n.situacao === 'VENCIDA').length, 1);
  await json(await decidir('solicitacoes', independente, 'devolver', { ...prova, itemId: parcela, valor: '3,00' }), 200);
  assert.deepEqual(((d) => [d.liberado, d.comprovado, d.devolvido, d.pendente])(await abrir('solicitacoes', independente)), [1500, 1200, 300, 0]);

  const atividade = await Atividade.create({ ATI_FK_SESSAO: seonee.ID_SESSAO, ATI_DESCRICAO: 'Saída de campo',
    ATI_DATA_INI: competencia, ATI_DATA_FIN: competencia, ATI_CUSTO_INDIV: 0 });
  const atividadeId = atividade.ID_ATIVIDADE;
  const novoVinculado = (body = {}) => criar('solicitacoes', chefia, { finalidade: 'Ônibus', modalidade: 'ADIANTAMENTO', atividadeId,
    itens: [{ caixaId: a, valor: '10,00' }], ...body });
  const cred = await SolCreditoDoc.create({ SCD_FK_CHEFE: chefe.ID_ASSOCIADO, SCD_FK_ATIVIDADE: atividadeId, SCD_DATA: competencia, SCD_VALOR: 0 });
  const primeira = await json(await novoVinculado(), 201);
  const segunda = await json(await novoVinculado({ creditoOrigemId: cred.ID_SOLCREDITO_DOC }), 201);
  const painel = await json(await http(`/caixas/solicitacoes/opcoes?atividadeId=${atividadeId}&creditoOrigemId=${cred.ID_SOLCREDITO_DOC}`, { cookie: chefia }), 200);
  assert.deepEqual(painel.caixas.map((c) => c.id), [a]);
  assert.deepEqual(painel.solicitacoes.map((d) => [d.id, d.creditoOrigemId]), [[segunda.id, cred.ID_SOLCREDITO_DOC], [primeira.id, null]]);
  const simultaneas = await Promise.all([primeira, segunda].map((d) => decidir('solicitacoes', d, 'autorizar')));
  assert.deepEqual(simultaneas.map((r) => r.status).sort(), [200, 409]);
  const vencedora = [primeira, segunda][simultaneas.findIndex((r) => r.status === 200)];
  await json(await decidir('solicitacoes', vencedora, 'baixar', baixa), 200);
  const itemId = (await abrir('solicitacoes', vencedora)).itens[0].id;
  await json(await decidir('solicitacoes', vencedora, 'comprovar', { ...prova, itemId, descricao: 'Ônibus', quantidade: '1', valorUnitario: '10,00' }, chefia), 200);
  const eventoId = (await abrir('solicitacoes', vencedora)).historico.find((h) => h.acao === 'SOLICITACAO_COMPROVAR').id;
  await json(await decidir('solicitacoes', vencedora, 'aprovarComprovacao', { ...prova, eventoId }), 200);
  assert.equal((await abrir('solicitacoes', vencedora)).pendente, 1000);
  await json(await decidir('solicitacoes', vencedora, 'devolver', { ...prova, itemId, valor: '6,00' }), 200);
  await json(await decidir('solicitacoes', vencedora, 'solicitarConversao', { ...prova, itemId, valor: '4,00' }, chefia), 200);
  const conversao = (await abrir('solicitacoes', vencedora)).historico.find((h) => h.acao === 'SOLICITACAO_SOLICITARCONVERSAO');
  await json(await decidir('solicitacoes', vencedora, 'converter', { ...prova, eventoId: conversao.id }, chefia), 403);
  await json(await decidir('solicitacoes', vencedora, 'converter', { ...prova, eventoId: conversao.id }), 200);
  const vinculado = await abrir('solicitacoes', vencedora);
  assert.deepEqual([vinculado.comprovado, vinculado.utilizado, vinculado.devolvido, vinculado.pendente], [1000, 400, 600, 0]);
  const gestor = { id: (await Usuario.findOne({ where: { USU_LOGIN: 'ADMIN' } })).ID_USUARIO, perfil: 'ADMIN', nome: 'ADMIN' };
  const cancelarAtividade = require('../services/atividadeService').cancelar;
  await assert.rejects(cancelarAtividade(atividadeId, 'Motivo', gestor), /Regularize as solicitações/);
  await json(await decidir('solicitacoes', vencedora, 'devolver', { ...prova, itemId, valor: '4,00', devolverValorUtilizado: true }), 200);
  await cred.destroy();
  assert.equal((await abrir('solicitacoes', segunda)).creditoOrigemId, null);
  assert.equal((await abrir('solicitacoes', segunda)).atividadeId, atividadeId);
  await cancelarAtividade(atividadeId, 'Motivo', gestor);
  const outra = [primeira, segunda].find((d) => d.id !== vencedora.id);
  assert.equal((await abrir('solicitacoes', outra)).situacao, 'CANCELADA');
  assert.equal((await abrir('solicitacoes', independente)).situacao, 'BAIXADA');

  await json(await http('/caixas/segregacao', { method: 'PUT', cookie: admin, body: { ativa: true } }), 200);
  const propria = await json(await criar('doacoes', admin, { ...dadosDoacao, caixaId: g }), 201);
  await json(await decidir('doacoes', propria, 'confirmar'), 403);
  assert.equal((await abrir('doacoes', propria)).situacao, 'ABERTA');
});
