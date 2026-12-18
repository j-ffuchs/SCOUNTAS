import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import axios from 'axios';
import { createTheme, ThemeProvider } from '@mui/material/styles';
import AutorizacaoDocumentos, { AcaoAutorizacao } from './AutorizacaoDocumentos';
import AutorizacaoEditor from './AutorizacaoEditor';
import { API, ROTULO_ENVIO_DIRETORIA } from './autorizacaoUi';

jest.mock('axios', () => ({ defaults: {}, get: jest.fn(), post: jest.fn(), put: jest.fn() }));
jest.mock('react-router-dom', () => ({ useBlocker: () => ({ state: 'unblocked' }) }));
const mockConfirm = jest.fn();
jest.mock('../ui/ConfirmProvider', () => ({ useConfirm: () => mockConfirm }));
jest.mock('./AutorizacaoPessoas', () => ({
  __esModule: true,
  default: () => null,
  SelecaoPessoas: ({ candidatos, confirmar }) => require('react').createElement(
    'button', { onClick: () => confirmar(candidatos.map((p) => p.id)) }, 'Confirmar convidados',
  ),
}));
jest.mock('../ui/AnexoPreviewModal', () => () => null);

const sedeId = 4202404;
const foraId = 4205902;
const opcoes = { sedeId, secaoInicial: 1, chefeInicial: 2, secoes: [], chefes: [], atividades: [] };
const municipios = [{ id: sedeId, nome: 'Blumenau', uf: 'SC' }, { id: foraId, nome: 'Gaspar', uf: 'SC' }];
const atividadeExterna = { id: 42, descricao: 'Excursão', secaoId: 1, secoes: [], emSede: false, municipioId: foraId };

test.each([
  { modo: 'light', sequencial: true, decisao: 'DEFERIDA', parecer: 'Deferimento' },
  { modo: 'dark', sequencial: false, decisao: 'INDEFERIDA', parecer: 'Indeferimento' },
])('exibe o histórico em linha do tempo no tema $modo', async ({ modo, sequencial, decisao, parecer }) => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const relogio = jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-13T03:30:00Z'));
  const doc = {
    id: 7, versao: 8, situacao: 'CANCELADA', fluxoGuiado: sequencial, secoes: [], pdfs: [], acoes: {},
    selecao: { secoes: [], participantes: [], assistentes: [] },
    workflow: sequencial ? { sequencial, etapas: [], finalizacao: { permitida: false } } : undefined,
  };
  const justificativa = 'Revisar as informações de segurança da atividade. '.repeat(10) + 'Trecho final da justificativa.';
  const registrados = [
    { id: 8, tipo: 'CANCELAMENTO', data: '2026-12-13T03:27:00Z', anterior: 'AUTORIZADA', atual: 'CANCELADA' },
    { id: 7, tipo: 'AUTORIZACAO', data: '2026-12-13T03:27:00Z' },
    { id: 6, tipo: 'ASSINATURA_CONFERIDA', data: '2026-12-13T03:20:00Z', usuario: 'Beatriz', funcao: 'PRESIDENTE',
      papel: 'METODOS', descricao: 'Conferência independente da assinatura de Carlos registrada.', observacao: 'Via conferida.' },
    { id: 5, tipo: 'ASSINATURA_CONFERIDA', data: '2026-12-13T03:19:00Z', usuario: 'Carlos', funcao: 'METODOS',
      papel: 'CHEFE', arquivo: { versaoDocumento: 2, sha256: 'hash-da-via' } },
    { id: 4, tipo: 'PARECER', data: '2026-12-13T02:59:00Z', usuario: 'Diretora', parecer: { decisao, justificativa } },
    { id: 3, tipo: 'REENVIO_AJUSTES', data: '2026-12-13T02:50:00Z', ajustes: 'Itinerário atualizado.',
      situacaoAnterior: 'DEVOLVIDA_PARA_AJUSTES', situacaoAtual: 'AGUARDANDO_PARECER' },
    { id: 2, tipo: 'DEVOLUCAO_AJUSTES', data: '2026-12-13T02:20:00Z', motivo: 'Corrigir itinerário.',
      situacaoAnterior: 'AGUARDANDO_PARECER', situacaoAtual: 'DEVOLVIDA_PARA_AJUSTES',
      etapaAnterior: 'ANALISE_DIRETORIA', etapaAtual: 'ELABORACAO' },
    { id: 1, tipo: 'CRIACAO', data: '2026-12-12T01:30:00Z', usuario: 'Chefia local' },
  ];
  let responderHistorico;
  axios.get.mockImplementation((url) => url === `${API}/7/historico`
    ? new Promise((resolve) => { responderHistorico = resolve; }) : Promise.resolve({ data: url === '/api/municipios' ? municipios : [] }));
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(<ThemeProvider theme={createTheme({ palette: { mode: modo } })}>
      <AutorizacaoEditor inicial={doc} modo="consultar" abaInicial="historico" opcoes={opcoes} atualizar={jest.fn()} fechar={jest.fn()} />
    </ThemeProvider>));
    const historico = document.querySelector('[aria-label="Histórico da autorização"]');
    expect(historico.querySelector('[aria-label="Carregando histórico"]')).toBeTruthy();
    await act(async () => responderHistorico({ data: registrados }));
    expect([...historico.querySelectorAll('h3')].map((h) => h.textContent)).toEqual([
      'Hoje — 13/12/2026', 'Ontem — 12/12/2026', '11/12/2026',
    ]);
    const eventos = [...historico.querySelectorAll('li')];
    expect(eventos.map((evento) => evento.querySelector('h4').textContent)).toEqual([
      'Cancelamento da autorização', 'Autorização concluída', 'Conferência de assinatura', 'Conferência de assinatura',
      parecer, 'Reenvio para a diretoria', 'Devolução para ajustes', 'Criação da autorização',
    ]);
    expect(eventos.filter((evento) => evento.textContent.includes('Último acontecimento'))).toEqual([eventos[0]]);
    expect(eventos[0].querySelector('time').textContent).toBe('00:27:00');
    expect(eventos[0].textContent).toContain('Autorizada → Cancelada');
    expect(eventos[0].querySelector('svg').getAttribute('aria-hidden')).toBe('true');
    expect(eventos[0].textContent).not.toContain('Responsável');
    expect(eventos[2].textContent).toContain('Responsável · Beatriz · Presidência');
    expect(eventos[2].textContent).toContain('Assinatura de Métodos Educativos');
    expect(eventos[2].textContent).toContain('Via conferida.');
    expect(eventos[3].querySelector('details').textContent).toContain('hash-da-via');
    expect(eventos[5].textContent).toContain('Devolvida para ajustes → Aguardando parecer');
    expect(eventos[5].textContent).toContain('Itinerário atualizado.');
    expect(eventos[6].textContent).toContain('Aguardando parecer → Devolvida para ajustes');
    expect(eventos[6].textContent).toContain('Parecer da diretoria → Elaboração');
    expect(eventos[7].textContent).toContain('Responsável · Chefia local');
    const expandir = eventos[4].querySelector('button');
    expect(expandir.textContent).toBe('Ver mais');
    expect(eventos[4].textContent).not.toContain('Trecho final da justificativa.');
    await act(async () => expandir.click());
    expect(expandir.getAttribute('aria-expanded')).toBe('true');
    expect(eventos[4].textContent).toContain('Trecho final da justificativa.');
    await act(async () => expandir.click());
    expect(expandir.getAttribute('aria-expanded')).toBe('false');
    expect(eventos[4].textContent).not.toContain('Trecho final da justificativa.');
  } finally {
    await act(async () => root.unmount());
    host.remove();
    relogio.mockRestore();
    delete global.IS_REACT_ACT_ENVIRONMENT;
  }
});

