import React, { useState } from 'react';
import { Box, Button, ButtonBase, IconButton, MenuItem, Popover, Stack, TextField, Typography } from '@mui/material';
import { alpha } from '@mui/material/styles';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { calendarDays, dateLabel, MIN_MONTH, MAX_MONTH, monthName, shiftMonth } from './dates';

const weekdays = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];
const months = Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, '0'));
const dayOffsets = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

function navigateDays(event) {
  const offset = dayOffsets[event.key];
  if (typeof offset !== 'number') return;
  const buttons = [...event.currentTarget.querySelectorAll('button:not(:disabled)')];
  const index = buttons.indexOf(event.target);
  if (index < 0) return;
  event.preventDefault();
  buttons[index + offset]?.focus();
}

export default function Calendar({ month, today, selected, activityDays, onMonthChange, onDaySelect }) {
  const [anchor, setAnchor] = useState(null);
  const [year, monthNumber] = month.split('-');
  const grid = { display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', justifyItems: 'center', gap: 1 };

  function selectMonth(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const nextYear = String(Number(form.get('year'))).padStart(4, '0');
    onMonthChange(`${nextYear}-${form.get('month')}`);
    setAnchor(null);
  }

  return (
    <Box
      component="section"
      aria-label="Calendário"
      sx={(theme) => ({
        p: { xs: 3, sm: 5 },
        borderRadius: 1.5,
        bgcolor: alpha(theme.palette.primary.dark, theme.palette.mode === 'dark' ? 0.1 : 0.065),
      })}
    >
      <Stack direction="row" sx={{ mb: 4, alignItems: 'center', justifyContent: 'space-between' }}>
        <Button
          color="inherit"
          endIcon={<ExpandMoreIcon />}
          aria-haspopup="dialog"
          aria-expanded={Boolean(anchor)}
          aria-label={`Escolher mês e ano, ${monthName(month)} ${year}`}
          onClick={(event) => setAnchor(event.currentTarget)}
          sx={{ px: 1, textAlign: 'left', lineHeight: 1.3 }}
        >
          {monthName(month)} {year}
        </Button>
        <Box sx={{ display: 'flex', flexShrink: 0 }}>
          <IconButton aria-label="Mês anterior" disabled={month === MIN_MONTH} onClick={() => onMonthChange(shiftMonth(month, -1))}>
            <ChevronLeftIcon fontSize="small" />
          </IconButton>
          <IconButton aria-label="Próximo mês" disabled={month === MAX_MONTH} onClick={() => onMonthChange(shiftMonth(month, 1))}>
            <ChevronRightIcon fontSize="small" />
          </IconButton>
        </Box>
      </Stack>
      <Popover
        open={Boolean(anchor)}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        slotProps={{ paper: { role: 'dialog', 'aria-label': 'Escolher mês e ano' } }}
      >
        {anchor && (
          <Stack component="form" spacing={3} onSubmit={selectMonth} sx={{ width: 228, p: 4 }}>
            <TextField select label="Mês" name="month" defaultValue={monthNumber}>
              {months.map((value) => <MenuItem key={value} value={value}>{monthName(`2000-${value}`)}</MenuItem>)}
            </TextField>
            <TextField
              autoFocus required label="Ano" name="year" type="number" defaultValue={Number(year)}
              slotProps={{ htmlInput: { min: 1, max: 9999, step: 1 } }}
            />
            <Button variant="contained" type="submit">Ir para o mês</Button>
          </Stack>
        )}
      </Popover>
      <Box sx={{ ...grid, mb: 2 }}>
        {weekdays.map((name) => (
          <Typography key={name} variant="body2" color="text.secondary" aria-label={name}>{name[0]}</Typography>
        ))}
      </Box>
      <Box sx={grid} onKeyDown={navigateDays}>
        {calendarDays(month).map(({ key, day }) => {
          const inMonth = key.startsWith(month);
          const isToday = key === today;
          const hasActivity = inMonth && activityDays.has(day);
          const isSelected = key === selected;
          return (
            <ButtonBase
              key={key}
              disabled={key.startsWith('0000') || key.startsWith('+')}
              aria-label={`${dateLabel(key)}${hasActivity ? ', com atividades' : ''}`}
              aria-current={isToday ? 'date' : undefined}
              aria-pressed={isSelected}
              onClick={() => onDaySelect(key)}
              sx={(theme) => ({
                width: '100%', maxWidth: 44, aspectRatio: '1', borderRadius: '50%',
                border: '2px solid', borderColor: isToday ? 'var(--agenda-accent)' : 'transparent',
                bgcolor: hasActivity ? 'var(--agenda-fill)' : 'transparent',
                color: hasActivity ? '#fff' : inMonth ? 'text.primary' : 'text.secondary',
                fontSize: '0.875rem',
                fontWeight: inMonth ? 700 : 500,
                boxShadow: isSelected ? '0 0 0 2px var(--agenda-accent)' : 'none',
                ...(hasActivity && isToday && { borderColor: '#fff', outline: '2px solid var(--agenda-accent)' }),
                '&:hover': { bgcolor: hasActivity ? 'var(--agenda-fill)' : alpha(theme.palette.primary.main, 0.14) },
                '&.Mui-focusVisible': { outline: '2px dashed var(--agenda-accent)', outlineOffset: 3 },
              })}
            >
              {day}
            </ButtonBase>
          );
        })}
      </Box>
    </Box>
  );
}
