import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { TextEncoder } from 'util';

global.TextEncoder ??= TextEncoder;
const { ThreeTonDataGrid } = require('./index');

const ana = { id: 1, nome: 'Ana' };
const bruno = { id: 2, nome: 'Bruno' };
const rows = [ana, bruno];
const columns = [{ id: 'nome', header: 'Nome', accessor: 'nome', width: 150 }];
const getRowId = (row) => row.id;
let container;
let root;

const button = (name, scope = document) => [...scope.querySelectorAll('button')]
  .find((el) => (el.getAttribute('aria-label') || el.textContent.trim()) === name);
const toolbarButton = (name) => button(name, container.querySelector('[role="toolbar"]'));
const cell = (text) => [...container.querySelectorAll('[role="gridcell"]')].find((el) => el.textContent === text);
const grid = () => container.querySelector('[role="grid"]');

const click = (element) => act(async () => element.click());
const key = (value) => act(async () => grid().dispatchEvent(new KeyboardEvent('keydown', { key: value, bubbles: true })));
const context = (element) => act(async () => element.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 40, clientY: 40 })));
const item = (text) => [...document.querySelectorAll('[role="menuitem"]')].find((el) => el.textContent.startsWith(text));
const confirmDelete = () => click(button('Excluir', document.querySelector('[role="alertdialog"]')));

function render(options = {}) {
  return act(async () => root.render(<ThreeTonDataGrid ariaLabel="Registros" getRowId={getRowId}
    rows={rows} columns={columns} virtualization={false} persistPreferences={false} {...options} />));
}

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    top: 20, left: 20, right: 120, bottom: 60, width: 100, height: 40,
  });
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  jest.restoreAllMocks();
  delete global.IS_REACT_ACT_ENVIRONMENT;
});

test('a barra, o popup e os atalhos atuam na linha correta e compartilham a exclusão com confirmação', async () => {
  const onAdd = jest.fn(), onEdit = jest.fn(), onDelete = jest.fn();
  await render({ onAdd, onEdit, onDelete });
  await click(toolbarButton('Incluir'));
  await key('Insert');
  expect(onAdd).toHaveBeenCalledTimes(2);

  await click(cell('Ana'));
  await click(toolbarButton('Alterar'));
  await click(cell('Bruno'));
  await click(toolbarButton('Alterar'));
  await key('ArrowUp');
  await click(toolbarButton('Alterar'));
  await context(cell('Bruno'));
  await click(item('Alterar'));
  await key('Enter');
  expect(onEdit.mock.calls).toEqual([[ana], [bruno], [ana], [bruno], [bruno]]);

  await click(toolbarButton('Excluir'));
  expect(onDelete).not.toHaveBeenCalled();
  await confirmDelete();
  await context(cell('Ana'));
  await click(item('Excluir'));
  await confirmDelete();
  await key('Delete');
  await confirmDelete();
  expect(onDelete.mock.calls).toEqual([[bruno], [ana], [ana]]);
});

test('permissão controla visibilidade e ausência de registro ou carregamento controla habilitação', async () => {
  const onEdit = jest.fn(), onDelete = jest.fn();
  await render({ rows: [], onEdit, onDelete });
  expect(toolbarButton('Alterar').disabled).toBe(true);
  expect(toolbarButton('Excluir').disabled).toBe(true);
  await render({ loading: true, onEdit, onDelete });
  expect(toolbarButton('Alterar').disabled).toBe(true);
  await render({ onEdit, onDelete, permissions: { canEdit: false, canDelete: false } });
  expect(toolbarButton('Alterar')).toBeUndefined();
  expect(toolbarButton('Excluir')).toBeUndefined();
  await context(cell('Ana'));
  expect(item('Alterar')).toBeUndefined();
  expect(item('Excluir')).toBeUndefined();
});

test('limpa os critérios adicionais na primeira página e mantém a pesquisa por tags', async () => {
  const { ThreeTonDataGridWithSearch } = require('./index');
  const data = [ana, bruno, { id: 3, nome: 'Ana Clara' }, { id: 4, nome: 'Ana Paula' }];
  function Grade() {
    const [filtrado, filtrar] = React.useState(true);
    return <ThreeTonDataGridWithSearch ariaLabel="Registros" getRowId={getRowId} columns={columns}
      rows={filtrado ? data.slice(2) : data} defaultPageSize={1} pageSizeOptions={[1]}
      virtualization={false} persistPreferences={false} onAdd={() => {}}
      additionalFilters={{ activeCount: Number(filtrado), onClear: () => filtrar(false),
        dialog: { title: 'Filtros de teste', content: <p>Critérios</p> } }} />;
  }
  await act(async () => root.render(<Grade />));
  expect(container.querySelector('[role="toolbar"] button')).toBe(toolbarButton('Filtros (1)'));
  await click(toolbarButton('Filtros (1)'));
  expect(document.querySelector('[role="dialog"]').textContent).toContain('Critérios');
  await click(button('Fechar', document.querySelector('[role="dialog"]')));
  const input = container.querySelector('input[aria-label="Pesquisa com tags"]');
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'Ana');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
  await click(button('Go to next page'));
  expect(cell('Ana Paula')).toBeTruthy();
  await click(toolbarButton('Limpar filtros'));
  expect(toolbarButton('Limpar filtros')).toBeUndefined();
  expect(document.activeElement).toBe(toolbarButton('Filtros'));
  expect(cell('Ana')).toBeTruthy();
  await click(button('Go to next page'));
  expect(cell('Ana Clara')).toBeTruthy();
  expect(cell('Bruno')).toBeUndefined();
});

