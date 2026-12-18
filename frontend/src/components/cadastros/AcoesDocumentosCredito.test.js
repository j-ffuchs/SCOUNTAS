import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { TextEncoder } from 'util';
import axios from 'axios';

global.TextEncoder ??= TextEncoder;
const { default: SolicitacaoPage } = require('./SolicitacaoPage');
const { default: BaixaPage } = require('./BaixaPage');

jest.mock('axios', () => ({ defaults: {}, get: jest.fn(), delete: jest.fn(), post: jest.fn() }));
jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ user: mockUser }) }));
jest.mock('../ui/PageShell', () => ({ children }) => children);
jest.mock('../ui/ConfirmProvider', () => ({ useConfirm: () => mockConfirm }));

const solicitacoes = '/api/solicitacoes';
const baixas = '/api/baixas/solicitacoes';
const acoes = ['Consultar detalhes', 'Alterar', 'Excluir', 'Autorizar solicitação', 'Realizar baixa', 'Mais ações'];
const abas = [
  ['Pendente de autorização', 'ABERTA', 1], ['Autorizadas', 'AUTORIZADA', 2],
  ['Baixas realizadas', 'BAIXADA', 3], ['Estornadas', 'ESTORNADA', 4], ['Canceladas', 'CANCELADA', 5],
];
const criarDoc = (id, situacao, chefeId = 7) => ({
  id, situacao, chefeId, chefeNome: 'Chefe', atividadeDescricao: 'Acampamento', data: '2026-11-23',
  quantidade: 1, valor: 20, itens: [{ id: 1, associadoId: 10, nome: 'Ana', valor: 20, usos: [] }],
  ...(situacao === 'BAIXADA' || situacao === 'ESTORNADA' ? { baixaId: 21, dataBaixa: '2026-11-24' } : {}),
});

let root;
let container;
let mockUser;
const mockConfirm = jest.fn();
const grid = () => container.querySelector('[role="grid"]');
const dialog = () => document.querySelector('[role="dialog"]');
const button = (name, scope = document) => [...scope.querySelectorAll('button')]
  .find((el) => (el.getAttribute('aria-label') || el.textContent.trim()) === name);
const barra = (name) => button(name, container.querySelector('[role="toolbar"]'));
const acoesDaBarra = () => acoes.filter((name) => barra(name));
const menuItem = (name) => [...document.querySelectorAll('[role="menuitem"]')].find((el) => el.textContent.trim() === name);
const codigo = (id) => [...grid().querySelectorAll('[role="gridcell"][aria-colindex="1"]')]
  .find((el) => el.textContent === String(id));
const click = (element) => act(async () => element.click());
const key = (value) => act(async () => grid().dispatchEvent(new KeyboardEvent('keydown', { key: value, bubbles: true })));
const popup = (id) => act(async () => codigo(id).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 40, clientY: 40 })));
const render = (Page) => act(async () => root.render(<Page />));
const ok = (data) => Promise.resolve({ data });

test('A consulta do aviso preserva a pesquisa que oculta o documento', async () => {
  const doc = criarDoc(1, 'AUTORIZADA');
  axios.get.mockImplementation((url) => ok(url === solicitacoes ? [doc] : url.endsWith('/1') ? doc : []));
  await render(SolicitacaoPage);
  const pesquisa = container.querySelector('input[aria-label="Pesquisar solicitações"]');
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(pesquisa, 'inexistente');
    pesquisa.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => pesquisa.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
  expect(codigo(1)).toBeUndefined();
  await act(async () => root.render(<SolicitacaoPage consultaId={1} navegacao="filtro" />));
  expect(dialog().textContent).toContain('Solicitação: 1');
  await click(button('Fechar', dialog()));
  expect(codigo(1)).toBeUndefined();
  expect(container.textContent).toContain('inexistente');
});

