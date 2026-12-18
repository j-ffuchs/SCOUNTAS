import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { webcrypto } from 'node:crypto';
import axios from 'axios';
import SolicitacaoPage from './SolicitacaoPage';
import BaixaPage from './BaixaPage';
import { formatCurrency } from '../ui/format';

jest.mock('axios', () => ({ defaults: {}, get: jest.fn(), post: jest.fn(), put: jest.fn() }));
jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ user: { perfil: 'ADMIN' } }) }));
jest.mock('../ui/PageShell', () => ({ children }) => children);
jest.mock('../ui/ConfirmProvider', () => ({ useConfirm: () => jest.fn().mockResolvedValue(true) }));
jest.mock('shared/components/3TonDataGrid', () => ({
  ThreeTonDataGridWithSearch: ({ ariaLabel, rows, onEditCommit, rowActions = [], toolbarStart }) => (
    <section aria-label={ariaLabel}>
      {toolbarStart}
      {rows.map((row) => (
        <div key={row.id}>
          {onEditCommit ? (
            <>
              <button type="button" onClick={() => onEditCommit({ rowId: row.id, changes: { valor: row.id === 1 ? 32 : 23 } })}>Valor de {row.nome}</button>
              <button type="button" onClick={() => onEditCommit({ rowId: row.id, changes: { valor: '' } })}>Limpar {row.nome}</button>
            </>
          ) : rowActions.filter((action) => !action.visible || action.visible(row))
            .map((action) => <button key={action.id} onClick={() => action.onExecute(row)}>{action.label} {row.id}</button>)}
        </div>
      ))}
    </section>
  ),
}));

const chefe = { id: 4, nome: 'Chefe teste', sessaoNome: 'Fênix' };
const atividade = { id: 3, descricao: 'Acampamento', custo: 50 };
const associados = [
  { id: 1, nome: 'Ana', inscricao: '100', saldo: 80, atividadesSolicitadas: [] },
  { id: 2, nome: 'Bia', inscricao: '200', saldo: 70, atividadesSolicitadas: [] },
];
const doc = {
  id: 9, chefeId: 4, chefeNome: chefe.nome, atividadeId: 3, atividadeDescricao: atividade.descricao,
  data: '2026-11-23', situacao: 'AUTORIZADA', quantidade: 2, valor: 55,
  itens: [{ id: 11, associadoId: 1, nome: 'Ana', inscricao: '100', valor: 32, usos: [] },
    { id: 12, associadoId: 2, nome: 'Bia', inscricao: '200', valor: 23, usos: [] }],
};

let root;
let container;

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  Object.defineProperty(window, 'crypto', { configurable: true, value: webcrypto });
  axios.get.mockReset();
  axios.post.mockReset().mockResolvedValue({ data: {} });
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const button = (name) => [...document.querySelectorAll('button')].find((element) => element.textContent === name);
const click = (element) => act(async () => element.click());

test('Permite tentar novamente após falha ao consultar um aviso', async () => {
  let falhar = true;
  axios.get.mockImplementation(async (url) => {
    if (!url.endsWith('/9')) return { data: [] };
    if (falhar) throw new Error('indisponível');
    return { data: doc };
  });
  await act(async () => root.render(<SolicitacaoPage consultaId={9} navegacao="aviso" />));
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  falhar = false;
  await click(button('Tentar novamente'));
  expect(document.querySelector('[role="dialog"]').textContent).toContain('Solicitação: 9');
});

test.each(['BAIXADA', 'CANCELADA', 'ESTORNADA'])('Atalho consulta a situação atual %s fora da grade já aberta', async (situacao) => {
  axios.get.mockImplementation(async (url) => ({ data: url.endsWith('/9') ? { ...doc, situacao, observacao: situacao } : [] }));
  await act(async () => root.render(<SolicitacaoPage />));
  expect(button('Consultar detalhes 9')).toBeUndefined();
  await act(async () => root.render(<SolicitacaoPage consultaId={9} navegacao="aviso" />));
  const dialogo = document.querySelector('[role="dialog"]');
  expect(dialogo.textContent).toContain('Consultar solicitação');
  expect(dialogo.textContent).toContain(situacao);
  expect(axios.get.mock.calls.filter(([url]) => url.endsWith('/9'))).toHaveLength(1);
});

