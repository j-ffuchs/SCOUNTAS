const { QueryTypes, Transaction } = require('sequelize');
const { sequelize, Parametro } = require('../models');
const { hasManagementScope } = require('./accessPolicy');
const { fail } = require('./httpError');
const { dimensions, alerts } = require('./dashboardSql');

const statuses = ['ABERTA', 'AUTORIZADA', 'BAIXADA', 'REJEITADA', 'CANCELADA', 'ESTORNADA'];
const operationStatuses = ['EFETIVADA', 'ESTORNADA'];
const localDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' });
const settingsKey = 'DASHBOARD_LIMITES_ALERTAS';
const executiveOnly = ['associados', 'eventos', 'baixas'];

const listSources = {
  associados: ['associados', 'disponivel', 'id nome ativo categoria ramo sessao gerado reservado utilizado disponivel lancamentos solicitacoes ultimo_lancamento ultima_utilizacao ultima_movimentacao'],
  eventos: ['eventos', 'gerado', 'id nome data lancamentos participantes com_tickets tickets base gerado comissao'],
  solicitacoes: ['pedidos', 'data', 'id data atividade associado chefe valor autorizado baixado pendente situacao idade parcela_evento'],
  baixas: ['baixas', 'data', 'id data tipo situacao chefe atividades operador valor valor_integral solicitacoes associados origem'],
  alertas: ['alertas', 'prioridade', 'id prioridade tipo descricao valor recurso registro acao identificado_em'],
};

function access(user) {
  if (hasManagementScope(user, 'dashboard')) return { gestor: true, dono: null };
  if (user?.perfil === 'ASSOCIADO' && ['Chefe de Seção', 'Assistente', 'Chefe Assistente'].includes(user.categoria)
    && Number.isInteger(user.associadoId) && user.associadoId > 0) {
    return { gestor: false, dono: user.associadoId };
  }
  fail(403, 'Acesso restrito ao dashboard.');
}

function integer(value, label, max = 2147483647, min = 1) {
  if (!/^\d+$/.test(String(value)) || !Number.isSafeInteger(Number(value)) || Number(value) < min || Number(value) > max) {
    fail(400, label + ' inválido.');
  }
  return Number(value);
}

function choice(value, choices, label) {
  if (value === undefined || value === '') return null;
  if (!choices.includes(value)) fail(400, label + ' inválida.');
  return value;
}

function date(value, label) {
  if (value === undefined || value === '') return null;
  if (typeof value !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) fail(400, label + ' inválida.');
  const parsed = new Date(value + 'T00:00:00Z');
  if (!Number.isFinite(parsed.valueOf()) || parsed.toISOString().slice(0, 10) !== value) fail(400, label + ' inválida.');
  return value;
}

function filters(user, query = {}, now = new Date()) {
  const scope = access(user);
  const operational = choice(query.perspectiva, ['historica', 'operacional'], 'Perspectiva') === 'operacional';
  const status = choice(query.ativo, ['sim', 'nao'], 'Situação cadastral');
  const ano = query.ano ? integer(query.ano, 'Ano', 9998, 1000) : null;
  let de = date(query.de, 'Data inicial');
  let ate = date(query.ate, 'Data final');
  if (ano) {
    const january = ano + '-01-01';
    const december = ano + '-12-31';
    de = de && de > january ? de : january;
    ate = ate && ate < december ? ate : december;
  }
  if (de && ate && de > ate) fail(400, 'O início do período deve ser anterior ou igual ao final.');
  const bind = {
    ...scope,
    hoje: localDate.format(now),
    de: de || '0001-01-01',
    ate: ate || '9999-12-31',
    comparar: Boolean(de && ate),
    operacional: operational,
    ativo: operational ? true : status ? status === 'sim' : null,
    situacao_solicitacao: choice(query.situacao_solicitacao, statuses, 'Situação da solicitação'),
    situacao_baixa: choice(query.situacao_baixa, operationStatuses, 'Situação da baixa'),
  };
  for (const name of ['associado', 'categoria', 'sessao', 'ramo', 'evento', 'chefe', 'atividade']) {
    bind[name] = query[name] === undefined || query[name] === '' ? null : integer(query[name], 'Identificador');
  }
  if (!scope.gestor && (bind.evento || bind.chefe)) fail(403, 'Filtro indisponível para este perfil.');
  bind.recorte_associado = [bind.associado, bind.categoria, bind.sessao, bind.ramo, bind.ativo].some((item) => item !== null);
  bind.recorte_interno = Boolean(bind.recorte_associado || bind.evento || bind.atividade || bind.situacao_solicitacao);
  return bind;
}

