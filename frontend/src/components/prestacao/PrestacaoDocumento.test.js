import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { TextEncoder } from 'util';
import axios from 'axios';
import { ConfirmProvider } from '../ui/ConfirmProvider';
import { UnsavedChangesProvider } from '../ui/unsavedChanges';
import { calcularResumo } from '../../shared/utils/prestacaoCalculos';
import { horario, moeda } from './prestacaoUi';

global.TextEncoder ??= TextEncoder;
const { createMemoryRouter, RouterProvider } = require('react-router');
const PrestacaoDocumento = require('./PrestacaoDocumento').default;

jest.mock('axios', () => ({ defaults: {}, get: jest.fn(), post: jest.fn(), put: jest.fn() }));
jest.mock('react-router-dom', () => jest.requireActual('react-router'));
jest.mock('./PrestacaoParticipantes', () => ({ __esModule: true, default: () => null }));

const rascunho = {
  id: 38, numero: '000038', versao: 1, atividadeId: 11, atividade: 'Trilha', situacao: 'RASCUNHO',
  acoes: { alterar: true, finalizar: true, historico: true }, data: '', valorIndividual: 3000, observacao: '',
  participantes: [], despesas: [], receitas: [], anexos: [], resumo: calcularResumo([], [], []),
};
const opcoes = { atividades: [], categorias: [] };
const botao = (texto) => [...document.querySelectorAll('button')].find((item) => item.textContent.trim() === texto);
const clicar = async (texto) => {
  expect(botao(texto)).toBeDefined();
  await act(async () => botao(texto).click());
};
const observacao = () => document.querySelector('textarea');
async function escrever(valor) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(observacao(), valor);
    observacao().dispatchEvent(new Event('input', { bubbles: true }));
  });
}

let container;
let root;
let router;

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  router?.dispose();
  container.remove();
  jest.resetAllMocks();
  delete global.IS_REACT_ACT_ENVIRONMENT;
});

async function renderizar(inicial = rascunho) {
  let trocarDocumento;
  function Editor() {
    const [doc, setDoc] = useState(inicial);
    trocarDocumento = setDoc;
    return doc && <PrestacaoDocumento inicial={doc} modo={doc.acoes.alterar ? 'alterar' : 'consultar'} opcoes={opcoes}
      fechar={() => setDoc(null)} salvo={setDoc} />;
  }
  router = createMemoryRouter([
    { path: '/', element: <UnsavedChangesProvider><Editor /></UnsavedChangesProvider> },
    { path: '/lista', element: <p>Listagem de prestações</p> },
  ]);
  await act(async () => root.render(<ConfirmProvider><RouterProvider router={router} /></ConfirmProvider>));
  return (doc) => act(async () => trocarDocumento(doc));
}

