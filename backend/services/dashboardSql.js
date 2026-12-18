const dimensions = `
  membros AS (
    SELECT a."ID_ASSOCIADO" id, a."ASS_NOME" nome, a."ASS_ATIVO" ativo,
      c."ID_CATEGORIA" categoria_id, c."CAT_NOME" categoria,
      ss."ID_SESSAO" sessao_id, ss."SES_NOME" sessao, r."ID_RAMO" ramo_id, r."RAM_NOME" ramo
    FROM "ASSOCIADO" a JOIN "CATEGORIA" c ON c."ID_CATEGORIA" = a."ASS_FK_CATEGORIA"
    JOIN "SESSAO" ss ON ss."ID_SESSAO" = a."ASS_FK_SESSAO"
    JOIN "RAMO" r ON r."ID_RAMO" = ss."SES_FK_RAMO"
  ), publico AS (
    SELECT * FROM membros WHERE ($associado::int IS NULL OR id = $associado)
      AND ($ativo::boolean IS NULL OR ativo = $ativo) AND ($categoria::int IS NULL OR categoria_id = $categoria)
      AND ($sessao::int IS NULL OR sessao_id = $sessao) AND ($ramo::int IS NULL OR ramo_id = $ramo)
  ), operacoes AS (
    SELECT "ID_BAIXACREDITO" id, "BXC_DATA" data, "BXC_CRIADO_EM" criado_em, "BXC_VALOR_TOTAL" valor,
      "BXC_TIPO" tipo, "BXC_SITUACAO" situacao, "BXC_FK_BAIXA_ORIGEM" origem, "BXC_FK_USUARIO" operador_id,
      "BXC_FK_CHEFE" chefe_id, "BXC_OBSERVACAO" observacao FROM "BAIXACREDITO"
  ), usos AS (
    SELECT u."ID_USOCREDITO" id, u."UCS_FK_LANCREDITO" lancamento_id, u."UCS_FK_SOLCREDITO" solicitacao_id,
      u."UCS_VALOR" valor, u."UCS_SITUACAO" situacao, l."LCR_FK_EVENTO" evento_id,
      l."LCR_FK_ASSOCIADO" titular_id, e."EVE_DESCRICAO" evento
    FROM "USOCREDITO" u LEFT JOIN "LANCREDITO" l ON l."ID_LANCREDITO" = u."UCS_FK_LANCREDITO"
    LEFT JOIN "EVENTO" e ON e."ID_EVENTO" = l."LCR_FK_EVENTO"
  ), lancamentos AS (
    SELECT l."ID_LANCREDITO" id, l."LCR_FK_ASSOCIADO" associado_id, l."LCR_FK_EVENTO" evento_id,
      e."EVE_DESCRICAO" evento, l."LCR_DATA" data, l."LCR_NR_TICKETS" tickets,
      l."LCR_VALOR_TOTAL" base, l."LCR_PERCENTUAL" percentual,
      CASE WHEN l."LCR_ESTORNADO_EM" IS NULL THEN
        (floor(calc.centavos) + CASE WHEN calc.centavos - floor(calc.centavos) >= 0.5 THEN 1 ELSE 0 END)::numeric / 100
        ELSE 0 END gerado
    FROM "LANCREDITO" l LEFT JOIN "EVENTO" e ON e."ID_EVENTO" = l."LCR_FK_EVENTO"
    -- Keep the rounding at the same binary cent boundary as creditoDe in the operational balance.
    CROSS JOIN LATERAL (SELECT ((l."LCR_VALOR_TOTAL"::float8 * l."LCR_PERCENTUAL"::float8 / 100)
      + 2.220446049250313e-16::float8) * 100 AS centavos) calc
    WHERE $gestor::boolean
  ), solicitacoes AS (
    SELECT s."ID_SOLCREDITO" id, s."SCR_DATA" data, s."SCR_FK_ASSOCIADO" associado_id, a.nome associado,
      s."SCR_FK_CHEFESESSAO" chefe_id, ch.nome chefe, s."SCR_FK_ATIVIDADE" atividade_id,
      at."ATI_DESCRICAO" atividade, s."SCR_VALOR" valor, s."SCR_SITUACAO" situacao,
      s."SCR_OBSERVACAO" observacao, s."SCR_FK_BAIXA" baixa_id, d."SCD_FK_ESTORNO" estorno_id, b.data baixa_data,
      b.situacao baixa_situacao, b.tipo baixa_tipo
    FROM "SOLCREDITO" s LEFT JOIN membros a ON a.id = s."SCR_FK_ASSOCIADO"
    LEFT JOIN membros ch ON ch.id = s."SCR_FK_CHEFESESSAO"
    LEFT JOIN "ATIVIDADE" at ON at."ID_ATIVIDADE" = s."SCR_FK_ATIVIDADE"
    LEFT JOIN "SOLCREDITO_DOC" d ON d."ID_SOLCREDITO_DOC" = s."SCR_FK_DOCUMENTO"
    LEFT JOIN operacoes b ON b.id = s."SCR_FK_BAIXA"
    WHERE ($gestor OR s."SCR_FK_CHEFESESSAO" = $dono::int)
  ), usos_solicitacao AS (
    SELECT u.solicitacao_id, count(*) FILTER (WHERE u.situacao = 'CONSUMIDO') partes,
      sum(u.valor) FILTER (WHERE u.situacao IN ('CONSUMIDO', 'ESTORNO')) consumido,
      sum(u.valor) FILTER (WHERE u.situacao = 'RESERVADO') reservado,
      sum(u.valor) FILTER (WHERE u.situacao = 'CONSUMIDO' AND u.evento_id = $evento::int) consumo_evento,
      sum(u.valor) FILTER (WHERE u.situacao = 'RESERVADO' AND u.evento_id = $evento) reserva_evento,
      bool_or(u.evento_id = $evento) tem_evento,
      bool_or(u.evento_id = $evento AND u.situacao = 'RESERVADO') tem_evento_reservado,
      bool_or(u.evento_id = $evento AND u.situacao = 'CONSUMIDO') tem_evento_consumido,
      bool_or(u.situacao NOT IN ('RESERVADO', 'CONSUMIDO', 'LIBERADO', 'ESTORNO')) estado_invalido
    FROM usos u JOIN solicitacoes s ON s.id = u.solicitacao_id GROUP BY u.solicitacao_id
  ), escopo_solicitacoes AS (
    SELECT s.*, COALESCE(u.reservado, 0) reservado, COALESCE(u.consumido, 0) consumido,
      COALESCE(u.partes, 0) partes, COALESCE(u.estado_invalido, false) estado_invalido,
      CASE WHEN s.situacao = 'BAIXADA' AND s.baixa_tipo = 'BAIXA' AND s.baixa_situacao = 'EFETIVADA'
        THEN COALESCE(u.consumido, 0) ELSE 0 END baixado,
      CASE WHEN s.situacao = 'BAIXADA' AND s.baixa_tipo = 'BAIXA' AND s.baixa_situacao = 'EFETIVADA'
        THEN COALESCE(u.consumo_evento, 0) ELSE 0 END baixado_evento,
      CASE WHEN $evento IS NOT NULL AND s.situacao IN ('ABERTA', 'AUTORIZADA') THEN COALESCE(u.reserva_evento, 0)
        WHEN $evento IS NOT NULL AND s.situacao = 'BAIXADA' AND s.baixa_situacao = 'EFETIVADA'
        THEN COALESCE(u.consumo_evento, 0) END parcela_evento,
      CASE WHEN s.situacao IN ('ABERTA', 'AUTORIZADA') THEN s.valor ELSE 0 END pendente,
      CASE WHEN s.situacao = 'AUTORIZADA' OR
        (s.situacao = 'BAIXADA' AND s.baixa_tipo = 'BAIXA' AND s.baixa_situacao = 'EFETIVADA')
        THEN s.valor END autorizado,
      GREATEST(0, $hoje::date - s.data) idade
    FROM solicitacoes s LEFT JOIN publico a ON a.id = s.associado_id
    LEFT JOIN usos_solicitacao u ON u.solicitacao_id = s.id
    WHERE (a.id IS NOT NULL OR (s.associado IS NULL AND NOT $recorte_associado::boolean))
      AND ($chefe::int IS NULL OR s.chefe_id = $chefe) AND ($atividade::int IS NULL OR s.atividade_id = $atividade)
      AND ($situacao_solicitacao::text IS NULL OR s.situacao = $situacao_solicitacao)
      AND (NOT $operacional::boolean OR s.situacao IN ('ABERTA', 'AUTORIZADA', 'BAIXADA'))
      AND ($evento IS NULL OR CASE
        WHEN s.situacao IN ('ABERTA','AUTORIZADA') THEN u.tem_evento_reservado
        WHEN s.situacao = 'BAIXADA' THEN u.tem_evento_consumido
        ELSE u.tem_evento END)
  ), pedidos AS (
    SELECT * FROM escopo_solicitacoes WHERE data BETWEEN $de::date AND $ate::date
      AND ($situacao_baixa::text IS NULL OR baixa_situacao = $situacao_baixa)
  ), usos_lancamento AS (
    SELECT u.lancamento_id, sum(u.valor) FILTER (WHERE u.situacao = 'RESERVADO') reservado,
      sum(u.valor) FILTER (WHERE u.situacao IN ('CONSUMIDO', 'ESTORNO')) utilizado
    FROM usos u JOIN lancamentos l ON l.id = u.lancamento_id
    WHERE u.situacao IN ('RESERVADO', 'CONSUMIDO', 'ESTORNO') GROUP BY u.lancamento_id
  ), carteira AS (
    SELECT l.*, COALESCE(u.reservado, 0) reservado, COALESCE(u.utilizado, 0) utilizado,
      l.gerado - COALESCE(u.reservado, 0) - COALESCE(u.utilizado, 0) disponivel
    FROM lancamentos l LEFT JOIN publico a ON a.id = l.associado_id
    LEFT JOIN usos_lancamento u ON u.lancamento_id = l.id
    WHERE ($evento IS NULL OR l.evento_id = $evento)
      AND (a.id IS NOT NULL OR (NOT $recorte_associado AND NOT EXISTS (SELECT 1 FROM membros m WHERE m.id = l.associado_id)))
  ), carteira_associado AS (
    SELECT associado_id, count(*) lancamentos, sum(gerado) gerado, sum(reservado) reservado,
      sum(utilizado) utilizado, sum(disponivel) disponivel, max(data) ultimo_lancamento
    FROM carteira GROUP BY associado_id
  ), pedidos_associado AS (
    SELECT associado_id, count(*) solicitacoes, max(data) ultima_solicitacao FROM pedidos GROUP BY associado_id
  ), historico_associado AS (
    SELECT associado_id, count(*) solicitacoes, bool_or(baixa_tipo = 'BAIXA') tem_baixa,
      max(baixa_data) FILTER (WHERE situacao = 'BAIXADA' AND baixa_tipo = 'BAIXA' AND baixa_situacao = 'EFETIVADA') ultima_utilizacao,
      max(data) ultima_solicitacao
    FROM solicitacoes GROUP BY associado_id
  ), associados AS (
    SELECT a.*, COALESCE(c.gerado, 0) gerado, COALESCE(c.reservado, 0) reservado,
      COALESCE(c.utilizado, 0) utilizado, COALESCE(c.disponivel, 0) disponivel,
      COALESCE(c.lancamentos, 0) lancamentos, COALESCE(p.solicitacoes, 0) solicitacoes,
      COALESCE(h.solicitacoes, 0) solicitacoes_historicas, COALESCE(h.tem_baixa, false) tem_baixa,
      c.ultimo_lancamento, h.ultima_utilizacao,
      GREATEST(c.ultimo_lancamento, h.ultima_utilizacao, h.ultima_solicitacao) ultima_movimentacao
    FROM publico a LEFT JOIN carteira_associado c ON c.associado_id = a.id
    LEFT JOIN pedidos_associado p ON p.associado_id = a.id LEFT JOIN historico_associado h ON h.associado_id = a.id
    WHERE $gestor AND ($evento IS NULL OR c.lancamentos > 0)
  ), eventos_movimento AS (
    SELECT evento_id, count(*) lancamentos, count(DISTINCT associado_id) participantes,
      count(tickets) com_tickets, sum(tickets) tickets, sum(base) base, sum(gerado) gerado
    FROM carteira WHERE data BETWEEN $de AND $ate GROUP BY evento_id
  ), eventos AS (
    SELECT e."ID_EVENTO" id, e."EVE_DESCRICAO" nome, e."EVE_DATA_REAL" data,
      COALESCE(m.participantes, 0) participantes, COALESCE(m.lancamentos, 0) lancamentos,
      COALESCE(m.com_tickets, 0) com_tickets, m.tickets, COALESCE(m.base, 0) base,
      COALESCE(m.gerado, 0) gerado, round(100 * m.gerado / NULLIF(m.base, 0), 2) comissao
    FROM "EVENTO" e LEFT JOIN eventos_movimento m ON m.evento_id = e."ID_EVENTO"
    WHERE $gestor AND ($evento IS NULL OR e."ID_EVENTO" = $evento)
      AND (m.evento_id IS NOT NULL OR (e."EVE_DATA_REAL" BETWEEN $de AND $ate AND NOT $recorte_associado))
  ), reversoes AS (
    SELECT origem, min(id) primeiro, sum(valor) valor
    FROM operacoes WHERE tipo = 'ESTORNO' AND situacao = 'EFETIVADA' GROUP BY origem
  ), operacao_escopo AS (
    SELECT b.id, b.data, b.criado_em, b.tipo, b.situacao, b.origem, b.chefe_id, b.observacao,
      ch.nome chefe, u."USU_NOME" operador, b.valor valor_integral,
      r.primeiro estorno_id,
      CASE WHEN $evento IS NOT NULL THEN
        CASE WHEN b.tipo = 'BAIXA' AND b.situacao = 'EFETIVADA' THEN sum(s.baixado_evento) END
        WHEN $recorte_interno::boolean THEN sum(s.valor) ELSE b.valor END valor,
      CASE WHEN b.tipo = 'BAIXA' AND b.situacao = 'EFETIVADA' THEN
        CASE WHEN $evento IS NOT NULL THEN sum(s.baixado_evento)
          WHEN $recorte_interno THEN sum(s.baixado) ELSE b.valor - COALESCE(r.valor, 0) END
        ELSE 0 END valor_efetivo,
      count(s.id) solicitacoes, count(DISTINCT s.associado_id) associados,
      string_agg(DISTINCT s.atividade, ', ' ORDER BY s.atividade) atividades
    FROM operacoes b LEFT JOIN membros ch ON ch.id = b.chefe_id
    LEFT JOIN "USUARIO" u ON u."ID_USUARIO" = b.operador_id
    LEFT JOIN reversoes r ON r.origem = b.id
    LEFT JOIN escopo_solicitacoes s ON s.baixa_id = COALESCE(b.origem, b.id)
      AND (b.tipo <> 'ESTORNO' OR s.estorno_id = b.id OR (s.estorno_id IS NULL AND s.situacao = 'ESTORNADA'))
    WHERE $gestor AND ($chefe IS NULL OR b.chefe_id = $chefe)
      AND ($situacao_baixa IS NULL OR b.situacao = $situacao_baixa)
      AND (NOT $operacional OR (ch.ativo AND b.tipo = 'BAIXA' AND b.situacao = 'EFETIVADA'))
    GROUP BY b.id, b.data, b.criado_em, b.tipo, b.situacao, b.origem, b.chefe_id, b.observacao, ch.nome, u."USU_NOME", b.valor, r.primeiro, r.valor
    HAVING NOT $recorte_interno OR count(s.id) > 0
  ), baixas AS (
    SELECT * FROM operacao_escopo WHERE data BETWEEN $de AND $ate
  )`;

