import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { TextEncoder } from 'util';
import { calcularComplemento, calcularParticipante, calcularResumo, divergenciasDe } from '../../shared/utils/prestacaoCalculos';
import { Divergencias, ResumoFinanceiro } from './PrestacaoCampos';
import { moeda } from './prestacaoUi';

global.TextEncoder ??= TextEncoder;
const PrestacaoParticipantes = require('./PrestacaoParticipantes').default;

let container;
let root;

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  localStorage.clear();
  jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    top: 0, left: 0, right: 900, bottom: 400, width: 900, height: 400,
  });
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  jest.restoreAllMocks();
  delete global.IS_REACT_ACT_ENVIRONMENT;
});

test('A conferência de aprovação alterna os detalhes pelo botão', async () => {
  await act(async () => root.render(<Divergencias itens={[
    { associadoId: 1, tipo: 'CREDITO_PENDENTE', critica: true, mensagem: 'Ana tem uma solicitação pendente.' },
  ]} />));
  const botao = container.querySelector('button');

  expect(botao.textContent).toBe('1 divergência a resolver');
  expect(botao.getAttribute('aria-expanded')).toBe('false');
  expect(container.textContent).not.toContain('Ana tem uma solicitação pendente.');

  await act(async () => botao.click());
  expect(botao.getAttribute('aria-expanded')).toBe('true');
  expect(container.textContent).toContain('Ana tem uma solicitação pendente.');

  await act(async () => botao.click());
  expect(botao.getAttribute('aria-expanded')).toBe('false');
});

function pessoa(associadoId, nome, creditoUtilizado, participou) {
  const linha = { associadoId, nome, ativo: true, participou, valorAtividade: 3000,
    desconto: 0, creditoUtilizado, valorPago: calcularComplemento(3000, creditoUtilizado), pagamentoConfirmado: participou };
  return { ...linha, ...calcularParticipante(linha) };
}

const candidatos = [
  pessoa(1, 'João', 3000, true), pessoa(2, 'Maria', 2000, true), pessoa(3, 'José', 0, true),
  pessoa(4, 'Pedro', 0, false), pessoa(5, 'Carlos', 1500, false), pessoa(6, 'Luiza', 4000, false),
];

function Grade({ situacao = 'RASCUNHO', pessoas = candidatos, modo = 'alterar', mostrar = true, divergencias }) {
  const [participantes, setParticipantes] = useState(pessoas);
  const resumo = calcularResumo(participantes, [], []);
  return <>
    <ResumoFinanceiro resumo={resumo} />
    {mostrar && <PrestacaoParticipantes editavel={situacao === 'RASCUNHO' && modo === 'alterar'} alterar={setParticipantes}
      doc={{ situacao, participantes, resumo, divergencias }} />}
  </>;
}

const presenca = (nome) => container.querySelector(`input[aria-label="Participou · ${nome}"]`);
const pago = (nome) => presenca(nome).closest('[role="row"]').querySelectorAll('[role="gridcell"]')[3];
const aviso = (nome) => container.querySelector(`[aria-label^="Divergência · ${nome}"]`);
const editor = () => container.querySelector('input[aria-label="Editar Valor pago"]');
const buscarBotao = (contexto, nome) => [...contexto.querySelectorAll('button')].find((item) => item.textContent === nome);
const clicar = (elemento) => act(async () => elemento.click());
const teclado = (elemento, key) => act(async () => elemento.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })));
const preencher = (elemento, valor) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(elemento, valor);
  elemento.dispatchEvent(new Event('input', { bubbles: true }));
});

function verificarTotais(quantidade, creditos, pagos) {
  const rodape = container.querySelector(`[role="row"][aria-label="Totais de participação · ${quantidade} participante(s)"]`);
  expect(rodape).not.toBeNull();
  expect(rodape.querySelector(`[aria-label="Crédito utilizado: ${moeda(creditos)}"]`)).not.toBeNull();
  expect(rodape.querySelector(`[aria-label="Valor pago: ${moeda(pagos)}"]`)).not.toBeNull();
  const indicadores = [...container.querySelectorAll('span')];
  for (const [rotulo, valor] of [['Participantes', String(quantidade)], ['Créditos utilizados', moeda(creditos)],
    ['Valores pagos', moeda(pagos)], ['Total das receitas', moeda(creditos + pagos)]]) {
    expect(indicadores.find((item) => item.textContent === rotulo && item.nextElementSibling)?.nextElementSibling.textContent).toBe(valor);
  }
}

