import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { RequireAdmin, RequireMenu } from './RequireAuth';
import { visibleNav } from './accessPolicy';

let mockUser;
jest.mock('./AuthContext', () => ({ useAuth: () => ({ status: 'authenticated', user: mockUser }) }));
jest.mock('react-router-dom', () => ({
  Navigate: ({ to, state }) => <div data-destino={to} data-negado={String(state?.acessoNegado)} />,
  useLocation: () => ({ pathname: '/baixas' }),
}));

test('A navegação conserva os grupos com pelo menos um submenu autorizado', () => {
  const baixas = { menuId: 'baixas' };
  const solicitacoes = { menuId: ['solicitacoes', 'solicitacoes-ramo'] };
  const creditos = { label: 'Créditos', children: [baixas, solicitacoes] };
  const controle = { menuId: 'acesso-menus', somenteAdmin: true };
  const nav = [{ menuId: 'inicio' }, creditos, controle];
  const diretor = { perfil: 'ASSOCIADO', categoria: 'Dirigente' };
  expect(visibleNav(nav, { perfil: 'ADMIN' })).toEqual(nav);
  expect(visibleNav(nav, { ...diretor, menus: ['inicio'] })).toEqual([nav[0]]);
  expect(visibleNav(nav, { ...diretor, menus: ['inicio', 'solicitacoes-ramo', 'acesso-menus'] }))
    .toEqual([nav[0], { ...creditos, children: [solicitacoes] }]);
});

test('As rotas conferem o submenu e o perfil administrativo', async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement('div');
  const root = createRoot(container);
  const ver = (user, route) => act(async () => {
    mockUser = user;
    root.render(route);
  });
  const baixas = () => <RequireMenu menuId="baixas"><span>Baixas</span></RequireMenu>;
  const controle = () => <RequireAdmin><span>Controle de acesso</span></RequireAdmin>;
  const diretor = { perfil: 'ASSOCIADO', categoria: 'Dirigente', menus: ['solicitacoes'] };
  try {
    await ver(diretor, baixas());
    expect(container.querySelector('[data-destino="/"][data-negado="true"]')).not.toBeNull();
    await ver({ ...diretor, menus: ['baixas'] }, baixas());
    expect(container.textContent).toBe('Baixas');
    await ver({ ...diretor, menus: [] }, baixas());
    expect(container.querySelector('[data-negado="true"]')).not.toBeNull();
    await ver({ ...diretor, menus: ['acesso-menus'] }, controle());
    expect(container.querySelector('[data-negado="true"]')).not.toBeNull();
    for (const [route, label] of [[baixas(), 'Baixas'], [controle(), 'Controle de acesso']]) {
      await ver({ perfil: 'ADMIN' }, route);
      expect(container.textContent).toBe(label);
    }
  } finally {
    await act(async () => root.unmount());
  }
});