test('carrega o histórico na criação e após o cancelamento com a aba aberta', async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const alvo = `${API}/7/historico`;
  const salva = {
    id: 7, versao: 1, situacao: 'RASCUNHO', fluxoGuiado: true, secaoId: 1, chefeId: 2,
    membros: [], signatarios: [], secoes: [], pdfs: [], selecao: { secoes: [], participantes: [], assistentes: [] },
    acoes: { alterar: true, cancelar: true }, workflow: { sequencial: true, etapas: [], finalizacao: { permitida: false } },
  };
  const criacao = { id: 1, tipo: 'CRIACAO', data: '2026-12-13T13:00:00Z' };
  const cancelamento = { id: 2, tipo: 'CANCELAMENTO', data: '2026-12-13T14:00:00Z', motivo: 'Atividade suspensa.' };
  const consultas = jest.fn().mockRejectedValueOnce(new Error('Rede indisponível'))
    .mockResolvedValueOnce({ data: [] }).mockResolvedValueOnce({ data: [criacao] })
    .mockResolvedValue({ data: [cancelamento, criacao] });
  axios.get.mockImplementation(async (url) => url === alvo ? consultas() : { data: url === '/api/municipios' ? municipios : [] });
  axios.post.mockClear().mockImplementation(async (url) => {
    if (url === API) return { data: salva };
    if (url === `${API}/7/acoes/cancelar`) return { data: { ...salva, versao: 3, situacao: 'CANCELADA', acoes: {} } };
    return { data: null };
  });
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const painel = () => document.querySelector('[role="tabpanel"]');
  const botao = (nome, escopo = document) => [...escopo.querySelectorAll('button')].find((b) => b.textContent.trim() === nome);
  const atualizar = jest.fn();
  try {
    await act(async () => root.render(<ThemeProvider theme={createTheme()}>
      <AutorizacaoEditor inicial={null} modo="editar" abaInicial="historico" opcoes={opcoes} atualizar={atualizar} fechar={jest.fn()} />
    </ThemeProvider>));
    expect(painel().textContent).toContain('O histórico começa quando o rascunho é salvo.');
    expect(consultas).not.toHaveBeenCalled();
    await act(async () => botao('Salvar rascunho').click());
    expect(atualizar).toHaveBeenCalledWith(salva);
    expect(painel().textContent).toContain('Não foi possível consultar o histórico.');
    await act(async () => botao('Tentar novamente', painel()).click());
    expect(painel().textContent).toContain('Nenhuma movimentação registrada.');
    await act(async () => botao('Participantes (0)').click());
    await act(async () => botao('Histórico').click());
    expect(painel().querySelector('h4').textContent).toBe('Criação da autorização');

    await act(async () => botao('Cancelar autorização').click());
    const formulario = document.querySelector('form[role="dialog"]');
    const motivo = formulario.querySelector('textarea');
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(motivo, cancelamento.motivo);
      motivo.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => formulario.querySelector('[type="submit"]').click());
    expect(axios.post).toHaveBeenLastCalledWith(`${API}/7/acoes/cancelar`, { versao: 1, motivo: cancelamento.motivo });
    expect(botao('Histórico').getAttribute('aria-selected')).toBe('true');
    expect([...painel().querySelectorAll('h4')].map((h) => h.textContent)).toEqual([
      'Cancelamento da autorização', 'Criação da autorização',
    ]);
    expect(consultas).toHaveBeenCalledTimes(4);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    delete global.IS_REACT_ACT_ENVIRONMENT;
  }
});

test('abre a elaboração devolvida para a chefia antes de haver PDF para reenvio', async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const inicial = {
    id: 7, numero: 'AAE-2026-000007', revisao: 2, versao: 5, situacao: 'DEVOLVIDA_PARA_AJUSTES', fluxoGuiado: true,
    secaoId: 1, chefeId: 2, endereco: 'Rua da sede, 1', membros: [], secoes: [], pdfs: [],
    devolucao: { usuario: 'Diretora', funcao: 'Diretor Presidente', motivo: 'Corrigir endereço', registradoEm: '2026-12-11T12:00:00Z' },
    selecao: { secoes: [], participantes: [], assistentes: [] },
    acoes: { alterar: true, emitir: true, finalizar: false },
    workflow: { sequencial: true, etapas: [], finalizacao: { permitida: true, podeEnviar: false },
      proximaAcao: { codigo: 'emitir', titulo: 'Emitir PDF padrão', disponivel: true } },
  };
  axios.get.mockImplementation(async (url) => ({ data: url === '/api/municipios' ? municipios : [] }));
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(<ThemeProvider theme={createTheme()}>
      <AutorizacaoEditor inicial={inicial} modo="consultar" opcoes={opcoes} atualizar={jest.fn()} fechar={jest.fn()} />
    </ThemeProvider>));
    const dialogo = document.querySelector('[role="dialog"]');
    const alerta = [...dialogo.querySelectorAll('button')].find((b) => b.textContent.includes('Sua autorização precisa de ajustes'));
    expect(alerta.getAttribute('aria-expanded')).toBe('true');
    expect(dialogo.textContent).toContain('Corrigir endereço');
    expect(dialogo.querySelector('input[value="Rua da sede, 1"]').readOnly).toBe(false);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    delete global.IS_REACT_ACT_ENVIRONMENT;
  }
});

