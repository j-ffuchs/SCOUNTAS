import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Paper, Stack, Typography } from '@mui/material';
import { apiError } from '../../api/http';
import { todayLocalISO } from '../ui/format';
import ActivityList from './ActivityList';
import Calendar from './Calendar';

export default function Agenda() {
  const today = todayLocalISO('America/Sao_Paulo');
  const [month, setMonth] = useState(() => today.slice(0, 7));
  const [selected, setSelected] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    axios.get('/api/atividades', { params: { mes: month }, signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) setResult({ month, attempt, data });
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          setResult({ month, attempt, error: apiError(error, 'Não foi possível carregar a agenda.') });
        }
      });
    return () => controller.abort();
  }, [month, attempt]);

  const current = result?.month === month && result.attempt === attempt ? result : null;

  function changeMonth(nextMonth) {
    if (nextMonth !== month) {
      setResult(null);
      setMonth(nextMonth);
    }
    setSelected(null);
  }

  function selectDay(day) {
    changeMonth(day.slice(0, 7));
    setSelected(day === selected ? null : day);
  }

  return (
    <Stack component="section" spacing={4} sx={{ containerType: 'inline-size' }}>
      <Typography component="h1" variant="h3">Agenda de atividades com uso de créditos</Typography>
      <Paper
        variant="outlined"
        sx={(theme) => ({
          '--agenda-fill': theme.palette.mode === 'dark' ? '#276B61' : '#2D7067',
          '--agenda-accent': theme.palette.mode === 'dark' ? theme.palette.primary.main : 'var(--agenda-fill)',
          display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', alignItems: 'start',
          p: { xs: 3, sm: 6 }, gap: { xs: 4, sm: 8 }, borderRadius: 1.5,
          '@container (min-width: 640px)': { gridTemplateColumns: 'minmax(254px, 0.69fr) minmax(0, 1fr)' },
        })}
      >
        <Calendar
          month={month} today={today} selected={selected} activityDays={new Set(current?.data?.dias)}
          onMonthChange={changeMonth} onDaySelect={selectDay}
        />
        <ActivityList
          month={month} selected={selected} activities={current?.data?.atividades ?? []}
          loading={!current} error={current?.error}
          onClear={() => setSelected(null)} onRetry={() => setAttempt((value) => value + 1)}
        />
      </Paper>
    </Stack>
  );
}
