import React, { useEffect, useId, useState } from 'react';
import { Box, Button, LinearProgress, Stack, Typography } from '@mui/material';
import HistoryIcon from '@mui/icons-material/History';

const timeZone = 'America/Sao_Paulo';
const dataCurta = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone });
const dataLonga = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'long', timeZone });
const hora = new Intl.DateTimeFormat('pt-BR', { timeStyle: 'medium', timeZone });
const dataUtc = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' });
const recuoDaLinha = 2.5;

function agruparPorDia(eventos) {
  const dias = new Map();
  for (const evento of eventos) {
    const instante = evento.dataHora != null ? new Date(evento.dataHora) : null;
    const data = instante && Number.isFinite(instante.getTime()) ? instante : null;
    const chave = data && dataCurta.format(data);
    if (!dias.has(chave)) dias.set(chave, { data, eventos: [] });
    dias.get(chave).eventos.push({ ...evento, data });
  }
  return dias;
}

function TextoDoEvento({ rotulo, texto }) {
  const id = useId();
  const [expandido, expandir] = useState(false);
  const simples = typeof texto === 'string';
  const linhas = simples ? texto.split(/\r?\n/, 5) : [];
  const longo = simples && (texto.length > 260 || linhas.length > 4);
  const resumo = longo ? linhas.slice(0, 4).join('\n').slice(0, 260).trimEnd() + '…' : texto;
  const acao = expandido ? 'Ver menos' : 'Ver mais';
  return <Box>
    <Typography id={id} variant="body2" sx={{ overflowWrap: 'anywhere', whiteSpace: simples ? 'pre-wrap' : undefined }}>
      {rotulo && <Box component="strong" sx={{ fontWeight: 600 }}>{rotulo} · </Box>}
      {expandido ? texto : resumo}
    </Typography>
    {longo && <Button size="small" sx={{ minHeight: 40, px: 1 }} aria-expanded={expandido} aria-controls={id}
      aria-label={`${acao} · ${rotulo || 'Descrição'}`} onClick={() => expandir((atual) => !atual)}>{acao}</Button>}
  </Box>;
}

function Evento({ evento, recente }) {
  const { titulo, dataHora, data, icone: Icone = HistoryIcon, cor = 'action', descricao,
    responsavel, funcao, transicoes, detalhes, metadados, acao, complemento } = evento;
  return <Box component="li" sx={{ position: 'relative', minWidth: 0, overflowWrap: 'anywhere' }}>
    <Icone fontSize="small" color={cor} aria-hidden sx={{
      position: 'absolute', top: 2, left: (theme) => `calc(-${theme.spacing(recuoDaLinha)} - 1px)`,
      transform: 'translateX(-50%)', width: 20, height: 20, bgcolor: 'background.paper',
    }} />
    <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: 'baseline', flexWrap: 'wrap' }}>
      <Typography component="h4" variant="subtitle2">{titulo}</Typography>
      {data && <Typography component="time" dateTime={dataHora} variant="caption" color="text.secondary">
        {hora.format(data)}
      </Typography>}
      {recente && <Typography component="span" variant="caption" color="primary.main" fontWeight={600}>
        Último acontecimento
      </Typography>}
    </Stack>
    {descricao && <TextoDoEvento texto={descricao} />}
    {(responsavel || funcao || acao) && <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
      {(responsavel || funcao) && <Typography variant="caption" color="text.secondary">
        {[responsavel && 'Responsável', responsavel, funcao].filter(Boolean).join(' · ')}
      </Typography>}
      {acao}
    </Stack>}
    {transicoes?.map(({ rotulo, anterior, atual }) => <Typography key={rotulo} variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
      {rotulo} · <strong>{anterior}</strong> → <strong>{atual}</strong>
    </Typography>)}
    {metadados && <Typography variant="caption" color="text.secondary">{metadados}</Typography>}
    {detalhes?.length > 0 && <Stack spacing={0.5} sx={{ mt: 0.5 }}>
      {detalhes.map(({ rotulo, texto }) => <TextoDoEvento key={rotulo} rotulo={rotulo} texto={texto} />)}
    </Stack>}
    {complemento}
  </Box>;
}

export function ThreeTonTimeline({ eventos, rotulo, carregando = false, mensagemVazia,
  destacarRecente = false, datasRelativas = false, rolagem = false }) {
  const [hoje, setHoje] = useState(() => dataCurta.format(Date.now()));
  useEffect(() => {
    if (!datasRelativas) return undefined;
    const timer = window.setInterval(() => setHoje(dataCurta.format(Date.now())), 60000);
    return () => window.clearInterval(timer);
  }, [datasRelativas]);

  const [dia, mes, ano] = hoje.split('/').map(Number);
  const ontem = dataUtc.format(Date.UTC(ano, mes - 1, dia - 1));
  const dias = agruparPorDia(eventos);
  function rotuloDia(chave, data) {
    if (!data) return 'Data indisponível';
    if (!datasRelativas) return dataLonga.format(data);
    if (chave === hoje) return `Hoje — ${chave}`;
    if (chave === ontem) return `Ontem — ${chave}`;
    return chave;
  }

  return <Stack component="section" spacing={3} aria-label={rotulo} aria-busy={carregando || undefined}
    tabIndex={rolagem && eventos.length ? 0 : undefined}
    sx={rolagem ? { flex: 1, minHeight: 0, overflowY: 'auto', px: 1, py: 0.5 } : undefined}>
    {carregando && <LinearProgress aria-label="Carregando histórico" sx={{ flexShrink: 0 }} />}
    {!carregando && !eventos.length && mensagemVazia && <Typography color="text.secondary">{mensagemVazia}</Typography>}
    {Array.from(dias, ([chave, grupo]) => <Box component="section" key={chave ?? 'sem-data'}>
      <Typography component="h3" variant="subtitle2" color="text.secondary" sx={{ mb: 1 }}>
        {rotuloDia(chave, grupo.data)}
      </Typography>
      <Stack component="ol" role="list" spacing={2} sx={{
        m: 0, pl: recuoDaLinha, ml: recuoDaLinha, listStyle: 'none', borderLeft: 1, borderColor: 'divider',
      }}>
        {grupo.eventos.map((evento) => <Evento key={evento.id} evento={evento}
          recente={destacarRecente && evento.id === eventos[0]?.id} />)}
      </Stack>
    </Box>)}
  </Stack>;
}
