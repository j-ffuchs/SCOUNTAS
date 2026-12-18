import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import axios from 'axios';
import { AuthProvider, useAuth } from './AuthContext';

jest.mock('axios', () => ({ get: jest.fn() }));

function MenusDaSessao() {
  const { user } = useAuth();
  return <div>{user?.menus.join(', ')}</div>;
}

test('Atualiza as permissões da sessão aberta ao voltar à janela e periodicamente', async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  jest.useFakeTimers();
  const usuario = { id: 10, perfil: 'ASSOCIADO', categoria: 'Dirigente' };
  axios.get.mockResolvedValueOnce({ data: { user: { ...usuario, menus: ['inicio', 'baixas'] } } })
    .mockResolvedValueOnce({ data: { user: { ...usuario, menus: ['inicio'] } } })
    .mockResolvedValueOnce({ data: { user: { ...usuario, menus: ['inicio', 'atividades'] } } });
  const container = document.createElement('div');
  const root = createRoot(container);

  try {
    await act(async () => root.render(<AuthProvider><MenusDaSessao /></AuthProvider>));
    expect(container.textContent).toBe('inicio, baixas');
    await act(async () => window.dispatchEvent(new Event('focus')));
    expect(container.textContent).toBe('inicio');
    await act(async () => jest.advanceTimersByTime(30000));
    expect(container.textContent).toBe('inicio, atividades');
    expect(axios.get.mock.calls.map(([url]) => url)).toEqual(Array(3).fill('/api/auth/me'));
  } finally {
    await act(async () => root.unmount());
    jest.useRealTimers();
  }
});
