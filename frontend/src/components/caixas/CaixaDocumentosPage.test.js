import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { TextEncoder } from 'util';
import axios from 'axios';
import { ConfirmProvider } from '../ui/ConfirmProvider';

global.TextEncoder ??= TextEncoder;
const { MemoryRouter } = require('react-router');
const CaixaDocumentosPage = require('./CaixaDocumentosPage').default;

jest.mock('axios', () => ({ defaults: {}, get: jest.fn(), delete: jest.fn() }));
jest.mock('react-router-dom', () => jest.requireActual('react-router'));
jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ user: { perfil: 'RESPONSAVEL' } }) }));
jest.mock('../ui/PageShell', () => ({ children }) => children);
jest.mock('shared/components/3TonDataGrid', () => {
  const { ThreeTonDataGrid, ThreeTonDataGridWithSearch } = jest.requireActual('shared/components/3TonDataGrid');
  return { ThreeTonDataGrid, ThreeTonDataGridWithSearch: (props) => <ThreeTonDataGridWithSearch {...props}
    virtualization={false} persistPreferences={false} /> };
});

const base = { secaoId: 1, secao: 'Fênix', ramoId: 2, ramo: 'Escoteiro', autorId: 3,
  autor: 'Chefia', situacao: 'ABERTA', dados: { modalidade: 'ADIANTAMENTO' }, valor: 1000 };
const documentos = [
  { ...base, id: 1, numero: 1, finalidade: 'Materiais da seção', competencia: '2026-12-18' },
  { ...base, id: 2, numero: 2, finalidade: 'Transporte do acampamento', competencia: '2026-12-11', atividadeId: 10, atividade: 'Acampamento' },
  { ...base, id: 3, numero: 3, finalidade: 'Alimentação do acampamento', competencia: '2026-12-22', atividadeId: 10, atividade: 'Acampamento' },
];

let container;
let root;

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    top: 20, left: 20, right: 820, bottom: 60, width: 800, height: 40,
  });
  axios.get.mockImplementation(async (url) => ({ data: url.includes('/opcoes') ? { caixas: [{ id: 1 }] } : documentos }));
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  axios.get.mockReset();
  axios.delete.mockReset();
  jest.restoreAllMocks();
  delete global.IS_REACT_ACT_ENVIRONMENT;
});

const barra = () => container.querySelector('[role="toolbar"]');
const dialogo = () => document.querySelector('[role="dialog"]');
const botao = (nome, escopo) => [...escopo.querySelectorAll('button')]
  .find((elemento) => (elemento.getAttribute('aria-label') || elemento.textContent) === nome);
const clicar = (elemento) => act(async () => elemento.click());
const finalidades = () => [...container.querySelectorAll('[role="gridcell"]')]
  .map((celula) => celula.textContent).filter((texto) => documentos.some((doc) => doc.finalidade === texto));
const datas = () => [...dialogo().querySelectorAll('input[type="date"]')];

async function preencherData(campo, valor) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(campo, valor);
    campo.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

test.each([false, true])('aplica e limpa os filtros da barra de solicitações (financeiro=%s)', async (financeiro) => {
  const montarPagina = async () => {
    root.render(<MemoryRouter><CaixaDocumentosPage tipo="SOLICITACAO" financeiro={financeiro} /></MemoryRouter>);
  };
  await act(montarPagina);

  const abrir = botao('Filtros', barra());
  const limpar = () => botao('Limpar filtros', barra());
  const todas = documentos.map((doc) => doc.finalidade);
  expect(dialogo()).toBeNull();
  expect(container.querySelector('input[type="date"]')).toBeNull();
  expect(barra().querySelector('button')).toBe(abrir);
  expect(limpar()).toBeUndefined();
  expect(finalidades()).toEqual(todas);

  await clicar(abrir);
  expect(abrir.getAttribute('aria-controls')).toBe(dialogo().id);
  const seletores = [...dialogo().querySelectorAll('[role="combobox"]')];
  expect(seletores).toHaveLength(7);
  expect(datas()).toHaveLength(2);
  const origem = seletores.find((campo) => document.getElementById(campo.getAttribute('aria-labelledby'))?.textContent === 'Origem');
  await act(async () => origem.dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true })));
  await clicar([...document.querySelectorAll('[role="option"]')].find((opcao) => opcao.textContent === 'Vinculada à atividade'));
  await preencherData(datas()[0], '2026-12-15');
  expect(finalidades()).toEqual(todas);
  await clicar(botao('Aplicar', dialogo()));
  expect(dialogo()).toBeNull();
  expect(finalidades()).toEqual([documentos[2].finalidade]);
  expect(abrir.textContent).toBe('Filtros (2)');
  expect(abrir.nextElementSibling.querySelector('button')).toBe(limpar());

  await clicar(abrir);
  expect(datas()[0].value).toBe('2026-12-15');
  await preencherData(datas()[1], '2026-12-14');
  expect(botao('Aplicar', dialogo()).disabled).toBe(true);
  await clicar(botao('Cancelar', dialogo()));
  expect(finalidades()).toEqual([documentos[2].finalidade]);

  await clicar(limpar());
  expect(limpar()).toBeUndefined();
  expect(abrir.textContent).toBe('Filtros');
  expect(finalidades()).toEqual(todas);
  await clicar(abrir);
  expect(datas().map((campo) => campo.value)).toEqual(['', '']);
  expect(dialogo().querySelectorAll('[role="combobox"]')[6].textContent).toBe('Todas as opções');
}, 15000);