test.each(['sem padrão', 'sem anexo', 'com anexo'])('trata o envio à diretoria em rascunho %s', async (estado) => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const temPadrao = estado !== 'sem padrão';
  const temAnexo = estado === 'com anexo';
  const motivo = 'Antes de enviar a autorização para a diretoria, assine a autorização padrão pelo GOV.BR e anexe o PDF assinado.';
  const pendencia = { codigo: 'ASSINADO', descricao: motivo, area: 'documentos' };
  const passo = !temPadrao ? { codigo: 'emitir', titulo: 'Emitir autorização padrão' }
    : temAnexo ? { codigo: 'finalizar', titulo: 'Revise os dados e envie a autorização para a diretoria.' }
      : { codigo: 'anexar', titulo: 'Anexar PDF assinado', descricao: 'Assine a autorização pelo GOV.BR e anexe o PDF assinado.' };
  const inicial = {
    id: 7, versao: 4, situacao: 'RASCUNHO', fluxoGuiado: true, descricao: 'Excursão', secaoId: 1, chefeId: 2,
    membros: [], signatarios: [], secoes: [],
    pdfs: [...(temPadrao ? [{ id: 20, tipo: 'ORIGINAL', modelo: 'PADRAO' }] : []),
      ...(temAnexo ? [{ id: 21, tipo: 'ASSINADO', nome: 'Assinado.pdf' }] : [])],
    selecao: { secoes: [], participantes: [], assistentes: [] },
    acoes: { alterar: true, finalizar: temAnexo, emitir: true, anexar: temPadrao },
    workflow: {
      documento: { vigente: temPadrao }, assinaturas: { obrigatorias: 3, conferidas: 0 },
      finalizacao: { permitida: true, podeEnviar: temAnexo, motivo: temAnexo ? null : motivo },
      motivosAcoes: { finalizar: temPadrao ? [] : ['Emita a autorização padrão vigente.'] },
      etapas: [{ codigo: 'FINALIZACAO', titulo: 'Envio para a diretoria', area: 'documentos', estado: temAnexo ? 'atual' : 'pendente' }],
      checklist: [{ codigo: 'ASSINADO', titulo: 'PDF assinado anexado', concluido: temAnexo, area: 'documentos' }],
      pendencias: temPadrao && !temAnexo ? [pendencia] : [],
      proximaAcao: { ...passo, area: 'documentos', disponivel: true },
    },
  };
  const enviada = {
    ...inicial, versao: 5, situacao: 'AGUARDANDO_PARECER', acoes: {},
    workflow: {
      ...inicial.workflow, finalizacao: { permitida: false, podeEnviar: false, motivo: null },
      proximaAcao: { codigo: 'ENVIADA', titulo: 'Sua autorização foi enviada para a diretoria. Aguarde a análise e a conclusão das assinaturas.' },
    },
  };
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const atualizar = jest.fn();
  const botao = (escopo, rotulo) => [...escopo.querySelectorAll('button')].find((item) => item.textContent.trim() === rotulo);
  axios.get.mockImplementation(async (url) => ({ data: url === '/api/municipios' ? municipios : [] }));
  axios.post.mockReset().mockResolvedValue({ data: enviada });
  mockConfirm.mockReset();
  try {
    await act(async () => root.render(<ThemeProvider theme={createTheme()}>
      <AutorizacaoEditor inicial={inicial} modo="editar" opcoes={opcoes} atualizar={atualizar} fechar={jest.fn()} />
    </ThemeProvider>));
    const dialogo = document.querySelector('[role="dialog"]');
    const painel = dialogo.querySelector('[aria-label="Próximo passo"]');
    const rodape = dialogo.querySelector('[role="group"][aria-label="Ações"]');
    const enviar = botao(temAnexo ? painel : rodape, ROTULO_ENVIO_DIRETORIA);
    expect(enviar.disabled).toBe(!temAnexo);
    expect(painel.textContent).toContain(passo.titulo);
    expect(painel.textContent).not.toContain('assinaturas iniciais conferidas');
    expect(painel.textContent).not.toContain('PDF assinado anexado');
    const pendencias = painel.querySelector('details');
    if (temPadrao && !temAnexo) {
      expect(pendencias.querySelector('summary').textContent).toBe('Checklist de pendências');
      await act(async () => pendencias.querySelector('summary').click());
      await act(async () => botao(pendencias, motivo).click());
      expect(botao(dialogo, 'Documentação').getAttribute('aria-selected')).toBe('true');
      await act(async () => botao(dialogo, 'Participantes (0)').click());
    } else {
      expect(pendencias).toBeNull();
    }
    await act(async () => enviar.click());
    if (!temAnexo) {
      expect(mockConfirm).not.toHaveBeenCalled();
      expect(axios.post).not.toHaveBeenCalled();
      return;
    }
    expect(botao(rodape, ROTULO_ENVIO_DIRETORIA)).toBeUndefined();
    expect(dialogo.querySelector('[aria-current="step"]').textContent).toContain('Envio para a diretoria');
    expect(mockConfirm).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Enviar autorização para a diretoria?', confirmLabel: 'Confirmar envio', cancelLabel: 'Voltar e revisar',
    }));
    expect(axios.post).not.toHaveBeenCalled();
    mockConfirm.mockResolvedValueOnce(true);
    await act(async () => botao(painel, ROTULO_ENVIO_DIRETORIA).click());
    expect(axios.post).toHaveBeenCalledWith(`${API}/7/acoes/finalizar`, { versao: 4 });
    expect(atualizar).toHaveBeenCalledWith(enviada);
    expect(painel.textContent).toContain('Sua autorização foi enviada para a diretoria.');
    expect(botao(rodape, ROTULO_ENVIO_DIRETORIA)).toBeUndefined();
  } finally {
    await act(async () => root.unmount());
    host.remove();
    delete global.IS_REACT_ACT_ENVIRONMENT;
  }
});