function settings(values = {}) {
  const dias = integer(values.dias ?? 15, 'Limite de antiguidade', 3650);
  const recentes = integer(values.recentes ?? 7, 'Janela de baixas recentes', 3650);
  const raw = values.saldo ?? '';
  if (raw === '') return { dias, recentes, saldo: null };
  if (!/^\d{1,10}([.,]\d{1,2})?$/.test(String(raw)) || Number(String(raw).replace(',', '.')) <= 0) {
    fail(400, 'Informe um valor positivo com até duas casas decimais ou deixe vazio.');
  }
  return { dias, recentes, saldo: String(raw).replace(',', '.') };
}

async function readSettings(transaction) {
  const row = await Parametro.findOne({ where: { PAR_CHAVE: settingsKey }, transaction });
  return settings(row ? JSON.parse(row.PAR_VALOR) : undefined);
}

async function updateSettings(user, values, transaction) {
  if (!access(user).gestor || !hasManagementScope(user, 'configuracoes')) fail(403, 'Acesso restrito às configurações.');
  const config = settings(values);
  if (!transaction) return sequelize.transaction((snapshot) => updateSettings(user, values, snapshot));
  await sequelize.query('SELECT pg_advisory_xact_lock(18312311)', { transaction });
  const [row, created] = await Parametro.findOrCreate({
    where: { PAR_CHAVE: settingsKey }, defaults: { PAR_VALOR: JSON.stringify(config) }, transaction,
  });
  if (!created) await row.update({ PAR_VALOR: JSON.stringify(config) }, { transaction });
  return config;
}

function select(bind, sql, transaction, withAlerts = false) {
  return sequelize.query('WITH ' + dimensions + (withAlerts ? alerts : '') + ' ' + sql, {
    bind, transaction, type: QueryTypes.SELECT,
  });
}

