import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { TextEncoder } from 'util';
import axios from 'axios';
import { useAuth } from '../../auth/AuthContext';
import PrestacaoDocumento from './PrestacaoDocumento';
import { API, ROTA } from './prestacaoUi';

global.TextEncoder ??= TextEncoder;
const { MemoryRouter } = require('react-router');
const PrestacaoContasPage = require('./PrestacaoContasPage').default;

jest.mock('axios', () => ({ defaults: {}, get: jest.fn() }));
jest.mock('react-router-dom', () => jest.requireActual('react-router'));
jest.mock('../../auth/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('../ui/PageShell', () => ({ children }) => children);
jest.mock('./PrestacaoDocumento', () => jest.fn(() => null));
jest.mock('shared/components/3TonDataGrid', () => ({
  ThreeTonDataGridWithSearch: ({ rows, permissions, onAdd, rowActions }) => <>
    {permissions.canAdd && <button onClick={onAdd}>Incluir</button>}
    {rows.flatMap((row) => rowActions.filter((acao) => acao.visible(row)).map((acao) => (
      <button key={`${row.id}-${acao.id}`} onClick={() => acao.onExecute(row)}>{acao.label}</button>
    )))}
  </>,
}));

const usuario = { id: 7, perfil: 'ADMIN' };
const rascunho = { id: 38, situacao: 'RASCUNHO', acoes: { alterar: true } };
const opcoes = { atividades: [], categorias: [], podeCriar: true };
let container;
let root;

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  useAuth.mockReturnValue({ user: usuario });
  axios.get.mockImplementation(async (url) => ({
    data: { [API]: [rascunho], [`${API}/opcoes`]: opcoes, [`${API}/${rascunho.id}`]: rascunho }[url],
  }));
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  jest.clearAllMocks();
  delete global.IS_REACT_ACT_ENVIRONMENT;
});

test.each([
  ['Incluir', 'novo', null],
  ['Alterar', 'alterar', rascunho],
])('%s abre o formulário com o usuário autenticado', async (acao, modo, inicial) => {
  const renderizarPagina = async () => {
    root.render(<MemoryRouter initialEntries={[ROTA]}><PrestacaoContasPage /></MemoryRouter>);
  };
  await act(renderizarPagina);
  const botao = [...container.querySelectorAll('button')].find((item) => item.textContent === acao);
  expect(botao).toBeDefined();
  await act(async () => botao.click());

  expect(PrestacaoDocumento.mock.lastCall[0]).toMatchObject({ modo, inicial });
  expect(PrestacaoDocumento.mock.lastCall[0].user).toBe(usuario);
});