test('só grava alterações de um PDF assinado depois da confirmação solicitada pelo servidor', async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const inicial = {
    id: 7, versao: 4, situacao: 'RASCUNHO', fluxoGuiado: true, secaoId: 1, chefeId: 2, municipioId: sedeId,
    membros: [], signatarios: [], secoes: [], selecao: { secoes: [], participantes: [], assistentes: [] },
    acoes: { alterar: true, finalizar: true },
    pdfs: [{ id: 21, tipo: 'ASSINADO' }],
    workflow: {
      sequencial: true, documento: { vigente: true, situacao: 'ASSINADO' },
      finalizacao: { permitida: true, podeEnviar: true }, etapas: [],
      proximaAcao: { codigo: 'finalizar', titulo: ROTULO_ENVIO_DIRETORIA, disponivel: true },
    },
  };
  const desatualizada = {
    ...inicial, versao: 5, descricaoParticipantes: 'Equipe da trilha', pdfs: [], acoes: { alterar: true, emitir: true, finalizar: false },
    workflow: {
      ...inicial.workflow, documento: { situacao: 'DESATUALIZADO', desatualizado: true },
      finalizacao: { permitida: true, podeEnviar: false },
      proximaAcao: { codigo: 'emitir', titulo: 'Reemitir PDF padrão', disponivel: true },
    },
  };
  const precisaConfirmar = { response: { status: 409, data: { codigo: 'CONFIRMAR_DESATUALIZACAO_PDF' } } };
  axios.get.mockImplementation(async (url) => ({ data: url === '/api/municipios' ? municipios : [] }));
  axios.put.mockReset().mockRejectedValueOnce(precisaConfirmar).mockRejectedValueOnce(precisaConfirmar)
    .mockResolvedValueOnce({ data: desatualizada });
  mockConfirm.mockReset().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const atualizar = jest.fn();
  const botao = (rotulo) => [...document.querySelectorAll('button')].find((item) => item.textContent.trim() === rotulo);
  try {
    await act(async () => root.render(<ThemeProvider theme={createTheme()}>
      <AutorizacaoEditor inicial={inicial} modo="editar"
        opcoes={{ ...opcoes, secoes: [{ id: 1, ramo: 'Escoteiro', nome: 'Fênix' }] }} atualizar={atualizar} fechar={jest.fn()} />
    </ThemeProvider>));
    const rotulo = [...document.querySelectorAll('label')].find((item) => item.textContent === 'Descrição dos participantes');
    const campo = document.getElementById(rotulo.htmlFor);
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(campo, 'Equipe da trilha');
      campo.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => botao('Salvar rascunho').click());
    expect(mockConfirm).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Documento assinado será desatualizado', cancelLabel: 'Voltar', confirmLabel: 'Salvar alterações',
    }));
    expect(axios.put).toHaveBeenCalledTimes(1);
    expect(atualizar).not.toHaveBeenCalled();
    expect(campo.value).toBe('Equipe da trilha');
    await act(async () => botao('Salvar rascunho').click());
    expect(axios.put).toHaveBeenLastCalledWith(`${API}/7`, expect.objectContaining({
      descricaoParticipantes: 'Equipe da trilha', versao: 4, confirmarDesatualizacao: true,
    }));
    expect(atualizar).toHaveBeenCalledWith(desatualizada);
    expect(botao('Reemitir PDF padrão')).toBeTruthy();
    expect(botao(ROTULO_ENVIO_DIRETORIA)).toBeUndefined();
  } finally {
    await act(async () => root.unmount());
    host.remove();
    delete global.IS_REACT_ACT_ENVIRONMENT;
  }
});

test('o anexo no fluxo guiado pede a identificação da versão do PDF assinado', async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const doc = {
    id: 7, versao: 4, numero: 'AAE-2026-000007', fluxoGuiado: true, limitePdfMb: 8,
    pdfs: [{ id: 31, tipo: 'ORIGINAL', versaoPadrao: 2 }],
  };
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const atualizar = jest.fn();
  axios.post.mockClear().mockResolvedValue({ data: doc });
  try {
    await act(async () => root.render(<ThemeProvider theme={createTheme()}>
      <AcaoAutorizacao tipo="anexar" doc={doc} fechar={jest.fn()} concluido={atualizar} />
    </ThemeProvider>));
    const dialogo = document.querySelector('[role="dialog"]');
    const entrada = dialogo.querySelector('input[type="file"]');
    const confirmar = dialogo.querySelector('button[type="submit"]');
    const arquivo = new File(['%PDF-1.7'], 'Via assinada.pdf', { type: 'application/pdf' });
    Object.defineProperty(entrada, 'files', { value: [arquivo] });
    await act(async () => entrada.dispatchEvent(new Event('change', { bubbles: true })));
    expect(confirmar.disabled).toBe(true);
    expect(dialogo.textContent).toContain('AAE-2026-000007, versão 2');
    await act(async () => dialogo.querySelector('input[type="checkbox"]').click());
    await act(async () => confirmar.click());
    expect(axios.post).toHaveBeenCalledWith(`${API}/7/pdf/assinado`, arquivo, expect.objectContaining({
      params: expect.objectContaining({ versao: 4, originalId: 31, confirmado: '1' }),
    }));
    expect(atualizar).toHaveBeenCalledWith(doc);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    delete global.IS_REACT_ACT_ENVIRONMENT;
  }
});

test('tramitação sequencial envia a base assinada e as declarações do signatário', async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const doc = {
    id: 7, versao: 12, fluxoGuiado: true, limitePdfMb: 8,
    pdfs: [{ id: 31, tipo: 'ORIGINAL', versaoPadrao: 1 }, { id: 32, tipo: 'ASSINADO', etapa: 'ELABORACAO' }],
    workflow: { sequencial: true, etapaAtual: 'ASSINATURA_METODOS', documento: { baseAssinaturaId: 32 } },
  };
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  axios.post.mockClear().mockResolvedValue({ data: doc });
  try {
    await act(async () => root.render(<ThemeProvider theme={createTheme()}>
      <AcaoAutorizacao tipo="anexar" doc={doc} fechar={jest.fn()} concluido={jest.fn()} />
    </ThemeProvider>));
    const dialogo = document.querySelector('[role="dialog"]');
    const entrada = dialogo.querySelector('input[type="file"]');
    const enviar = dialogo.querySelector('button[type="submit"]');
    const [integridade, assinatura, iti] = dialogo.querySelectorAll('input[type="checkbox"]');
    const arquivo = new File(['%PDF-1.7'], 'Métodos.pdf', { type: 'application/pdf' });
    Object.defineProperty(entrada, 'files', { value: [arquivo] });
    await act(async () => entrada.dispatchEvent(new Event('change', { bubbles: true })));
    await act(async () => integridade.click());
    expect(enviar.disabled).toBe(true);
    await act(async () => assinatura.click());
    await act(async () => iti.click());
    await act(async () => enviar.click());
    expect(axios.post).toHaveBeenCalledWith(`${API}/7/pdf/assinado`, arquivo, expect.objectContaining({
      params: expect.objectContaining({ versao: 12, originalId: 31, baseId: 32, assinaturaPropria: '1',
        integridadeConfirmada: '1', validacaoExterna: '1' }),
    }));
  } finally {
    await act(async () => root.unmount());
    host.remove();
    delete global.IS_REACT_ACT_ENVIRONMENT;
  }
});