test('O aviso abre um documento da primeira página mantendo a segunda página selecionada', async () => {
  const docs = Array.from({ length: 51 }, (_, i) => criarDoc(i + 1, 'AUTORIZADA'));
  axios.get.mockImplementation((url) => ok(url === solicitacoes ? docs : url === solicitacoes + '/1' ? docs[0] : []));
  await render(SolicitacaoPage);
  await click(button('Go to next page'));
  expect(codigo(1)).toBeUndefined();
  await act(async () => root.render(<SolicitacaoPage consultaId={1} navegacao="historico" />));
  expect(dialog().textContent).toContain('Solicitação: 1');
  await click(button('Fechar', dialog()));
  expect(codigo(51)).toBeTruthy();
  expect(codigo(1)).toBeUndefined();
});

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  mockUser = { perfil: 'ADMIN' };
  mockConfirm.mockReset().mockResolvedValue(true);
  axios.get.mockReset().mockResolvedValue({ data: [] });
  axios.post.mockReset().mockResolvedValue({ data: {} });
  axios.delete.mockReset().mockResolvedValue({});
  jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    top: 20, left: 20, right: 120, bottom: 60, width: 100, height: 40,
  });
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  jest.restoreAllMocks();
  delete global.IS_REACT_ACT_ENVIRONMENT;
});

test('Solicitação acompanha a situação em foco e usa a mesma consulta na barra, popup e Enter', async () => {
  const docs = ['ABERTA', 'AUTORIZADA', 'REJEITADA', 'BAIXADA', 'CANCELADA', 'ESTORNADA']
    .map((situacao, index) => criarDoc(index + 1, situacao));
  axios.get.mockImplementation((url) => ok(url === solicitacoes ? docs : docs.find((doc) => url === `${solicitacoes}/${doc.id}`) ?? []));
  await render(SolicitacaoPage);
  expect(acoesDaBarra()).toEqual(['Consultar detalhes', 'Alterar', 'Excluir']);
  const [primeira, segunda, terceira] = container.querySelectorAll('[role="toolbar"] button');
  expect(primeira).toBe(barra('Filtros'));
  expect(segunda).toBe(barra('Nova solicitação'));
  expect(segunda.disabled).toBe(true);
  expect(terceira).toBe(barra('Alterar'));
  for (const doc of docs.slice(1)) {
    await click(codigo(doc.id));
    expect(acoesDaBarra()).toEqual(['Consultar detalhes']);
  }
  await key('ArrowUp');
  await click(barra('Consultar detalhes'));
  expect(dialog().textContent).toContain('Consultar solicitação');
  await click(button('Fechar', dialog()));
  await popup(5);
  expect(menuItem('Alterar')).toBeUndefined();
  await click(menuItem('Consultar detalhes'));
  await click(button('Fechar', dialog()));
  await key('Enter');
  expect(axios.get.mock.calls.filter(([url]) => url === `${solicitacoes}/5`)).toHaveLength(3);
});