test('revalida a exclusão pelo ID e usa os registros da página e do filtro atuais', async () => {
  const onEdit = jest.fn(), onDelete = jest.fn();
  const options = { onEdit, onDelete, pagination: true, defaultPageSize: 1, pageSizeOptions: [1] };
  await render(options);
  await click(toolbarButton('Excluir'));
  const updated = { ...ana, nome: 'Ana atualizada' };
  await render({ ...options, rows: [updated, bruno] });
  await confirmDelete();
  expect(onDelete.mock.calls).toEqual([[updated]]);

  await click(toolbarButton('Excluir'));
  await render({ ...options, rows: [bruno] });
  await confirmDelete();
  expect(onDelete).toHaveBeenCalledTimes(1);

  await render(options);
  await click(button('Go to next page'));
  await click(toolbarButton('Alterar'));
  expect(onEdit.mock.calls).toEqual([[bruno]]);
  await render({ ...options, searchTags: [{ tipo: 'T', operador: '=', valor: 'Ana' }] });
  await click(toolbarButton('Alterar'));
  expect(onEdit.mock.calls).toEqual([[bruno], [ana]]);
});

test('F2 continua editando a célula e as ações de manutenção aguardam a edição', async () => {
  const onEdit = jest.fn(), onDelete = jest.fn();
  await render({ onEdit, onDelete, onEditCommit: jest.fn(), editMode: 'cell',
    columns: [{ ...columns[0], editable: true }] });
  await key('F2');
  expect(grid().querySelector('[data-grid-cell-editor] input').value).toBe('Ana');
  expect(toolbarButton('Alterar').disabled).toBe(true);
  expect(toolbarButton('Excluir').disabled).toBe(true);
  expect(onEdit).not.toHaveBeenCalled();
  await key('Escape');
  expect(toolbarButton('Alterar').disabled).toBe(false);
});

test('ações customizadas reaproveitam o popup e podem ser direcionadas à barra ou a Mais ações', async () => {
  const consultar = jest.fn(), imprimir = jest.fn();
  await render({ rowActions: [
    { id: 'consultar', label: 'Consultar', tooltip: 'Consultar registro ativo', placement: 'toolbar', onExecute: consultar },
    { id: 'imprimir', label: 'Imprimir', placement: 'more', disabled: (row) => row.id === ana.id, onExecute: imprimir },
  ] });
  await click(toolbarButton('Consultar'));
  await click(toolbarButton('Mais ações'));
  expect(item('Imprimir').getAttribute('aria-disabled')).toBe('true');
  expect(item('Consultar')).toBeUndefined();
  await act(async () => item('Imprimir').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  await click(cell('Bruno'));
  await click(toolbarButton('Mais ações'));
  await click(item('Imprimir'));
  await context(cell('Bruno'));
  await click(item('Consultar'));
  expect(consultar.mock.calls).toEqual([[ana], [bruno]]);
  expect(imprimir.mock.calls).toEqual([[bruno]]);
  expect(toolbarButton('Mais opções do grid')).toBeDefined();
});

test('mantém o menu de coluna, a ordenação, o agrupamento e os controles de exportação com manutenção ativa', async () => {
  await render({ onEdit: jest.fn(), onDelete: jest.fn() });
  await click(button('Menu da coluna Nome'));
  await click(item('Ordenar decrescente'));
  expect([...grid().querySelectorAll('[role="gridcell"]')].map((el) => el.textContent)).toEqual(['Bruno', 'Ana']);

  await click(toolbarButton('Agrupar colunas'));
  await click(document.querySelector('[role="dialog"] input[aria-label="Nome"]'));
  await click(button('Fechar', document.querySelector('[role="dialog"]')));
  expect(grid().querySelector('[aria-expanded]')).toBeTruthy();

  await click(toolbarButton('Exportar'));
  const exportDialog = [...document.querySelectorAll('[role="dialog"]')].find((el) => el.textContent.includes('Exportar dados'));
  expect(exportDialog.textContent).toContain('CSV (Excel)');
  expect(button('Exportar', exportDialog).disabled).toBe(false);
});
