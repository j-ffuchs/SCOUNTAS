import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Box, Button, Card, CardContent, Chip, Divider, MenuItem, Paper, Stack, Tooltip, Typography } from '@mui/material';
import { FilterContainer, FilterSelect, FilterTextField } from 'shared/components/filters';
import { FilterDateField } from '../ui/DateField';
import { useTheme } from '@mui/material/styles';
import InfoOutlined from '@mui/icons-material/InfoOutlined';
import InfoBadge, { getInfoBadge, prioridades } from '../ui/InfoBadge';
import { formatCurrency, formatDate } from '../ui/format';

const estados = Object.fromEntries(
  ['ABERTA', 'AUTORIZADA', 'BAIXADA', 'REJEITADA', 'CANCELADA', 'ESTORNADA', 'EFETIVADA']
    .map((estado) => [estado, getInfoBadge(estado, 'situacaoGerencial')[0]]),
);
export { prioridades };
export const badgeByKind = { active: 'ativo', status: 'situacaoGerencial', priority: 'prioridade', operation: 'operacaoCredito' };
export const titles = { resumo: 'Visão executiva', associados: 'Associados', eventos: 'Eventos',
  solicitacoes: 'Solicitações', baixas: 'Baixas e transferências', alertas: 'Central de atenção' };
export const filtersInitial = { de: '', ate: '', ano: '', perspectiva: 'historica', ativo: '',
  associado: '', categoria: '', sessao: '', ramo: '', evento: '', chefe: '', atividade: '',
  situacao_solicitacao: '', situacao_baixa: '' };

const number = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });
export const fmt = (value, kind) => {
  if (value == null || value === '') return '—';
  if (kind === 'money') return formatCurrency(value);
  if (kind === 'date') return formatDate(value);
  if (kind === 'number') return number.format(value);
  if (kind === 'percent') return number.format(value) + '%';
  if (badgeByKind[kind]) return getInfoBadge(value, badgeByKind[kind])[0];
  return value;
};

export const columns = {
  associados: [['nome','Associado'],['ativo','Situação','active'],['categoria','Categoria'],['ramo','Ramo'],['sessao','Seção'],
    ['gerado','Gerado','money'],['reservado','Reservado','money'],['utilizado','Utilizado','money'],
    ['disponivel','Disponível','money'],['lancamentos','Lançamentos','number'],['solicitacoes','Solicitações no período','number'],
    ['ultimo_lancamento','Último lançamento','date'],['ultima_utilizacao','Último uso vigente','date'],['ultima_movimentacao','Última movimentação','date']],
  eventos: [['nome','Evento'],['data','Realização','date'],['lancamentos','Lançamentos','number'],['participantes','Participantes','number'],
    ['tickets','Tickets informados','number'],['com_tickets','Lançamentos com tickets','number'],['base','Base creditável','money'],
    ['gerado','Crédito gerado','money'],['comissao','Comissão efetiva','percent']],
  solicitacoes: [['id','Nº','number'],['data','Data','date'],['atividade','Atividade'],['associado','Associado'],['chefe','Chefe'],
    ['valor','Solicitado integral','money'],['autorizado','Autorizado vigente','money'],['baixado','Baixado','money'],
    ['pendente','Pendente','money'],['situacao','Situação','status'],['idade','Idade em dias','number'],['parcela_evento','Parcela do evento','money']],
  baixas: [['id','Nº','number'],['data','Data','date'],['tipo','Tipo','operation'],['situacao','Situação','status'],
    ['chefe','Chefe'],['atividades','Atividades'],['solicitacoes','Solicitações','number'],['associados','Associados','number'],
    ['valor','Valor do recorte','money'],['valor_integral','Total da operação','money'],['operador','Responsável pela baixa'],['origem','Baixa original','number']],
  alertas: [['prioridade','Prioridade','priority'],['tipo','Alerta'],['descricao','Descrição'],['valor','Valor envolvido','money'],
    ['registro','Registro','number'],['identificado_em','Identificado em','date'],['acao','Ação recomendada']],
  lancamentos: [['id','Nº','number'],['data','Data','date'],['evento','Evento'],['associado','Associado'],['tickets','Tickets','number'],
    ['base','Base creditável','money'],['percentual','Comissão','percent'],['gerado','Crédito original','money'],
    ['reservado','Reservado','money'],['utilizado','Consumido','money'],['disponivel','Disponível','money']],
  usos: [['id','Nº','number'],['solicitacao_id','Solicitação','number'],['lancamento_id','Lançamento','number'],['evento','Evento'],
    ['valor','Valor','money'],['situacao','Situação','status']],
};