test('A grade mostra valores automáticos e preserva a edição ao desmarcar e marcar novamente', async () => {
  await act(async () => root.render(<Grade />));
  for (const [nome, valor] of [['João', 0], ['Maria', 1000], ['José', 3000], ['Pedro', 3000], ['Carlos', 1500], ['Luiza', 0]]) {
    expect(pago(nome).textContent).toBe(moeda(valor));
  }
  verificarTotais(3, 5000, 4000);
  expect(container.textContent).not.toContain('Pagamentos pendentes');

  await clicar(pago('Maria'));
  expect(editor().value).toBe('10,00');
  await preencher(editor(), '-5,00');
  await teclado(editor(), 'Enter');
  expect(editor().getAttribute('aria-invalid')).toBe('true');
  verificarTotais(3, 5000, 4000);
  await preencher(editor(), '5,001');
  await teclado(editor(), 'Enter');
  expect(editor().getAttribute('aria-invalid')).toBe('true');
  await preencher(editor(), '5,00');
  await act(async () => container.querySelector('input[aria-label="Pesquisa com tags"]').focus());
  expect(pago('Maria').textContent).toBe(moeda(500));
  verificarTotais(3, 5000, 3500);
  expect(container.querySelector('[aria-label*="Pendente"]').getAttribute('aria-label')).toContain(moeda(500));
  expect(aviso('Maria')).not.toBeNull();

  await clicar(presenca('Maria'));
  expect(pago('Maria').textContent).toBe(moeda(500));
  verificarTotais(2, 3000, 3000);
  await clicar(presenca('Maria'));
  expect(pago('Maria').textContent).toBe(moeda(500));
  verificarTotais(3, 5000, 3500);
  expect(aviso('Maria')).not.toBeNull();
  await clicar(presenca('Carlos'));
  verificarTotais(4, 6500, 5000);
}, 15000);

