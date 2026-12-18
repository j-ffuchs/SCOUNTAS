import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { TextEncoder } from 'util';
import { webcrypto } from 'node:crypto';
import axios from 'axios';
import { useAuth } from '../../auth/AuthContext';

global.TextEncoder ??= TextEncoder;
Object.defineProperty(window, 'crypto', { configurable: true, value: webcrypto });
const { createMemoryRouter, RouterProvider } = require('react-router');
const { PosicaoCaixasPage, ExtratoCaixasPage } = require('./CaixasPages');

jest.mock('axios', () => ({ defaults: {}, get: jest.fn(), post: jest.fn() }));
jest.mock('react-router-dom', () => jest.requireActual('react-router'));
jest.mock('../../auth/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('../ui/PageShell', () => ({ children }) => children);
jest.mock('shared/components/3TonDataGrid', () => ({
  ThreeTonDataGridWithSearch: ({ rows, ariaLabel, rowActions = [], toolbarStart }) => <section aria-label={ariaLabel}>
    <div role="toolbar">{toolbarStart}</div>
    {rows.map((row) => <div key={row.id}>
      {row.nome || row.descricao}
      {rowActions.map((acao) => <button key={acao.id} onClick={() => acao.onExecute(row)}>{acao.label}</button>)}
    </div>)}
  </section>,
}));

const caixa = { id: 1, tipo: 'GERAL', nome: 'Caixa Geral', podeImplantar: true };
const movimento = {
  id: '1', operacaoId: 'abc', fato: 'SALDO_INICIAL', descricao: 'Saldo de implantação', documento: 'Inventário 1',
  dataHora: '2026-01-01T12:00:00Z', usuario: 'Admin', natureza: 'ENTRADA', valor: 20000, saldoAnterior: 0, saldoPosterior: 20000,
};
let container;
let root;
let router;

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  useAuth.mockReturnValue({ user: { perfil: 'ADMIN' } });
});

afterEach(async () => {
  await act(async () => root.unmount());
  router?.dispose();
  container.remove();
  jest.resetAllMocks();
  delete global.IS_REACT_ACT_ENVIRONMENT;
});

async function abrirPosicao() {
  router = createMemoryRouter([
    { path: '/caixas/posicao', element: <PosicaoCaixasPage /> },
    { path: '/caixas/extrato', element: <ExtratoCaixasPage /> },
  ], { initialEntries: ['/caixas/posicao'] });
  await act(async () => root.render(<RouterProvider router={router} />));
}

async function clicar(label, escopo = document) {
  const botao = [...escopo.querySelectorAll('button')].find((item) => item.textContent.trim() === label);
  expect(botao).toBeDefined();
  await act(async () => botao.click());
}

async function preencher(campo, value) {
  const elemento = document.querySelector(`[role="dialog"] [name="${campo}"]`);
  expect(elemento).toBeTruthy();
  await act(async () => {
    const prototipo = elemento.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototipo, 'value').set.call(elemento, value);
    elemento.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

test('Abre o extrato pelo caixa e consulta os saldos gravados no documento', async () => {
  axios.get.mockImplementation(async (url) => {
    if (url === '/api/caixas') return { data: { registros: [caixa], opcoes: [caixa] } };
    if (url === '/api/caixas/opcoes') return { data: [caixa] };
    if (url === '/api/caixas/1/extrato') return { data: { caixa, saldo: {}, movimentos: [movimento], reservas: [] } };
    if (url === '/api/caixas/1/operacoes/abc') return { data: [movimento] };
    throw new Error(url);
  });
  await abrirPosicao();
  await clicar('Ver extrato');
  expect(router.state.location.search).toBe('?caixa=1');
  expect(container.textContent).toContain('Extrato de Movimentações');
  await clicar('Ver documento');
  const dialogo = document.querySelector('[role="dialog"]');
  expect(dialogo.textContent).toContain('Inventário 1');
  expect(dialogo.textContent).toContain('Saldo posterior');
  expect(dialogo.textContent).toMatch(/R\$\s200,00/);
});

test('Implanta o saldo inicial com chave de idempotência e atualiza a posição', async () => {
  axios.get.mockResolvedValue({ data: { registros: [caixa], opcoes: [caixa] } });
  axios.post.mockResolvedValue({ data: { id: 'abc' } });
  await abrirPosicao();
  await clicar('Implantar saldo inicial', container.querySelector('[role="toolbar"]'));
  await preencher('competencia', '2026-01-01');
  await preencher('valor', '200,01');
  await preencher('documento', 'Inventário de teste');
  await preencher('justificativa', 'Saldo do inventário');
  await clicar('Implantar');
  expect(axios.post).toHaveBeenCalledWith('/api/caixas/1/saldo-inicial', {
    competencia: '2026-01-01', valor: '200,01', documento: 'Inventário de teste', justificativa: 'Saldo do inventário',
  }, { headers: { 'Idempotency-Key': expect.stringMatching(/^[0-9a-f-]{36}$/) } });
  expect(axios.get.mock.calls.filter(([url]) => url === '/api/caixas')).toHaveLength(2);
  expect(container.textContent).toContain('Saldo inicial implantado.');
});