test('Solicitação mantém a edição, a confirmação de exclusão e a recarga vinculadas ao documento ativo', async () => {
  const original = criarDoc(1, 'ABERTA');
  const seguinte = criarDoc(2, 'AUTORIZADA');
  const contexto = { chefe: { id: 7 }, atividades: [], associados: [] };
  let docs = [original, seguinte];
  axios.get.mockImplementation((url) => ok(url === solicitacoes ? docs
    : url === `${solicitacoes}/1` ? original : url === `${solicitacoes}/contexto` ? contexto : []));
  await render(SolicitacaoPage);
  await click(barra('Alterar'));
  expect(dialog().textContent).toContain('Editar solicitação');
  await click(button('Cancelar', dialog()));
  await popup(1);
  await click(menuItem('Excluir'));
  expect(mockConfirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Excluir solicitação 1' }));
  expect(axios.delete).toHaveBeenCalledWith(`${solicitacoes}/1`, { params: { formato: 'documento' } });
  docs = [seguinte];
  await click(barra('Excluir'));
  expect(acoesDaBarra()).toEqual(['Consultar detalhes']);
  expect(axios.delete.mock.calls).toHaveLength(2);
});

test('Solicitação mantém consulta no acesso por ramo e restringe o chefe ao seu documento', async () => {
  mockUser = { perfil: 'ASSOCIADO', categoria: 'Dirigente', menus: ['solicitacoes-ramo'] };
  const docs = [criarDoc(1, 'ABERTA'), criarDoc(2, 'ABERTA', 8)].map((doc) => ({ ...doc, sessaoId: 10 }));
  axios.get.mockImplementation((url) => ok(url === solicitacoes ? docs : url === `${solicitacoes}/1` ? docs[0] : []));
  await render(SolicitacaoPage);
  expect(acoesDaBarra()).toEqual(['Consultar detalhes']);
  await popup(1);
  expect(menuItem('Excluir')).toBeUndefined();
  await click(menuItem('Consultar detalhes'));
  await click(button('Fechar', dialog()));
  mockUser = {
    perfil: 'ASSOCIADO', categoria: 'Chefe de Seção', associadoId: 7, menus: ['solicitacoes'],
    escopoAcesso: { valido: true, podeSelecionar: false, ramoId: 1, ramoNome: 'Escoteiro', secaoId: 10, secaoNome: 'Fênix' },
  };
  await render(SolicitacaoPage);
  await click(barra('Filtros'));
  const secao = dialog().querySelector('[aria-label="Seção definido pelo vínculo"] [role="combobox"]');
  expect(secao?.getAttribute('aria-disabled')).toBe('true');
  expect(secao.textContent).toBe('Fênix');
  await click(button('Fechar', dialog()));
  expect(acoesDaBarra()).toEqual(['Consultar detalhes', 'Alterar', 'Excluir']);
  await click(codigo(2));
  expect(acoesDaBarra()).toEqual([]);
  await key('Enter');
  expect(axios.get.mock.calls.some(([url]) => url === `${solicitacoes}/2`)).toBe(false);
});

test('Solicitação atualiza o catálogo quando a edição encontra um documento já autorizado', async () => {
  const aberta = criarDoc(1, 'ABERTA');
  const autorizada = criarDoc(1, 'AUTORIZADA');
  let atual = aberta;
  axios.get.mockImplementation((url) => ok(url === solicitacoes ? [atual] : url === `${solicitacoes}/1` ? autorizada : []));
  await render(SolicitacaoPage);
  expect(barra('Alterar').disabled).toBe(false);
  atual = autorizada;
  await click(barra('Alterar'));
  expect(dialog()).toBeNull();
  expect(acoesDaBarra()).toEqual(['Consultar detalhes']);
});

test('Baixa monta o catálogo por aba e situação, mantendo Enter como consulta', async () => {
  const docs = abas.map(([, situacao, id]) => criarDoc(id, situacao));
  axios.get.mockImplementation((url, config) => ok(url === baixas
    ? docs.filter((doc) => doc.situacao === config.params.situacao)
    : docs.find((doc) => url === `${baixas}/${doc.id}`) ?? []));
  await render(BaixaPage);
  for (const [label, situacao, id] of abas) {
    if (id !== 1) await click(button(label));
    const operacao = situacao === 'ABERTA' ? 'Autorizar solicitação' : situacao === 'AUTORIZADA' ? 'Realizar baixa' : null;
    const secundaria = situacao === 'ABERTA' ? 'Rejeitar solicitação' : 'Cancelar solicitação';
    expect(acoesDaBarra()).toEqual(operacao ? ['Consultar detalhes', operacao, 'Mais ações'] : ['Consultar detalhes']);
    if (operacao) {
      await click(barra('Mais ações'));
      await click(menuItem(secundaria));
      expect(dialog().textContent).toContain(secundaria);
      await click(button('Cancelar', dialog()));
    }
    await popup(id);
    expect(Boolean(menuItem('Autorizar solicitação'))).toBe(situacao === 'ABERTA');
    expect(Boolean(menuItem('Realizar baixa'))).toBe(situacao === 'AUTORIZADA');
    if (operacao) expect(menuItem(secundaria)).toBeTruthy();
    await click(menuItem('Consultar detalhes'));
    expect(dialog().textContent).toContain('Detalhes da solicitação');
    if (situacao === 'BAIXADA') expect(button('Estornar baixa', dialog())).toBeTruthy();
    if (situacao === 'ESTORNADA') expect(button('Consultar recibos estornados', dialog())).toBeTruthy();
    await click(button('Fechar', dialog()));
  }
  await key('Enter');
  expect(dialog().textContent).toContain('Detalhes da solicitação');
  expect(axios.post).not.toHaveBeenCalled();
});

test('Baixa descarta detalhes de uma aba antiga e bloqueia operações quando a situação real muda', async () => {
  let finalizar;
  const detalhe = new Promise((resolve) => { finalizar = resolve; });
  let detalheSignal;
  axios.get.mockImplementation((url, config) => {
    if (url === baixas) return ok(config.params.situacao === 'ABERTA' ? [criarDoc(1, 'ABERTA')] : [criarDoc(2, 'AUTORIZADA')]);
    if (url === `${baixas}/1`) {
      detalheSignal = config.signal;
      return detalhe;
    }
    return ok(url === `${baixas}/2` ? criarDoc(2, 'BAIXADA') : []);
  });
  await render(BaixaPage);
  await click(barra('Autorizar solicitação'));
  await click(button('Autorizadas'));
  expect(detalheSignal.aborted).toBe(true);
  expect(barra('Autorizar solicitação')).toBeUndefined();
  await act(async () => finalizar({ data: criarDoc(1, 'ABERTA') }));
  expect(dialog()).toBeNull();
  await click(barra('Realizar baixa'));
  expect(dialog()).toBeNull();
  expect(container.textContent).toContain('A situação mudou');
  expect(axios.post).not.toHaveBeenCalled();
});

test('Baixa invalida o registro ativo durante o filtro e consulta o novo resultado', async () => {
  let finalizar;
  const novaLista = new Promise((resolve) => { finalizar = resolve; });
  const primeiro = criarDoc(1, 'ABERTA');
  const segundo = criarDoc(6, 'ABERTA');
  axios.get.mockImplementation((url, config) => {
    if (url === baixas) return config.params.de ? novaLista : ok([primeiro]);
    return ok(url === `${baixas}/6` ? segundo : []);
  });
  await render(BaixaPage);
  await click(barra('Filtros'));
  const input = dialog().querySelector('input[type="date"]');
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '2026-11-25');
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await click(button('Fechar', dialog()));
  expect(axios.get).toHaveBeenCalledWith(baixas, expect.objectContaining({
    params: expect.objectContaining({ de: '2026-11-25' }),
  }));
  expect(barra('Consultar detalhes').disabled).toBe(true);
  expect(codigo(1)).toBeUndefined();
  await key('Enter');
  expect(axios.get.mock.calls.some(([url]) => url === `${baixas}/1`)).toBe(false);
  await act(async () => finalizar({ data: [segundo] }));
  await click(barra('Consultar detalhes'));
  expect(axios.get.mock.calls.some(([url]) => url === `${baixas}/6`)).toBe(true);
});