export function Field({ label, value, onChange, options, type, ...props }) {
  const Campo = options ? FilterSelect : type === 'date' ? FilterDateField : FilterTextField;
  return (
    <Campo label={label} value={value} onChange={(event) => onChange(event.target.value)} type={type} {...props}>
      {options?.map(({ id, nome }) => <MenuItem key={id} value={id}>{nome}</MenuItem>)}
    </Campo>
  );
}

const all = (items = []) => [{ id: '', nome: 'Todos' }, ...items];
export function DashboardFilters({ options, values, change, reset, apply, dirty, inDialog = false }) {
  const fields = [
    ['evento','Evento',options.eventos],['associado','Associado',options.associados],['categoria','Categoria',options.categorias],
    ['ramo','Ramo',options.ramos],['sessao','Seção',options.sessoes],['chefe','Chefe solicitante',options.chefes],
    ['atividade','Atividade',options.atividades],
  ].filter(([name]) => options.gestor || !['evento','chefe'].includes(name));
  return (
    <Box component="form" onSubmit={(event) => { event.preventDefault(); apply(); }}
      sx={inDialog ? undefined : { p: 4, bgcolor: 'background.paper', border: 1, borderColor: 'divider', borderRadius: 1 }}>
      <Stack spacing={2}>
        <FilterContainer sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 175px), 1fr))' }}>
          <Field label="Data inicial" type="date" value={values.de} onChange={(v) => change('de', v)} />
          <Field label="Data final" type="date" value={values.ate} onChange={(v) => change('ate', v)} />
          <Field label="Ano" type="number" value={values.ano} onChange={(v) => change('ano', v)}
            slotProps={{ htmlInput: { min: 1000, max: 9998, step: 1 } }} />
          <Field label="Perspectiva" value={values.perspectiva} onChange={(v) => change('perspectiva', v)}
            options={[{ id: 'historica', nome: 'Histórica' }, { id: 'operacional', nome: 'Operacional' }]} />
          <Field label="Situação cadastral" value={values.perspectiva === 'operacional' ? 'sim' : values.ativo}
            disabled={values.perspectiva === 'operacional'} onChange={(v) => change('ativo', v)}
            options={all([{ id: 'sim', nome: 'Ativos' }, { id: 'nao', nome: 'Inativos' }])} />
          {fields.map(([name, label, items]) =>
            <Field key={name} label={label} value={values[name]} onChange={(v) => change(name, v)} options={all(items || [])} />)}
          <Field label="Situação da solicitação" value={values.situacao_solicitacao} onChange={(v) => change('situacao_solicitacao', v)}
            options={all(Object.entries(estados).filter(([id]) => id !== 'EFETIVADA').map(([id, nome]) => ({ id, nome })))} />
          <Field label="Situação da baixa" value={values.situacao_baixa} onChange={(v) => change('situacao_baixa', v)}
            options={all(['EFETIVADA','ESTORNADA'].map((id) => ({ id, nome: estados[id] })))} />
        </FilterContainer>
        <FilterContainer sx={{ columnGap: 2 }}>
          <Button type="submit" variant="contained" size="small" disabled={!dirty}>Aplicar filtros</Button>
          {reset && <Button onClick={reset} size="small">Limpar filtros</Button>}
        </FilterContainer>
      </Stack>
    </Box>
  );
}