const overview = `,
  posicao AS (
    SELECT COALESCE(sum(gerado), 0) gerado, COALESCE(sum(reservado), 0) reservado,
      COALESCE(sum(utilizado), 0) utilizado, COALESCE(sum(disponivel), 0) disponivel, count(*) lancamentos
    FROM carteira
  ), fluxo_credito AS (
    SELECT COALESCE(sum(gerado) FILTER (WHERE data BETWEEN $de AND $ate), 0) gerado,
      count(*) FILTER (WHERE data BETWEEN $de AND $ate) lancamentos,
      COALESCE(sum(gerado) FILTER (WHERE $comparar::boolean AND data >= $de::date - ($ate::date - $de::date + 1) AND data < $de), 0) anterior
    FROM carteira
  ), clientes AS (
    SELECT count(*) total, count(*) FILTER (WHERE ativo) ativos, count(*) FILTER (WHERE NOT ativo) inativos,
      count(*) FILTER (WHERE gerado > 0) com_creditos, count(*) FILTER (WHERE disponivel > 0) com_saldo,
      count(*) FILTER (WHERE disponivel = 0) sem_saldo, count(*) FILTER (WHERE disponivel < 0) negativos,
      count(*) FILTER (WHERE reservado > 0) com_reserva, count(*) FILTER (WHERE utilizado > 0) com_uso,
      count(*) FILTER (WHERE gerado > 0 AND solicitacoes_historicas = 0) nunca_solicitaram,
      count(*) FILTER (WHERE gerado > 0 AND NOT tem_baixa) nunca_utilizaram
    FROM associados
  ), geracao_eventos AS (
    SELECT count(*) total, sum(tickets) tickets, COALESCE(sum(lancamentos),0) lancamentos,
      COALESCE(sum(com_tickets),0) com_tickets, COALESCE(sum(base),0) base, COALESCE(sum(gerado),0) gerado,
      round(100 * sum(gerado) / NULLIF(sum(base),0),2) comissao,
      (SELECT count(DISTINCT associado_id) FROM carteira WHERE data BETWEEN $de AND $ate) participantes
    FROM eventos
  ), situacoes AS (
    SELECT situacao, count(*) quantidade, sum(valor) valor, sum(baixado) baixado, sum(parcela_evento) parcela_evento
    FROM pedidos GROUP BY situacao
  ), andamento AS (
    SELECT count(*) quantidade, COALESCE(sum(valor),0) solicitado, COALESCE(sum(autorizado),0) autorizado,
      COALESCE(sum(baixado),0) baixado, COALESCE(sum(baixado_evento),0) baixado_evento,
      round(avg(baixa_data - data) FILTER (WHERE situacao = 'BAIXADA' AND baixa_tipo = 'BAIXA'
        AND baixa_situacao = 'EFETIVADA' AND baixa_data >= data),1) tempo_medio,
      (SELECT COALESCE(sum(valor),0) FROM escopo_solicitacoes
        WHERE $comparar AND data >= $de::date - ($ate::date - $de::date + 1) AND data < $de
          AND ($situacao_baixa IS NULL OR baixa_situacao = $situacao_baixa)) anterior
    FROM pedidos
  ), transferencias AS (
    SELECT COALESCE(sum(valor_efetivo) FILTER (WHERE tipo = 'BAIXA' AND situacao = 'EFETIVADA'), 0) total,
      count(*) FILTER (WHERE tipo = 'BAIXA' AND situacao = 'EFETIVADA') quantidade,
      count(DISTINCT chefe_id) FILTER (WHERE tipo = 'BAIXA' AND situacao = 'EFETIVADA') chefes,
      round(avg(valor_efetivo) FILTER (WHERE tipo = 'BAIXA' AND situacao = 'EFETIVADA'),2) media,
      CASE WHEN $evento IS NULL THEN COALESCE(sum(valor) FILTER (WHERE tipo = 'ESTORNO' AND situacao = 'EFETIVADA'),0) END estornos,
      count(*) FILTER (WHERE tipo = 'ESTORNO' AND situacao = 'EFETIVADA') quantidade_estornos,
      (SELECT COALESCE(sum(valor_efetivo),0) FROM operacao_escopo WHERE $comparar AND tipo = 'BAIXA'
        AND situacao = 'EFETIVADA' AND data >= $de::date - ($ate::date - $de::date + 1) AND data < $de) anterior
    FROM baixas
  ), periodo_dados AS (
    SELECT min(data) inicio, max(data) fim,
      EXTRACT(YEAR FROM max(data)) - EXTRACT(YEAR FROM min(data)) > 10 anual FROM (
      SELECT data FROM carteira WHERE data BETWEEN $de AND $ate
      UNION ALL SELECT data FROM baixas UNION ALL SELECT data FROM pedidos
    ) datas
  ), movimentos AS (
    SELECT data, gerado, 0::numeric baixado, 0::numeric estornos, 0::numeric efetivado, 0 solicitado
    FROM carteira WHERE data BETWEEN $de AND $ate
    UNION ALL SELECT data, 0, CASE WHEN tipo = 'BAIXA' AND situacao IN ('EFETIVADA','ESTORNADA') THEN valor ELSE 0 END,
      CASE WHEN tipo = 'ESTORNO' AND situacao = 'EFETIVADA' THEN valor ELSE 0 END,
      valor_efetivo, 0 FROM baixas
    UNION ALL SELECT data, 0, 0, 0, 0, 1 FROM pedidos
  ), calendario AS (
    SELECT to_char(p, CASE WHEN anual THEN 'YYYY' ELSE 'YYYY-MM' END) periodo
    FROM periodo_dados CROSS JOIN LATERAL generate_series(
      date_trunc(CASE WHEN anual THEN 'year' ELSE 'month' END, inicio::timestamp),
      date_trunc(CASE WHEN anual THEN 'year' ELSE 'month' END, fim::timestamp),
      CASE WHEN anual THEN interval '1 year' ELSE interval '1 month' END) p
  ), movimento_agrupado AS (
    SELECT to_char(m.data, CASE WHEN d.anual THEN 'YYYY' ELSE 'YYYY-MM' END) periodo,
      sum(gerado) gerado, sum(baixado) baixado, sum(estornos) estornos, sum(efetivado) efetivado,
      sum(solicitado) solicitacoes, bool_or(baixado IS NULL) baixa_indeterminada,
      bool_or(estornos IS NULL) estorno_indeterminado
    FROM movimentos m CROSS JOIN periodo_dados d GROUP BY 1
  ), serie AS (
    SELECT c.periodo, COALESCE(m.gerado,0) gerado,
      CASE WHEN m.baixa_indeterminada IS NOT TRUE THEN COALESCE(m.baixado,0) END baixado,
      CASE WHEN m.estorno_indeterminado IS NOT TRUE THEN COALESCE(m.estornos,0) END estornos,
      CASE WHEN m.baixa_indeterminada IS NOT TRUE AND m.estorno_indeterminado IS NOT TRUE
        THEN COALESCE(m.baixado,0) - COALESCE(m.estornos,0) END consumo_liquido,
      COALESCE(m.efetivado,0) efetivado, COALESCE(m.solicitacoes,0) solicitacoes
    FROM calendario c LEFT JOIN movimento_agrupado m ON m.periodo = c.periodo
  ), ranking_chefes AS (
    SELECT chefe_id id, min(chefe) nome, sum(valor_efetivo) valor FROM baixas WHERE tipo = 'BAIXA' AND situacao = 'EFETIVADA'
    GROUP BY chefe_id ORDER BY valor DESC, chefe_id LIMIT 10
  ), ranking_atividades AS (
    SELECT atividade_id id, min(atividade) nome, sum(CASE WHEN $evento IS NULL THEN baixado ELSE baixado_evento END) valor
    FROM escopo_solicitacoes WHERE baixa_data BETWEEN $de AND $ate AND baixado > 0
      AND ($situacao_baixa IS NULL OR baixa_situacao = $situacao_baixa)
    GROUP BY atividade_id HAVING sum(CASE WHEN $evento IS NULL THEN baixado ELSE baixado_evento END) > 0
    ORDER BY valor DESC, atividade_id LIMIT 10
  ), fila_chefes AS (
    SELECT chefe_id id, min(chefe) nome, count(*) quantidade, sum(valor) valor FROM pedidos
    WHERE situacao IN ('ABERTA', 'AUTORIZADA') GROUP BY chefe_id ORDER BY valor DESC, chefe_id LIMIT 10
  ), ranking_associados AS (
    SELECT id, nome, disponivel valor FROM associados WHERE disponivel > 0 ORDER BY disponivel DESC, id LIMIT 10
  ), ranking_eventos AS (
    SELECT id, nome, gerado valor, participantes, base FROM eventos WHERE lancamentos > 0 ORDER BY gerado DESC, id LIMIT 10
  ), ranking_eventos_participantes AS (
    SELECT id, nome, participantes FROM eventos WHERE lancamentos > 0 ORDER BY participantes DESC, id LIMIT 10
  ), ranking_eventos_base AS (
    SELECT id, nome, base FROM eventos WHERE lancamentos > 0 ORDER BY base DESC, id LIMIT 10
  ), lancamentos_agrupados AS (
    SELECT to_char(l.data, CASE WHEN d.anual THEN 'YYYY' ELSE 'YYYY-MM' END) periodo,
      l.evento_id, sum(l.gerado) valor
    FROM carteira l JOIN ranking_eventos e ON e.id = l.evento_id CROSS JOIN periodo_dados d
    WHERE l.data BETWEEN $de AND $ate GROUP BY 1, l.evento_id
  ), serie_eventos AS (
    SELECT c.periodo, e.id, e.nome, COALESCE(l.valor,0) valor
    FROM calendario c CROSS JOIN ranking_eventos e
    LEFT JOIN lancamentos_agrupados l ON l.evento_id = e.id AND l.periodo = c.periodo
  ), prioridades AS (
    SELECT prioridade, count(*) quantidade FROM alertas GROUP BY prioridade ORDER BY prioridade
  )
  SELECT (SELECT row_to_json(posicao) FROM posicao WHERE $gestor) posicao,
    (SELECT row_to_json(fluxo_credito) FROM fluxo_credito WHERE $gestor) creditos,
    (SELECT row_to_json(clientes) FROM clientes WHERE $gestor) associados,
    (SELECT row_to_json(geracao_eventos) FROM geracao_eventos WHERE $gestor) eventos,
    (SELECT row_to_json(andamento) FROM andamento) solicitacoes,
    (SELECT row_to_json(transferencias) FROM transferencias WHERE $gestor) transferencias,
    (SELECT json_agg(situacoes ORDER BY situacao) FROM situacoes) situacoes,
    (SELECT json_agg(serie ORDER BY periodo) FROM serie) serie,
    (SELECT json_agg(serie_eventos ORDER BY periodo, id) FROM serie_eventos) serie_eventos,
    (SELECT json_agg(ranking_chefes ORDER BY valor DESC, id) FROM ranking_chefes) ranking_chefes,
    (SELECT json_agg(ranking_atividades ORDER BY valor DESC, id) FROM ranking_atividades) ranking_atividades,
    (SELECT json_agg(fila_chefes ORDER BY valor DESC, id) FROM fila_chefes) fila_chefes,
    (SELECT json_agg(ranking_associados ORDER BY valor DESC, id) FROM ranking_associados) ranking_associados,
    (SELECT json_agg(ranking_eventos ORDER BY valor DESC, id) FROM ranking_eventos) ranking_eventos,
    (SELECT json_agg(ranking_eventos_participantes ORDER BY participantes DESC, id) FROM ranking_eventos_participantes) ranking_eventos_participantes,
    (SELECT json_agg(ranking_eventos_base ORDER BY base DESC, id) FROM ranking_eventos_base) ranking_eventos_base,
    (SELECT json_agg(prioridades ORDER BY prioridade) FROM prioridades) prioridades,
    (SELECT json_agg(t ORDER BY prioridade, id) FROM (SELECT * FROM alertas ORDER BY prioridade, id LIMIT 5) t) alertas
`;

