import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import axios from 'axios';
import { filterRowsBySearch } from 'shared/components/3TonDataGrid/utils/grid-search';
import { AtividadePage } from './CadastroPages';
import { statusAtividade } from './statusAtividade';
import toGridColumns from '../ui/toGridColumns';

let mockUser;
let mockRecord;
let mockColumns;
jest.mock('axios', () => ({ defaults: {}, get: jest.fn(), post: jest.fn(), put: jest.fn() }));
jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ user: mockUser }) }));
jest.mock('react-router-dom', () => ({}));
jest.mock('./ResourcePage', () => ({ columns, renderForm }) => {
  mockColumns = columns;
  return renderForm({ record: mockRecord, onSaved: jest.fn() });
});

const sessoes = [{ id: 1, nome: 'Fênix', ramoNome: 'Escoteiro' }, { id: 2, nome: 'Lobo', ramoNome: 'Escoteiro' }];
const municipios = [{ id: 4202404, nome: 'Blumenau', uf: 'SC' }, { id: 4205902, nome: 'Gaspar', uf: 'SC' }];
const chefes = [{ id: 4, secaoId: 1, nome: 'Ana' }, { id: 5, secaoId: 1, nome: 'Pedro' }, { id: 6, secaoId: 2, nome: 'José' }];
const padroes = {
  sedeId: 4202404,
  horarios: [{ dia: 4, inicio: '09:00', fim: '11:00' }, { dia: 6, inicio: '14:30', fim: '17:30' }],
};

beforeEach(() => {
  axios.post.mockImplementation(async (url) => ({ data: url.endsWith('/avaliar')
    ? { obrigatoria: false, motivos: [] } : {} }));
  axios.get.mockImplementation(async (url) => ({ data: {
    '/api/sessoes': sessoes, '/api/municipios': municipios, '/api/atividades/padroes': padroes,
    '/api/atividades/responsaveis': chefes,
  }[url] }));
});

const atividade = {
  id: 10, sessaoId: 2, sessaoNome: 'Lobo', descricao: 'Acampamento',
  dataIni: '2026-11-23', dataFin: '2026-11-24', custo: 20,
};
const perfis = [
  ['Chefe', { perfil: 'ASSOCIADO', categoria: 'Chefe de Seção', sessaoId: 1 }, true],
  ['Assistente', { perfil: 'ASSOCIADO', categoria: 'Assistente', sessaoId: 1 }, true],
  ['ADMIN', { perfil: 'ADMIN' }, false],
  ['Dirigente com acesso', { perfil: 'ASSOCIADO', categoria: 'Dirigente', sessaoId: 1, menus: ['atividades'] }, false],
];
const casos = perfis.flatMap(([perfil, user, locked]) => [
  [perfil, 'criação', user, locked, null],
  [perfil, 'edição', user, locked, locked ? { ...atividade, sessaoId: 1, sessaoNome: 'Fênix' } : atividade],
]);

test.each(casos)('%s recebe o campo de seção adequado na %s', async (_, __, user, locked, record) => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  mockUser = user;
  mockRecord = record;
  const salvar = record ? axios.put : axios.post;
  salvar.mockClear();
  if (record) salvar.mockResolvedValue({ data: {} });
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<AtividadePage />));
    expect(container.textContent).not.toMatch(/Participantes previstos|Convidados previstos/);
    const select = container.querySelector('[role="combobox"]');
    expect(select.getAttribute('aria-disabled')).toBe(locked ? 'true' : null);
    if (record) expect(select.textContent).toContain(record.sessaoNome);
    if (locked) {
      expect(select.textContent).toContain('Fênix');
      expect(container.textContent).toContain(record
        ? 'A seção cadastrada está bloqueada para o seu perfil.'
        : 'Preenchida automaticamente com a sua seção. Campo bloqueado.');
    } else {
      select.getBoundingClientRect = () => ({ top: 10, bottom: 50, left: 10, right: 100, width: 90, height: 40 });
      await act(async () => select.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 })));
      await act(async () => document.querySelector(`[role="option"][data-value="${record ? '1' : '2'}"]`).click());
    }
    await act(async () => container.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    const sessaoId = locked || record ? '1' : '2';
    expect(salvar).toHaveBeenCalledWith(record ? '/api/atividades/10' : '/api/atividades', expect.objectContaining({ sessaoId }));
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});

