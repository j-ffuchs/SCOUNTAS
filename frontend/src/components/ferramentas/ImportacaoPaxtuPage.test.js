import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import axios from 'axios';
import ImportacaoPaxtuPage from './ImportacaoPaxtuPage';

jest.mock('axios', () => ({ defaults: {}, get: jest.fn(), post: jest.fn() }));
jest.mock('../ui/PageShell', () => ({ children }) => children);

const relatorio = {
  ramo: 'Escoteiro', situacao: 'ATIVOS',
  totais: { lidos: 2, criados: 0, atualizados: 0, inativados: 4, ignorados: 1, erros: 1 },
  criados: [], atualizados: [], inativados: [],
  ignorados: [{ indice: 1, motivo: 'Cadastro já está atualizado.' }],
  erros: [{ indice: 2, motivo: 'Categoria não cadastrada.' }],
};

let root;
let container;

beforeEach(async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  axios.post.mockReset();
  axios.get.mockResolvedValue({ data: [{ id: 2, nome: 'Escoteiro' }] });
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root.render(<ImportacaoPaxtuPage />));
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

async function selectFile(content) {
  const input = container.querySelector('input[type="file"]');
  Object.defineProperty(input, 'files', {
    configurable: true,
    value: [{ name: 'paxtu.json', size: content.length, text: async () => content }],
  });
  await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
}

const button = (name) => [...container.querySelectorAll('button')].find((element) => element.textContent === name);
const click = (element) => act(async () => element.click());

async function selecionarOpcao(index, value) {
  const select = container.querySelectorAll('select')[index];
  await act(async () => {
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

test('Rejeita conteúdo extra antes de enviar o arquivo', async () => {
  await selectFile('[]\ntexto adicional');
  expect(container.querySelector('[role="alert"]').textContent).toContain('apenas JSON válido');
  expect(axios.post).not.toHaveBeenCalled();
});

test('Mostra ausentes na prévia e exige confirmação extra no caso anormal', async () => {
  axios.post
    .mockResolvedValueOnce({
      data: {
        relatorio, sessoesPorRamo: [], token: 'previa', bloqueio: null,
        inativacao: { ativos: 5, motivosConfirmacao: ['Menos de 50% dos ativos.'] },
      },
    })
    .mockResolvedValueOnce({ data: { relatorio, importacaoId: 42, dataHora: '2026-11-24T01:00:00Z' } });
  const conteudo = '{"ASS_INSCRICAO_UEB":"1"}';
  await selectFile(conteudo);
  expect(button('Gerar prévia').disabled).toBe(true);
  await selecionarOpcao(0, '2');
  expect(button('Gerar prévia').disabled).toBe(true);
  await selecionarOpcao(1, 'ATIVOS');
  await click(button('Gerar prévia'));
  expect(axios.post).toHaveBeenCalledWith('/api/associados/importar-paxtu/previa', { arquivo: 'paxtu.json', conteudo, ramoId: 2, situacao: 'ATIVOS', sessoesPorRamo: {} });
  expect(button('Ignorados (1)')).toBeTruthy();
  expect(button('Erros (1)')).toBeTruthy();
  expect(container.textContent).toContain('4 de 5 ativos');

  await click(container.querySelector('input[type="checkbox"]'));
  expect(button('Importar').disabled).toBe(true);
  await click(container.querySelectorAll('input[type="checkbox"]')[1]);
  expect(button('Importar').disabled).toBe(false);
  await click(button('Importar'));

  expect(axios.post).toHaveBeenLastCalledWith('/api/associados/importar-paxtu', expect.objectContaining({
    token: 'previa', situacao: 'ATIVOS', inativarAusentes: true, confirmarInativacaoEmMassa: true,
  }));
  expect(container.textContent).toContain('Importação nº 42');
  expect(container.textContent).toContain('23/11/2026');
});

test('Trocar a situação invalida a prévia antes de enviar o arquivo de inativos', async () => {
  const resultado = (situacao, inativados) => ({
    data: {
      relatorio: { ...relatorio, situacao, totais: { ...relatorio.totais, inativados } },
      token: situacao, bloqueio: null, sessoesPorRamo: [], inativacao: { ativos: 5, motivosConfirmacao: [] },
    },
  });
  axios.post.mockResolvedValueOnce(resultado('ATIVOS', 4)).mockResolvedValueOnce(resultado('INATIVOS', 0));
  await selecionarOpcao(0, '2');
  await selecionarOpcao(1, 'ATIVOS');
  await selectFile('{"ASS_INSCRICAO_UEB":"1"}');
  await click(button('Gerar prévia'));
  expect(container.querySelector('input[type="checkbox"]')).toBeTruthy();
  await selecionarOpcao(1, 'INATIVOS');
  expect(button('Importar')).toBeUndefined();
  await click(button('Gerar prévia'));
  expect(axios.post).toHaveBeenLastCalledWith('/api/associados/importar-paxtu/previa', expect.objectContaining({ ramoId: 2, situacao: 'INATIVOS' }));
  expect(container.querySelector('input[type="checkbox"]')).toBeNull();
});
