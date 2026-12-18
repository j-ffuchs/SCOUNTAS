import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { webcrypto } from 'node:crypto';
import { TextEncoder } from 'util';
import axios from 'axios';

jest.mock('axios', () => ({ defaults: {}, post: jest.fn() }));
global.TextEncoder ??= TextEncoder;
const { EventoContasAcao } = require('./EventoContasAcao');

test('Aprovação de evento com recebimento pendente usa a versão lida', async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  Object.defineProperty(window, 'crypto', { value: webcrypto, configurable: true });
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const doc = { id: 12, versao: 3, reservas: [], conteudo: { despesas: [], receitas: [] }, apuracao: { resumo: { pendente: 12500 } } };
  const atualizado = { ...doc, situacao: 'APROVADA', efetivacaoId: null };
  const concluir = jest.fn();
  axios.post.mockResolvedValue({ data: atualizado });
  try {
    await act(async () => root.render(<EventoContasAcao doc={doc} acao="aprovar" concluir={concluir} fechar={jest.fn()} />));
    expect(document.querySelector('[role="alert"]').textContent).toMatch(/aguardará a liquidação/);
    await act(async () => document.querySelector('button[type="submit"]').click());
    expect(axios.post).toHaveBeenCalledWith('/api/prestacoes-eventos/12/acoes/aprovar',
      expect.objectContaining({ versao: 3 }), { headers: { 'Idempotency-Key': expect.any(String) } });
    expect(concluir).toHaveBeenCalledWith(atualizado);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    delete global.IS_REACT_ACT_ENVIRONMENT;
  }
});
