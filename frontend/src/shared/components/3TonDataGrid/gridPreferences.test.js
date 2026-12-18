import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import axios from 'axios';
import { TextEncoder } from 'util';
import { createGridPreferencesRepository } from 'auth/gridPreferencesRepository';
import { computeAutoFitWidths } from './utils/autofit';
import { resolveColumns } from './utils/columns';

jest.mock('axios', () => ({
  defaults: {}, get: jest.fn(), put: jest.fn(),
  isAxiosError: (error) => Boolean(error.response),
}));
jest.mock('auth/RequireAuth', () => ({ isGestor: () => true }));

global.TextEncoder ??= TextEncoder;
const { GridPreferencesEnvironmentProvider, ThreeTonDataGrid, ThreeTonDataGridWithSearch } = require('./index');

const columns = [
  { id: 'nome', header: 'Nome', accessor: 'nome', width: 110 },
  { id: 'categoria', header: 'Categoria', accessor: 'categoria', width: 125 },
  { id: 'telefone', header: 'Telefone', accessor: 'telefone', width: 145 },
];
const rows = [
  { id: 1, nome: 'Ana Beatriz dos Santos de Oliveira', categoria: 'Equipe', telefone: '1234' },
  { id: 2, nome: 'Bruno', categoria: 'Equipe', telefone: '7890' },
];
const getRowId = (row) => row.id;
const empty = { stateVersion: null, revision: null, layout: null, query: null };
const savedLayout = {
  columns: [
    { id: 'categoria', width: 200, visible: true, pinned: 'left' },
    { id: 'removida', width: 140, visible: true },
    { id: 'nome', width: 320, visible: true },
    { id: 'telefone', width: 145, visible: false },
  ],
  density: 'comfortable', wrapCells: false, totalsScope: 'filtered',
};
const savedQuery = {
  sorting: [{ columnId: 'nome', direction: 'desc' }],
  groupBy: ['categoria'],
  groupsExpanded: true,
  filterMode: 'filter-loaded',
  locateOperator: 'contains',
  pageSize: 25,
  filters: [{ columnId: 'nome', valueType: 'text', operator: 'contains', value: 'Ana' }],
};

let container;
let root;
let remote;
let sequence;

function environment(userId, repo = createGridPreferencesRepository()) {
  return { screen: 'scountas', userId, createRepository: () => repo };
}

async function render(value, options = {}) {
  await act(async () => root.render(
    <GridPreferencesEnvironmentProvider value={value}>
      <ThreeTonDataGrid gridId="associados" columns={columns} rows={rows} getRowId={getRowId}
        ariaLabel="Associados" virtualization={false} enableColumnFilters {...options} />
    </GridPreferencesEnvironmentProvider>,
  ));
}

const headerLabels = () => [...container.querySelectorAll('[role="columnheader"]')].map((el) => el.getAttribute('aria-label'));
const separator = (column) => container.querySelector('[aria-label="Redimensionar coluna ' + column + '"]');
const width = (column) => Number(separator(column)?.getAttribute('aria-valuenow'));
const button = (label) => document.querySelector('button[aria-label="' + label + '"]');

async function click(element) {
  expect(element).toBeTruthy();
  await act(async () => element.click());
}

async function option(label) {
  await click([...document.querySelectorAll('[role="menuitem"], [role="menuitemcheckbox"]')]
    .find((item) => item.textContent.trim().startsWith(label)));
}

async function reset(label) {
  await click(button('Mais opções do grid'));
  await option(label);
  await click([...document.querySelectorAll('[role="alertdialog"] button')].find((el) => el.textContent === 'Restaurar'));
}

async function tick(ms) {
  await act(async () => { jest.advanceTimersByTime(ms); });
}

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  jest.useFakeTimers();
  localStorage.clear();
  axios.get.mockReset();
  axios.put.mockReset();
  remote = new Map();
  sequence = 0;
  axios.get.mockImplementation((url, { headers }) =>
    Promise.resolve({ data: remote.get(headers['X-Grid-User'] + url) ?? empty }));
  axios.put.mockImplementation((url, payload, { headers }) => {
    const key = headers['X-Grid-User'] + url;
    if (payload.revision !== (remote.get(key) ?? empty).revision) {
      return Promise.reject({ response: { status: 409 } });
    }
    const revision = 'revision-' + ++sequence;
    remote.set(key, { ...payload, revision });
    return Promise.resolve({ data: { revision } });
  });
  jest.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(710);
  jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    top: 20, left: 20, right: 120, bottom: 60, width: 100, height: 40,
  });
  jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    measureText: (text) => ({ width: text.length * 7 }),
  });
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  jest.useRealTimers();
  jest.restoreAllMocks();
  delete global.IS_REACT_ACT_ENVIRONMENT;
});

