import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import ActivityList from './ActivityList';

test('A lista usa as cores das seções e mantém o nome legível no mesmo dia', async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement('div');
  const root = createRoot(container);
  document.body.append(container);
  const activities = [
    { id: 1, data: '2026-11-24', descricao: 'Atividade da tropa', sessaoNome: 'Tropa Fênix', sessaoCor: '#2D7067' },
    { id: 2, data: '2026-11-24', descricao: 'Atividade da alcateia', sessaoNome: 'Alcateia Seonee', sessaoCor: '#FFD660' },
  ];
  try {
    await act(async () => root.render(<ActivityList month="2026-11" activities={activities} />));
    const tags = [...container.querySelectorAll('.MuiChip-root')];
    expect(tags.map((tag) => tag.textContent)).toEqual(['Tropa Fênix', 'Alcateia Seonee']);
    expect(tags.map((tag) => getComputedStyle(tag).backgroundColor)).toEqual(['rgb(45, 112, 103)', 'rgb(255, 214, 96)']);
    expect(tags.map((tag) => getComputedStyle(tag).color)).toEqual(['rgb(255, 255, 255)', 'rgb(0, 0, 0)']);
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});
