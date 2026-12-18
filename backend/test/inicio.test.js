const test = require('node:test');
const assert = require('node:assert/strict');
const { sequelize, Ramo, Sessao, Categoria, Associado, Atividade, SolCreditoDoc, SolCredito } = require('../models');
const { resumoInicio } = require('../services/inicioService');

const isolado = /^scountas_inicio_teste_[a-z0-9]+$/.test(sequelize.config.database)
  && ['localhost', '127.0.0.1', '::1'].includes(sequelize.config.host);

test('O resumo do Início limita as atividades e conta documentos da seção autorizada', {
  skip: !isolado && 'Use um banco PostgreSQL local scountas_inicio_teste_* vazio.',
}, async (t) => {
  t.after(() => sequelize.close());
  await sequelize.sync();
  await require('../services/migrarCaixas')();
  const ramo = await Ramo.create({ RAM_NOME: 'Escoteiro' });
  const sessao = (nome) => Sessao.create({ SES_NOME: nome, SES_FK_RAMO: ramo.ID_RAMO });
  const [fenix, lobo] = await Promise.all([sessao('Fênix'), sessao('Lobo')]);
  const categoria = await Categoria.create({ CAT_NOME: 'Chefe de Seção' });
  const associado = (nome, secao) => Associado.create({
    ASS_INSCRICAO_UEB: nome, ASS_NOME: nome, ASS_FK_SESSAO: secao.ID_SESSAO, ASS_FK_CATEGORIA: categoria.ID_CATEGORIA,
  });
  const [chefe, outroChefe] = await Promise.all([associado('Chefe Fênix', fenix), associado('Chefe Lobo', lobo)]);
  const atividade = (descricao, secao, inicio, fim = inicio) => Atividade.create({
    ATI_FK_SESSAO: secao.ID_SESSAO, ATI_DESCRICAO: descricao,
    ATI_DATA_INI: inicio, ATI_DATA_FIN: fim, ATI_CUSTO_INDIV: '32.50',
  });
  const futura = await atividade('Visita', fenix, '2026-11-26');
  const amanha = await atividade('Trilha', lobo, '2026-11-25');
  const emAndamento = await atividade('Oficina', fenix, '2026-11-23', '2026-11-25');
  const cancelada = await atividade('Passeio', fenix, '2026-11-24');
  await cancelada.update({ ATI_SITUACAO: 'CANCELADA' });
  const hoje = await atividade('Acampamento', fenix, '2026-11-24', '2026-11-28');
  const documento = (alvo, titular, situacao, total) => SolCreditoDoc.create({
    SCD_DATA: '2026-11-21', SCD_FK_CHEFE: titular.ID_ASSOCIADO, SCD_FK_ATIVIDADE: alvo.ID_ATIVIDADE,
    SCD_SITUACAO: situacao, SCD_VALOR: total,
  });
  const aberto = await documento(hoje, chefe, 'ABERTA', '30.75');
  await SolCredito.bulkCreate([chefe, outroChefe].map((titular) => ({
    SCR_FK_DOCUMENTO: aberto.ID_SOLCREDITO_DOC, SCR_FK_CHEFESESSAO: chefe.ID_ASSOCIADO,
    SCR_DATA: '2026-11-21', SCR_FK_ASSOCIADO: titular.ID_ASSOCIADO, SCR_FK_ATIVIDADE: hoje.ID_ATIVIDADE,
    SCR_VALOR: titular === chefe ? '20.25' : '10.50',
  })));
  await documento(hoje, chefe, 'REJEITADA', '10.00');
  await documento(amanha, outroChefe, 'AUTORIZADA', '15.00');
  await documento(amanha, outroChefe, 'BAIXADA', '15.00');
  await documento(hoje, chefe, 'CANCELADA', '80.00');
  await documento(cancelada, chefe, 'CANCELADA', '60.00');
  await documento(emAndamento, chefe, 'CANCELADA', '5.00');
  await documento(futura, chefe, 'ABERTA', '20.00');

  // Já é dia 25 em UTC e ainda é dia 24 em São Paulo.
  const referencia = new Date('2026-11-25T01:00:00Z');
  const admin = await resumoInicio({ perfil: 'ADMIN' }, referencia);
  assert.deepEqual(admin.atividades, [
    { id: hoje.ID_ATIVIDADE, descricao: 'Acampamento', dataInicio: '2026-11-24', dataFim: '2026-11-28',
      custoIndividual: '32.50', totalSolicitado: '30.75', sessaoNome: 'Fênix' },
    { id: amanha.ID_ATIVIDADE, descricao: 'Trilha', dataInicio: '2026-11-25', dataFim: '2026-11-25',
      custoIndividual: '32.50', totalSolicitado: '30.00', sessaoNome: 'Lobo' },
  ]);
  assert.deepEqual(admin.solicitacoes, { ABERTA: 2, REJEITADA: 1, AUTORIZADA: 1, BAIXADA: 1 });
  const dirigente = { perfil: 'ASSOCIADO', categoria: 'Dirigente', dirigente: true, sessaoId: fenix.ID_SESSAO };
  assert.deepEqual(await resumoInicio({ ...dirigente, menus: ['atividades', 'solicitacoes'] }, referencia), admin);
  const somenteAtividades = await resumoInicio({ ...dirigente, menus: ['atividades'] }, referencia);
  assert.equal(somenteAtividades.atividades.length, 2);
  assert.ok(somenteAtividades.atividades.every((row) => !Object.hasOwn(row, 'totalSolicitado')));
  assert.deepEqual(somenteAtividades.solicitacoes, { ABERTA: 0, REJEITADA: 0, AUTORIZADA: 0, BAIXADA: 0 });

  const equipe = await resumoInicio({ categoria: 'Assistente', sessaoId: fenix.ID_SESSAO }, referencia);
  assert.deepEqual(equipe.atividades.map((row) => row.id), [hoje.ID_ATIVIDADE, futura.ID_ATIVIDADE]);
  assert.ok(equipe.atividades.every((row) => !Object.hasOwn(row, 'sessaoNome')));
  assert.deepEqual(equipe.solicitacoes, { ABERTA: 2, REJEITADA: 1, AUTORIZADA: 0, BAIXADA: 0 });
  assert.deepEqual(await resumoInicio({ categoria: 'Assistente' }, referencia), {
    atividades: [], solicitacoes: { ABERTA: 0, REJEITADA: 0, AUTORIZADA: 0, BAIXADA: 0 },
  });
});
