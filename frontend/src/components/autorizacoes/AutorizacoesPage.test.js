import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import axios from 'axios';
import { createTheme, ThemeProvider } from '@mui/material/styles';
import AutorizacoesPage from './AutorizacoesPage';
import { API } from './autorizacaoUi';

jest.mock('axios', () => ({ defaults: {}, get: jest.fn(), post: jest.fn() }));
jest.mock('react-router-dom', () => jest.requireActual('react-router'));
jest.mock('../ui/ConfirmProvider', () => ({ useConfirm: () => async () => true }));
jest.mock('../ui/PageShell', () => ({ children }) => children);
jest.mock('shared/components/3TonDataGrid', () => {
  const grid = jest.requireActual('shared/components/3TonDataGrid');
  return { ...grid, ThreeTonDataGridWithSearch: (props) => <grid.ThreeTonDataGridWithSearch {...props}
    virtualization={false} persistPreferences={false} /> };
});

const botao = (escopo, rotulo) => [...escopo.querySelectorAll('button')]
  .find((item) => (item.getAttribute('aria-label') || item.textContent.trim()) === rotulo);
const linha = (escopo, texto) => [...escopo.querySelectorAll('[role="row"]')]
  .find((item) => item.textContent.includes(texto));

test('a última conferência atualiza o detalhe e a grade para autorização concluída', async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const assinado = { id: 2, tipo: 'ASSINADO', sha256: 'a'.repeat(64), nome: 'Autorizacao_-_Bivaque_com_GE_Leoes_assinado_assinado_assinado.pdf' };
  const data = '2026-12-09T15:00:00.000Z';
  let autorizacao = {
    id: 5, versao: 6, revisao: 1, numero: 'AAE-2026-000002', situacao: 'AGUARDANDO_CONFERENCIA', fluxoGuiado: true,
    descricao: 'Atividade da origem', secaoId: 1, chefeId: 2, membros: [], secoes: [],
    selecao: { secoes: [], participantes: [], assistentes: [] },
    pdfs: [{ id: 1, tipo: 'ORIGINAL', modelo: 'PADRAO' }, assinado],
    parecer: { decisao: 'DEFERIDA', usuario: 'Dirigente', registradoEm: data },
    acoes: { pdf: true, conferir: true },
    workflow: {
      etapas: [], checklist: [], pendencias: [], documento: { vigente: true },
      assinaturas: { conferidas: 2, obrigatorias: 3 },
      proximaAcao: { titulo: 'Conferir assinaturas', responsavel: 'Presidência ou ADMIN', codigo: 'conferir', disponivel: true },
    },
    signatarios: [
      { papel: 'CHEFE', funcao: 'Chefia', nome: 'Chefia local', conferidoEm: data },
      { papel: 'METODOS', funcao: 'Diretoria', nome: 'Diretoria de Métodos', conferidoEm: data },
      { papel: 'PRESIDENTE', funcao: 'Presidência', nome: 'Presidente do Grupo', conferidoEm: null, podeConferir: true },
    ],
  };
  axios.get.mockImplementation(async (url) => {
    if (url === `${API}/opcoes`) return { data: { secoes: [], chefes: [], contas: [], atividades: [] } };
    if (url === `${API}/5`) return { data: autorizacao };
    if (url === API) return { data: [
      { ...autorizacao, decisao: autorizacao.parecer.decisao, temAssinado: true,
        conferidas: autorizacao.signatarios.filter((s) => s.conferidoEm).length },
      { id: 6, descricao: 'Atividade da derivada', tipo: 'DERIVADA', situacao: 'RASCUNHO', conferidas: 0, acoes: {} },
      { id: 1, descricao: 'Autorização legada', situacao: 'AUTORIZADA', conferidas: 3, acoes: {} },
    ] };
    return { data: [] };
  });
  axios.post.mockImplementation(async () => {
    autorizacao = { ...autorizacao, versao: 7, situacao: 'AUTORIZADA', acoes: { pdf: true },
      workflow: { ...autorizacao.workflow, assinaturas: { obrigatorias: 3, conferidas: 3 },
        proximaAcao: { titulo: 'Autorização concluída' } },
      signatarios: autorizacao.signatarios.map((s) => ({ ...s, conferidoEm: data })) };
    return { data: autorizacao };
  });

  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const router = createMemoryRouter(
    [{ path: '/atividades/autorizacoes', element: <AutorizacoesPage /> }],
    { initialEntries: ['/atividades/autorizacoes?documento=5'] },
  );
  try {
    await act(async () => root.render(
      <ThemeProvider theme={createTheme()}>
        <RouterProvider router={router} />
      </ThemeProvider>
    ));
    expect(linha(host, 'Autorização legada').textContent).toContain('Sem registro');
    const derivada = linha(host, 'Atividade da derivada');
    expect(derivada.textContent).toContain('Pendente de parecer');
    expect(derivada.querySelector('[title="A diretoria registra o parecer após receber a solicitação."]')).toBeTruthy();
    expect(linha(host, 'Atividade da origem').textContent).toContain('2/3');
    const dialogo = document.querySelector('[role="dialog"]');
    await act(async () => botao(dialogo, 'Documentação').click());
    const painel = dialogo.querySelector('#aae-painel');
    expect(painel.textContent).not.toContain('assinaturas obrigatórias conferidas');
    expect(painel.textContent).not.toContain('Compare o PDF com o padrão');
    await act(async () => botao(painel, 'Histórico de versões').click());
    expect(painel.querySelector('table')).toBeNull();
    expect(painel.textContent).toContain('Nenhuma versão registrada.');
    await act(async () => botao(dialogo, 'Abrir conferência').click());
    expect(botao(painel, 'Signatários').getAttribute('aria-selected')).toBe('true');
    const tituloPdf = [...painel.querySelectorAll('h6')].find((item) => item.textContent === 'PDF assinado');
    expect(tituloPdf.nextElementSibling.textContent).toBe(assinado.nome);
    expect(tituloPdf.nextElementSibling.classList.contains('MuiTypography-caption')).toBe(true);
    expect(painel.textContent).not.toContain(assinado.sha256);
    const tabela = painel.querySelector('table[aria-label="Signatários da autorização"]');
    expect([...tabela.tHead.rows[0].cells].map((celula) => celula.textContent))
      .toEqual(['Signatários da autorização', 'Nome completo', 'Etapa', 'Situação', 'Ações']);
    expect(tabela.tBodies[0].rows).toHaveLength(3);
    expect(painel.querySelector('[role="grid"], input')).toBeNull();
    const presidente = [...tabela.tBodies[0].rows].find((item) => item.textContent.includes('Presidente do Grupo'));
    expect(botao(presidente, 'Rejeitar assinatura')).toBeTruthy();
    expect(botao(tabela.tBodies[0].rows[0], 'Conferir assinatura')).toBeUndefined();
    await act(async () => botao(presidente, 'Conferir assinatura').click());

    expect(axios.post).toHaveBeenCalledWith(`${API}/5/acoes/conferir`, {
      versao: 6, documentoId: assinado.id, sha256: assinado.sha256, papel: 'PRESIDENTE', conferida: true, confirmado: true,
    });
    expect(document.querySelector('[role="dialog"]')).toBe(dialogo);
    expect(painel.textContent).not.toContain('assinaturas obrigatórias conferidas');
    expect([...painel.querySelectorAll('tbody tr')].filter((row) => row.textContent.includes('Assinatura conferida')))
      .toHaveLength(3);
    expect(dialogo.textContent).toContain('Autorização concluída');
    expect(botao(dialogo, 'Autorizar atividade')).toBeUndefined();
    expect(botao(dialogo, 'Atualizar situação')).toBeUndefined();
    const origem = linha(host, 'Atividade da origem');
    expect(origem.textContent).toContain('Autorizada');
    expect(origem.textContent).toContain('Deferida');
    expect(origem.textContent).toContain('3/3');
    expect(linha(host, 'Atividade da derivada').textContent).toContain('Pendente de parecer');
  } finally {
    await act(async () => root.unmount());
    host.remove();
    delete global.IS_REACT_ACT_ENVIRONMENT;
  }
}, 20000);
