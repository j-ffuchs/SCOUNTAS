import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import axios from 'axios';
import DashboardPage from './DashboardPage';

jest.mock('axios', () => ({ defaults: {}, get: jest.fn(), put: jest.fn() }));
jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ user: { nome: 'Usuário de teste' } }) }));
jest.mock('shared/components/3TonDataGrid', () => ({
  ThreeTonDataGrid: ({ rows, rowActions, ariaLabel }) => (
    <section aria-label={ariaLabel}>
      {rows.map((row) => rowActions?.length ? (
        <button key={row.id} onClick={() => rowActions[0].onExecute(row)}>Abrir {row.id}</button>
      ) : <span key={row.id}>{row.id}</span>)}
    </section>
  ),
}));

const sectionRows = {
  associados: { id: 1, nome: 'Associado do teste', disponivel: 150 },
  eventos: { id: 2, nome: 'Evento do teste' },
  solicitacoes: { id: 3, valor: 20, situacao: 'ABERTA' },
  baixas: { id: 4, valor: 20, situacao: 'EFETIVADA' },
  alertas: { id: 'alerta-3', registro: 3, recurso: 'solicitacoes', prioridade: 2 },
};
const labels = { associados: 'Associados', eventos: 'Eventos', solicitacoes: 'Solicitações',
  baixas: 'Baixas e transferências', alertas: 'Central de atenção' };
const payload = {
  posicao: { gerado: 230, disponivel: 150, reservado: 20, utilizado: 60 },
  creditos: { gerado: 230, lancamentos: 3 },
  associados: { total: 1, ativos: 1, inativos: 0, com_saldo: 1, sem_saldo: 0, negativos: 0 },
  eventos: { total: 1, tickets: 3, com_tickets: 1, lancamentos: 3, base: 2300, gerado: 230, participantes: 1 },
  solicitacoes: { solicitado: 20, quantidade: 1 },
  transferencias: { total: 60, quantidade: 1 },
  atualizado_em: '2026-11-19T13:00:00.000Z',
  prioridades: [{ prioridade: 2, quantidade: 1 }],
};

let container;
let root;
function mockDashboard(gestor) {
  axios.get.mockImplementation((request) => {
    const [, , , resource, id] = request.split('?')[0].split('/');
    if (resource === 'resumo') return Promise.resolve({ data: gestor ? { ...payload, gestor } : {
      gestor, solicitacoes: payload.solicitacoes, atualizado_em: payload.atualizado_em,
    } });
    if (resource === 'filtros') return Promise.resolve({ data: { gestor, podeConfigurar: gestor } });
    if (resource === 'limites') return Promise.resolve({ data: { dias: 15, recentes: 7, saldo: null } });
    if (id) return Promise.resolve({ data: {
      registro: sectionRows[resource], primeira: { linhas: [], total: 0 }, segunda: { linhas: [], total: 0 },
    } });
    return Promise.resolve({ data: { linhas: [sectionRows[resource]], total: 1, identificado_em: '2026-11-19' } });
  });
}

async function click(label, selector = 'button') {
  const element = [...document.querySelectorAll(selector)].find((item) => item.textContent.trim() === label);
  expect(element).toBeDefined();
  await act(async () => element.dispatchEvent(new MouseEvent('click', { bubbles: true })));
}

async function enter(label, value) {
  const field = [...document.querySelectorAll('label')].find((item) => item.textContent.trim() === label);
  expect(field).toBeDefined();
  const input = document.getElementById(field.htmlFor);
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  await act(async () => {
    setValue.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  global.ResizeObserver = class { observe() {} disconnect() {} };
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  jest.clearAllMocks();
});

test('Gestor navega por todas as seções, abre a origem do alerta e salva limites', async () => {
  mockDashboard(true);
  axios.put.mockResolvedValue({ data: { dias: 15, recentes: 7, saldo: null } });
  await act(async () => root.render(<DashboardPage />));
  expect(container.textContent).toContain('150,00');
  for (const [resource, label] of Object.entries(labels)) {
    await click(label, '[role=tab]');
    expect(container.querySelector('section[aria-label="' + label + '"]')).not.toBeNull();
    expect(axios.get.mock.calls.some(([url]) => url.startsWith('/api/dashboard/' + resource + '?'))).toBe(true);
  }
  await click('Abrir alerta-3');
  expect(document.querySelector('[role=dialog]').textContent).toContain('Solicitação #3');
  await click('Fechar');
  await click('Limites dos alertas');
  expect(document.querySelector('[role=dialog] input[type=number]').value).toBe('15');
  await click('Salvar limites');
  expect(axios.put).toHaveBeenCalledWith('/api/dashboard/limites', { dias: 15, recentes: 7, saldo: null });
  expect(container.textContent).toContain('Limites dos alertas atualizados.');
});

test('Chefe só encontra as abas de solicitações e atenção, com filtros e detalhes', async () => {
  mockDashboard(false);
  await act(async () => root.render(<DashboardPage />));
  expect([...container.querySelectorAll('[role=tab]')].map((tab) => tab.textContent))
    .toEqual(['Visão executiva', 'Solicitações', 'Central de atenção']);
  expect(container.textContent).not.toContain('Limites dos alertas');
  await enter('Ano', '2026');
  await click('Aplicar filtros');
  await click('Solicitações', '[role=tab]');
  expect(axios.get.mock.calls.some(([url]) => url.startsWith('/api/dashboard/solicitacoes?') && new URLSearchParams(url.split('?')[1]).get('ano') === '2026')).toBe(true);
  await click('Abrir 3');
  expect(document.querySelector('[role=dialog]').textContent).toContain('Solicitação #3');
  expect(axios.get.mock.calls.some(([url]) => url.startsWith('/api/dashboard/solicitacoes/3?'))).toBe(true);
});