test('autoajusta após os dados iniciais e agrupa personalizações rápidas em uma gravação', async () => {
  const env = environment('1');
  await render(env, { loading: true, rows: [] });
  expect(width('Nome')).toBe(110);
  await render(env);
  const measured = width('Nome');
  expect(measured).toBeGreaterThan(110);
  expect(axios.put).not.toHaveBeenCalled();
  await act(async () => separator('Nome').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })));
  expect(width('Nome')).toBe(measured + 10);
  await click(button('Menu da coluna Categoria'));
  await option('Mover para a esquerda');
  expect(headerLabels()[0]).toBe('Categoria');
  await click(button('Menu da coluna Categoria'));
  await option('Fixar à esquerda');
  await click(button('Menu da coluna Telefone'));
  await option('Ocultar coluna');
  await click(button('Menu da coluna Nome'));
  await option('Ordenar crescente');
  await tick(999);
  expect(axios.put).not.toHaveBeenCalled();
  expect(localStorage.length).toBe(1);
  await tick(1);
  expect(axios.put).toHaveBeenCalledTimes(1);
  const { layout, query } = axios.put.mock.calls[0][1];
  expect(layout.columns).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: 'nome', width: measured + 10 }),
    expect.objectContaining({ id: 'categoria', pinned: 'left' }),
    expect.objectContaining({ id: 'telefone', visible: false }),
  ]));
  expect(layout.columns.map(({ id }) => id)).toEqual(['categoria', 'nome', 'telefone']);
  expect(query.sorting).toEqual([{ columnId: 'nome', direction: 'asc' }]);
  await render(environment('2'));
  expect(headerLabels()).toEqual(['Nome', 'Categoria', 'Telefone']);
  await render(environment('1'));
  expect(headerLabels()).toEqual(['Categoria', 'Nome, ordenação crescente']);
  expect(width('Nome')).toBe(measured + 10);
});

test('incorpora uma coluna nova e restaura layout, consulta e tudo de forma independente', async () => {
  remote.set('1/api/grid-preferences/associados', {
    stateVersion: 1, revision: 'saved', layout: savedLayout, query: savedQuery,
  });
  const updated = [...columns, { id: 'email', header: 'E-mail', accessor: 'email' }];
  await render(environment('1'), { columns: updated });
  expect(headerLabels()).toEqual(['Categoria', expect.stringMatching(/^Nome, ordenação decrescente/), 'E-mail']);
  expect(width('Nome')).toBe(320);
  expect(width('E-mail')).toBeGreaterThan(0);
  expect(container.textContent).toContain('Ana Beatriz');
  expect(container.textContent).not.toContain('Bruno');
  expect(JSON.stringify(Object.values(localStorage))).not.toContain('Ana');

  await reset('Restaurar layout padrão');
  await tick(1000);
  expect(axios.put.mock.calls[0][1]).toMatchObject({ layout: null, query: savedQuery });
  expect(headerLabels()).toEqual([expect.stringMatching(/^Nome, ordenação decrescente/), 'Categoria', 'Telefone', 'E-mail']);
  expect(container.textContent).not.toContain('Bruno');

  await click(button('Alternar densidade'));
  await reset('Restaurar consulta padrão');
  await tick(1000);
  expect(axios.put.mock.calls[1][1]).toMatchObject({ layout: { density: 'comfortable' }, query: null });
  expect(headerLabels()).toEqual(['Nome', 'Categoria', 'Telefone', 'E-mail']);
  expect(container.textContent).toContain('Bruno');

  await reset('Restaurar todas as preferências');
  await tick(1000);
  expect(axios.put.mock.calls[2][1]).toMatchObject({ layout: null, query: null });
});

test('restaura e remove uma tag na grade com pesquisa sem configuração personalizada', async () => {
  const onPreferencesStatusChange = jest.fn();
  remote.set('1/api/grid-preferences/associados', {
    stateVersion: 1, revision: 'saved', layout: savedLayout,
    query: { ...savedQuery, filters: [], searchTags: [{ valor: 'Ana', tipo: 'S', operador: '=' }] },
  });
  await act(async () => root.render(
    <GridPreferencesEnvironmentProvider value={environment('1')}>
      <ThreeTonDataGridWithSearch gridId="associados" columns={columns} rows={rows} getRowId={getRowId}
        ariaLabel="Associados" virtualization={false} onPreferencesStatusChange={onPreferencesStatusChange} />
    </GridPreferencesEnvironmentProvider>,
  ));

  expect(onPreferencesStatusChange).toHaveBeenLastCalledWith('ready');
  expect(container.textContent).toContain('Ana Beatriz');
  expect(container.textContent).not.toContain('Bruno');
  await click(container.querySelector('[aria-label^="Tag ativa Ana."]'));
  expect(container.textContent).toContain('Bruno');
});