async function summary(user, query, transaction) {
  if (!transaction) {
    access(user);
    return sequelize.transaction({ isolationLevel: Transaction.ISOLATION_LEVELS.REPEATABLE_READ, readOnly: true }, async (snapshot) => {
      await sequelize.query('SET TRANSACTION READ ONLY', { transaction: snapshot });
      return summary(user, query, snapshot);
    });
  }
  const bind = filters(user, query);
  const config = await readSettings(transaction);
  const [data] = await select({ ...bind, dias: config.dias, dias_recentes: config.recentes, saldo_alerta: config.saldo }, overview, transaction, true);
  return { ...data, gestor: bind.gestor, comparar: bind.comparar, data_referencia: bind.hoje, atualizado_em: new Date().toISOString() };
}

const optionQuery = `
  SELECT
    (SELECT json_agg(x ORDER BY nome, id) FROM (
      SELECT DISTINCT m.id, m.nome FROM membros m WHERE $gestor
        OR EXISTS (SELECT 1 FROM solicitacoes s WHERE s.associado_id = m.id)
    ) x) associados,
    (SELECT json_agg(x ORDER BY nome, id) FROM (
      SELECT DISTINCT "ID_EVENTO" id, "EVE_DESCRICAO" nome FROM "EVENTO" WHERE $gestor
    ) x) eventos,
    (SELECT json_agg(x ORDER BY nome, id) FROM (
      SELECT DISTINCT s.chefe_id id, s.chefe nome FROM solicitacoes s WHERE $gestor AND s.chefe IS NOT NULL
    ) x) chefes,
    (SELECT json_agg(x ORDER BY nome, id) FROM (
      SELECT DISTINCT a."ID_ATIVIDADE" id, a."ATI_DESCRICAO" nome FROM "ATIVIDADE" a
      WHERE $gestor OR EXISTS (SELECT 1 FROM solicitacoes s WHERE s.atividade_id = a."ID_ATIVIDADE")
    ) x) atividades,
    (SELECT json_agg(x ORDER BY nome, id) FROM (
      SELECT DISTINCT m.categoria_id id, m.categoria nome FROM membros m
      WHERE $gestor OR EXISTS (SELECT 1 FROM solicitacoes s WHERE s.associado_id = m.id)
    ) x) categorias,
    (SELECT json_agg(x ORDER BY nome, id) FROM (
      SELECT DISTINCT m.sessao_id id, m.sessao nome FROM membros m
      WHERE $gestor OR EXISTS (SELECT 1 FROM solicitacoes s WHERE s.associado_id = m.id)
    ) x) sessoes,
    (SELECT json_agg(x ORDER BY nome, id) FROM (
      SELECT DISTINCT m.ramo_id id, m.ramo nome FROM membros m
      WHERE $gestor OR EXISTS (SELECT 1 FROM solicitacoes s WHERE s.associado_id = m.id)
    ) x) ramos
`;

