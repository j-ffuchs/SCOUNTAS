import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import axios from 'axios';
import AcessoMenusPage from './AcessoMenusPage';

jest.mock('axios', () => ({ defaults: {}, get: jest.fn(), put: jest.fn() }));
jest.mock('shared/components/3TonDataGrid', () => ({
  ThreeTonDataGridWithSearch: ({ rows, canEditCell, onEditCommit }) => rows.map((row) => (
    <label key={row.id}>
      <input type="checkbox" disabled={!canEditCell(row, 'permitido')} checked={row.permitido}
        onChange={(event) => onEditCommit({ rowId: row.id, changes: { permitido: event.target.checked } })} />
      {row.label}
    </label>
  )),
}));

const associados = [
  { id: 21, usuarioId: 6, nome: 'Diretor Financeiro', inscricao: '123', categoria: 'Dirigente', categoriaId: 4 },
  { id: 22, usuarioId: null, nome: 'Diretora de Métodos', inscricao: '456', categoria: 'Dirigente', categoriaId: 4 },
  { id: 23, nome: 'Assistente', inscricao: '789', categoria: 'Assistente', categoriaId: 5 },
];
const alvos = { categorias: [{ id: 4, nome: 'Dirigente', somenteIndividual: true }, { id: 5, nome: 'Assistente' }], associados };
const menus = [
  { id: 'inicio', label: 'Início', permitido: true, fixo: true },
  { id: 'baixas', label: 'Baixa de créditos', permitido: false, fixo: false },
];
const acesso = { escopo: 'usuario', nome: 'Diretor Financeiro', personalizado: false, menus };

test('Filtra Dirigentes, identifica conta ausente, carrega e salva pelo ID da conta', async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  axios.get.mockImplementation((url) => Promise.resolve({ data: url.endsWith('/alvos') ? alvos : acesso }));
  axios.put.mockRejectedValueOnce({ response: { data: { message: 'Falha simulada ao salvar.' } } });
  axios.put.mockImplementationOnce((_, payload) => Promise.resolve({
    data: { ...acesso, personalizado: true, menus: menus.map((row, index) => ({ ...row, ...payload.menus[index] })) },
  }));
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const button = (text) => [...container.querySelectorAll('button')].find((element) => element.textContent === text);

  try {
    await act(async () => root.render(<AcessoMenusPage />));
    const categoria = [...container.querySelectorAll('[role="combobox"]')][1];
    categoria.getBoundingClientRect = () => ({ top: 10, bottom: 50, left: 10, right: 100, width: 90, height: 40 });
    await act(async () => categoria.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 })));
    await act(async () => document.querySelector('[role="option"][data-value="4"]').click());

    const busca = container.querySelector('input[role="combobox"]');
    await act(async () => busca.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 })));
    const opcoes = [...document.querySelectorAll('[role="option"]')];
    expect(opcoes.map((item) => item.textContent)).toEqual([
      'Diretor Financeiro · 123 · Dirigente', 'Diretora de Métodos · 456 · Dirigente · Sem conta de acesso',
    ]);
    expect(opcoes[1].getAttribute('aria-disabled')).toBe('true');
    await act(async () => opcoes[0].click());
    expect(axios.get).toHaveBeenLastCalledWith('/api/menus/acesso', expect.objectContaining({
      params: { escopo: 'usuario', usuarioId: 6 },
    }));
    const [inicio, baixas] = container.querySelectorAll('input[type="checkbox"]');
    expect(inicio.disabled).toBe(true);
    expect(button('Salvar acesso').disabled).toBe(true);
    await act(async () => baixas.click());
    expect(container.textContent).toContain('Alterações pendentes');
    await act(async () => button('Salvar acesso').click());
    expect(container.textContent).toContain('Falha simulada ao salvar.');
    await act(async () => button('Salvar acesso').click());
    expect(axios.put).toHaveBeenLastCalledWith('/api/menus/acesso', {
      escopo: 'usuario', usuarioId: 6,
      menus: [{ id: 'inicio', permitido: true }, { id: 'baixas', permitido: true }],
    });
    expect(container.textContent).toContain('Acesso salvo.');
    expect(button('Salvar acesso').disabled).toBe(true);
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});