test('preserva a edição após falha temporária e detecta conflito entre navegadores', async () => {
  const env = environment('1');
  const secondTab = environment('1');
  const otherRepo = secondTab.createRepository();
  const key = { userId: '1', gridId: 'associados', screen: 'scountas', stateVersion: 1 };
  const defaults = { formatVersion: 1, schemaVersion: 1, savedAt: '2026-01-01T00:00:00Z',
    ...savedLayout, ...savedQuery, sorting: [], groupBy: [], filters: [] };
  await otherRepo.load(key, defaults);
  await render(env);
  axios.put.mockRejectedValueOnce(new Error('Rede indisponível'));
  await click(button('Alternar densidade'));
  await tick(1000);
  expect(container.textContent).toContain('Não foi possível sincronizar');
  await click([...container.querySelectorAll('button')].find((el) => el.textContent === 'Tentar novamente'));
  expect(axios.put).toHaveBeenCalledTimes(2);
  const draft = { ...defaults, pageSize: 100 };
  otherRepo.stage(key, draft);
  await expect(otherRepo.save(key, draft, defaults)).rejects.toMatchObject({ code: 'GRID_PREFERENCES_CONFLICT' });
  expect(otherRepo.hasDraft(key)).toBe(true);
  const state = await otherRepo.discardDraft(key, defaults);
  expect(state.density).toBe('comfortable');
  expect(otherRepo.hasDraft(key)).toBe(false);
  axios.get.mockRejectedValueOnce(new Error('Rede indisponível'));
  await render(environment('2'));
  expect(headerLabels()).toEqual(['Nome', 'Categoria', 'Telefone']);
  expect(container.textContent).toContain('Não foi possível sincronizar');
});

test('mede uma amostra limitada e preserva o mínimo quando o contêiner é pequeno', () => {
  const accessor = jest.fn((row) => row.name);
  const large = Array.from({ length: 10000 }, () => ({ name: 'abc'.repeat(20) }));
  const resolved = resolveColumns([{ id: 'name', header: 'Nome', accessor, minWidth: 100, maxWidth: 500 }]);
  expect(computeAutoFitWidths(resolved, large, 125)).toEqual({ name: 125 });
  expect(accessor.mock.calls.length).toBeLessThanOrEqual(300);
  expect(computeAutoFitWidths(resolved, large, 50)).toEqual({ name: 104 });
});

test('redimensiona somente as colunas automáticas quando muda a área útil', async () => {
  remote.set('1/api/grid-preferences/associados', {
    stateVersion: 1, revision: 'saved', layout: {
      ...savedLayout,
      columns: savedLayout.columns.map((column) => column.id === 'nome' ? { ...column, width: null } : column),
    }, query: null,
  });
  const observers = new Map();
  const originalObserver = global.ResizeObserver;
  global.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(element) { observers.set(element, this.callback); }
    disconnect() {
      for (const [element, callback] of observers) {
        if (callback === this.callback) observers.delete(element);
      }
    }
  };

  try {
    await render(environment('1'));
    const grid = container.querySelector('[role="grid"]');
    const naturalWidth = width('Nome');
    const resize = async (nextWidth) => {
      Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth').get.mockReturnValue(nextWidth);
      await act(async () => observers.get(grid)());
    };

    expect(naturalWidth).toBeGreaterThan(155);
    await resize(355);
    expect(width('Nome')).toBe(155);
    expect(width('Categoria')).toBe(200);
    await resize(230);
    expect(width('Nome')).toBe(104);
    expect(width('Categoria')).toBe(200);
    await resize(710);
    expect(width('Nome')).toBe(naturalWidth);
    await tick(1000);
    expect(axios.put).not.toHaveBeenCalled();
  } finally {
    global.ResizeObserver = originalObserver;
  }
});

test('exibe o cache durante a revalidação e usa a revisão do servidor quando ela chega', async () => {
  const key = '1/api/grid-preferences/associados';
  remote.set(key, { stateVersion: 1, revision: 'old', layout: savedLayout, query: savedQuery });
  await render(environment('1'));
  expect(width('Nome')).toBe(320);
  await render(null);

  let finishRequest;
  axios.get.mockImplementationOnce(() => new Promise((resolve) => { finishRequest = resolve; }));
  await render(environment('1'));
  expect(width('Nome')).toBe(320);
  expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
  const latest = {
    stateVersion: 1, revision: 'new', layout: { ...savedLayout, columns: [
      { id: 'nome', width: 240, visible: true }, { id: 'telefone', width: 130, visible: true },
    ] }, query: null,
  };
  remote.set(key, latest);
  await act(async () => finishRequest({ data: latest }));
  expect(width('Nome')).toBe(240);
  expect(container.textContent).toContain('Bruno');

  await render(null);
  axios.get.mockRejectedValueOnce(new Error('Offline'));
  await render(environment('1'));
  expect(width('Nome')).toBe(240);
  expect(container.textContent).toContain('Não foi possível sincronizar');

  await render(null);
  const cacheKey = Object.keys(localStorage)[0];
  localStorage.setItem(cacheKey, '{json inválido');
  await render(environment('1'));
  expect(width('Nome')).toBe(240);
  await render(null);
  await render(environment('1'), { stateVersion: 2 });
  expect(width('Nome')).not.toBe(240);
  expect(container.textContent).toContain('Bruno');
  expect(axios.put).not.toHaveBeenCalled();
});

