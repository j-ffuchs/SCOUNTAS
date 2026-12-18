import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { TextEncoder } from 'util';
import axios from 'axios';
import { toXlsx } from 'shared/components/3TonDataGrid';
import { downloadFile } from 'shared/components/3TonDataGrid/utils/export';
import { useAuth } from '../../auth/AuthContext';
import { ConfirmProvider } from '../ui/ConfirmProvider';
import { TagSearchPanel as MockTagSearchPanel } from '../TagSearchPanel';
import HistoricoAssociadoPage from './HistoricoAssociadoPage';

jest.mock('axios', () => ({ defaults: {}, get: jest.fn() }));
jest.mock('../../auth/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('../ui/PageShell', () => ({ children }) => children);
jest.mock('shared/components/3TonDataGrid/utils/export', () => ({ downloadFile: jest.fn() }));
jest.mock('shared/components/3TonDataGrid', () => {
  const { GridAdditionalFilterActions } = jest.requireActual('shared/components/3TonDataGrid/components/GridAdditionalFilterActions');
  return {
  toXlsx: jest.fn((data) => jest.requireActual('shared/components/3TonDataGrid/utils/xlsx').toXlsx(data)),
  XLSX_MIME_TYPE: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ThreeTonDataGridWithSearch: ({ rows, columns, search, queryState, onQueryStateChange, additionalFilters }) => (
    <section>
      <MockTagSearchPanel {...search} columns={[{ id: 'nome', label: 'Nome' }]} />
      <GridAdditionalFilterActions filters={additionalFilters} canChange={() => true}
        resetPage={() => onQueryStateChange({ ...queryState, page: 1 })} />
      <button onClick={() => onQueryStateChange({ ...queryState, page: 2 })}>Página 2 de beneficiários</button>
      <table>
        <thead><tr>{columns.map((column) => <th key={column.id}>{column.header}</th>)}</tr></thead>
        <tbody>{rows.map((row) => <tr key={row.id}>
          {columns.map((column) => <td key={column.id}>
            {column.format ? column.format(row[column.accessor], row) : row[column.accessor]}
          </td>)}
        </tr>)}</tbody>
      </table>
    </section>
  ),
  ThreeTonDataGrid: ({ rows, columns, additionalFilters }) => (
    <section aria-label="Tabela de ocorrências">
      <GridAdditionalFilterActions filters={additionalFilters} canChange={() => true} resetPage={() => {}} />
      {rows.map((row) => <div key={row.id}>
        {columns.find(({ id }) => id === 'fato').format(row.fato, row)}
        {columns.find(({ id }) => id === 'texto').format(row.texto, row)}
      </div>)}
    </section>
  ),
  };
});

const api = '/api/historico-associado/associados';
const apiSessoes = '/api/historico-associado/sessoes';
const pessoas = [
  { id: 1, nome: 'Ana', inscricao: '0001/3', ativo: true, sessao: 'Tropa', saldoDisponivel: 90.5 },
  { id: 2, nome: 'Bia', inscricao: '0002/4', ativo: false, saldoDisponivel: 0 },
];
const ocorrencia = {
  id: 6, dataHora: '2026-11-26T16:15:00.000Z', usuario: 'Dirigente', texto: 'Valor de R$ 11,00 devolvido.',
  fato: 'CREDITO_ESTORNADO', origem: { tipo: 'ESTORNO', id: 42 },
  dados: { baixaId: 18, partes: ['Valor de ', { texto: 'R$ 11,00', negrito: true }, ' devolvido.'] },
};
const documento = { data: '2026-11-26', situacao: 'EFETIVADA', valorTotal: 11, solicitacoes: [] };
const fatoDesconhecido = { id: 7, fato: 'Fato novo', dataHora: ocorrencia.dataHora, texto: 'Outra ocorrência' };

test('Abre o histórico por ação, preserva filtros entre visualizações e reinicia ao fechar', async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  global.TextEncoder = TextEncoder;
  useAuth.mockReturnValue({ user: {
    id: 1, perfil: 'ASSOCIADO', dirigente: true, menus: ['historico-associado', 'baixas'],
    escopoAcesso: { valido: true, podeSelecionar: true },
  } });
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const urls = () => axios.get.mock.calls.map(([url]) => new URL(url, 'http://localhost'));
  const dialogos = () => [...document.querySelectorAll('[role="dialog"]')];
  const clicar = (texto, scope = document) => act(async () => {
    const botao = [...scope.querySelectorAll('button')].find((element) =>
      element.textContent === texto || element.getAttribute('aria-label') === texto);
    expect(botao).toBeDefined();
    botao.click();
  });
  const alterarData = (input, value) => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const selecionarSessao = async (id) => {
    await clicar(id ? 'Filtros' : 'Filtros (1)', container);
    const modal = dialogos().at(-1);
    const campo = modal.querySelector('[role="combobox"]');
    campo.getBoundingClientRect = () => ({ top: 10, bottom: 50, left: 10, right: 100, width: 90, height: 40 });
    await act(async () => campo.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 })));
    await clicarOpcao(id);
    await clicar('Fechar', modal);
  };
  const clicarOpcao = (id) => act(async () => document.querySelector(`[role="option"][data-value="${id}"]`).click());
  axios.get.mockImplementation(async (url) => {
    const { pathname, searchParams } = new URL(url, 'http://localhost');
    if (pathname === apiSessoes) return { data: [{ id: 3, nome: 'Tropa', ramoNome: 'Escoteiro' }] };
    if (pathname === api) {
      const linhas = searchParams.get('busca') ? pessoas.slice(1) : pessoas;
      return { data: { linhas, total: linhas.length } };
    }
    if (pathname.startsWith('/api/baixas/')) return { data: documento };
    if (pathname.endsWith('/operadores')) return { data: [{ id: 7, nome: 'Dirigente' }] };
    const associado = pathname.includes('/1/') ? pessoas[0] : pessoas[1];
    if (pathname.endsWith('/resumo')) return { data: { associado, financeiro: { disponivel: associado.saldoDisponivel } } };
    if (pathname.endsWith('/exportacao')) {
      return { data: { associado: associado.nome, linhas: [{ ...ocorrencia, valor: 11 }] } };
    }
    return { data: associado.id === 1 ? { linhas: [ocorrencia, fatoDesconhecido], total: 26 } : { linhas: [], total: 0 } };
  });
  try {
    await act(async () => root.render(<ConfirmProvider><HistoricoAssociadoPage /></ConfirmProvider>));
    expect(urls().map((url) => url.pathname).sort()).toEqual([api, apiSessoes]);
    expect(urls().find((url) => url.pathname === api).searchParams.has('sessaoId')).toBe(false);
    expect(container.textContent).not.toContain('Nome · padrão');
    const titulos = [...container.querySelectorAll('th')].map((coluna) => coluna.textContent);
    const valores = (linha) => ['Nº Inscrição UEB', 'Ativo', 'Saldo disponível'].map((titulo) =>
      linha.cells[titulos.indexOf(titulo)].textContent.replace(/\s/g, ' '));
    const [ana, bia] = container.querySelectorAll('tbody tr');
    expect(valores(ana)).toEqual(['0001/3', 'Sim', 'R$ 90,50']);
    expect(valores(bia)).toEqual(['0002/4', 'Não', 'R$ 0,00']);
    await clicar('Página 2 de beneficiários');
    expect(urls().at(-1).searchParams.get('pagina')).toBe('2');
    await selecionarSessao('3');
    expect(urls().at(-1).searchParams.get('sessaoId')).toBe('3');
    expect(urls().at(-1).searchParams.get('pagina')).toBe('1');
    expect(dialogos()).toHaveLength(0);
    await clicar('Consultar Histórico de Ana');
    expect(dialogos()[0].textContent).toContain('Histórico de Ana');
    expect(dialogos()[0].textContent).toContain('Tropa');
    expect(dialogos()[0].textContent).toMatch(/R\$\s90,50/);
    expect(dialogos()[0].querySelector('strong').textContent).toBe('R$ 11,00');
    expect(dialogos()[0].querySelector('[aria-label="Linha do tempo de ocorrências"]')).toBeTruthy();

    await clicar('Ver origem');
    expect(dialogos().at(-1).textContent).toContain('Estorno #42');
    expect(dialogos().at(-1).textContent).toContain('Baixa original #18');
    await clicar('Estorno #42', dialogos().at(-1));
    expect(urls().at(-1).pathname).toBe('/api/baixas/42');
    expect(dialogos().at(-1).textContent).toContain('EFETIVADA');
    await clicar('Baixa original #18', dialogos().at(-1));
    expect(urls().at(-1).pathname).toBe('/api/baixas/18');
    await clicar('Fechar', dialogos().at(-1));

    await alterarData(dialogos()[0].querySelector('input[type="date"]'), '2026-11-25');
    expect(urls().at(-1).searchParams.get('de')).toBe('2026-11-25');
    const quantidade = urls().length;
    await clicar('Tabela');
    const tabela = dialogos()[0].querySelector('[aria-label="Tabela de ocorrências"]');
    expect(tabela.querySelector('strong').textContent).toBe('R$ 11,00');
    expect(tabela.querySelector('.MuiChip-outlined.MuiChip-colorWarning').textContent).toBe('Crédito estornado');
    expect(tabela.querySelector('.MuiChip-outlined.MuiChip-colorDefault').textContent).toBe('Fato novo');
    expect(urls()).toHaveLength(quantidade);
    await clicar('Próxima página');
    expect(urls().at(-1).searchParams.get('pagina')).toBe('2');
    expect(urls().at(-1).searchParams.get('de')).toBe('2026-11-25');
    expect(urls().at(-1).searchParams.get('direcao')).toBe('desc');
    await clicar('Exportar Excel');
    expect(axios.get).toHaveBeenLastCalledWith(api + '/1/exportacao',
      expect.objectContaining({ params: expect.objectContaining({ de: '2026-11-25' }) }));
    expect(toXlsx.mock.calls[0][0].rows.map((row) => row.map(({ raw }) => raw))).toEqual(expect.arrayContaining([
      ['Beneficiário', 'Ana', '', '', ''], expect.arrayContaining(['Dirigente', ocorrencia.texto, 11]),
    ]));
    expect(downloadFile).toHaveBeenCalled();
    await clicar('Limpar filtros', dialogos()[0]);
    expect(urls().at(-1).searchParams.get('pagina')).toBe('1');
    expect(urls().at(-1).searchParams.get('de')).toBe('');
    let concluirConsulta;
    axios.get.mockImplementationOnce(() => new Promise((resolve) => { concluirConsulta = resolve; }));
    await clicar('Próxima página');
    const { signal } = axios.get.mock.calls.at(-1)[1];
    await clicar('Fechar', dialogos()[0]);
    expect(dialogos()).toHaveLength(0);
    expect(signal.aborted).toBe(true);

    const pesquisa = container.querySelector('input[placeholder="Pesquisar pelo nome do associado"]');
    await alterarData(pesquisa, 'Bia Silva');
    await act(async () => pesquisa.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    expect(JSON.parse(urls().at(-1).searchParams.get('busca'))).toEqual([{ valor: 'Bia Silva', negativa: false }]);
    expect(urls().at(-1).searchParams.get('sessaoId')).toBe('3');
    await clicar('Limpar filtros', container);
    expect(urls().at(-1).searchParams.has('sessaoId')).toBe(false);
    expect(urls().at(-1).searchParams.get('busca')).toContain('Bia Silva');
    await clicar('Consultar Histórico de Bia');
    await act(async () => concluirConsulta({ data: { linhas: [ocorrencia], total: 26 } }));
    expect(dialogos()[0].textContent).toContain('Histórico de Bia');
    expect(dialogos()[0].textContent).not.toContain('R$ 11,00');
    expect(dialogos()[0].textContent).toContain('Nenhuma ocorrência registrada');
    expect(dialogos()[0].querySelector('[value="linha"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(urls().find((url) => url.pathname.endsWith('/2/ocorrencias')).searchParams.get('pagina')).toBe('1');
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});

test('Fixa o filtro de seção no vínculo do associado desde a primeira consulta', async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const consultar = () => act(async () => root.render(<HistoricoAssociadoPage />));
  const botao = (texto, escopo) => [...escopo.querySelectorAll('button')].find((el) => el.textContent === texto);
  const abrirFiltros = () => act(async () => botao('Filtros', container).click());
  const campoSecao = () => document.querySelector('[role="dialog"] [role="combobox"]');
  const consultas = () => axios.get.mock.calls.map(([url]) => {
    const { pathname, searchParams } = new URL(url, 'http://localhost');
    return [pathname, searchParams.get('sessaoId')];
  });
  const definirVinculo = (secaoId, secaoNome) => useAuth.mockReturnValue({ user: {
    id: 2, perfil: 'ASSOCIADO', dirigente: false, categoria: 'Chefe de Seção',
    escopoAcesso: { valido: Boolean(secaoId), podeSelecionar: false, ramoNome: 'Escoteiro', secaoId, secaoNome },
  } });
  axios.get.mockClear().mockResolvedValue({ data: { linhas: [], total: 0 } });
  definirVinculo(3, 'Tropa');

  try {
    await consultar();
    await abrirFiltros();
    expect(campoSecao().textContent).toBe('Escoteiro · Tropa');
    expect(campoSecao().getAttribute('aria-disabled')).toBe('true');
    expect(consultas()).toEqual([[api, '3']]);

    definirVinculo(4, 'Outra Tropa');
    await consultar();
    await abrirFiltros();
    expect(campoSecao().textContent).toBe('Escoteiro · Outra Tropa');
    expect(consultas()).toEqual([[api, '3'], [api, '4']]);

    definirVinculo(null, null);
    await consultar();
    expect(botao('Filtros', container).disabled).toBe(true);
    expect(axios.get).toHaveBeenCalledTimes(2);
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});