async function options(user, transaction) {
  const scope = filters(user);
  const [data] = await select(scope, optionQuery, transaction);
  return { ...data, gestor: scope.gestor, podeConfigurar: hasManagementScope(user, 'configuracoes') };
}

function validateResource(bind, resource) {
  if (!Object.hasOwn(listSources, resource)) fail(404, 'Seção inexistente.');
  if (!bind.gestor && executiveOnly.includes(resource)) fail(403, 'Seção restrita à gestão.');
}

async function list(user, resource, query = {}, transaction) {
  const bind = filters(user, query);
  validateResource(bind, resource);
  const [source, defaultSort, keys] = listSources[resource];
  const columns = keys.split(' ');
  const order = columns.includes(query.ordenar) ? query.ordenar : defaultSort;
  const direction = query.direcao === 'asc' || (!query.direcao && resource === 'alertas') ? 'ASC' : 'DESC';
  const page = integer(query.pagina ?? 0, 'Página', 100000, 0);
  const exportAll = query.exportar === 'sim';
  const limit = exportAll ? 5001 : integer(query.tamanho ?? 25, 'Tamanho da página', 100);
  const search = typeof query.busca === 'string' ? query.busca.trim().slice(0, 120) : '';
  const searchFields = {
    associados: ['nome'], eventos: ['nome'], solicitacoes: ['id', 'atividade', 'associado', 'chefe', 'situacao'],
    baixas: ['id', 'chefe', 'atividades', 'operador', 'situacao'], alertas: ['tipo', 'descricao', 'registro'],
  };
  const config = resource === 'alertas' ? await readSettings(transaction) : null;
  const priority = resource === 'alertas' && query.prioridade ? integer(query.prioridade, 'Prioridade', 3) : null;
  const [result] = await select({
    ...bind, limite: limit, deslocamento: exportAll ? 0 : page * limit, busca: search,
    ...(config && { dias: config.dias, dias_recentes: config.recentes, saldo_alerta: config.saldo, prioridade: priority }),
  }, `, filtrados AS (
      SELECT ${columns.join(', ')} FROM ${source}
      WHERE ($busca::text = '' OR strpos(lower(concat_ws(' ', ${searchFields[resource].join(', ')})), lower($busca)) > 0)
      ${resource === 'alertas' ? 'AND ($prioridade::int IS NULL OR prioridade = $prioridade)' : ''}
    )
    SELECT (SELECT count(*)::int FROM filtrados) total,
      COALESCE((SELECT json_agg(p ORDER BY ${order} ${direction} NULLS ${order === 'ultima_movimentacao' && direction === 'ASC' ? 'FIRST' : 'LAST'}, id)
        FROM (SELECT * FROM filtrados ORDER BY ${order} ${direction} NULLS ${order === 'ultima_movimentacao' && direction === 'ASC' ? 'FIRST' : 'LAST'}, id
          LIMIT $limite OFFSET $deslocamento) p), '[]'::json) linhas`, transaction, Boolean(config));
  if (exportAll && result.total > 5000) fail(422, 'A exportação comporta até 5.000 registros. Refine os filtros.');
  return { ...result, identificado_em: bind.hoje };
}

