import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { webcrypto } from 'node:crypto';
import { createMemoryRouter, RouterProvider } from 'react-router';
import axios from 'axios';
import { CaixaDocumentoForm } from './CaixaDocumentoForm';
import { ConfirmProvider } from '../ui/ConfirmProvider';
import { UnsavedChangesProvider } from '../ui/unsavedChanges';

jest.mock('axios', () => ({ defaults: {}, post: jest.fn() }));
jest.mock('shared/components/3TonDataGrid', () => {
  const { ThreeTonDataGrid } = jest.requireActual('shared/components/3TonDataGrid');
  return { ThreeTonDataGrid, ThreeTonDataGridWithSearch: ({ ariaLabel, rows }) =>
    <section aria-label={ariaLabel}>{rows.map((row) => row.caixa).join(', ')}</section> };
});
jest.mock('../prestacao/PrestacaoCampos', () => ({
  Seletor: ({ label, value, options, onChange }) => <select aria-label={label} value={value ?? ''}
    onChange={(e) => onChange(options.find((item) => String(item.id) === e.target.value)?.id ?? null)}>
    <option value="" />
    {options.map(({ id, nome }) => <option key={id} value={id}>{nome}</option>)}
  </select>,
}));

test('Transferência só é gravada depois da simulação e envia a revisão exibida', async () => {
  Object.defineProperty(window, 'crypto', { value: webcrypto, configurable: true });
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const concluir = jest.fn();
  const url = '/api/caixas/transferencias';
  const opcoes = {
    caixas: [{ id: 1, nome: 'Caixa Geral', tipo: 'GERAL' }, { id: 2, nome: 'Seonee', tipo: 'SECAO' }],
    eventos: [], atividades: [], restricoes: [], secoes: [],
  };
  axios.post.mockImplementation(async (endpoint) => ({ data: endpoint.endsWith('/simular') ? {
    saldoAnterior: 10000, saldoLivre: 10000, saldoResultante: 9000, valor: 1000,
    podeConfirmar: true, revisao: 'revisao-exata', destinos: [{ caixaId: 2, valor: 1000, base: 1 }],
  } : { id: 'doc-transferencia' } }));
  const selecionar = (label, value) => act(async () => {
    const input = document.querySelector(`[aria-label="${label}"]`);
    input.value = value;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  const digitar = (label, value) => act(async () => {
    const rotulo = [...document.querySelectorAll('label')].find((item) => item.textContent.startsWith(label));
    const input = document.getElementById(rotulo.htmlFor);
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const clicar = (label) => act(async () => {
    const botao = [...document.querySelectorAll('button')].find((item) => item.textContent === label);
    expect(botao).toBeDefined();
    botao.click();
  });
  try {
    await act(async () => root.render(<CaixaDocumentoForm tipo="TRANSFERENCIA" titulo="Nova transferência"
      url={url} opcoes={opcoes} concluir={concluir} fechar={jest.fn()} />));
    await selecionar('Caixa de origem', '1');
    await selecionar('Caixa de destino', '2');
    await digitar('Valor total em reais', '10,00');
    await digitar('Motivo', 'Distribuição entre caixas');
    await clicar('Simular');
    expect(axios.post.mock.calls.map(([endpoint]) => endpoint)).toEqual([url + '/simular']);
    expect(document.querySelector('[aria-label="Destinos simulados"]').textContent).toBe('Seonee');
    await clicar('Confirmar transferência');
    expect(axios.post).toHaveBeenLastCalledWith(url, expect.objectContaining({
      origemId: 1, destinos: [expect.objectContaining({ caixaId: 2 })], valor: '10,00', revisao: 'revisao-exata',
    }), { headers: { 'Idempotency-Key': expect.any(String) } });
    expect(concluir).toHaveBeenCalledWith('doc-transferencia');
  } finally {
    await act(async () => root.unmount());
    container.remove();
    delete global.IS_REACT_ACT_ENVIRONMENT;
  }
});

const url = '/api/caixas/solicitacoes';
const clicar = (label) => act(async () => {
  const botao = [...document.querySelectorAll('button')].find((item) =>
    (item.getAttribute('aria-label') || item.textContent) === label && !item.disabled);
  expect(botao).toBeDefined();
  botao.click();
});
const digitar = (campo, valor) => act(async () => {
  const label = [...document.querySelectorAll('label')].find((item) => item.textContent.startsWith(campo));
  const input = document.getElementById(label.htmlFor);
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, valor);
  input.dispatchEvent(new Event('input', { bubbles: true }));
});
const selecionar = (campo, valor) => act(async () => {
  const select = document.querySelector(`select[aria-label="${campo}"]`);
  select.value = String(valor);
  select.dispatchEvent(new Event('change', { bubbles: true }));
});

async function montarSolicitacao(vinculada = false) {
  Object.defineProperty(window, 'crypto', { value: webcrypto, configurable: true });
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const concluir = jest.fn();
  const fechar = jest.fn();
  const opcoes = { caixas: [{ id: 2, secaoId: 1, nome: 'Seonee', saldoLivre: 10000, tipo: 'SECAO' },
    { id: 3, nome: 'Caixa Geral', saldoLivre: 600, tipo: 'GERAL' }],
    restricoes: [], categorias: [], secoes: [{ id: 1, nome: 'Seonee' }], ...(vinculada && { atividade: { id: 7, nome: 'Acampamento' } }) };
  const router = createMemoryRouter([
    { path: '/', element: <UnsavedChangesProvider><CaixaDocumentoForm tipo="SOLICITACAO" titulo="Solicitar recursos do caixa"
      url={url} opcoes={opcoes} concluir={concluir} fechar={fechar} /></UnsavedChangesProvider> },
    { path: '/outra-tela', element: <p>Outra tela</p> },
  ]);
  await act(async () => root.render(<ConfirmProvider><RouterProvider router={router} /></ConfirmProvider>));
  const limpar = async () => {
    await act(async () => root.unmount());
    router.dispose();
    container.remove();
    axios.post.mockReset();
    delete global.IS_REACT_ACT_ENVIRONMENT;
  };
  return { concluir, fechar, router, limpar };
}

async function incluirParcela(valor, caixaId) {
  await clicar('Adicionar parcela');
  if (caixaId) await selecionar('Caixa de origem', caixaId);
  await digitar('Valor da parcela em reais', valor);
  await clicar('Aplicar parcela');
}

async function selecionarParcela(nome) {
  await act(async () => {
    const celula = [...document.querySelectorAll('[role="gridcell"]')].find((item) => item.textContent === nome);
    celula.click();
  });
}

test.each([false, true])('Envia a solicitação com atividade vinculada=%s, sem itens de crédito individual', async (vinculada) => {
  const { concluir, limpar } = await montarSolicitacao(vinculada);
  axios.post.mockResolvedValue({ data: { id: 'recurso' } });
  try {
    expect(document.querySelector('[aria-label="Atividade"]')).toBeNull();
    if (vinculada) expect(document.body.textContent).toContain('Acampamento');
    await digitar('Finalidade', 'Material');
    await incluirParcela('40,00');
    await clicar('Enviar solicitação');
    const [endpoint, pedido] = axios.post.mock.calls.at(-1);
    expect(endpoint).toBe(url);
    expect(pedido).toMatchObject({ secaoId: 1, finalidade: 'Material', itens: [{ caixaId: 2, valor: '40,00' }] });
    expect(pedido.atividadeId).toBe(vinculada ? 7 : undefined);
    expect(pedido.creditoOrigemId).toBeUndefined();
    expect(concluir).toHaveBeenCalledWith('recurso');
  } finally {
    await limpar();
  }
});

test('Totaliza duas fontes em centavos e atualiza valor, saldo e exclusão da parcela', async () => {
  const { limpar } = await montarSolicitacao();
  const total = () => document.querySelector('[aria-label="Parcelas por caixa"] [role="status"]').textContent;
  try {
    await incluirParcela('0,10');
    await incluirParcela('0,20', 3);
    expect(total()).toContain('0,30');
    await selecionarParcela('Caixa Geral');
    await clicar('Alterar');
    await digitar('Valor da parcela em reais', '6,01');
    await clicar('Aplicar parcela');
    expect(total()).toContain('6,11');
    expect(document.querySelector('[aria-label="Saldo insuficiente para autorizar esta parcela"]')).not.toBeNull();
    await selecionarParcela('Caixa Geral');
    await clicar('Excluir');
    expect(total()).toContain('0,10');
  } finally {
    await limpar();
  }
});

test('Protege saída do formulário alterado e mostra erro de prazo antes do envio', async () => {
  const { fechar, limpar } = await montarSolicitacao();
  try {
    const descarregar = () => window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
    expect(descarregar()).toBe(true);
    await clicar('Voltar');
    expect(fechar).toHaveBeenCalledTimes(1);
  } finally {
    await limpar();
  }
  const editando = await montarSolicitacao();
  try {
    await digitar('Finalidade', 'Material');
    await digitar('Data prevista de utilização', '2099-12-11');
    await digitar('Prazo de comprovação', '2099-12-10');
    expect(document.body.textContent).toContain('Informe um prazo igual ou posterior');
    expect([...document.querySelectorAll('button')].find((botao) => botao.textContent === 'Enviar solicitação').disabled).toBe(true);
    expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(false);
    await act(async () => editando.router.navigate('/outra-tela'));
    expect(editando.router.state.location.pathname).toBe('/');
    expect(document.body.textContent).toContain('Existem alterações não salvas');
    await clicar('Continuar editando');
    expect(editando.fechar).not.toHaveBeenCalled();
    await clicar('Voltar');
    await clicar('Descartar alterações');
    expect(editando.fechar).toHaveBeenCalledTimes(1);
  } finally {
    await editando.limpar();
  }
});

test('Envia vários anexos, apresenta falha individual e reenvia somente o pendente', async () => {
  const { concluir, limpar } = await montarSolicitacao();
  const anexo = (nome, tipo) => new File(['conteúdo de teste'], nome, { type: tipo });
  const pdf = anexo('a.pdf', 'application/pdf');
  const png = anexo('b.png', 'image/png');
  const invalido = anexo('c.txt', 'text/plain');
  axios.post.mockResolvedValueOnce({ data: { id: 'recurso' } })
    .mockRejectedValueOnce({ response: { data: { message: 'Arquivo rejeitado pelo servidor.' } } })
    .mockResolvedValueOnce({ data: { id: 1, nome: png.name, tipo: png.type, tamanho: png.size } })
    .mockResolvedValueOnce({ data: { id: 2, nome: pdf.name, tipo: pdf.type, tamanho: pdf.size } });
  try {
    await digitar('Finalidade', 'Material');
    await incluirParcela('10,00');
    await act(async () => {
      const input = document.querySelector('input[type="file"]');
      expect(input.multiple).toBe(true);
      Object.defineProperty(input, 'files', { value: [pdf, png, invalido] });
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(axios.post).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain('c.txt · Use PDF');
    await clicar('Salvar rascunho');
    expect(document.body.textContent).toContain('Arquivo rejeitado pelo servidor.');
    expect(document.body.textContent).toContain('1 arquivo enviado.');
    expect(concluir).not.toHaveBeenCalled();
    await clicar('Reenviar anexos');
    expect(axios.post.mock.calls.map(([, body]) => body instanceof File ? body.name : body.rascunho))
      .toEqual([true, 'a.pdf', 'b.png', 'a.pdf']);
    expect(concluir).toHaveBeenCalledWith('recurso');
  } finally {
    await limpar();
  }
});