test('Presidência conclui pela próxima ação e passa a ver a via definitiva', async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const data = '2026-12-09T15:00:00.000Z';
  const via = { id: 34, tipo: 'ASSINADO', versaoDocumento: 4, nome: 'Assinada.pdf', sha256: 'a'.repeat(64),
    situacao: 'Vigente', criadoEm: data, etapa: 'ASSINATURA_PRESIDENCIA' };
  const assinatura = { registradaEm: data };
  const inicial = {
    id: 7, versao: 19, fluxoGuiado: true, situacao: 'AGUARDANDO_ASSINATURAS', descricao: 'Excursão', secaoId: 1, chefeId: 2,
    pdfs: [via], versoesDocumentais: [via], membros: [], secoes: [], selecao: { secoes: [], participantes: [], assistentes: [] },
    parecer: { decisao: 'DEFERIDA', registradoEm: data }, acoes: { autorizar: true, pdf: true },
    signatarios: [{ papel: 'METODOS', funcao: 'Métodos Educativos', nome: 'Diretor', situacao: 'Assinatura conferida',
      assinatura, conferida: true, conferidoEm: data, conferente: 'Presidente', versaoAssinatura: 3, versaoConferida: 3 },
    { papel: 'PRESIDENTE', funcao: 'Presidência', nome: 'Presidente', situacao: 'Assinatura autoconfirmada', assinatura, versaoAssinatura: 4 }],
    workflow: { sequencial: true, situacao: 'EM_TRAMITACAO', etapaAtual: 'ASSINATURA_PRESIDENCIA', responsavel: 'Presidente',
      inicioEtapa: data, documento: { vigenteId: via.id }, motivosAcoes: { finalizar: [] }, etapas: [], pendencias: [],
      proximaAcao: { codigo: 'autorizar', titulo: 'Concluir e Autorizar Atividade', disponivel: true, responsavel: 'Presidente' } },
  };
  const concluida = { ...inicial, versao: 20, situacao: 'AUTORIZADA', acoes: { pdf: true },
    versoesDocumentais: [{ ...via, definitivo: true, situacao: 'Definitivo' }],
    workflow: { ...inicial.workflow, situacao: 'AUTORIZADA', etapaAtual: 'CONCLUIDA', responsavel: null,
      proximaAcao: { codigo: 'CONCLUIDA', titulo: 'Atividade autorizada' } } };
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  mockConfirm.mockResolvedValueOnce(true);
  axios.get.mockResolvedValue({ data: [] });
  axios.post.mockClear().mockResolvedValue({ data: concluida });
  try {
    await act(async () => root.render(<ThemeProvider theme={createTheme()}>
      <AutorizacaoEditor inicial={inicial} abaInicial="documentos" modo="consultar" opcoes={opcoes} atualizar={jest.fn()} fechar={jest.fn()} />
    </ThemeProvider>));
    const dialogo = document.querySelector('[role="dialog"]');
    const proximoPasso = dialogo.querySelector('[aria-label="Próximo passo"]');
    expect(dialogo.querySelector('[aria-label="Situação da autorização"]').textContent).toContain('Em tramitação');
    expect(dialogo.querySelector('table').textContent).toContain('Versão conferida · 3');
    const grade = dialogo.querySelector('details [role="grid"][aria-label="Versões do documento"]');
    const cabecalhos = [...grade.querySelectorAll('[role="columnheader"]')].map((coluna) => coluna.textContent.trim());
    expect(cabecalhos).not.toContain('Versão');
    expect(cabecalhos).not.toContain('Tipo');
    await act(async () => proximoPasso.querySelector('button').click());
    expect(axios.post).toHaveBeenCalledWith(`${API}/7/acoes/autorizar`, {
      versao: 19, documentoId: via.id, sha256: via.sha256, conferenciaFinal: true,
    });
    expect(dialogo.querySelector('[aria-label="Documento vigente"]').textContent).toContain('Versão 4 · Definitivo');
    expect(proximoPasso.querySelector('button')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    host.remove();
    delete global.IS_REACT_ACT_ENVIRONMENT;
  }
});

test('exibe o GOV.BR no rascunho e libera o anexo após a emissão para quem tem permissão', async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const rascunho = {
    id: 7, situacao: 'RASCUNHO', parecer: null, pdfs: [], signatarios: [],
    assinadorUrl: 'https://assinador.example.test/',
    acoes: { pdf: true, finalizar: true },
  };
  const emitida = {
    ...rascunho,
    situacao: 'AGUARDANDO_ASSINATURAS',
    parecer: { decisao: 'DEFERIDA' },
    pdfs: [{ id: 1, tipo: 'ORIGINAL', modelo: 'PADRAO' }],
    acoes: { pdf: true, anexar: true },
  };
  const iniciar = jest.fn();
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const theme = createTheme();
  const renderizar = (doc) => act(async () => root.render(
    <ThemeProvider theme={theme}>
      <AutorizacaoDocumentos doc={doc} iniciar={iniciar} />
    </ThemeProvider>,
  ));
  const anexo = () => [...host.querySelectorAll('button')].find((botao) => botao.textContent === 'Anexar PDF assinado');
  const assinador = () => [...host.querySelectorAll('a')].find((link) => link.textContent === 'Abrir assinador GOV.BR');
  try {
    await renderizar(rascunho);
    expect(assinador().getAttribute('href')).toBe(rascunho.assinadorUrl);
    expect(anexo().disabled).toBe(true);
    expect(host.textContent).toContain('O envio é liberado após a emissão do PDF oficial.');

    await renderizar(emitida);
    expect(assinador()).toBeTruthy();
    expect(anexo().disabled).toBe(false);
    await act(async () => anexo().click());
    expect(iniciar).toHaveBeenCalledWith('anexar');

    await renderizar({ ...emitida, acoes: { pdf: true } });
    expect(anexo()).toBeUndefined();
  } finally {
    await act(async () => root.unmount());
    host.remove();
    delete global.IS_REACT_ACT_ENVIRONMENT;
  }
});