const jsonPage = (source, order, page) => `(SELECT json_build_object(
  'total', (SELECT count(*) FROM ${source}),
  'linhas', COALESCE((SELECT json_agg(p ORDER BY ${order}) FROM
    (SELECT * FROM ${source} ORDER BY ${order} LIMIT $limite_detalhe OFFSET ${page}) p), '[]'::json)))`;

const details = {
  associados: {
    record: 'associados',
    first: `SELECT * FROM carteira WHERE associado_id = $id`,
    second: `SELECT id, data, atividade, chefe, valor, autorizado, baixado, situacao, baixa_id, parcela_evento
      FROM pedidos WHERE associado_id = $id`,
  },
  eventos: {
    record: 'eventos',
    first: `SELECT c.*, a.nome associado FROM carteira c LEFT JOIN membros a ON a.id = c.associado_id
      WHERE c.evento_id = $id AND c.data BETWEEN $de AND $ate`,
  },
  solicitacoes: {
    record: 'pedidos',
    first: `SELECT u.id, u.lancamento_id, u.evento, u.valor, u.situacao
      FROM usos u WHERE $gestor AND u.solicitacao_id = $id AND ($evento IS NULL OR u.evento_id = $evento)`,
  },
  baixas: {
    record: 'baixas',
    first: `SELECT s.id, s.data, s.associado, s.atividade, s.situacao, s.valor, s.baixado, s.parcela_evento
      FROM escopo_solicitacoes s JOIN baixas b ON s.baixa_id = COALESCE(b.origem,b.id)
      WHERE b.id = $id AND (b.tipo <> 'ESTORNO' OR s.estorno_id = b.id OR (s.estorno_id IS NULL AND s.situacao = 'ESTORNADA'))`,
    second: `SELECT u.id, u.solicitacao_id, u.lancamento_id, u.evento, u.valor, u.situacao
      FROM usos u JOIN linhas_1 s ON s.id = u.solicitacao_id WHERE ($evento IS NULL OR u.evento_id = $evento)
        AND (u.situacao IN ('CONSUMIDO', 'ESTORNO') OR EXISTS (SELECT 1 FROM baixas b WHERE b.id = $id AND (b.tipo = 'ESTORNO' OR b.situacao = 'ESTORNADA')))`,
  },
};

