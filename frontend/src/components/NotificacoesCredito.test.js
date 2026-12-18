import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import axios from 'axios';
import NotificacoesCredito from './NotificacoesCredito';
import { acaoNotificacaoCredito } from './acaoNotificacaoCredito';
import { formatCurrency } from './ui/format';

test.each(['Marcar como lida', 'Marcar todas como lidas'])('%s mantém a pendência e atualiza o sino', async (rotulo) => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement('div');
  document.body.append(container);
  const mounted = createRoot(container);
  const navegar = jest.fn();
  let grupos = [{ situacao: 'AUTORIZADA', quantidade: 2, valor: '35.00', desde: '2026-01-02', versao: 'v1' }];
  axios.get.mockImplementation(async () => ({ data: grupos }));
  try {
    await act(async () => mounted.render(<NotificacoesCredito financeiro historico={false} usuarioId={71} onConsultar={navegar} />));
    const sino = container.querySelector('button');
    sino.getBoundingClientRect = () => ({ top: 10, bottom: 50, left: 10, right: 50, width: 40, height: 40 });
    await act(async () => sino.click());
    const painel = document.querySelector('[role="dialog"]');
    const botao = (texto) => [...painel.querySelectorAll('button')].find((b) => b.textContent === texto);
    await act(async () => botao(rotulo).click());
    expect(botao('Marcar todas como lidas').disabled).toBe(true);
    expect(sino.getAttribute('aria-label')).toBe('Notificações');
    expect(painel.textContent).toContain('2 solicitações');
    await act(async () => botao('Consultar solicitações').click());
    expect(navegar).toHaveBeenCalledWith('AUTORIZADA');
    grupos = [];
    await act(async () => sino.click());
    expect(document.querySelector('[role="dialog"]').textContent).toContain('Nenhuma notificação');
  } finally {
    await act(async () => mounted.unmount());
    container.remove();
    localStorage.clear();
  }
});

jest.mock('axios', () => ({ defaults: {}, get: jest.fn(), put: jest.fn() }));

test('Os avisos de caixa abrem a solicitação pelo UUID no fluxo autorizado', () => {
  const caixaSolicitacaoId = 'e435a7ae-8704-4b4e-b8a4-d947939890fa';
  const caixa = { tipo: 'SOLICITACAO_CAIXA', caixaSolicitacaoId };
  expect(acaoNotificacaoCredito(caixa).destino).toBe(`/caixas/solicitacoes?documento=${caixaSolicitacaoId}`);
  expect(acaoNotificacaoCredito({ ...caixa, financeiro: true }).destino).toBe(`/caixas/autorizacao?documento=${caixaSolicitacaoId}`);
  expect(acaoNotificacaoCredito({ ...caixa, caixaSolicitacaoId: 'invalido' })).toBeNull();
});

test.each(['AUTORIZADA', 'REJEITADA', 'PAGA'])('Resolve a origem de %s somente com ID válido', (situacao) => {
  expect(acaoNotificacaoCredito({ situacao, solicitacaoId: 42 }).state).toEqual({ consultarSolicitacao: 42 });
  for (const solicitacaoId of [null, undefined, -1, '42', 2147483648]) {
    expect(acaoNotificacaoCredito({ situacao, solicitacaoId })).toBeNull();
  }
});

test('Atualiza o sininho em uma sessão aberta, exibe o pagamento e registra a leitura', async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  jest.useFakeTimers();
  const visibilidade = jest.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const aviso = {
    id: 7, solicitacaoId: 42, dataSolicitacao: '2026-11-20', atividadeDescricao: 'Acampamento',
    chefeNome: 'Chefe da Fênix', quantidade: 3, valor: 120, situacao: 'PAGA', decisor: 'Dirigente',
    decisaoEm: '2026-11-21T15:30:00.000Z', dataPagamento: '2026-11-22', responsavelPagamento: 'Tesoureiro',
    criadaEm: '2026-11-22T14:00:00.000Z', lida: false,
  };
  let total = 0;
  axios.get.mockImplementation(async (url) => ({
    data: url.endsWith('/nao-lidas') ? { total } : { itens: [aviso], proximaPagina: null },
  }));
  axios.put.mockImplementation(async () => { total = 0; });

  try {
    const navegar = jest.fn();
    await act(async () => root.render(<NotificacoesCredito onNavegar={navegar} />));
    const sininho = container.querySelector('button');
    sininho.getBoundingClientRect = () => ({ top: 10, bottom: 50, left: 10, right: 50, width: 40, height: 40 });
    expect(sininho.getAttribute('aria-label')).toBe('Notificações');

    total = 1;
    await act(async () => jest.advanceTimersByTime(15000));
    expect(sininho.getAttribute('aria-label')).toBe('Notificações (1 não lidas)');
    await act(async () => sininho.click());

    const painel = document.querySelector('[role="dialog"]');
    expect(painel.textContent).toContain('Pagamento da solicitação registrado');
    expect([...painel.querySelectorAll('dd')].map((campo) => campo.textContent)).toEqual([
      'Nº 42 · 20/11/2026', 'Acampamento', 'Chefe da Fênix', '3', formatCurrency(120),
      expect.stringContaining('Dirigente · 21/11/2026'), 'Tesoureiro · 22/11/2026',
    ]);
    const consultar = [...painel.querySelectorAll('button')].find((botao) => botao.textContent === 'Consultar solicitação');
    await act(async () => { consultar.click(); consultar.click(); });
    expect(navegar).toHaveBeenCalledTimes(1);
    expect(navegar).toHaveBeenCalledWith('/solicitacoes', { state: { consultarSolicitacao: 42 } });
    expect(axios.put).toHaveBeenCalledWith('/api/notificacoes/7/lida', undefined, expect.any(Object));
    expect(sininho.getAttribute('aria-label')).toBe('Notificações');
    expect(painel.textContent).not.toContain('Marcar como lida');
  } finally {
    await act(async () => root.unmount());
    container.remove();
    visibilidade.mockRestore();
    jest.useRealTimers();
  }
});
test('A notificação de prestação de contas abre a consulta do documento correspondente', () => {
  expect(acaoNotificacaoCredito({ tipo: 'PRESTACAO_CONTAS', situacao: 'REJEITADA', prestacaoId: 42 })).toEqual({
    rotulo: 'Consultar prestação de contas', destino: '/atividades/prestacoes', state: { consultarPrestacao: 42 },
  });
  expect(acaoNotificacaoCredito({ tipo: 'PRESTACAO_CONTAS', prestacaoId: '42' })).toBeNull();
});