test('lista as versões na grade sem busca por tags e abre o PDF da linha escolhida', async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const doc = {
    id: 7, situacao: 'AUTORIZADA', acoes: {}, pdfs: [], signatarios: [],
    versoesDocumentais: [
      { id: 22, tipo: 'ASSINADO', nome: 'Autorizacao_assinada.pdf', versaoPadrao: 2, situacao: 'Vigente' },
      { id: 20, tipo: 'ORIGINAL', nome: 'Autorizacao_anterior.pdf', situacao: 'Arquivada' },
    ],
  };
  const abrirPdf = jest.fn();
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  function Documentacao() {
    const [aba, alterarAba] = React.useState('signatarios');
    return <AutorizacaoDocumentos doc={doc} abrirPdf={abrirPdf} aba={aba} alterarAba={alterarAba} />;
  }
  try {
    await act(async () => root.render(<ThemeProvider theme={createTheme()}>
      <Documentacao />
    </ThemeProvider>));
    const [abaSignatarios, abaHistorico] = host.querySelectorAll('[role="tab"]');
    const historico = document.getElementById(abaHistorico.getAttribute('aria-controls'));
    expect(abaSignatarios.getAttribute('aria-selected')).toBe('true');
    expect(abaHistorico.textContent).toBe('Histórico de versões');
    expect(historico.hidden).toBe(true);
    await act(async () => abaHistorico.click());
    expect(historico.hidden).toBe(false);
    const grade = historico.querySelector('[role="grid"][aria-label="Versões do documento"]');
    expect(grade.textContent).toContain('Arquivada');
    expect(historico.querySelector('[aria-label="Pesquisa com tags"]')).toBeNull();
    const cabecalhos = [...grade.querySelectorAll('[role="columnheader"]')].map((coluna) => coluna.textContent.trim());
    expect(cabecalhos).not.toContain('Versão');
    expect(cabecalhos).not.toContain('Tipo');
    const celulas = [...grade.querySelectorAll('[role="gridcell"]')];
    expect(celulas.map((celula) => celula.textContent)).toContain('2 - Autorizacao_assinada.pdf');
    const anterior = celulas.find((celula) => celula.textContent === 'Autorizacao_anterior.pdf');
    await act(async () => anterior.click());
    const visualizar = [...historico.querySelectorAll('button')]
      .find((botao) => (botao.getAttribute('aria-label') || botao.textContent.trim()) === 'Visualizar PDF');
    await act(async () => visualizar.click());
    expect(abrirPdf).toHaveBeenCalledWith('versao/20', true);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    delete global.IS_REACT_ACT_ENVIRONMENT;
  }
});

test.each([true, false])('aplica as ações por signatário no fluxo guiado %p', async (guiado) => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const assinado = { id: 22, tipo: 'ASSINADO', nome: 'Assinado.pdf' };
  const signatario = { papel: 'CHEFE', nome: 'Chefia local', funcao: 'Chefe responsável pela atividade', podeConferir: true,
    conferida: true, conferidoEm: '2026-12-09T15:00:00.000Z', conferente: 'Diretoria', observacao: 'Via conferida.' };
  const doc = {
    id: 7, situacao: 'AGUARDANDO_CONFERENCIA', acoes: { conferir: true },
    pdfs: [{ id: 20, tipo: 'ORIGINAL', modelo: 'PADRAO' }, assinado], signatarios: [signatario],
    workflow: guiado ? { documento: { vigente: true }, assinaturas: { obrigatorias: 1, conferidas: 1 } } : undefined,
  };
  const conferir = jest.fn();
  const rejeitar = jest.fn();
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const theme = createTheme();
  const renderizar = (props) => act(async () => root.render(<ThemeProvider theme={theme}>
    <AutorizacaoDocumentos doc={doc} conferir={conferir} rejeitar={rejeitar} {...props} />
  </ThemeProvider>));
  const acao = () => host.querySelector(guiado ? '[aria-label="Rejeitar assinatura"]' : '[aria-label="Revogar conferência"]');
  try {
    await renderizar();
    const linha = host.querySelector('table tbody tr');
    expect(linha.cells[0].textContent).toBe('Chefe da seção');
    const detalhes = linha.querySelector('details');
    expect(detalhes.open).toBe(false);
    expect(detalhes.textContent).toContain('Conferente · Diretoria');
    expect(detalhes.textContent).toContain('Observação · Via conferida.');
    expect(linha.querySelector('[aria-label="Conferir assinatura"]')).toBeNull();
    await act(async () => acao().click());
    if (guiado) expect(rejeitar).toHaveBeenCalledWith(signatario);
    else expect(conferir).toHaveBeenCalledWith(signatario, assinado);
    await renderizar({ sujo: true });
    expect(acao()).toBeNull();
    await renderizar({ ocupado: true });
    expect(acao()).toBeNull();
  } finally {
    await act(async () => root.unmount());
    host.remove();
    delete global.IS_REACT_ACT_ENVIRONMENT;
  }
});

test.each([null, atividadeExterna])('usa o local padrão ou o da atividade vinculada (%p)', async (atividade) => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  axios.get.mockImplementation(async (url) => ({ data: url === '/api/municipios' ? municipios : [] }));
  axios.post.mockClear().mockImplementation(async (url, corpo) => ({ data: {
    ...corpo, id: 1, versao: 1, situacao: 'RASCUNHO', acoes: { alterar: true },
  } }));
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(
      <ThemeProvider theme={createTheme()}>
        <AutorizacaoEditor inicial={null} atividade={atividade} modo="editar" opcoes={opcoes}
          atualizar={jest.fn()} fechar={jest.fn()} />
      </ThemeProvider>,
    ));
    const local = [...document.querySelectorAll('[role="combobox"]')].find((campo) => campo.textContent.includes('sede'));
    const rotuloMunicipio = [...document.querySelectorAll('label')].find((label) => label.textContent.startsWith('Município / UF'));
    const municipio = document.getElementById(rotuloMunicipio.htmlFor);
    expect(local.compareDocumentPosition(municipio) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(local.textContent).toBe(atividade ? 'Fora da sede do Grupo Escoteiro' : 'Na sede do Grupo Escoteiro');
    expect(municipio.disabled).toBe(!atividade);
    expect(municipio.value).toBe(atividade ? 'Gaspar/SC' : 'Blumenau/SC');

    const selecionarLocal = async (naSede) => {
      local.getBoundingClientRect = () => ({ top: 10, bottom: 50, left: 10, right: 100, width: 90, height: 40 });
      await act(async () => local.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 })));
      await act(async () => document.querySelector(`[role="option"][data-value="${naSede}"]`).click());
    };
    if (!atividade) {
      await selecionarLocal(false);
      expect(municipio.disabled).toBe(false);
      await selecionarLocal(true);
      expect(municipio.disabled).toBe(true);
    }

    const salvar = [...document.querySelectorAll('button')].find((botao) => botao.textContent === 'Salvar rascunho');
    await act(async () => salvar.click());
    expect(axios.post).toHaveBeenCalledWith(API, expect.objectContaining({
      emSede: !atividade, municipioId: atividade ? foraId : sedeId,
    }));
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