test('Grava cabeçalho e itens juntos, soma os valores e permite limpar um associado', async () => {
  axios.get.mockImplementation((url) => Promise.resolve({ data: {
    '/api/solicitacoes': [doc], '/api/chefes': [chefe],
    '/api/solicitacoes/contexto': { chefe, atividades: [atividade], associados },
  }[url] }));
  await act(async () => root.render(<SolicitacaoPage />));
  expect(button('Consultar detalhes 9')).toBeTruthy();
  expect(button('Alterar 9')).toBeUndefined();
  expect(button('Excluir 9')).toBeUndefined();
  await click(button('Nova solicitação'));

  const dialog = document.querySelector('[role="dialog"]');
  const atividadeSelect = [...dialog.querySelectorAll('[role="combobox"]')].at(-1);
  atividadeSelect.getBoundingClientRect = () => ({ top: 10, bottom: 50, left: 10, right: 100, width: 90, height: 40 });
  await act(async () => atividadeSelect.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 })));
  await click(document.querySelector('[role="option"][data-value="3"]'));
  await click(button('Valor de Ana'));
  await click(button('Valor de Bia'));
  expect(dialog.textContent).toContain(formatCurrency(55));
  await click(button('Limpar Bia'));
  expect(dialog.textContent).toContain(formatCurrency(32));
  await click(button('Valor de Bia'));
  await click(dialog.querySelector('button[type="submit"]'));
  expect(axios.post).toHaveBeenCalledWith('/api/solicitacoes', expect.objectContaining({
    chefeId: '4', atividadeId: '3', itens: [{ associadoId: 1, valor: 32 }, { associadoId: 2, valor: 23 }],
  }), { headers: { 'Idempotency-Key': expect.any(String) } });
});

test('A consulta exibe muitos associados em uma tabela com rolagem', async () => {
  const itens = Array.from({ length: 80 }, (_, index) => ({
    id: index + 1, nome: `Associado ${index + 1}`, inscricao: String(1000 + index), valor: 10,
  }));
  axios.get.mockImplementation((url) => Promise.resolve({ data: {
    '/api/solicitacoes': [doc], '/api/chefes': [chefe],
    '/api/solicitacoes/9': { ...doc, itens, quantidade: itens.length, valor: 800 },
  }[url] }));
  await act(async () => root.render(<SolicitacaoPage />));
  await click(button('Consultar detalhes 9'));

  const dialog = document.querySelector('[role="dialog"]');
  const campos = [...dialog.querySelectorAll('p > strong')];
  expect(campos.map((campo) => campo.parentElement.textContent)).toEqual([
    'Data: 23/11/2026', 'Chefe de Seção: Chefe teste', 'Atividade: Acampamento',
    'Quantidade de associados: 80', `Valor total: ${formatCurrency(800)}`,
  ]);
  expect(campos.map((campo) => campo.textContent)).toEqual([
    '23/11/2026', 'Chefe teste', 'Acampamento', '80', formatCurrency(800),
  ]);
  const area = dialog.querySelector('[role="region"][aria-label="Lista de associados da solicitação"]');
  const tabela = area.querySelector('table[aria-label="Itens da solicitação"]');
  expect(area.tabIndex).toBe(0);
  expect(getComputedStyle(area).overflow).toBe('auto');
  expect([...tabela.querySelectorAll('thead th')].map((coluna) => coluna.textContent))
    .toEqual(['Associado', 'Inscrição', 'Valor solicitado']);
  expect(tabela.querySelectorAll('tbody tr')).toHaveLength(80);
  expect(tabela.querySelector('tbody tr:last-child').textContent).toContain('Associado 80');
  expect(dialog.textContent).toContain(formatCurrency(800));
});