test.each([
  ['Solicitação', SolicitacaoPage, solicitacoes, 'AUTORIZADA'],
  ['Baixa', BaixaPage, baixas, 'ABERTA'],
])('%s consulta o registro da página atual', async (_nome, Page, rota, situacaoFinal) => {
  const ultimo = criarDoc(51, situacaoFinal);
  const docs = [...Array.from({ length: 50 }, (_, index) => criarDoc(index + 1, 'ABERTA')), ultimo];
  axios.get.mockImplementation((url) => ok(url === rota ? docs : url === `${rota}/51` ? ultimo : []));
  await render(Page);
  await click(codigo(1));
  await click(button('Go to next page'));
  expect(codigo(1)).toBeUndefined();
  if (Page === SolicitacaoPage) expect(acoesDaBarra()).toEqual(['Consultar detalhes']);
  await click(barra('Consultar detalhes'));
  expect(axios.get.mock.calls.some(([url]) => url === `${rota}/51`)).toBe(true);
  expect(axios.get.mock.calls.some(([url]) => url === `${rota}/1`)).toBe(false);
});

test.each([SolicitacaoPage, BaixaPage])('Sem o menu autorizado, %p não carrega documentos nem apresenta ações protegidas', async (Page) => {
  mockUser = { perfil: 'ASSOCIADO', categoria: 'Dirigente', menus: [] };
  await render(Page);
  expect(acoesDaBarra()).toEqual([]);
  expect(axios.get).not.toHaveBeenCalled();
  await key('Enter');
  expect(dialog()).toBeNull();
});