test.each(['nova', 'vinculada', 'salva'])('preenche e permite ajustar o período da autorização %s', async (tipo) => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const horarios = [{ dia: 4, inicio: '09:00', fim: '11:00' }, { dia: 6, inicio: '14:30', fim: '17:30' }];
  const periodo = { dataInicio: '2026-12-18', dataFim: '2026-12-20', horaInicio: '10:25', horaFim: '16:50' };
  const inicial = tipo === 'salva' ? {
    ...periodo, id: 1, versao: 1, situacao: 'RASCUNHO', fluxoGuiado: true, secaoId: 1, chefeId: 2,
    emSede: true, municipioId: sedeId, pdfs: [], acoes: { alterar: true },
    selecao: { secoes: [], participantes: [], assistentes: [] },
  } : null;
  const atividade = tipo === 'vinculada' ? { ...atividadeExterna, ...periodo } : undefined;
  const nova = tipo === 'nova';
  axios.get.mockImplementation(async (url) => ({ data: url === '/api/municipios' ? municipios : [] }));
  const gravar = (corpo) => ({ data: {
    ...inicial, ...corpo, id: 1, versao: 2, situacao: 'RASCUNHO', fluxoGuiado: true, acoes: { alterar: true },
  } });
  axios.put.mockClear().mockImplementation(async (_, corpo) => gravar(corpo));
  axios.post.mockClear().mockImplementation(async (url, corpo) => url === API ? gravar(corpo) : { data: null });
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const alterar = (campo, valor) => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(campo, valor);
    campo.dispatchEvent(new Event('input', { bubbles: true }));
  });
  try {
    await act(async () => root.render(<ThemeProvider theme={createTheme()}>
      <AutorizacaoEditor inicial={inicial} atividade={atividade} modo="editar" opcoes={{ ...opcoes, horarios }}
        atualizar={jest.fn()} fechar={jest.fn()} />
    </ThemeProvider>));
    const dialogo = document.querySelector('[role="dialog"]');
    const [dataInicio, dataFim] = dialogo.querySelectorAll('input[type="date"]');
    const [horaInicio, horaFim] = dialogo.querySelectorAll('input[type="time"]');
    expect([dataInicio.value, dataFim.value]).toEqual(nova ? ['', ''] : [periodo.dataInicio, periodo.dataFim]);
    expect([horaInicio.value, horaFim.value]).toEqual(nova ? ['09:00', '11:00'] : ['10:25', '16:50']);

    await alterar(dataInicio, '2026-12-19');
    expect(dataFim.value).toBe('2026-12-19');
    expect([horaInicio.value, horaFim.value]).toEqual(nova ? ['14:30', '17:30'] : ['10:25', '16:50']);

    await alterar(horaInicio, '08:20');
    await alterar(dataInicio, '2026-12-24');
    expect(dataFim.value).toBe('2026-12-24');
    const horaFinal = nova ? '11:00' : '16:50';
    expect([horaInicio.value, horaFim.value]).toEqual(['08:20', horaFinal]);
    await alterar(dataFim, '2026-12-26');

    const salvar = [...dialogo.querySelectorAll('button')].find((botao) => botao.textContent === 'Salvar rascunho');
    await act(async () => salvar.click());
    expect(inicial ? axios.put : axios.post).toHaveBeenCalledWith(inicial ? `${API}/${inicial.id}` : API,
      expect.objectContaining({ dataInicio: '2026-12-24', dataFim: '2026-12-26', horaInicio: '08:20', horaFim: horaFinal,
        horarioDescritivo: expect.stringContaining('Das 08h20') }));
  } finally {
    await act(async () => root.unmount());
    host.remove();
    delete global.IS_REACT_ACT_ENVIRONMENT;
  }
});