test('salva tamanho da página e agrupamento ao navegar, com consulta independente da posição', async () => {
  const env = environment('1');
  await render(env);
  await click(button('Mais opções do grid'));
  await option('Registros por página');
  await option('25');
  await click(button('Menu da coluna Categoria'));
  await option('Agrupar por esta coluna');
  expect(button('Recolher grupo Categoria: Equipe')).toBeTruthy();
  expect(axios.put).not.toHaveBeenCalled();
  await render(null);
  expect(axios.put).toHaveBeenCalledTimes(1);
  expect(axios.put.mock.calls[0][1].query).toMatchObject({ pageSize: 25, groupBy: ['categoria'] });
  expect(axios.put.mock.calls[0][1].query).not.toHaveProperty('page');
  await render(environment('1'));
  await click(button('Menu da coluna Categoria'));
  expect([...document.querySelectorAll('[role="menuitem"]')]
    .some((item) => item.textContent.trim() === 'Remover agrupamento desta coluna')).toBe(true);
});

test('expande todos os níveis ao agrupar colunas e permite recolher os grupos', async () => {
  await render(environment('1'));
  await click(button('Agrupar colunas'));
  await click(document.querySelector('[role="dialog"] input[aria-label="Categoria"]'));
  await click(document.querySelector('[role="dialog"] input[aria-label="Telefone"]'));
  const dialogButton = (text) => [...document.querySelectorAll('[role="dialog"] button')]
    .find((el) => el.textContent === text);
  const expandedGroups = () => container.querySelectorAll('button[aria-label^="Recolher grupo "]');

  expect(expandedGroups()).toHaveLength(4);
  expect(container.textContent).toContain('Bruno');
  await click(dialogButton('Recolher todos'));
  expect(expandedGroups()).toHaveLength(0);
  expect(container.textContent).not.toContain('Bruno');
  await click(dialogButton('Expandir todos'));
  expect(expandedGroups()).toHaveLength(4);
});

test('reabre os grupos expandidos com preferências antigas de agrupamento recolhido', async () => {
  const key = '1/api/grid-preferences/associados';
  remote.set(key, {
    stateVersion: 1, revision: 'saved', layout: null,
    query: { ...savedQuery, filters: [], groupsExpanded: false },
  });
  await render(environment('1'));
  expect(container.textContent).toContain('Bruno');
  await click(button('Mais opções do grid'));
  await option('Recolher todos');
  expect(container.textContent).not.toContain('Bruno');
  await tick(1000);
  expect(axios.put).not.toHaveBeenCalled();

  await render(null);
  await render(environment('1'));
  expect(container.textContent).toContain('Bruno');
});

test('o cadastro de Associados ativa as preferências usando seu ID de tela existente', async () => {
  const { AssociadoPage } = require('components/cadastros/CadastroPages');
  const { ConfirmProvider } = require('components/ui/ConfirmProvider');
  const { AuthProvider } = require('auth/AuthContext');
  const loadPreferences = axios.get.getMockImplementation();
  axios.get.mockImplementation((url, options) => {
    if (url === '/api/auth/me') return Promise.resolve({ data: { user: { id: 1, perfil: 'ADMIN' } } });
    if (url === '/api/associados') return Promise.resolve({ data: [{
      id: 1, nome: rows[0].nome, inscricao: '1234', ativo: true, saldo: 0, recebeCredito: true,
    }] });
    if (url === '/api/sessoes' || url === '/api/categorias') return Promise.resolve({ data: [] });
    return loadPreferences(url, options);
  });
  const open = (env) => act(async () => root.render(
    <AuthProvider>
      <ConfirmProvider>
        <GridPreferencesEnvironmentProvider value={env}><AssociadoPage /></GridPreferencesEnvironmentProvider>
      </ConfirmProvider>
    </AuthProvider>,
  ));
  await open(environment('1'));
  expect(container.textContent).toContain(rows[0].nome);
  expect(axios.get).toHaveBeenCalledWith('/api/grid-preferences/associados', expect.any(Object));
  const initialWidth = width('Nome');
  await act(async () => separator('Nome').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })));
  await tick(1000);
  await act(async () => root.render(null));
  await open(environment('1'));
  expect(width('Nome')).toBe(initialWidth + 10);
  expect(axios.put).toHaveBeenCalledTimes(1);
});
