import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import Calendar from './Calendar';
import { todayLocalISO } from '../ui/format';

test('Calendário usa o dia civil em São Paulo após meia-noite UTC', () => {
  jest.useFakeTimers().setSystemTime(new Date('2026-12-01T01:00:00Z'));
  try {
    expect(todayLocalISO('America/Sao_Paulo')).toBe('2026-11-30');
  } finally {
    jest.useRealTimers();
  }
});

test('As setas deslocam o foco um dia ou uma semana', async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const onDaySelect = jest.fn();
  try {
    await act(async () => root.render(
      <Calendar month="2026-11" today="2026-11-23" activityDays={new Set([23])}
        onDaySelect={onDaySelect} onMonthChange={jest.fn()} />
    ));
    expect(container.querySelector('button[aria-label="Mês anterior"]')).toBeTruthy();
    expect(container.querySelector('button[aria-label="Próximo mês"]')).toBeTruthy();
    await act(async () => container.querySelector('[aria-current="date"]').focus());
    const navigate = (key) => act(async () =>
      document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })));
    await navigate('ArrowUp');
    expect(document.activeElement.getAttribute('aria-label')).toContain('16 de novembro');
    await navigate('ArrowRight');
    expect(document.activeElement.getAttribute('aria-label')).toContain('17 de novembro');
    await act(async () => document.activeElement.click());
    expect(onDaySelect).toHaveBeenCalledWith('2026-11-17');
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});
