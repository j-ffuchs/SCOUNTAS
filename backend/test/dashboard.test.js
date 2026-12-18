const test = require('node:test');
const assert = require('node:assert/strict');
const dashboard = require('../services/dashboardService');
const { sequelize } = require('../models');
const { creditoDe } = require('../services/creditoService');

const admin = { perfil: 'ADMIN' };
const chef = { perfil: 'ASSOCIADO', categoria: 'Chefe de Seção', associadoId: 9 };
const otherChef = { ...chef, associadoId: 10 };

test('Dashboard concilia e restringe todos os recortes em tabelas temporárias', async (suite) => {
  const tx = await sequelize.transaction();
  const query = (sql) => sequelize.query(sql, { transaction: tx });
  const summary = (filters = {}, user = admin) => dashboard.summary(user, filters, tx);
  const list = (resource, params = {}, user = admin) => dashboard.list(user, resource, params, tx);
  const detail = (resource, id, user = admin, params = {}) => dashboard.detail(user, resource, id, params, tx);
  try {
    for (const table of ['RAMO', 'SESSAO', 'CATEGORIA', 'ASSOCIADO', 'EVENTO', 'LANCREDITO',
      'ATIVIDADE', 'USUARIO', 'SOLCREDITO', 'SOLCREDITO_DOC', 'BAIXACREDITO', 'USOCREDITO', 'PARAMETRO']) {
      if (table === 'PARAMETRO') {
        await query('CREATE TEMP TABLE "PARAMETRO" ("ID_PARAMETRO" integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY, "PAR_CHAVE" varchar(60) NOT NULL UNIQUE, "PAR_VALOR" text NOT NULL) ON COMMIT DROP');
      } else if (table === 'SOLCREDITO') {
        await query('CREATE TEMP TABLE "SOLCREDITO" ON COMMIT DROP AS SELECT * FROM public."SOLCREDITO" WITH NO DATA');
      } else {
        await query('CREATE TEMP TABLE "' + table + '" (LIKE public."' + table + '") ON COMMIT DROP');
      }
    }
    await query(`
      INSERT INTO "RAMO" VALUES (1,'Escoteiro',true);
      INSERT INTO "SESSAO" ("ID_SESSAO","SES_FK_RAMO","SES_NOME","SES_ATIVO") VALUES (1,1,'Fênix',true),(2,1,'Outra seção',true);
      INSERT INTO "CATEGORIA" VALUES (1,'Beneficiário'),(2,'Chefe de Seção');
      INSERT INTO "ASSOCIADO" ("ID_ASSOCIADO","ASS_INSCRICAO_UEB","ASS_NOME","ASS_FK_SESSAO","ASS_FK_CATEGORIA","ASS_ATIVO","ASS_RECEBE_CREDITO")
      VALUES (1,'1','João',1,1,true,true),(2,'2','Inativa',1,1,false,true),(3,'3','Negativo',1,1,true,true),
        (4,'4','Sem Solicitações',2,1,true,true),(9,'9','Chefe Um',1,2,true,false),(10,'10','Chefe Dois',1,2,true,false);
      INSERT INTO "EVENTO" ("ID_EVENTO","EVE_DESCRICAO","EVE_DATA_REAL","EVE_VALOR","EVE_PERCENTUAL")
      VALUES (1,'Hambúrguer','2020-01-02',50,10),(2,'Feira','2020-01-03',20,10),
        (3,'Risoto','2020-02-01',25,10),(4,'Sem lançamentos','2020-02-05',10,10);
      INSERT INTO "LANCREDITO" ("ID_LANCREDITO","LCR_FK_ASSOCIADO","LCR_FK_EVENTO","LCR_DATA","LCR_NR_TICKETS","LCR_VALOR","LCR_VALOR_TOTAL","LCR_PERCENTUAL")
      VALUES (1,1,1,'2020-01-02',10,50,500,10),(2,1,2,'2020-01-03',40,20,800,10),(3,1,3,'2020-02-01',40,25,1000,10),
        (4,2,1,'2020-01-04',NULL,400,400,10),(5,3,2,'2020-01-10',5,20,100,10),
        (6,4,2,'2020-01-20',NULL,5000,5000,10),(7,4,2,'2020-01-20',NULL,12.20,12.20,17.50);
      INSERT INTO "ATIVIDADE" ("ID_ATIVIDADE","ATI_FK_SESSAO","ATI_DESCRICAO","ATI_DATA_INI","ATI_DATA_FIN","ATI_CUSTO_INDIV","ATI_SITUACAO")
      SELECT i,1,'Atividade ' || i,'2020-01-01','2020-02-29',99,'ABERTA' FROM generate_series(1,9) i;
      INSERT INTO "USUARIO" ("ID_USUARIO","USU_LOGIN","USU_NOME","USU_PERFIL","USU_ATIVO","createdAt","updatedAt")
      VALUES (99,'fixture','Operador','ADMIN',true,now(),now());
      INSERT INTO "BAIXACREDITO" ("ID_BAIXACREDITO","BXC_DATA","BXC_FK_USUARIO","BXC_FK_CHEFE","BXC_VALOR_TOTAL","BXC_TIPO","BXC_SITUACAO","BXC_FK_BAIXA_ORIGEM","BXC_CRIADO_EM")
      VALUES (100,'2020-02-12',99,9,70,'BAIXA','EFETIVADA',NULL,now()),
        (200,'2020-01-20',99,9,10,'BAIXA','ESTORNADA',NULL,now()),
        (300,'2020-02-16',99,9,10,'ESTORNO','EFETIVADA',200,now());
      INSERT INTO "SOLCREDITO" ("ID_SOLCREDITO","SCR_DATA","SCR_FK_ASSOCIADO","SCR_FK_ATIVIDADE","SCR_FK_CHEFESESSAO","SCR_VALOR","SCR_SITUACAO","SCR_FK_BAIXA")
      VALUES (101,'2020-01-03',1,1,9,20,'AUTORIZADA',NULL),(102,'2020-01-08',1,2,9,60,'BAIXADA',100),
        (103,'2020-01-05',1,3,9,10,'ESTORNADA',200),(104,'2020-01-06',2,4,9,10,'BAIXADA',100),
        (105,'2020-01-07',2,5,10,14,'ABERTA',NULL),(106,'2020-02-11',1,6,9,5,'REJEITADA',NULL),
        (107,'2020-02-14',1,7,9,3,'CANCELADA',NULL),(108,'2020-02-20',3,8,9,15,'ABERTA',NULL),
        (109,'2020-02-21',1,9,9,8,'BAIXADA',NULL);
      INSERT INTO "USOCREDITO" ("ID_USOCREDITO","UCS_FK_SOLCREDITO","UCS_FK_LANCREDITO","UCS_VALOR","UCS_SITUACAO")
      VALUES (1,101,1,20,'RESERVADO'),(2,102,1,30,'CONSUMIDO'),(3,102,2,30,'CONSUMIDO'),
        (4,103,1,10,'LIBERADO'),(5,104,4,10,'CONSUMIDO'),(6,105,4,14,'RESERVADO'),
        (7,106,2,5,'LIBERADO'),(8,107,3,3,'LIBERADO'),(9,108,5,15,'RESERVADO');
    `);

    await suite.test('Visão executiva e associados preservam inativos, reservas e consumo', async () => {
      const { posicao, associados, creditos } = await summary();
      const ajuste = creditoDe({ LCR_VALOR_TOTAL: '12.20', LCR_PERCENTUAL: '17.50' });
      assert.equal(posicao.gerado, 780 + ajuste);
      assert.equal(posicao.reservado, 49);
      assert.equal(posicao.utilizado, 70);
      assert.equal(Math.round(posicao.disponivel * 100), Math.round((661 + ajuste) * 100));
      assert.equal(creditos.lancamentos, 7);
      assert.equal(associados.inativos, 1);
      assert.equal(associados.negativos, 1);
      assert.equal(associados.nunca_solicitaram, 1);
      const inactive = await summary({ ativo: 'nao' });
      assert.equal(inactive.posicao.disponivel, 16);
      assert.equal((await summary({ perspectiva: 'operacional' })).associados.inativos, 0);
      const member = await detail('associados', 1);
      assert.equal(member.registro.gerado, 230);
      assert.equal(member.registro.reservado, 20);
      assert.equal(member.registro.utilizado, 60);
      assert.equal(member.registro.disponivel, 150);
      assert.equal(member.primeira.total, 3);
      assert(member.segunda.linhas.some((row) => row.situacao === 'ESTORNADA'));
      const search = await list('associados', { busca: 'joÃO', tamanho: 1 });
      assert.deepEqual(search.linhas.map((row) => row.id), [1]);
      assert.equal((await list('associados', { busca: 'joÃO', pagina: 1, tamanho: 1 })).linhas.length, 0);
      assert.equal((await list('associados', { sessao: 2 })).total, 1);
    });

    await suite.test('Eventos usam o lançamento original e preservam a cobertura de tickets', async () => {
      const { eventos, ranking_eventos, ranking_eventos_participantes, serie_eventos } = await summary();
      assert.equal(eventos.total, 4);
      assert.equal(eventos.com_tickets, 4);
      assert.equal(eventos.tickets, 95);
      assert.equal(eventos.participantes, 4);
      assert.equal(ranking_eventos[0].id, 2);
      assert.equal(ranking_eventos_participantes[0].participantes, 3);
      assert(serie_eventos.some((point) => point.id === 1 && point.periodo === '2020-01' && point.valor === 90));
      assert.equal((await detail('eventos', 1)).primeira.total, 2);
      assert.equal((await detail('eventos', 4)).registro.lancamentos, 0);
    });

    await suite.test('Solicitações mostram estados, prazo e parcelas sem duplicar transferências', async () => {
      const { solicitacoes, situacoes } = await summary();
      assert.equal(solicitacoes.quantidade, 9);
      assert.equal(solicitacoes.autorizado, 90);
      assert.equal(solicitacoes.baixado, 70);
      assert.equal(solicitacoes.tempo_medio, 36);
      assert.equal(situacoes.find((s) => s.situacao === 'REJEITADA').valor, 5);
      assert.equal(situacoes.find((s) => s.situacao === 'CANCELADA').valor, 3);
      const filtered = await list('solicitacoes', { evento: 1, situacao_solicitacao: 'BAIXADA' });
      assert.equal(filtered.total, 2);
      assert.equal(filtered.linhas.find((row) => row.id === 102).parcela_evento, 30);
      const request = await detail('solicitacoes', 102);
      assert.equal(request.primeira.total, 2);
      assert.equal(request.registro.baixado, 60);
      assert.equal((await detail('solicitacoes', 103)).registro.baixado, 0);
    });

    await suite.test('Baixas, estornos e períodos conciliam valores integrais e parcelas', async () => {
      const { transferencias, serie } = await summary();
      assert.equal(transferencias.total, 70);
      assert.equal(transferencias.quantidade, 1);
      assert.equal(transferencias.chefes, 1);
      assert.equal(transferencias.estornos, 10);
      assert.equal(serie.find((point) => point.periodo === '2020-01').baixado, 10);
      assert.equal(serie.find((point) => point.periodo === '2020-02').estornos, 10);
      assert.equal(serie.find((point) => point.periodo === '2020-02').consumo_liquido, 60);
      assert.equal((await summary({ associado: 1 })).transferencias.total, 60);
      assert.equal((await summary({ evento: 1 })).transferencias.total, 40);
      assert.equal((await summary({ evento: 1 })).transferencias.estornos, null);
      assert.equal((await summary({ situacao_baixa: 'EFETIVADA', associado: 1 })).transferencias.estornos, 10);
      const feb = await summary({ de: '2020-02-01', ate: '2020-02-29', ano: 2020 });
      assert.equal(feb.creditos.gerado, 100);
      assert.equal(feb.posicao.gerado, (await summary()).posicao.gerado);
      assert(feb.creditos.anterior > 0);
      assert.equal((await summary({ de: '2019-01-01', ate: '2019-01-31' })).creditos.anterior, 0);
      const operation = await detail('baixas', 100, admin, { relatorio: 'sim' });
      assert.equal(operation.primeira.total, 2);
      assert.equal(operation.segunda.total, 3);
      assert.equal((await detail('baixas', 200)).registro.estorno_id, 300);
      assert.equal((await detail('baixas', 300)).registro.origem, 200);
    });

    await suite.test('Alertas têm prioridade, alvo e limites persistentes para gestores', async () => {
      assert.deepEqual(await dashboard.readSettings(tx), { dias: 15, recentes: 7, saldo: null });
      const critical = await list('alertas', { prioridade: 1 });
      assert(critical.linhas.some((row) => row.id === 'saldo-associado-3'));
      assert(critical.linhas.some((row) => row.id === 'sol-divergente-109'));
      const info = await list('alertas', { prioridade: 3 });
      assert(info.linhas.some((row) => row.id === 'inativo-2'));
      assert(info.linhas.some((row) => row.id === 'evento-sem-lancamento-4'));
      await dashboard.updateSettings(admin, { dias: 3650, recentes: 3650, saldo: '500,00' }, tx);
      assert.deepEqual(await dashboard.readSettings(tx), { dias: 3650, recentes: 3650, saldo: '500.00' });
      const today = Date.parse(dashboard.filters(admin).hoje);
      const age = (data) => (today - Date.parse(data)) / 86400000;
      assert.equal((await list('alertas', { prioridade: 3 })).linhas.some((row) => row.id === 'baixa-recente-100'),
        age('2020-02-12') >= 0 && age('2020-02-12') < 3650);
      const updated = await list('alertas', { prioridade: 2 });
      assert(updated.linhas.some((row) => row.id === 'saldo-elevado-4'));
      assert.equal(updated.linhas.some((row) => row.id === 'sol-aberta-105'), age('2020-01-07') >= 3650);
      await dashboard.updateSettings(admin, { dias: 10, saldo: '' }, tx);
      assert.equal((await dashboard.readSettings(tx)).saldo, null);
      await assert.rejects(dashboard.updateSettings(admin, { dias: 0 }, tx), { status: 400 });
      await assert.rejects(dashboard.updateSettings(chef, { dias: 1 }, tx), { status: 403 });
    });

    await suite.test('Chefe só recebe as próprias solicitações em resumo, filtros, alertas, detalhes e exportação', async () => {
      const own = await summary({}, chef);
      assert.equal(own.posicao, null);
      assert.equal(own.transferencias, null);
      assert.equal(own.solicitacoes.quantidade, 8);
      assert.equal((await summary({}, otherChef)).solicitacoes.quantidade, 1);
      const options = await dashboard.options(otherChef, tx);
      assert.deepEqual(options.associados.map((row) => row.id), [2]);
      assert.equal(options.eventos, null);
      const exported = await list('solicitacoes', { exportar: 'sim' }, otherChef);
      assert.deepEqual(exported.linhas.map((row) => row.id), [105]);
      assert.equal((await list('solicitacoes', { associado: 1 }, otherChef)).total, 0);
      assert.equal((await list('alertas', {}, otherChef)).linhas.every((row) => row.registro === 105), true);
      assert.equal((await detail('solicitacoes', 105, otherChef)).primeira.total, 0);
      await assert.rejects(detail('solicitacoes', 102, otherChef), { status: 404 });
      await assert.rejects(detail('solicitacoes', 102, otherChef, { relatorio: 'sim' }), { status: 404 });
      for (const resource of ['associados', 'eventos', 'baixas']) await assert.rejects(list(resource, {}, chef), { status: 403 });
      await assert.rejects(summary({ chefe: 9 }, otherChef), { status: 403 });
      await assert.rejects(summary({}, { perfil: 'RESPONSAVEL' }), { status: 403 });
    });
  } finally {
    await tx.rollback();
  }
});

test('Validação rejeita datas inválidas, intervalo invertido e enumeração desconhecida', () => {
  assert.throws(() => dashboard.filters(admin, { de: '2026-02-30' }), { status: 400 });
  assert.throws(() => dashboard.filters(admin, { de: '2026-02-01', ate: '2026-01-01' }), { status: 400 });
  assert.throws(() => dashboard.filters(admin, { situacao_solicitacao: 'PARCIAL' }), { status: 400 });
});

test.after(() => sequelize.close());