async function detail(user, resource, id, query = {}, transaction) {
  const bind = filters(user, query);
  validateResource(bind, resource);
  const spec = details[resource];
  if (!spec) fail(404, 'Detalhe inexistente.');
  const report = query.relatorio === 'sim';
  const [result] = await select({
    ...bind, id: integer(id, 'Identificador'), limite_detalhe: report ? 5001 : 50,
    primeira: report ? 0 : integer(query.primeira ?? 0, 'Página', 100000, 0) * 50,
    segunda: report ? 0 : integer(query.segunda ?? 0, 'Página', 100000, 0) * 50,
  }, `, linhas_1 AS (${spec.first}), linhas_2 AS (${spec.second || 'SELECT NULL::int id WHERE false'})
    SELECT row_to_json(registro) registro, ${jsonPage('linhas_1', 'id', '$primeira')} primeira,
      ${jsonPage('linhas_2', 'id', '$segunda')} segunda
    FROM ${spec.record} registro WHERE id = $id`, transaction);
  if (!result) fail(404, 'Registro não encontrado no recorte.');
  if (report && result.primeira.total + result.segunda.total > 5000) {
    fail(422, 'O relatório comporta até 5.000 registros. Refine os filtros.');
  }
  return result;
}

module.exports = { access, options, summary, list, detail, readSettings, updateSettings, filters, settings };
