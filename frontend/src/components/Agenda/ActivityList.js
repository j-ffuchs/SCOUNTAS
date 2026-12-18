import React from 'react';
import { Alert, Box, Button, Chip, LinearProgress, Stack, Typography } from '@mui/material';
import { getContrastRatio } from '@mui/material/styles';
import { dateLabel, monthName, weekdayLabel } from './dates';

export default function ActivityList({ month, selected, activities, loading, error, onClear, onRetry }) {
  const groups = new Map();
  for (const activity of activities) {
    if (selected && (activity.dataInicio > selected || activity.dataFim < selected)) continue;
    const date = selected || activity.data;
    if (!groups.has(date)) groups.set(date, []);
    groups.get(date).push(activity);
  }

  return (
    <Box component="section" aria-label="Atividades da agenda" aria-busy={loading} sx={{ minWidth: 0, py: 2 }}>
      <Typography component="h2" variant="h5" sx={{ color: 'var(--agenda-accent)', borderBottom: '1px solid', pb: 1 }}>
        {monthName(month)}
      </Typography>
      {selected && (
        <Stack direction="row" useFlexGap sx={{ mt: 2, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
          <Typography variant="body2" color="text.secondary">{dateLabel(selected)}</Typography>
          <Button size="small" onClick={onClear}>Mostrar mês inteiro</Button>
        </Stack>
      )}
      {loading && <LinearProgress aria-label="Carregando atividades" sx={{ mt: 4 }} />}
      {error && (
        <Alert severity="error" sx={{ mt: 4 }} action={<Button color="inherit" size="small" onClick={onRetry}>Tentar novamente</Button>}>
          {error}
        </Alert>
      )}
      {!loading && !error && (
        <Box aria-live="polite" sx={{ mt: 4 }}>
          {groups.size ? (
            <Stack component="ul" spacing={5} sx={{ p: 0, m: 0, listStyle: 'none' }}>
              {[...groups].map(([date, items]) => (
                <Box component="li" key={date} sx={{ display: 'grid', gridTemplateColumns: '52px minmax(0, 1fr)', gap: 3 }}>
                  <Box component="time" dateTime={date} aria-label={dateLabel(date)} sx={{ textAlign: 'center' }}>
                    <Typography display="block" variant="h2" component="span" sx={{ lineHeight: 1.15 }}>{date.slice(-2)}</Typography>
                    <Typography display="block" variant="body2" component="span" sx={{ fontWeight: 700 }}>{weekdayLabel(date)}</Typography>
                  </Box>
                  <Stack component="ul" spacing={3} sx={{ p: 0, m: 0, listStyle: 'none' }}>
                    {items.map((activity) => {
                      const cor = activity.sessaoCor || '#2D7067';
                      const texto = getContrastRatio(cor, '#fff') >= 4.5 ? '#fff' : '#000';
                      return (
                        <Box component="li" key={activity.id} sx={{ overflowWrap: 'anywhere', borderInlineStart: `3px solid ${cor}`, pl: 3 }}>
                          <Typography component="h3" variant="body1" sx={{ fontWeight: 800 }}>{activity.descricao}</Typography>
                          {activity.local && <Typography variant="body2" color="text.secondary">Local: {activity.local}</Typography>}
                          <Stack direction="row" spacing={2} useFlexGap sx={{ mt: 2, flexWrap: 'wrap' }}>
                            <Chip label={activity.sessaoNome} size="small" sx={{
                              maxWidth: '100%', height: 'auto', bgcolor: cor, color: texto,
                              '& .MuiChip-label': { whiteSpace: 'normal', py: 0.5 },
                            }} />
                            {activity.tipo && <Chip label={activity.tipo} size="small" />}
                          </Stack>
                        </Box>
                      );
                    })}
                  </Stack>
                </Box>
              ))}
            </Stack>
          ) : (
            <Typography color="text.secondary">
              {selected ? 'Nenhuma atividade para o dia selecionado.' : 'Nenhuma atividade cadastrada neste mês.'}
            </Typography>
          )}
        </Box>
      )}
    </Box>
  );
}
