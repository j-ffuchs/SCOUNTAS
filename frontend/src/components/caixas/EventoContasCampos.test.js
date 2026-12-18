import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { webcrypto } from 'node:crypto';
import { TextEncoder } from 'util';

global.TextEncoder ??= TextEncoder;
const { LinhaEvento } = require('./EventoContasCampos');

const caixas = [{ id: 1, nome: 'Caixa Geral' }, { id: 2, nome: 'Seonee' }];
const campo = (nome) => [...document.querySelectorAll('input')].find((input) =>
  [...(input.labels || [])].some((label) => label.textContent.replace(/\s*\*$/, '') === nome));
const botaoAplicar = () => document.querySelector('button[type="submit"]');

async function selecionar(rotulo, nome) {
  const input = campo(rotulo);
  jest.spyOn(input, 'getBoundingClientRect').mockReturnValue({
    width: 300, height: 36, x: 0, y: 0, left: 0, top: 0, right: 300, bottom: 36,
  });
  await act(async () => input.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })));
  const opcoes = [...document.querySelectorAll('[role="option"]')];
  expect(opcoes.map((item) => item.textContent).join(' ')).not.toMatch(/participantes|convidados/i);
  const opcao = opcoes.find((item) => item.textContent === nome);
  expect(opcao).toBeDefined();
  await act(async () => opcao.click());
}

async function preencher(nome, valor) {
  const input = campo(nome);
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, valor);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

let root;
let container;
beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  Object.defineProperty(window, 'crypto', { value: webcrypto, configurable: true });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  delete global.IS_REACT_ACT_ENVIRONMENT;
});

test('A operação individual é o padrão e a compartilhada mostra somente as bases escolhidas', async () => {
  const aplicar = jest.fn();
  await act(async () => root.render(<LinhaEvento tipo="operacoes" aplicar={aplicar}
    fechar={jest.fn()} opcoes={{ caixas }} conteudo={{ operacoes: [] }} />));
  expect(campo('Individual').checked).toBe(true);
  expect(campo('Rateio padrão das receitas')).toBeUndefined();
  expect(botaoAplicar().disabled).toBe(true);
  await selecionar('Caixa responsável', 'Caixa Geral');
  expect(document.body.textContent).toMatch(/100% das receitas e despesas/);

  await act(async () => campo('Compartilhada').click());
  expect(botaoAplicar().disabled).toBe(true);
  expect(campo('Rateio padrão das despesas')).toBeUndefined();
  await selecionar('Caixas da operação', 'Seonee');
  expect(campo('Rateio padrão das receitas').value).toBe('Igualitário');
  expect(campo('Peso · Seonee')).toBeUndefined();
  await selecionar('Rateio padrão das receitas', 'Proporcional por pesos personalizados');
  await selecionar('Rateio padrão das despesas', 'Percentual manual');
  expect(campo('Valor em reais · Caixa Geral')).toBeUndefined();
  expect(botaoAplicar().disabled).toBe(true);
  await preencher('Peso · Caixa Geral', '1,500');
  await preencher('Peso · Seonee', '2');
  await preencher('Percentual · Caixa Geral', '25');
  await preencher('Percentual · Seonee', '75');
  await preencher('Descrição da operação', 'Venda');
  expect(botaoAplicar().disabled).toBe(false);
  await act(async () => botaoAplicar().click());
  expect(aplicar).toHaveBeenLastCalledWith(expect.objectContaining({
    rateioReceitas: { criterio: 'PESOS', destinos: [{ id: 1, base: 1500 }, { id: 2, base: 2000 }] },
    rateioDespesas: { criterio: 'PERCENTUAL', destinos: [{ id: 1, base: 2500 }, { id: 2, base: 7500 }] },
  }));

  await act(async () => campo('Individual').click());
  expect(campo('Peso · Caixa Geral')).toBeUndefined();
  expect(campo('Rateio padrão das despesas')).toBeUndefined();
  expect(campo('Participantes')).toBeUndefined();
  expect(campo('Convidados')).toBeUndefined();
  await act(async () => botaoAplicar().click());
  expect(aplicar).toHaveBeenLastCalledWith(expect.objectContaining({
    caixas: [{ id: 1 }], rateioReceitas: null, rateioDespesas: null,
  }));
});

test('Uma receita usa a única operação e pede justificativa apenas quando há divergência', async () => {
  const operacao = { chave: 'op', descricao: 'Venda', caixas: [{ id: 1 }] };
  await act(async () => root.render(<LinhaEvento tipo="receitas" aplicar={jest.fn()} fechar={jest.fn()}
    financeiro creditos={[]} opcoes={{ caixas }} conteudo={{ operacoes: [operacao] }} />));
  expect(campo('Operação de arrecadação')).toBeUndefined();
  expect(document.body.textContent).toMatch(/Operação de arrecadação · Venda/);
  expect(campo('Rateio específico da receita')).toBeUndefined();
  expect(campo('Justificativa da divergência')).toBeUndefined();
  await preencher('Valor bruto informado', '10');
  await preencher('Valor bruto conferido', '9');
  expect(campo('Justificativa da divergência').required).toBe(true);
});