const alerts = `,
  conciliacao_baixas AS (
    SELECT b.id, count(s.id) quantidade, COALESCE(sum(s.valor), 0) soma,
      COALESCE(sum(s.valor) FILTER (WHERE s.situacao = 'ESTORNADA'), 0) estornado,
      bool_or(s.chefe_id <> b.chefe_id OR s.situacao NOT IN ('BAIXADA', 'ESTORNADA')) vinculo_invalido
    FROM operacoes b LEFT JOIN solicitacoes s ON s.baixa_id = b.id
    WHERE $gestor GROUP BY b.id
  ), alertas_base AS (
    SELECT 'saldo-lancamento-' || l.id id, 1 prioridade, 'Lançamento com saldo negativo' tipo,
      'As reservas e os consumos superam o crédito original.' descricao, l.disponivel valor,
      'associados' recurso, l.associado_id registro, 'Conferir alocações do lançamento #' || l.id acao
    FROM carteira l WHERE l.disponivel < 0 AND EXISTS (SELECT 1 FROM publico a WHERE a.id = l.associado_id)
    UNION ALL
    SELECT 'saldo-associado-' || a.id, 1, 'Associado com saldo negativo', 'O saldo consolidado do associado é negativo.',
      a.disponivel, 'associados', a.id, 'Conciliar os lançamentos no extrato' FROM associados a WHERE a.disponivel < 0
    UNION ALL
    SELECT 'sol-divergente-' || s.id, 1, 'Solicitação com divergência', 'O estado, a baixa ou as alocações divergem do valor esperado.',
      s.valor, 'solicitacoes', s.id, 'Conferir a solicitação'
    FROM pedidos s
    WHERE (s.situacao = 'BAIXADA' AND (s.baixa_tipo IS DISTINCT FROM 'BAIXA'
          OR s.baixa_situacao IS DISTINCT FROM 'EFETIVADA' OR s.partes = 0 OR s.consumido <> s.valor))
       OR (s.situacao IN ('ABERTA', 'AUTORIZADA') AND (s.reservado <> s.valor OR s.baixa_id IS NOT NULL))
       OR (s.situacao NOT IN ('ABERTA', 'AUTORIZADA') AND s.reservado <> 0)
       OR (s.situacao <> 'BAIXADA' AND s.consumido <> 0) OR s.estado_invalido OR s.associado IS NULL
       OR s.situacao NOT IN ('ABERTA', 'AUTORIZADA', 'BAIXADA', 'REJEITADA', 'CANCELADA', 'ESTORNADA')
    UNION ALL
    SELECT 'uso-incorreto-' || u.id, 1, 'Uso com vínculo inválido', 'O titular difere do beneficiário ou o lançamento está ausente.',
      u.valor, 'solicitacoes', s.id, 'Conferir o beneficiário e o lançamento'
    FROM pedidos s JOIN usos u ON u.solicitacao_id = s.id
    WHERE $gestor AND u.situacao IN ('RESERVADO', 'CONSUMIDO') AND s.associado_id IS DISTINCT FROM u.titular_id
    UNION ALL
    SELECT 'baixa-divergente-' || b.id, 1, 'Baixa com divergência', 'A operação apresenta inconsistência de valor, situação ou vínculos.',
      b.valor_integral, 'baixas', b.id, 'Conciliar a baixa e suas solicitações'
    FROM baixas b JOIN conciliacao_baixas c ON c.id = b.id LEFT JOIN reversoes r ON r.origem = b.id
    WHERE (b.tipo = 'BAIXA' AND
      (c.quantidade = 0 OR b.valor_integral <> c.soma OR c.vinculo_invalido
        OR c.estornado <> COALESCE(r.valor, 0)
        OR (b.situacao = 'ESTORNADA') <> (c.estornado = b.valor_integral)))
      OR (b.tipo = 'ESTORNO' AND (b.situacao <> 'EFETIVADA' OR NOT EXISTS (
        SELECT 1 FROM operacoes o WHERE o.id = b.origem AND o.tipo = 'BAIXA'
          AND b.valor_integral > 0 AND o.valor >= b.valor_integral AND o.chefe_id = b.chefe_id
          AND b.valor_integral = (SELECT sum(s.valor) FROM solicitacoes s WHERE s.baixa_id = o.id
            AND (s.estorno_id = b.id OR (s.estorno_id IS NULL AND s.situacao = 'ESTORNADA'))))))
      OR b.tipo NOT IN ('BAIXA', 'ESTORNO') OR b.situacao NOT IN ('EFETIVADA', 'ESTORNADA')
      OR (b.tipo = 'BAIXA' AND b.situacao = 'ESTORNADA' AND NOT EXISTS (
        SELECT 1 FROM operacoes e WHERE e.origem = b.id AND e.tipo = 'ESTORNO' AND e.situacao = 'EFETIVADA'))
    UNION ALL
    SELECT 'sol-repetida-' || s.id, 1, 'Solicitação vigente repetida', 'Existe outra solicitação vigente do associado para a mesma atividade.',
      s.valor, 'solicitacoes', s.id, 'Conferir as solicitações e os vínculos de baixa'
    FROM pedidos s WHERE s.situacao IN ('ABERTA', 'AUTORIZADA', 'BAIXADA') AND EXISTS (
      SELECT 1 FROM solicitacoes outra WHERE outra.associado_id = s.associado_id
        AND outra.atividade_id = s.atividade_id AND outra.id <> s.id AND outra.situacao IN ('ABERTA', 'AUTORIZADA', 'BAIXADA'))
    UNION ALL
    SELECT 'sol-aberta-' || s.id, 2, 'Aguardando autorização', 'A idade atingiu o limite de ' || $dias::int || ' dias.',
      s.valor, 'solicitacoes', s.id, 'Revisar a solicitação'
    FROM pedidos s WHERE s.situacao = 'ABERTA' AND s.idade >= $dias
    UNION ALL
    SELECT 'sol-autorizada-' || s.id, 2, 'Autorizada aguardando baixa', 'A reserva permanece comprometida até a baixa.',
      s.valor, 'solicitacoes', s.id, 'Programar a baixa' FROM pedidos s WHERE s.situacao = 'AUTORIZADA'
    UNION ALL
    SELECT 'saldo-elevado-' || a.id, 2, 'Saldo elevado sem solicitação', 'O saldo atingiu o limite e o associado nunca solicitou crédito.',
      a.disponivel, 'associados', a.id, 'Consultar o extrato'
    FROM associados a WHERE $saldo_alerta::numeric IS NOT NULL AND a.disponivel >= $saldo_alerta AND a.solicitacoes_historicas = 0
    UNION ALL
    SELECT 'inativo-' || a.id, 3, 'Inativo com saldo disponível', 'O cadastro está inativo e ainda possui crédito livre.',
      a.disponivel, 'associados', a.id, 'Consultar o extrato' FROM associados a WHERE NOT a.ativo AND a.disponivel > 0
    UNION ALL
    SELECT 'evento-sem-lancamento-' || e.id, 3, 'Evento sem lançamentos', 'Nenhum lançamento encontrado no período e no recorte.',
      NULL, 'eventos', e.id, 'Consultar o evento' FROM eventos e WHERE e.lancamentos = 0
    UNION ALL
    SELECT 'baixa-recente-' || b.id, 3, 'Baixa concluída recentemente', 'Baixa efetivada na janela de ' || $dias_recentes::int || ' dias.',
      b.valor, 'baixas', b.id, 'Consultar a baixa'
    FROM baixas b WHERE b.tipo = 'BAIXA' AND b.situacao = 'EFETIVADA'
      AND b.data BETWEEN $hoje::date - ($dias_recentes - 1) AND $hoje
  ), alertas AS (
    SELECT *, $hoje::date identificado_em FROM alertas_base
  )`;

module.exports = { dimensions, alerts };