export function MetricGroup({ items }) {
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%, 175px),1fr))', gap: 1.5 }}>
      {items.map(({ label, value, kind = 'money', hint, count, previous, color, onClick }) => {
        const trend = previous > 0 ? (value / previous - 1) * 100 : null;
        return (
          <Card variant="outlined" key={label} sx={{ minWidth: 0 }}>
            <CardContent sx={{ display: 'grid', gap: 0.5 }}>
              <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', gap: 0.5 }}>
                {onClick ? <Button size="small" onClick={onClick} sx={{ textAlign: 'left', px: 0 }}>{label}</Button> :
                  <Typography variant="body2" color="text.secondary">{label}</Typography>}
                {hint && <Tooltip title={hint}><InfoOutlined tabIndex={0} aria-label={hint} fontSize="small" color="action" /></Tooltip>}
              </Stack>
              <Typography variant="h4" color={color} sx={{ fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{fmt(value, kind)}</Typography>
              {count != null && <Typography variant="caption" color="text.secondary">{fmt(count, 'number')} registro(s)</Typography>}
              {previous != null && <Typography variant="caption" color="text.secondary">
                {trend == null ? 'Período anterior sem base comparável' :
                  (trend > 0 ? '↑ +' : trend < 0 ? '↓ ' : '') + number.format(trend) + '% vs. período anterior'}
              </Typography>}
            </CardContent>
          </Card>
        );
      })}
    </Box>
  );
}

export function Bars({ title, rows, currency = true, onOpen, color = 'primary.main' }) {
  const max = Math.max(1, ...rows.map((row) => Math.abs(row.valor ?? 0)));
  return (
    <Paper variant="outlined" sx={{ p: 2, minWidth: 0 }}>
      <Typography variant="h6" sx={{ mb: 1 }}>{title}</Typography>
      {!rows.length && <Typography color="text.secondary" variant="body2">Nenhum registro no recorte.</Typography>}
      <Stack spacing={1.25}>
        {rows.map((row) => (
          <Box key={row.id ?? row.nome}>
            <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap' }}>
              {onOpen ? <Button size="small" onClick={() => onOpen(row.id)} sx={{ p: 0, textAlign: 'left' }}>{row.nome}</Button> :
                <Typography variant="body2">{row.nome}</Typography>}
              <Typography variant="body2" sx={{ fontWeight: 700 }}>{fmt(row.valor, currency ? 'money' : 'number')}</Typography>
            </Stack>
            <Box aria-hidden sx={{ mt: 0.45, height: 6, bgcolor: 'action.hover', borderRadius: 1, overflow: 'hidden' }}>
              <Box sx={{ width: Math.abs(row.valor ?? 0) / max * 100 + '%', height: '100%', bgcolor: color, borderRadius: 1 }} />
            </Box>
          </Box>
        ))}
      </Stack>
    </Paper>
  );
}

