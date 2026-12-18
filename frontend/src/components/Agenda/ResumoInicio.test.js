import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import axios from 'axios';
import ResumoInicio from './ResumoInicio';
import { formatCurrency } from '../ui/format';

jest.mock('axios', () => ({ defaults: {}, get: jest.fn() }));
jest.mock('react-router-dom', () => ({ Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a> }));

const dirigente = { perfil: 'ASSOCIADO', categoria: 'Dirigente' };

test.each([
  ['ADMIN', { perfil: 'ADMIN' }, true, true],
  ['Dirigente com acesso a solicitações', { ...dirigente, menus: ['atividades', 'solicitacoes-ramo'] }, true, true],
  ['Dirigente com acesso a atividades', { ...dirigente, menus: ['atividades'] }, true, false],
  ['Chefe de Seção', { perfil: 'ASSOCIADO', categoria: 'Chefe de Seção' }, false, true],
])('Exibe as colunas de próximas atividades para %s', async (_, user, exibirSecao, exibirTotal) => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  axios.get.mockResolvedValueOnce({ data: {
    atividades: [{
      id: 1, descricao: 'Acampamento', dataInicio: '2026-12-05', dataFim: '2026-12-06',
      custoIndividual: '32.50', sessaoNome: 'Tropa Fênix',
      ...(exibirTotal && { totalSolicitado: 0 }),
    }],
    solicitacoes: { ABERTA: 0, REJEITADA: 0, AUTORIZADA: 0, BAIXADA: 0 },
  } });

  try {
    await act(async () => root.render(<ResumoInicio user={user} />));
    const tabela = container.querySelector('table');
    expect(tabela.getAttribute('aria-labelledby')).toBe('resumo-atividades');
    expect([...tabela.tHead.rows[0].cells].map((cell) => cell.textContent)).toEqual([
      'Próximas Atividades', 'Início', 'Custo',
      ...(exibirTotal ? ['Total solicitado'] : []),
      ...(exibirSecao ? ['Seção'] : []),
    ]);
    expect([...tabela.tBodies[0].rows[0].cells].map((cell) => cell.textContent)).toEqual([
      'Acampamento', '05/12/2026', formatCurrency(32.50),
      ...(exibirTotal ? [formatCurrency(0)] : []),
      ...(exibirSecao ? ['Tropa Fênix'] : []),
    ]);
    if (exibirSecao) {
      expect(getComputedStyle(tabela.tBodies[0].rows[0].lastElementChild).whiteSpace).toBe('nowrap');
    }
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});
