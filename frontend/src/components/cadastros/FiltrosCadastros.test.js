import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import axios from 'axios';
import { AtividadePage } from './CadastroPages';
import SolicitacaoPage from './SolicitacaoPage';
import UsuariosPage from './UsuariosPage';

jest.mock('axios', () => ({ defaults: {}, get: jest.fn() }));
jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ user: { perfil: 'ADMIN' } }) }));
jest.mock('../ui/ConfirmProvider', () => ({ useConfirm: () => jest.fn() }));
jest.mock('shared/components/3TonDataGrid', () => {
  const { GridAdditionalFilterActions } = jest.requireActual('shared/components/3TonDataGrid/components/GridAdditionalFilterActions');
  return { ThreeTonDataGridWithSearch: ({ rows, additionalFilters }) => <>
    <GridAdditionalFilterActions filters={additionalFilters} canChange={() => true} resetPage={() => {}} />
    {rows.map(({ id }) => <div key={id} data-row-id={id} />)}
  </> };
});

let container;
let root;

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  axios.get.mockReset();
  delete global.IS_REACT_ACT_ENVIRONMENT;
});

async function selecionar(rotulo, valor) {
  const campo = [...document.querySelectorAll('[role="dialog"] [role="combobox"]')].find((element) =>
    document.getElementById(element.getAttribute('aria-labelledby'))?.textContent === rotulo);
  expect(campo).toBeTruthy();
  campo.getBoundingClientRect = () => ({ top: 10, bottom: 50, left: 10, right: 100, width: 90, height: 40 });
  await act(async () => campo.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 })));
  const opcoes = document.getElementById(campo.getAttribute('aria-controls'));
  const opcao = opcoes?.querySelector(`[role="option"][data-value="${valor}"]`);
  expect(opcao).toBeTruthy();
  await act(async () => opcao.click());
}

const ids = () => Array.from(container.querySelectorAll('[data-row-id]'), (row) => Number(row.dataset.rowId));
const abrirFiltros = () => act(async () => [...container.querySelectorAll('button')].find((botao) => botao.textContent === 'Filtros').click());

test('Filtra atividades pela situação cadastrada e pelo status calculado', async () => {
  const futura = { sessaoId: 1, situacao: 'ABERTA', dataIni: '2099-01-01', dataFin: '2099-01-02' };
  const atividades = [
    { ...futura, id: 1 },
    { ...futura, id: 2, dataIni: '2000-01-01', dataFin: '2000-01-02' },
    { ...futura, id: 3, situacao: 'CANCELADA' },
  ];
  axios.get.mockImplementation(async (url) => ({ data: url === '/api/atividades' ? atividades : [] }));
  await act(async () => root.render(<AtividadePage />));
  expect(ids()).toEqual([1, 2, 3]);
  await abrirFiltros();
  await selecionar('Situação', 'ABERTA');
  expect(ids()).toEqual([1, 2]);
  await selecionar('Status', 'ENCERRADA');
  expect(ids()).toEqual([2]);
  await selecionar('Ano', '2099');
  expect(ids()).toEqual([]);
  await selecionar('Status', 'PROGRAMADA');
  expect(ids()).toEqual([1]);
});

test('Combina os cinco filtros das solicitações pela data do documento e pelos vínculos', async () => {
  const doc = {
    sessaoId: 10, sessaoNome: 'Fênix', atividadeId: 20, atividadeDescricao: 'Acampamento',
    situacao: 'ABERTA', data: '2026-12-01',
  };
  const docs = [
    { ...doc, id: 1 },
    { ...doc, id: 2, sessaoId: 11, sessaoNome: 'Lobo', atividadeId: 22 },
    { ...doc, id: 3, atividadeId: 21 },
    { ...doc, id: 4, situacao: 'CANCELADA' },
    { ...doc, id: 5, data: '2026-11-30', dataBaixa: '2026-12-10' },
    { ...doc, id: 6, data: '2025-12-01' },
  ];
  axios.get.mockImplementation(async (url) => ({
    data: url === '/api/solicitacoes' ? docs : url === '/api/solicitacoes/opcoes' ? {
      secoes: [{ id: 10, nome: 'Fênix' }, { id: 11, nome: 'Lobo' }],
    } : [],
  }));
  await act(async () => root.render(<SolicitacaoPage />));
  await abrirFiltros();
  await selecionar('Seção', '10');
  expect(ids()).toEqual([1, 3, 4, 5, 6]);
  await selecionar('Atividade', '20');
  expect(ids()).toEqual([1, 4, 5, 6]);
  await selecionar('Situação', 'ABERTA');
  expect(ids()).toEqual([1, 5, 6]);
  await selecionar('Mês', '12');
  expect(ids()).toEqual([1, 6]);
  await selecionar('Ano', '2026');
  expect(ids()).toEqual([1]);
});

test('Combina o perfil exibido com o estado ativo dos usuários', async () => {
  const associado = { perfil: 'ASSOCIADO', perfilLabel: 'Associado', categoria: 'Dirigente' };
  axios.get.mockResolvedValue({ data: [
    { ...associado, id: 1, ativo: true },
    { ...associado, id: 2, ativo: false },
    { id: 3, perfil: 'ADMIN', perfilLabel: 'Administrador', ativo: true },
  ] });
  await act(async () => root.render(<UsuariosPage />));
  await abrirFiltros();
  await selecionar('Perfil', 'Dirigente');
  expect(ids()).toEqual([1, 2]);
  await selecionar('Ativo', 'nao');
  expect(ids()).toEqual([2]);
  await selecionar('Ativo', 'sim');
  expect(ids()).toEqual([1]);
  await selecionar('Perfil', 'Administrador');
  expect(ids()).toEqual([3]);
});