export const twoColumns = { display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', lg: '1fr 1fr' } };

export function PositionChart({ values }) {
  const theme = useTheme();
  const totals = [values.disponivel, values.reservado, values.utilizado];
  const labels = ['Disponível', 'Reservado', 'Utilizado'];
  const colors = [theme.palette.success.main, theme.palette.warning.main, theme.palette.info.main];
  let start = 0;
  const stops = totals.map((value, index) => {
    const from = start;
    start += (value / values.gerado) * 100;
    return colors[index] + ' ' + from + '% ' + start + '%';
  });
  return (
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Typography variant="h6" sx={{ mb: 1.5 }}>Distribuição da carteira atual</Typography>
      {values.gerado > 0 && totals.every((value) => value >= 0) &&
        <Box aria-hidden sx={{ width: 126, height: 126, mx: 'auto', mb: 2, borderRadius: '50%',
          background: 'conic-gradient(' + stops.join(',') + ')', display: 'grid', placeItems: 'center' }}>
          <Box sx={{ width: '66%', height: '66%', bgcolor: 'background.paper', borderRadius: '50%' }} />
        </Box>}
      <Stack spacing={0.6}>
        {labels.map((label, i) => (
          <Stack key={label} direction="row" sx={{ gap: 1, alignItems: 'center' }}>
            <Box sx={{ width: 9, height: 9, bgcolor: colors[i], borderRadius: '50%' }} aria-hidden />
            <Typography variant="body2" sx={{ flex: 1 }}>{label}</Typography>
            <Typography variant="body2">{fmt(totals[i], 'money')}</Typography>
            <Typography variant="caption" color="text.secondary">{fmt(values.gerado > 0 ? totals[i] / values.gerado * 100 : null, 'percent')}</Typography>
          </Stack>
        ))}
      </Stack>
    </Paper>
  );
}

export function HistoryChart({ title, rows, series, currency = true }) {
  const theme = useTheme();
  const canvas = useRef(null);
  const [expanded, setExpanded] = useState(false);
  const colors = useMemo(() => [theme.palette.primary.main, theme.palette.success.main, theme.palette.warning.main,
    theme.palette.secondary.main, theme.palette.error.main, theme.palette.info.main], [theme]);
  useEffect(() => {
    const element = canvas.current;
    if (!element) return undefined;
    const draw = () => {
      const width = element.clientWidth;
      const height = element.clientHeight;
      const ratio = window.devicePixelRatio || 1;
      element.width = Math.max(1, Math.floor(width * ratio));
      element.height = Math.max(1, Math.floor(height * ratio));
      const ctx = element.getContext('2d');
      if (!ctx || width < 160) return;
      ctx.scale(ratio, ratio);
      const plotted = rows.flatMap((row) => series.map(([key]) => row[key]).filter(Number.isFinite));
      const max = Math.max(1, ...plotted);
      const min = Math.min(0, ...plotted);
      const left = 74;
      const plotWidth = width - left - 18;
      const plotHeight = height - 49;
      const x = (index) => rows.length < 2 ? left + plotWidth / 2 : left + index * plotWidth / (rows.length - 1);
      const y = (value) => 13 + (max - value) * plotHeight / (max - min);
      ctx.font = '11px system-ui';
      ctx.fillStyle = theme.palette.text.secondary;
      ctx.strokeStyle = theme.palette.divider;
      ctx.textAlign = 'right';
      [min, (min + max) / 2, max].forEach((value) => {
        ctx.beginPath(); ctx.moveTo(left, y(value)); ctx.lineTo(width - 18, y(value)); ctx.stroke();
        const short = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 }).format(value);
        ctx.fillText((currency ? 'R$ ' : '') + short, left - 7, y(value) + 4);
      });
      ctx.textAlign = 'center';
      const step = Math.max(1, Math.ceil(rows.length / Math.max(1, Math.floor(plotWidth / 65))));
      rows.forEach((row, index) => {
        if (index % step === 0) ctx.fillText(row.periodo, x(index), height - 10, 62);
      });
      series.forEach(([key], index) => {
        ctx.strokeStyle = colors[index % colors.length];
        ctx.fillStyle = colors[index % colors.length];
        ctx.lineWidth = 2;
        let started = false;
        ctx.beginPath();
        rows.forEach((row, i) => {
          if (!Number.isFinite(row[key])) { started = false; return; }
          if (!started) { ctx.moveTo(x(i), y(row[key])); started = true; }
          else ctx.lineTo(x(i), y(row[key]));
        });
        ctx.stroke();
        rows.forEach((row, i) => {
          if (!Number.isFinite(row[key])) return;
          ctx.beginPath(); ctx.arc(x(i), y(row[key]), 3, 0, Math.PI * 2); ctx.fill();
        });
      });
    };
    const observer = new ResizeObserver(draw);
    observer.observe(element);
    draw();
    return () => observer.disconnect();
  }, [rows, series, theme, currency, colors]);
  return (
    <Paper variant="outlined" sx={{ p: 2, minWidth: 0 }}>
      <Typography variant="h6">{title}</Typography>
      {!rows.length ? <Typography variant="body2" color="text.secondary">Nenhuma movimentação no período.</Typography> : (
        <>
          <Box component="canvas" ref={canvas} sx={{ width: '100%', height: 208, display: 'block' }}
            role="img" aria-label={title + ' por período. Use Ver valores para consultar os dados.'} />
          <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1.5 }}>
            {series.map(([key, label], index) => <Chip key={key} size="small" variant="outlined" label={label}
              sx={{ borderColor: colors[index % colors.length] }} />)}
          </Stack>
          <Button size="small" sx={{ mt: 1 }} onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>
            {expanded ? 'Ocultar valores' : 'Ver valores'}
          </Button>
          {expanded && <Stack spacing={1} sx={{ mt: 1 }}>
            <Divider />
            {rows.map((row) => <Typography variant="body2" key={row.periodo}>
              {row.periodo} · {series.map(([key, label]) => label + ' ' + fmt(row[key], currency ? 'money' : 'number')).join(' · ')}
            </Typography>)}
          </Stack>}
        </>
      )}
    </Paper>
  );
}