test('A baixa apresenta todos os itens e confirma pelo código do documento', async () => {
  axios.get.mockImplementation((url, config) => Promise.resolve({
    data: url === '/api/baixas/solicitacoes/9' ? doc
      : url === '/api/baixas/solicitacoes' && config.params.situacao === 'AUTORIZADA' ? [doc] : [],
  }));
  await act(async () => root.render(<BaixaPage />));
  await click(button('Autorizadas'));
  await click(button('Realizar baixa 9'));
  const dialog = document.querySelector('[role="dialog"]');
  expect(dialog.textContent).toContain('Ana');
  expect(dialog.textContent).toContain('Bia');
  expect(dialog.textContent).toContain(formatCurrency(55));
  expect(dialog.querySelectorAll('input[type="checkbox"]')).toHaveLength(0);
  await click(dialog.querySelector('button[type="submit"]'));
  expect(axios.post).toHaveBeenCalledWith('/api/baixas', expect.objectContaining({
    formato: 'documento', solicitacaoIds: [9],
  }));
});

test('Estornadas permite consultar a baixa original e as parcelas devolvidas sem ações financeiras', async () => {
  const estornado = {
    ...doc, situacao: 'ESTORNADA', baixaId: 41, dataBaixa: '2026-11-24', estornoId: 42,
    dataEstorno: '2026-11-25', estornadaEm: '2026-11-25T15:00:00Z', responsavelEstorno: 'Gestor',
    cancelamentoAtividade: { motivo: 'Local indisponível', em: '2026-11-25T15:00:00Z' },
    itens: [{ ...doc.itens[0], usos: [
      { id: 13, situacao: 'CONSUMIDO', lancamentoId: 44, valor: 32 },
      { id: 14, situacao: 'ESTORNO', usoOrigemId: 13, lancamentoId: 44, valor: -32 },
    ] }],
  };
  axios.get.mockImplementation((url, config) => Promise.resolve({
    data: url === '/api/baixas/solicitacoes/9' ? estornado
      : url === '/api/baixas/solicitacoes' && config.params.situacao === 'ESTORNADA' ? [estornado] : [],
  }));
  await act(async () => root.render(<BaixaPage />));
  await click(button('Baixas realizadas'));
  expect(axios.get).toHaveBeenCalledWith('/api/baixas/solicitacoes', expect.objectContaining({
    params: expect.objectContaining({ situacao: 'BAIXADA' }),
  }));
  expect(button('Consultar detalhes 9')).toBeUndefined();
  await click(button('Estornadas'));
  await click(button('Consultar detalhes 9'));
  const dialog = document.querySelector('[role="dialog"]');
  for (const text of ['Baixa 41 em 24/11/2026', 'Estorno 42 em 25/11/2026', 'Local indisponível',
    'Estorno da parcela #13', 'Lançamento 44', 'Gestor']) {
    expect(dialog.textContent).toContain(text);
  }
  expect(button('Estornar baixa')).toBeUndefined();
  expect(button('Realizar baixa 9')).toBeUndefined();
  expect(button('Gerar recibos de utilização')).toBeUndefined();
  expect(button('Consultar recibos estornados')).toBeTruthy();
  expect(dialog.querySelector('button[aria-label="Baixar recibo PDF de Ana"]')).toBeTruthy();
  expect(axios.post).not.toHaveBeenCalled();
});

test.each([
  [SolicitacaoPage, '/api/solicitacoes', 'Consultar detalhes 9'],
  [BaixaPage, '/api/baixas/solicitacoes', 'Consultar detalhes 9'],
])('A consulta baixada usa a rota de download do módulo e evita cliques repetidos', async (Tela, rota, consultar) => {
  const baixada = { ...doc, situacao: 'BAIXADA', baixaId: 4 };
  let concluir;
  const download = new Promise((resolve) => { concluir = resolve; });
  axios.get.mockImplementation((url) => {
    if (url === `${rota}/9/recibos`) return download;
    return Promise.resolve({ data: url === rota ? [baixada] : url === `${rota}/9` ? baixada : [] });
  });
  await act(async () => root.render(<Tela />));
  if (Tela === BaixaPage) await click(button('Baixas realizadas'));
  await click(button(consultar));
  const botao = button('Gerar recibos de utilização');
  await click(botao);
  expect(botao.disabled).toBe(true);
  await click(botao);
  expect(axios.get.mock.calls.filter(([url]) => url === `${rota}/9/recibos`)).toEqual([
    [`${rota}/9/recibos`, { responseType: 'blob' }],
  ]);
  await act(async () => concluir({ status: 204 }));
  expect(botao.disabled).toBe(false);
  expect(document.querySelector('[role="dialog"]').textContent).toContain('Nenhum associado teve créditos efetivamente utilizados.');
});