const daSecaoDoChefe = { ...atividade, sessaoId: 1, sessaoNome: 'Fênix', secoes: [{ id: 1, responsavelId: 4, responsavel: 'Ana' }] };

test.each([null, daSecaoDoChefe])('A chefia escolhe outro chefe da própria seção e inclui uma seção (%p)', async (record) => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  mockUser = perfis[0][1];
  mockRecord = record;
  const salvar = record ? axios.put : axios.post;
  salvar.mockClear();
  if (record) salvar.mockResolvedValue({ data: {} });
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const selecionar = async (label, nome) => {
    const campo = [...container.querySelectorAll('input[role="combobox"]')].find((input) => input.labels[0]?.textContent === label);
    await act(async () => campo.focus());
    await act(async () => campo.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })));
    const opcoes = [...document.querySelectorAll('[role="option"]')];
    expect(opcoes.some((item) => item.textContent === 'José')).toBe(false);
    await act(async () => opcoes.find((item) => item.textContent.includes(nome)).click());
  };
  try {
    await act(async () => root.render(<AtividadePage />));
    await selecionar('Responsável pela seção', 'Pedro');
    await selecionar('Adicionar seção participante', 'Lobo');
    const caixas = container.querySelectorAll('input[type="checkbox"]');
    expect(caixas[1].disabled).toBe(true);
    expect(caixas[1].checked).toBe(false);
    await act(async () => container.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    const [, payload] = salvar.mock.calls[0];
    expect(payload).toEqual(expect.objectContaining({ sessaoId: '1', responsavelId: 5, secoesAdicionadas: [2] }));
    expect(payload).not.toHaveProperty('secoes');
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});

test.each([null, daSecaoDoChefe])('Preenche o fim ao alterar o início e permite corrigir o período (%p)', async (record) => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  mockUser = perfis[0][1];
  mockRecord = record;
  const salvar = record ? axios.put : axios.post;
  salvar.mockClear();
  if (record) salvar.mockResolvedValue({ data: {} });
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const alterar = (input, value) => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const enviar = () => act(async () => {
    container.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });

  try {
    await act(async () => root.render(<AtividadePage />));
    const [inicio, fim] = container.querySelectorAll('input[type="date"]');
    expect([inicio.value, fim.value]).toEqual([record?.dataIni || '', record?.dataFin || '']);
    await alterar(inicio, '2026-11-27');
    expect(fim.value).toBe('2026-11-27');
    expect(fim.min).toBe('2026-11-27');
    await alterar(fim, '2026-11-26');
    expect(fim.validity.rangeUnderflow).toBe(true);
    expect(container.textContent).toContain('A data final não pode ser anterior à data inicial.');
    await enviar();
    expect(salvar).not.toHaveBeenCalled();
    await alterar(fim, '2026-11-29');
    await alterar(container.querySelector('input[type="number"]'), '45');
    expect(fim.value).toBe('2026-11-29');
    await enviar();
    expect(salvar).toHaveBeenCalledWith(record ? '/api/atividades/10' : '/api/atividades',
      expect.objectContaining({ dataIni: '2026-11-27', dataFin: '2026-11-29' }));
    await alterar(inicio, '2026-11-30');
    expect(fim.value).toBe('2026-11-30');
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});