test.each([false, true])('Consulta anexos e exige confirmação para a exclusão autorizada (rascunho editável=%s)', async (editavel) => {
  const endpoint = '/api/caixas/solicitacoes/doc';
  const anexo = { id: 14, nome: 'proposta.pdf', tipo: 'application/pdf', tamanho: 500 };
  const blob = new Blob(['%PDF-1.4'], { type: anexo.tipo });
  const documento = { ...base, tipo: 'SOLICITACAO', id: 'doc', competencia: '2026-12-01', situacao: editavel ? 'RASCUNHO' : 'CANCELADA',
    finalidade: 'Teste', itens: [], anexos: [anexo], historico: [], podeAnexar: editavel, podeExcluirAnexo: editavel };
  axios.get.mockImplementation(async (url) => ({ data: {
    [endpoint]: documento, [endpoint + '/anexos/14']: blob, '/api/caixas/solicitacoes/opcoes': { caixas: [{ id: 1 }] },
  }[url] ?? [] }));
  const criarUrl = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
  const revogarUrl = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: jest.fn(() => 'blob:teste') });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: jest.fn() });
  try {
    await act(async () => root.render(<ConfirmProvider><MemoryRouter initialEntries={['/?documento=doc']}>
      <CaixaDocumentosPage tipo="SOLICITACAO" />
    </MemoryRouter></ConfirmProvider>));
    await clicar([...dialogo().querySelectorAll('[role="tab"]')].find((tab) => tab.textContent === 'Comprovantes'));
    await clicar([...dialogo().querySelectorAll('[role="gridcell"]')].find((cell) => cell.textContent === anexo.nome));
    await clicar(botao('Visualizar', dialogo()));
    expect(document.querySelector('iframe').getAttribute('src')).toBe('blob:teste');
    expect(axios.get).toHaveBeenCalledWith(endpoint + '/anexos/14', { responseType: 'blob' });
    await clicar(botao('Fechar', [...document.querySelectorAll('[role="dialog"]')].at(-1)));
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:teste');
    expect(Boolean(botao('Baixar', dialogo()))).toBe(true);
    expect(Boolean(botao('Anexar arquivos', dialogo()))).toBe(editavel);
    expect(Boolean(botao('Excluir anexo', dialogo()))).toBe(editavel);
    if (editavel) {
      await clicar(botao('Excluir anexo', dialogo()));
      const confirmacao = () => document.querySelector('[role="alertdialog"]');
      await clicar(botao('Cancelar', confirmacao()));
      expect(axios.delete).not.toHaveBeenCalled();
      await clicar(botao('Excluir anexo', dialogo()));
      await clicar(botao('Excluir', confirmacao()));
      expect(axios.delete).toHaveBeenCalledWith(endpoint + '/anexos/14');
      expect(dialogo().textContent).toContain('Nenhum arquivo anexado.');
    }
  } finally {
    if (criarUrl) Object.defineProperty(URL, 'createObjectURL', criarUrl);
    else delete URL.createObjectURL;
    if (revogarUrl) Object.defineProperty(URL, 'revokeObjectURL', revogarUrl);
    else delete URL.revokeObjectURL;
  }
}, 15000);