test.each([
  [SolicitacaoPage, '/api/solicitacoes', 'Consultar detalhes 9'],
  [BaixaPage, '/api/baixas/solicitacoes', 'Consultar detalhes 9'],
])('A linha baixa o PDF do associado e informa falhas na consulta', async (Tela, rota, consultar) => {
  const baixada = {
    ...doc, situacao: 'BAIXADA', baixaId: 4,
    itens: [{ ...doc.itens[0], usos: [{ id: 21, situacao: 'CONSUMIDO', lancamentoId: 44, valor: 32 }] },
      { ...doc.itens[1], valor: 0 }],
  };
  let concluir;
  const download = new Promise((resolve) => { concluir = resolve; });
  const endpoint = `${rota}/9/recibos/1`;
  axios.get.mockImplementation((url) => {
    if (url === endpoint) return download;
    return Promise.resolve({ data: url === rota ? [baixada] : url === `${rota}/9` ? baixada : [] });
  });
  await act(async () => root.render(<Tela />));
  if (Tela === BaixaPage) await click(button('Baixas realizadas'));
  await click(button(consultar));
  const dialog = document.querySelector('[role="dialog"]');
  const reciboAna = dialog.querySelector('button[aria-label="Baixar recibo PDF de Ana"]');
  expect(dialog.querySelector('thead th:last-child').textContent).toBe('Ações');
  expect(dialog.querySelector('button[aria-label="Baixar recibo PDF de Bia"]')).toBeNull();
  expect(button('Gerar recibos de utilização').disabled).toBe(false);

  await click(reciboAna);
  expect(reciboAna.disabled).toBe(true);
  await click(reciboAna);
  expect(axios.get.mock.calls.filter(([url]) => url === endpoint)).toEqual([[endpoint, { responseType: 'blob' }]]);

  const pdf = new Blob(['%PDF-'], { type: 'application/pdf' });
  const nome = 'Recibo_000042_Ana.pdf';
  const criarUrlOriginal = URL.createObjectURL;
  const revogarUrlOriginal = URL.revokeObjectURL;
  URL.createObjectURL = jest.fn(() => 'blob:recibo');
  URL.revokeObjectURL = jest.fn();
  const iniciarDownload = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () {
    expect(this.download).toBe(nome);
  });
  jest.useFakeTimers();
  try {
    const filename = Tela === BaixaPage ? `"${nome}"` : nome;
    await act(async () => concluir({ status: 200, data: pdf, headers: { 'content-disposition': `attachment; filename=${filename}` } }));
    expect(URL.createObjectURL).toHaveBeenCalledWith(pdf);
    expect(iniciarDownload).toHaveBeenCalledTimes(1);
    expect(reciboAna.disabled).toBe(false);
    expect(dialog.textContent).toContain('O download do recibo foi iniciado.');
    await act(async () => jest.advanceTimersByTime(1000));
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:recibo');

    const erro = new Blob([], { type: 'application/json' });
    erro.text = async () => JSON.stringify({ message: 'Não há recibo de utilização disponível para este associado.' });
    axios.get.mockRejectedValueOnce({ response: { data: erro } });
    await click(reciboAna);
    expect(dialog.textContent).toContain('Não há recibo de utilização disponível para este associado.');
    expect(reciboAna.disabled).toBe(false);
    expect(iniciarDownload).toHaveBeenCalledTimes(1);
  } finally {
    jest.useRealTimers();
    iniciarDownload.mockRestore();
    URL.createObjectURL = criarUrlOriginal;
    URL.revokeObjectURL = revogarUrlOriginal;
  }
});