test('Salva sem data e encaminha as alterações pendentes apenas após confirmar Finalizar', async () => {
  axios.put.mockResolvedValue({ data: { ...rascunho, versao: 2, observacao: 'Primeira etapa' } });
  axios.post.mockRejectedValueOnce({ response: { status: 400, data: { message: 'Data da prestação inválida.' } } });
  axios.post.mockResolvedValueOnce({ data: { ...rascunho, versao: 3, data: '2026-12-04', situacao: 'ABERTA',
    observacao: 'Pronta para análise', acoes: { historico: true }, finalizacao: { usuario: 'Chefia', data: '2026-12-04T14:00:00Z' } } });
  await renderizar();
  await escrever('Primeira etapa');
  await clicar('Salvar');
  expect(axios.put).toHaveBeenCalledWith('/api/prestacoes-contas/38', expect.objectContaining({ data: '', observacao: 'Primeira etapa', versao: 1 }));
  expect(axios.post).not.toHaveBeenCalled();

  await clicar('Finalizar');
  expect(document.body.textContent).toContain('Deseja finalizar esta prestação de contas?');
  await clicar('Cancelar');
  expect(axios.post).not.toHaveBeenCalled();
  await clicar('Finalizar');
  await clicar('Confirmar finalização');
  expect(document.body.textContent).toContain('Data da prestação inválida.');
  expect(observacao().disabled).toBe(false);

  await escrever('Pronta para análise');
  await act(async () => {
    const input = document.querySelector('input[type=date]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '2026-12-04');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await clicar('Finalizar');
  await clicar('Confirmar finalização');
  expect(axios.post).toHaveBeenLastCalledWith('/api/prestacoes-contas/38/acoes/finalizar',
    expect.objectContaining({ data: '2026-12-04', observacao: 'Pronta para análise', versao: 2 }));
  expect(observacao().disabled).toBe(true);
  expect(botao('Salvar')).toBeUndefined();
  expect(botao('Finalizar')).toBeUndefined();
  const auditoria = document.querySelector('aside details');
  expect(auditoria.open).toBe(false);
  await act(async () => auditoria.querySelector('summary').click());
  expect(auditoria.open).toBe(true);
  expect(auditoria.textContent).toContain('Última finalização por Chefia');
});

test('Confirma a saída de um rascunho alterado e protege o recarregamento da página', async () => {
  await renderizar();
  await escrever('Texto ainda não salvo');
  const evento = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(evento);
  expect(evento.defaultPrevented).toBe(true);
  await clicar('Voltar');
  expect(document.body.textContent).toContain('Existem alterações não salvas');
  await clicar('Continuar editando');
  expect(observacao().value).toBe('Texto ainda não salvo');
  await act(async () => router.navigate('/lista'));
  expect(router.state.location.pathname).toBe('/');
  await clicar('Descartar alterações');
  expect(router.state.location.pathname).toBe('/lista');
  const aposSair = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(aposSair);
  expect(aposSair.defaultPrevented).toBe(false);
});

test('Mantém a aprovação retraída por documento e preserva as destinações, autoria e cancelamento', async () => {
  const data = '2026-12-07T00:15:05Z';
  const aprovada = { ...rascunho, situacao: 'APROVADA', acoes: { historico: true }, alteradaEm: data,
    resumo: { ...rascunho.resumo, saldo: -114000 },
    aprovacao: { usuario: 'Administrador', data, destino: { destinacoes: [] } },
    regularizacao: { situacao: 'REGULARIZADA', saldoRegularizado: { destino: {
      destinacoes: [{ tipo: 'Reembolso à chefia', valor: 100000 }, { tipo: 'Reembolso à chefia', valor: 14000 }],
      responsavel: 'ELENICE E MAH', observacao: 'Comprovante conferido.',
    } }, cancelamentoAtividade: { usuario: 'Financeiro', motivo: 'Autorização registrada.' } },
  };
  const trocarDocumento = await renderizar(aprovada);
  const resumo = document.querySelector('dl[aria-label="Resumo financeiro"]');
  expect([...resumo.querySelectorAll('dt')].map((campo) => campo.textContent)).toEqual([
    'Participantes', 'Valor individual', 'Créditos utilizados', 'Valores pagos', 'Outras receitas', 'Total das receitas',
    'Total das despesas', 'Saldo', 'Situação',
  ]);
  expect(resumo.textContent).toContain(moeda(-114000));
  expect(resumo.textContent).toContain('Aprovada');
  const titulo = `Aprovação registrada por Administrador em ${horario(data)}.`;
  const detalhes = () => document.getElementById(botao(titulo).getAttribute('aria-controls'));
  expect(botao(titulo).getAttribute('aria-expanded')).toBe('false');
  expect(detalhes().textContent).toBe('');

  await clicar(titulo);
  expect(botao(titulo).getAttribute('aria-expanded')).toBe('true');
  for (const texto of ['Saldo regularizada.', moeda(100000), moeda(14000), 'Responsável pela regularização · ELENICE E MAH',
    'Comprovante conferido.', 'Cancelamento da atividade autorizado por Financeiro · Autorização registrada.']) {
    expect(detalhes().textContent).toContain(texto);
  }
  await act(async () => detalhes().querySelector('p').click());
  expect(botao(titulo).getAttribute('aria-expanded')).toBe('false');
  expect(detalhes().inert || detalhes().hasAttribute('inert')).toBe(true);
  await clicar(titulo);
  await trocarDocumento({ ...aprovada, id: 39, numero: '000039' });
  expect(botao(titulo).getAttribute('aria-expanded')).toBe('false');
  expect(detalhes().textContent).toBe('');
  expect(axios.get).not.toHaveBeenCalled();
});

test('Oferece o motivo da rejeição sob demanda e mantém o bloqueio financeiro visível', async () => {
  const data = '2026-12-07T00:15:05Z';
  const mensagem = 'Atividade cancelada. Motivo: o local está indisponível.';
  const trocarDocumento = await renderizar({ ...rascunho, situacao: 'REJEITADA', acoes: { historico: true },
    rejeicao: { usuario: 'Financeiro', data, motivo: 'Conferir os comprovantes.' },
    regularizacao: { divergencia: 'PENDENTE', ultimaDivergencia: mensagem },
  });
  const rejeicao = `Última rejeição por Financeiro em ${horario(data)}.`;
  expect(botao(rejeicao).getAttribute('aria-expanded')).toBe('false');
  expect(document.body.textContent).not.toContain('Conferir os comprovantes.');
  expect([...document.querySelectorAll('[role="alert"]')].some((alerta) => alerta.textContent === mensagem)).toBe(true);
  await clicar(rejeicao);
  expect(document.body.textContent).toContain('Conferir os comprovantes.');

  await trocarDocumento({ ...rascunho, id: 40, situacao: 'APROVADA', acoes: {},
    aprovacao: { usuario: 'Financeiro', data, destino: { destinacoes: [] } },
    regularizacao: { situacao: 'PENDENTE', divergencia: 'REGULARIZADA', ultimaDivergencia: 'Estorno nº 5 após a aprovação.' },
  });
  expect(document.body.textContent).toContain('Saldo pendente. Aprovação registrada por Financeiro');
  expect(document.body.textContent).not.toContain('Estorno nº 5 após a aprovação.');
  await clicar('Última divergência financeira');
  expect(document.body.textContent).toContain('Estorno nº 5 após a aprovação.');
});