test.each([null, { ...daSecaoDoChefe, emSede: false, municipioId: 4205902, horaInicio: '10:25', horaFim: '16:50' }])(
  'Aplica os padrões na inclusão e preserva os dados salvos na edição (%p)', async (record) => {
    global.IS_REACT_ACT_ENVIRONMENT = true;
    mockUser = perfis[0][1];
    mockRecord = record;
    const salvar = record ? axios.put : axios.post;
    salvar.mockClear();
    if (record) salvar.mockResolvedValue({ data: {} });
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () => root.render(<AtividadePage />));
      const municipio = [...container.querySelectorAll('input[role="combobox"]')]
        .find((campo) => campo.labels[0]?.textContent.startsWith('Município / UF'));
      const local = [...container.querySelectorAll('[role="combobox"]')].find((campo) => campo.textContent.includes('sede'));
      const [horaInicio, horaFim] = container.querySelectorAll('input[type="time"]');
      expect(local.compareDocumentPosition(municipio) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(local.textContent).toBe(record ? 'Fora da sede do Grupo Escoteiro' : 'Na sede do Grupo Escoteiro');
      expect(municipio.disabled).toBe(!record);
      expect(municipio.value).toBe(record ? 'Gaspar/SC' : 'Blumenau/SC');
      expect([horaInicio.value, horaFim.value]).toEqual(record ? ['10:25', '16:50'] : ['09:00', '11:00']);

      const alterar = (input, value) => act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      const dataInicial = container.querySelector('input[type="date"]');
      await alterar(dataInicial, '2026-12-12');
      expect([horaInicio.value, horaFim.value]).toEqual(record ? ['10:25', '16:50'] : ['14:30', '17:30']);
      if (!record) {
        await alterar(horaInicio, '10:00');
        await alterar(dataInicial, '2026-12-17');
        expect([horaInicio.value, horaFim.value]).toEqual(['10:00', '11:00']);
      }

      local.getBoundingClientRect = () => ({ top: 10, bottom: 50, left: 10, right: 100, width: 90, height: 40 });
      await act(async () => local.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 })));
      await act(async () => document.querySelector(`[role="option"][data-value="${Boolean(record)}"]`).click());
      expect(municipio.disabled).toBe(Boolean(record));
      expect(municipio.value).toBe(record ? 'Blumenau/SC' : '');

      if (!record) {
        await act(async () => local.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 })));
        await act(async () => document.querySelector('[role="option"][data-value="true"]').click());
      }
      await act(async () => container.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
      expect(salvar).toHaveBeenCalledWith(record ? '/api/atividades/10' : '/api/atividades',
        expect.objectContaining({ emSede: true, municipioId: 4202404 }));
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  },
);

test.each([
  ['2026-11-20', '2026-11-22', 'ABERTA', 'ENCERRADA'],
  ['2026-11-30', '2026-12-02', 'ABERTA', 'PROGRAMADA'],
  ['2026-11-26', '2026-11-28', 'ABERTA', 'EM_ANDAMENTO'],
  ['2026-11-27', '2026-11-28', 'ABERTA', 'EM_ANDAMENTO'],
  ['2026-11-26', '2026-11-27', 'ABERTA', 'EM_ANDAMENTO'],
  ['2026-11-27', '2026-11-27', 'ABERTA', 'EM_ANDAMENTO'],
  ['2026-11-20', '2026-11-22', 'CANCELADA', 'CANCELADA'],
  ['2026-11-30', '2026-12-02', 'CANCELADA', 'CANCELADA'],
  [null, null, 'CANCELADA', 'CANCELADA'],
  [null, '2026-11-27', 'ABERTA', 'NAO_DEFINIDA'],
  ['2026-11-27', null, 'ABERTA', 'NAO_DEFINIDA'],
])('Calcula o status de %s a %s com situação %s', (dataIni, dataFin, situacao, esperado) => {
  expect(statusAtividade({ dataIni, dataFin, situacao }, '2026-11-27')).toBe(esperado);
});

test('A coluna Status muda na meia-noite de São Paulo com a tela aberta', async () => {
  jest.useFakeTimers().setSystemTime(new Date('2026-11-27T02:59:45Z'));
  global.IS_REACT_ACT_ENVIRONMENT = true;
  mockUser = perfis[0][1];
  mockRecord = null;
  const container = document.createElement('div');
  const root = createRoot(container);
  const registro = { ...atividade, dataIni: '2026-11-27', dataFin: '2026-11-27' };
  const lerStatus = () => {
    const coluna = toGridColumns(mockColumns).find(({ id }) => id === 'status');
    return coluna.textValue(coluna.accessor(registro));
  };
  try {
    await act(async () => root.render(<AtividadePage />));
    expect(lerStatus()).toBe('Programada');
    const pesquisarProgramadas = () => filterRowsBySearch([registro], toGridColumns(mockColumns), [
      { columnId: 'status', tipo: 'S', operador: '=', valor: 'Programada' },
    ]);
    expect(pesquisarProgramadas()).toEqual([registro]);
    await act(async () => jest.advanceTimersByTime(15_000));
    expect(lerStatus()).toBe('Em andamento');
    expect(pesquisarProgramadas()).toEqual([]);
  } finally {
    await act(async () => root.unmount());
    jest.useRealTimers();
  }
});