test('grava o resumo manual e abre os dois relatórios de um rascunho', async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const inicial = {
    id: 1, versao: 1, situacao: 'RASCUNHO', secaoId: 1, chefeId: 2, municipioId: sedeId, emSede: true,
    membros: [], pdfs: [], signatarios: [], parecer: null,
    secoes: [], selecao: { secoes: [], participantes: [], assistentes: [] },
    acoes: { alterar: true, pdf: true, finalizar: true, parecer: true },
  };
  const alvo = `${API}/${inicial.id}`;
  axios.get.mockClear().mockImplementation(async (url) => {
    if (url.startsWith(alvo + '/pdf/')) return { data: new Blob(), headers: {} };
    return { data: url === '/api/municipios' ? municipios : [] };
  });
  axios.put.mockClear().mockImplementation(async (url, corpo) => ({
    data: { ...inicial, descricaoParticipantes: corpo.descricaoParticipantes, versao: 2 },
  }));
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const botao = (nome) => [...document.querySelectorAll('button')].find((item) => item.textContent.trim() === nome);
  try {
    await act(async () => root.render(
      <ThemeProvider theme={createTheme()}>
        <AutorizacaoEditor inicial={inicial} modo="editar" opcoes={{ ...opcoes, secoes: [{ id: 1, ramo: 'Escoteiro', nome: 'Fênix' }] }}
          atualizar={jest.fn()} fechar={jest.fn()} />
      </ThemeProvider>,
    ));
    expect(botao('Emitir PDF oficial').disabled).toBe(true);
    expect([...document.querySelectorAll('[role="alert"]')].some((item) =>
      item.textContent.includes('A finalização aguarda o parecer administrativo.'))).toBe(true);
    await act(async () => botao('Registrar parecer').click());
    expect([...document.querySelectorAll('[role="dialog"]')].some((item) =>
      item.textContent.includes('Justificativa') && item.textContent.includes('Decisão'))).toBe(true);
    await act(async () => botao('Cancelar').click());
    const rotulo = [...document.querySelectorAll('label')].find((item) => item.textContent === 'Descrição dos participantes');
    const campo = document.getElementById(rotulo.htmlFor);
    expect(campo.value).toBe('Patrulheiros e chefia.');
    expect(campo.closest('[role="tabpanel"]').textContent)
      .not.toContain('Texto resumido que será apresentado no modelo padrão da autorização.');
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(campo, 'Equipe da trilha');
      campo.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => botao('Salvar rascunho').click());
    expect(axios.put).toHaveBeenCalledWith(alvo, expect.objectContaining({ descricaoParticipantes: 'Equipe da trilha' }));
    expect(campo.value).toBe('Equipe da trilha');
    await act(async () => botao('Documentação').click());
    expect(botao('Registrar parecer')).toBeTruthy();
    expect(botao('Emitir PDF oficial').disabled).toBe(true);
    for (const [rotulo, modelo] of [['Prévia da autorização padrão', 'padrao'], ['Visualizar relatório detalhado', 'detalhado']]) {
      await act(async () => botao(rotulo).click());
      expect(axios.get).toHaveBeenCalledWith(`${alvo}/pdf/${modelo}`,
        { responseType: 'blob', params: { visualizar: '1' } });
    }
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

test('orienta a chefia a completar o rascunho, consultar o parecer, emitir e anexar', async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const alvo = `${API}/7`;
  let registro = {
    id: 7, versao: 1, situacao: 'RASCUNHO', secaoId: 1, chefeId: 2, municipioId: sedeId, emSede: true,
    membros: [], pdfs: [], signatarios: [], parecer: null, camposPendentesEmissao: ['Transporte'],
    secoes: [], selecao: { secoes: [], participantes: [], assistentes: [] },
    acoes: { alterar: true, pdf: true, finalizar: true }, limitePdfMb: 8,
  };
  axios.get.mockClear().mockImplementation(async (url) => ({
    data: url === alvo ? registro : url === '/api/municipios' ? municipios : [],
  }));
  axios.put.mockClear().mockImplementation(async (_, corpo) => {
    registro = { ...registro, transporte: corpo.transporte, versao: 2, camposPendentesEmissao: [] };
    return { data: registro };
  });
  axios.post.mockClear().mockImplementation(async (url) => {
    if (url === `${alvo}/acoes/finalizar`) {
      registro = { ...registro, versao: 4, numero: 'AAE-2027-000001', situacao: 'AGUARDANDO_ASSINATURAS',
        pdfs: [{ id: 1, tipo: 'ORIGINAL', modelo: 'PADRAO' }], acoes: { pdf: true, anexar: true } };
    } else if (url === `${alvo}/pdf/assinado`) {
      registro = { ...registro, versao: 5,
        pdfs: [...registro.pdfs, { id: 2, tipo: 'ASSINADO', nome: 'Assinado.pdf', sha256: 'a'.repeat(64) }] };
    }
    return { data: registro };
  });
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const dialogo = () => document.querySelector('[role="dialog"]');
  const botao = (nome, escopo = dialogo()) => [...escopo.querySelectorAll('button')]
    .find((item) => item.textContent.trim() === nome);
  try {
    await act(async () => root.render(
      <ThemeProvider theme={createTheme()}>
        <AutorizacaoEditor inicial={registro} modo="editar" abaInicial="documentos" opcoes={opcoes}
          atualizar={jest.fn()} fechar={jest.fn()} />
      </ThemeProvider>,
    ));
    expect(dialogo().textContent).toContain('Preencha Transporte.');
    expect(dialogo().textContent).toContain('Diretoria de Métodos Educativos ou do ADMIN.');
    expect(botao('Registrar parecer')).toBeUndefined();
    expect(botao('Emitir PDF oficial').disabled).toBe(true);
    expect(botao('Anexar PDF assinado').disabled).toBe(true);

    const label = [...dialogo().querySelectorAll('label')].find((item) => item.textContent.startsWith('Transporte'));
    const transporte = document.getElementById(label.htmlFor);
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(transporte, 'Ônibus contratado');
      transporte.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(botao('Atualizar situação')).toBeUndefined();
    await act(async () => botao('Salvar rascunho').click());
    expect(axios.put).toHaveBeenCalledWith(alvo, expect.objectContaining({ transporte: 'Ônibus contratado', versao: 1 }));
    expect(dialogo().textContent).not.toContain('Preencha Transporte.');
    expect(botao('Emitir PDF oficial').disabled).toBe(true);

    registro = { ...registro, versao: 3, parecer: { decisao: 'DEFERIDA', usuario: 'Dirigente' } };
    await act(async () => window.dispatchEvent(new Event('focus')));
    expect(axios.get).toHaveBeenCalledWith(alvo, expect.objectContaining({ signal: expect.anything() }));
    expect(botao('Emitir PDF oficial').disabled).toBe(false);
    await act(async () => botao('Participantes (0)').click());
    mockConfirm.mockResolvedValueOnce(true);
    await act(async () => botao('Emitir PDF oficial').click());
    expect(axios.post).toHaveBeenCalledWith(`${alvo}/acoes/finalizar`, { versao: 3 });
    expect(botao('Baixar PDF original')).toBeTruthy();

    await act(async () => botao('Anexar PDF assinado').click());
    const input = document.querySelector('input[type="file"]');
    const arquivo = new File(['%PDF-1.7'], 'Assinado.pdf', { type: 'application/pdf' });
    Object.defineProperty(input, 'files', { value: [arquivo] });
    await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
    await act(async () => botao('Anexar PDF assinado', input.closest('[role="dialog"]')).click());
    expect(axios.post).toHaveBeenCalledWith(`${alvo}/pdf/assinado`, arquivo, expect.objectContaining({
      params: expect.objectContaining({ versao: 4 }),
    }));
    expect(dialogo().textContent).toContain('Assinado.pdf');
  } finally {
    await act(async () => root.unmount());
    host.remove();
    delete global.IS_REACT_ACT_ENVIRONMENT;
  }
}, 20000);

test('a chefia adiciona uma seção de outro ramo e salva os jovens dentro do convite', async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const vinculo = { id: 3, nome: 'Alcateia Seonee', ramo: 'Lobinho' };
  const comandos = {
    [`${API}/secoes-participantes`]: [vinculo],
    [`${API}/secoes-participantes/3/jovens`]: {
      chefes: [{ id: 8, nome: 'Chefia Seonee' }], jovens: [{ id: 7, nome: 'Lobinho' }],
    },
  };
  axios.get.mockClear().mockImplementation(async (url) => ({ data: comandos[url] || [] }));
  axios.post.mockClear().mockImplementation(async (url, corpo) => ({ data: {
    ...corpo, id: 10, versao: 1, compartilhada: true, situacao: 'RASCUNHO', acoes: { alterar: true },
  } }));
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const botao = (nome) => [...document.querySelectorAll('button')].find((item) => item.textContent.trim() === nome);
  try {
    await act(async () => root.render(<ThemeProvider theme={createTheme()}>
      <AutorizacaoEditor inicial={null} modo="editar" opcoes={{ ...opcoes, gestao: false }}
        atualizar={jest.fn()} fechar={jest.fn()} />
    </ThemeProvider>));
    await act(async () => botao('Outras seções').click());
    await act(async () => botao('Adicionar seção').click());
    const rotulo = [...document.querySelectorAll('label')].find((item) => item.textContent === 'Seção participante');
    const campo = document.getElementById(rotulo.htmlFor);
    await act(async () => {
      campo.focus();
      campo.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    });
    const opcao = [...document.querySelectorAll('[role="option"]')].find((el) => el.textContent.includes('Alcateia Seonee'));
    await act(async () => opcao.click());
    await act(async () => botao('Selecionar participantes (0)').click());
    await act(async () => botao('Confirmar convidados').click());
    await act(async () => botao('Confirmar seção').click());
    await act(async () => botao('Salvar rascunho').click());
    expect(axios.post).toHaveBeenCalledWith(API, expect.objectContaining({
      participantes: [],
      secoes: [expect.objectContaining({ id: 3, responsavelId: 8, participantes: [7] })],
    }));
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
}, 20000);