const counts = (items, data) => items.map(([key, label]) => ({ label, value: data[key], kind: 'number' }));

export function OverviewSection({ summary, resource, filters, go, open }) {
  const position = summary.posicao;
  const step = Object.fromEntries((summary.situacoes || []).map((status) => [status.situacao, status]));
  const transfers = summary.transferencias;
  const requests = summary.solicitacoes;
  const events = summary.eventos;
  const [eventRank, setEventRank] = useState('valor');
  const [comparedEvents, setComparedEvents] = useState(null);
  const cardsRequest = [
    { label: 'Solicitado integral', value: requests.solicitado, count: requests.quantidade, previous: summary.comparar ? requests.anterior : null },
    { label: 'Aguardando autorização', value: step.ABERTA?.valor ?? 0, count: step.ABERTA?.quantidade ?? 0, color: 'warning.main' },
    { label: 'Autorizado vigente', value: requests.autorizado, hint: 'Autorizadas e baixadas com baixa efetivada.' },
    { label: 'Autorizado aguardando baixa', value: step.AUTORIZADA?.valor ?? 0, count: step.AUTORIZADA?.quantidade ?? 0, color: 'warning.main' },
    { label: 'Baixado (solicitações do período)', value: requests.baixado, count: step.BAIXADA?.quantidade ?? 0 },
    ...['REJEITADA', 'CANCELADA','ESTORNADA'].map((key) => ({ label: estados[key] + 's', value: step[key]?.valor ?? 0, count: step[key]?.quantidade ?? 0 })),
    { label: 'Prazo médio até a baixa', value: requests.tempo_medio, kind: 'number', hint: 'Dias entre a data da solicitação e a data da baixa efetivada. Datas de autorização não estão registradas.' },
  ];
  if (filters.evento) cardsRequest.push({ label: 'Baixado neste evento', value: requests.baixado_evento, hint: 'Soma das parcelas atribuíveis a este evento.' });
  const transferCards = transfers ? [
    { label: 'Transferências registradas', value: transfers.total, count: transfers.quantidade,
      previous: summary.comparar ? transfers.anterior : null, color: 'success.main',
      hint: 'Baixas efetivadas, com valor atribuído ao recorte atual. A liquidação bancária não é registrada.' },
    { label: 'Baixas efetivadas', value: transfers.quantidade, kind: 'number' },
    { label: 'Chefes contemplados', value: transfers.chefes, kind: 'number' },
    { label: 'Média por baixa efetivada', value: transfers.media },
    { label: 'Créditos restituídos por estorno', value: transfers.estornos, count: transfers.quantidade_estornos,
      hint: 'Valor registrado na data do estorno. A atribuição histórica por evento pode estar indisponível.' },
  ] : [];

  if (resource === 'associados') return (
    <Stack spacing={2}>
      <MetricGroup items={counts([['total','Associados'],['ativos','Ativos'],['inativos','Inativos'],['com_creditos','Com crédito gerado'],
        ['com_saldo','Com saldo disponível'],['com_reserva','Com reserva'],['sem_saldo','Saldo zero'],['negativos','Saldo negativo'],
        ['com_uso','Com consumo vigente'],['nunca_solicitaram','Com crédito e nunca solicitaram'],['nunca_utilizaram','Com crédito e nunca baixaram']], summary.associados)} />
      <Box sx={twoColumns}>
        <Bars title="Associados por saldo atual" currency={false} rows={[
          { nome: 'Saldo positivo', valor: summary.associados.com_saldo }, { nome: 'Saldo zero', valor: summary.associados.sem_saldo },
          { nome: 'Saldo negativo', valor: summary.associados.negativos },
        ]} />
        <Bars title="Maiores saldos disponíveis" rows={summary.ranking_associados || []} onOpen={(id) => open('associados', id)} />
      </Box>
    </Stack>
  );

  if (resource === 'eventos') {
    const eventsRankings = { valor: summary.ranking_eventos, participantes: summary.ranking_eventos_participantes, base: summary.ranking_eventos_base };
    const ranking = (eventsRankings[eventRank] || []).map((row) => ({ ...row, valor: row[eventRank] }));
    const choices = [...new Map((summary.serie_eventos || []).map(({ id, nome }) => [id, { id, nome }])).values()];
    const ids = (comparedEvents || []).filter((id) => choices.some((item) => item.id === id));
    const selected = ids.length ? ids : choices.slice(0, 3).map(({ id }) => id);
    const points = new Map();
    (summary.serie_eventos || []).forEach(({ periodo, id, valor }) => {
      if (!points.has(periodo)) points.set(periodo, { periodo, ...Object.fromEntries(selected.map((key) => [key, 0])) });
      if (selected.includes(id)) points.get(periodo)[id] = valor;
    });
    return (
      <Stack spacing={2}>
        <MetricGroup items={[
          { label: 'Eventos no recorte', value: events.total, kind: 'number' },
          { label: 'Tickets informados', value: events.tickets, kind: 'number', hint: events.com_tickets + ' de ' + events.lancamentos + ' lançamentos com quantidade.' },
          { label: 'Base creditável', value: events.base, hint: 'Soma das bases gravadas nos lançamentos, incluindo ajustes.' },
          { label: 'Créditos gerados', value: events.gerado },
          { label: 'Comissão efetiva ponderada', value: events.comissao, kind: 'percent' },
          { label: 'Associados participantes', value: events.participantes, kind: 'number' },
        ]} />
        <Box sx={twoColumns}>
          <Stack spacing={1.5}>
            <Field label="Ranking por" value={eventRank} onChange={setEventRank}
              options={[{ id: 'valor', nome: 'Crédito gerado' }, { id: 'participantes', nome: 'Participantes' }, { id: 'base', nome: 'Base creditável' }]} />
            <Bars title="Eventos com maior movimentação" rows={ranking} currency={eventRank !== 'participantes'} onOpen={(id) => open('eventos', id)} />
          </Stack>
          <Stack spacing={1.5} sx={{ minWidth: 0 }}>
            {!!choices.length && <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.75 }} aria-label="Eventos para comparar">
              {choices.map(({ id, nome }) => <Chip size="small" key={id} label={nome}
                color={selected.includes(id) ? 'primary' : 'default'} aria-pressed={selected.includes(id)}
                onClick={() => setComparedEvents(selected.includes(id) ? (selected.length > 1 ? selected.filter((key) => key !== id) : selected) : [...selected.slice(-5), id])} />)}
            </Stack>}
            <HistoryChart title="Créditos gerados por evento" rows={[...points.values()]}
              series={selected.map((id) => [id, choices.find((item) => item.id === id).nome])} />
          </Stack>
        </Box>
      </Stack>
    );
  }
  if (resource === 'solicitacoes') return (
    <Stack spacing={2}>
      <MetricGroup items={cardsRequest} />
      <Box sx={twoColumns}>
        <Bars title="Solicitações por situação" rows={Object.entries(step).map(([id, row]) => ({ id, nome: estados[id] || id, valor: row.quantidade }))} currency={false} />
        <Bars title="Valor pendente por chefe solicitante" rows={summary.fila_chefes || []} color="warning.main" />
      </Box>
    </Stack>
  );
  if (resource === 'baixas') return (
    <Stack spacing={2}>
      <MetricGroup items={transferCards} />
      <HistoryChart title="Evolução das baixas e dos estornos" rows={summary.serie || []}
        series={[['efetivado','Transferências vigentes'],['baixado','Baixas brutas'],['estornos','Estornos']]} />
      <Box sx={twoColumns}>
        <Bars title="Transferências vigentes por chefe" rows={summary.ranking_chefes || []} />
        <Bars title="Consumo por atividade" rows={summary.ranking_atividades || []} />
      </Box>
    </Stack>
  );
  if (resource === 'alertas') return (
    <MetricGroup items={Object.entries(prioridades).map(([id, [label, color]]) => ({
      label, value: summary.prioridades?.find((item) => item.prioridade === Number(id))?.quantidade ?? 0,
      color: color + '.main', kind: 'number',
    }))} />
  );
  return (
    <Stack spacing={2.5}>
      {position && <Box>
        <Typography variant="h6" gutterBottom>Créditos e posição atual</Typography>
        <MetricGroup items={[
          { label: 'Gerados no período', value: summary.creditos.gerado, count: summary.creditos.lancamentos,
            previous: summary.comparar ? summary.creditos.anterior : null, onClick: () => go('eventos') },
          { label: 'Disponível', value: position.disponivel, color: position.disponivel < 0 ? 'error.main' : 'success.main',
            hint: 'Carteira atual por associado e evento. As datas filtram os movimentos.', onClick: () => go('associados') },
          { label: 'Reservado', value: position.reservado, color: 'warning.main', hint: 'Alocações em RESERVADO, inclusive antes da autorização.' },
          { label: 'Utilizado vigente', value: position.utilizado, hint: 'Alocações ainda em CONSUMIDO.' },
        ]} />
      </Box>}
      <Box>
        <Typography variant="h6" gutterBottom>Solicitações e transferências no período</Typography>
        <MetricGroup items={[
          ...cardsRequest.slice(0, 4).map((card) => ({ ...card, onClick: () => go('solicitacoes') })),
          ...transferCards.filter((_, index) => index === 0 || index === 4).map((card) => ({ ...card, onClick: () => go('baixas') })),
        ]} />
      </Box>
      <Paper variant="outlined" sx={{ p: 2, borderLeft: 4, borderLeftColor: summary.prioridades?.some((item) => item.prioridade === 1) ? 'error.main' : 'info.main' }}>
        <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
          <Typography variant="h6">Central de atenção</Typography>
          <Button size="small" onClick={() => go('alertas')}>Ver todos os alertas</Button>
        </Stack>
        {summary.alertas?.length ? <Stack spacing={0.5} sx={{ mt: 1 }}>
          {summary.alertas.map((alert) => <Stack key={alert.id} direction="row" sx={{ gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
            <InfoBadge value={alert.prioridade} context="prioridade" />
            <Button size="small" sx={{ textAlign: 'left' }} onClick={() => open(alert.recurso, alert.registro)}>{alert.tipo} · #{alert.registro}</Button>
            {alert.valor != null && <Typography variant="caption">{fmt(alert.valor, 'money')}</Typography>}
          </Stack>)}
        </Stack> : <Typography variant="body2" color="text.secondary">Nenhum alerta no recorte.</Typography>}
      </Paper>
      {position ? <Box sx={twoColumns}>
        <HistoryChart title="Créditos gerados, baixas e estornos" rows={summary.serie || []}
          series={[['gerado','Gerados'],['consumo_liquido','Consumo líquido'],['estornos','Estornos']]} />
        <PositionChart values={position} />
      </Box> : <HistoryChart title="Evolução das suas solicitações" rows={summary.serie || []} currency={false}
        series={[['solicitacoes','Solicitações']]} />}
    </Stack>
  );
}