test('A janela de exceção registra zero, preserva a justificativa e permite recalcular o complemento', async () => {
  await act(async () => root.render(<Grade />));
  const botao = (contexto, nome) => [...contexto.querySelectorAll('button')].find((item) => item.textContent === nome);
  const campo = (dialogo, nome) => {
    const id = [...dialogo.querySelectorAll('label')].find((item) => item.textContent === nome).htmlFor;
    return document.getElementById(id);
  };
  const editar = async () => {
    await clicar(presenca('Maria').closest('[role="row"]').querySelectorAll('[role="gridcell"]')[1]);
    await clicar(botao(container, 'Editar pagamentos e observações'));
    return document.querySelector('[role="dialog"]');
  };
  let dialogo = await editar();
  expect(dialogo.textContent).not.toContain('Confirmo o valor');
  await preencher(campo(dialogo, 'Valor pago'), '0');
  expect(dialogo.textContent).toContain('Obrigatória para finalizar a prestação.');
  await act(async () => {
    const el = campo(dialogo, 'Justificativa financeira');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, 'Pagamento pendente combinado.');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await clicar(botao(dialogo, 'Aplicar'));
  verificarTotais(3, 5000, 3000);
  expect(container.querySelector('[aria-label*="Com justificativa"]')).not.toBeNull();
  await act(async () => root.render(<Grade mostrar={false} />));
  await act(async () => root.render(<Grade />));
  expect(pago('Maria').textContent).toBe(moeda(0));
  dialogo = await editar();
  expect(campo(dialogo, 'Justificativa financeira').value).toBe('Pagamento pendente combinado.');
  await clicar(botao(dialogo, 'Recalcular pelo complemento'));
  await clicar(botao(dialogo, 'Aplicar'));
  verificarTotais(3, 5000, 4000);
  expect(container.textContent).not.toContain('Pagamentos pendentes');
});

test('Filtros rápidos, pesquisa, ordenação e paginação mantêm os totais de todos os marcados', async () => {
  const pessoas = [...candidatos, ...Array.from({ length: 21 }, (_, i) => pessoa(i + 7, `Nome ${i}`, 0, i === 20))];
  await act(async () => root.render(<Grade pessoas={pessoas} />));
  verificarTotais(4, 5000, 7000);
  expect(presenca('Nome 20')).toBeNull();
  await clicar(container.querySelector('button[aria-label="Go to next page"]'));
  expect(presenca('Nome 20')).not.toBeNull();
  verificarTotais(4, 5000, 7000);

  const colunaNome = [...container.querySelectorAll('[role="columnheader"]')]
    .find((item) => item.textContent.includes('Nome do associado'));
  await clicar(colunaNome.querySelector('span'));
  expect(colunaNome.getAttribute('aria-sort')).toBe('ascending');
  verificarTotais(4, 5000, 7000);

  await clicar(buscarBotao(container, 'Filtros'));
  const comCreditos = buscarBotao(document.querySelector('[role="dialog"]'), 'Com créditos');
  await clicar(comCreditos);
  expect(presenca('José')).toBeNull();
  verificarTotais(4, 5000, 7000);
  await clicar(comCreditos);
  await clicar(buscarBotao(document.querySelector('[role="dialog"]'), 'Fechar'));
  const busca = container.querySelector('input[aria-label="Pesquisa com tags"]');
  await preencher(busca, 'Maria');
  await teclado(busca, 'Enter');
  expect(presenca('Maria')).not.toBeNull();
  expect(presenca('João')).toBeNull();
  verificarTotais(4, 5000, 7000);
});

test('A coluna filtra, ordena e oferece correção sem alterar os totais da prestação', async () => {
  await act(async () => root.render(<Grade />));
  expect(presenca('Maria').closest('[role="row"]').querySelectorAll('[role="gridcell"]')[4].textContent).toBe('');
  const ordenar = container.querySelector('[role="columnheader"][aria-label="Divergência"]');
  await clicar(ordenar.querySelector('button'));
  expect(ordenar.getAttribute('aria-sort')).toBe('ascending');
  expect(container.querySelector('input[aria-label^="Participou ·"]').getAttribute('aria-label')).toBe('Participou · Carlos');

  const selecionar = async (rotulo) => {
    await clicar([...container.querySelectorAll('button')].find((item) => /^Filtros/.test(item.textContent)));
    const dialogo = document.querySelector('[role="dialog"]');
    const campo = dialogo.querySelector('[role="combobox"]');
    await act(async () => campo.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 })));
    const opcao = [...document.querySelectorAll('[role="option"]')].find((item) => item.textContent === rotulo);
    await clicar(opcao);
    await clicar([...dialogo.querySelectorAll('button')].find((item) => item.textContent === 'Fechar'));
  };
  await selecionar('Com divergência');
  expect(presenca('Maria')).toBeNull();
  expect(aviso('Carlos')).not.toBeNull();
  expect(aviso('Luiza')).not.toBeNull();
  await clicar(aviso('Carlos'));
  const dialogo = document.querySelector('[role="dialog"]');
  expect(dialogo.textContent).toContain('Editar pagamentos e observações');
  expect(dialogo.textContent).toContain('Carlos');
  await clicar([...dialogo.querySelectorAll('button')].find((item) => item.textContent === 'Cancelar'));
  await selecionar('Sem divergência');
  expect(presenca('Luiza')).toBeNull();
  expect(presenca('Maria')).not.toBeNull();
  await selecionar('Todos');
  expect(aviso('Luiza')).not.toBeNull();
  verificarTotais(3, 5000, 4000);
});

test('A consulta mantém várias divergências e valores conciliados de associados desmarcados', async () => {
  const divergencias = divergenciasDe([candidatos[5]]);
  await act(async () => root.render(<Grade modo="consultar" pessoas={candidatos.filter((item) => item.participou)} divergencias={divergencias} />));
  const icone = aviso('Luiza');
  expect(icone.getAttribute('role')).toBe('img');
  expect(presenca('Luiza').checked).toBe(false);
  expect(presenca('Luiza').disabled).toBe(true);
  await act(async () => icone.focus());
  await act(async () => new Promise((resolve) => setTimeout(resolve, 200)));
  const detalhes = document.querySelector('[role="tooltip"]').textContent;
  expect(detalhes).toContain('crédito baixado para associado que não participou');
  expect(detalhes).toContain('crédito utilizado acima do valor individual');
  expect(detalhes).toContain(moeda(4000));
  expect(detalhes).toContain(moeda(3000));
  await clicar(icone);
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  verificarTotais(3, 5000, 4000);
}, 15000);

test.each(['ABERTA', 'APROVADA', 'REJEITADA', 'CANCELADA'])('Consulta em %s só mostra participantes e bloqueia edição', async (situacao) => {
  await act(async () => root.render(<Grade situacao={situacao} />));
  expect(presenca('Pedro')).toBeNull();
  expect(presenca('Maria').disabled).toBe(true);
  expect(pago('Maria').textContent).toBe(moeda(1000));
  await clicar(pago('Maria'));
  expect(editor()).toBeNull();
  verificarTotais(3, 5000, 4000);
});
