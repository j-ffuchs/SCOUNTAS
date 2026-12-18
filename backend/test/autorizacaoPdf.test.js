const test = require('node:test');
const assert = require('node:assert/strict');
const { htmlAutorizacao, PADRAO, DETALHADO } = require('../services/autorizacaoPdf');
const textoParecer = /A atividade foi: \[X\] Deferida    \[  \] Indeferida/;

const entrada = {
  modelo: PADRAO,
  emitido: new Date('2026-12-08T01:00:00Z'),
  grupo: { entidade: 'Entidade cadastrada', nome: 'Grupo Horizonte', telefone: '(47) 1234-5678',
    regiao: 'Região de teste', distrito: 'Distrito de teste', site: 'site-do-grupo.test',
    sede: { nome: 'Blumenau', uf: 'SC' }, logoUrl: 'data:image/png;base64,AA==', logoUebUrl: 'data:image/png;base64,AB==' },
  doc: { numero: 'AAE-TESTE', revisao: 1, chefe: 'Luís do Vale', chefeUeb: '654321', secao: 'Clã Aurora', ramo: 'Pioneiro',
    secoes: [], descricao: 'Trilha', municipio: { nome: 'Indaial', uf: 'SC' }, endereco: 'Rua do Pinhão, 10',
    dataInicio: '2026-12-18', dataFim: '2026-12-18', horarioDescritivo: 'Da manhã ao meio-dia.',
    transporte: 'Ônibus na entrada principal. A equipe fará o embarque em duas etapas.',
    parecer: { decisao: 'DEFERIDA' } },
  signatarios: [
    { papel: 'CHEFE', nome: 'Luís do Vale', ueb: '654321' },
    { papel: 'PRESIDENTE', nome: 'Lívia Souza', ueb: '222', funcao: 'Diretora Presidente' },
    { papel: 'METODOS', nome: 'Daniela Silva', ueb: '333', funcao: 'Diretora de Métodos Educativos' },
  ],
  membros: [
    { tipo: 'ASSISTENTE', nome: 'Ana Maria de Oliveira', nomeUsual: 'Ana Maria' },
    { tipo: 'ASSISTENTE', nome: 'João Pedro de Souza' },
    { tipo: 'PARTICIPANTE', nome: 'Jovem Exemplo' },
  ],
};

test('modelo padrão usa identidade parametrizada, nomes usuais, data de emissão e três signatários', () => {
  const html = htmlAutorizacao(entrada);
  assert.match(html, /<strong>Grupo Horizonte<\/strong><div>Blumenau \/ SC<\/div>/);
  assert.doesNotMatch(html, /UNIÃO DOS ESCOTEIROS DO BRASIL|Distrito de teste|Entidade cadastrada|Região de teste|site-do-grupo/);
  assert.ok(html.indexOf('base64,AB==') < html.indexOf('base64,AA=='));
  assert.match(html, /DA SEDE DO<\/div><div>CLÃ AURORA/);
  assert.ok(html.includes('Solicitação apresentada por Luís do Vale, registro UEB sob nº 654321, chefe de seção do Clã Aurora deste Grupo Escoteiro para a seguinte atividade:'));
  assert.match(html, /Indaial \/ SC.*Rua do Pinhão.*<td>18\/12\/2026<\/td>/s);
  assert.match(html, /Da manhã ao meio-dia\..*A equipe fará o embarque em duas etapas\./s);
  assert.match(html, /Pioneiros e equipe de mestres\./);
  assert.match(html, /Ana Maria, João Pedro de Souza\./);
  assert.doesNotMatch(html, /Ana Maria de Oliveira|Jovem Exemplo/);
  assert.match(html, /Blumenau, 7 de dezembro de 2026\./);
  assert.match(html, textoParecer);
  assert.doesNotMatch(html, /Consulte o parecer/);
  assert.match(html, /Cad\. UEB 333.*Cad\. UEB 222.*Cad\. UEB 654321/s);
});

test('modelo conjunto mantém o texto fixo quando o parecer registrado é indeferido', () => {
  const indeferida = htmlAutorizacao({ ...entrada, doc: { ...entrada.doc, dataFim: '2026-12-20',
    secoes: [{ nome: 'Lobo', ramo: 'Lobinho', responsavel: 'Sílvia Moreira', ueb: '555' }],
    descricaoParticipantes: 'Equipe jovem da caminhada.',
    parecer: { decisao: 'INDEFERIDA', justificativa: 'Falta a rota alternativa.' } } });
  assert.match(indeferida, /SEÇÕES PARTICIPANTES/);
  assert.match(indeferida, /Solicitação apresentada por.*Sílvia Moreira, registro UEB sob nº 555, responsável da Alcateia Lobo/);
  assert.match(indeferida, /18\/12\/2026 a 20\/12\/2026/);
  assert.match(indeferida, /Equipe jovem da caminhada\./);
  assert.match(indeferida, textoParecer);
  assert.match(indeferida, /Falta a rota alternativa\./);
});

test('rascunho e deferimento usam a mesma abertura para uma tropa escoteira', () => {
  const doc = { ...entrada.doc, secao: 'Fênix', ramo: 'Escoteiro' };
  const introducao = '<p class="introducao">Solicitação apresentada por Luís do Vale, registro UEB sob nº 654321, chefe de seção da Tropa Escoteira Fênix deste Grupo Escoteiro para a seguinte atividade:</p>';
  assert.ok(htmlAutorizacao({ ...entrada, doc }).includes(introducao));
  const rascunho = htmlAutorizacao({ ...entrada, doc: { ...doc, numero: null, parecer: null } });
  assert.ok(rascunho.includes(introducao));
  assert.match(rascunho, /RASCUNHO/);
  assert.match(rascunho, textoParecer);
  assert.doesNotMatch(rascunho, /dezembro de 2026/);
});

test('modelo detalhado mantém as relações nominais completas e o aviso de consulta', () => {
  const html = htmlAutorizacao({ ...entrada, modelo: DETALHADO });
  assert.match(html, /AUTORIZAÇÃO DE ATIVIDADE EXTERNA — MODELO DETALHADO/);
  assert.match(html, /Documento complementar — não substitui a autorização oficial\./);
  assert.doesNotMatch(html, textoParecer);
  assert.match(html, /Jovem Exemplo/);
  assert.match(html, /Ana Maria de Oliveira/);
  assert.match(html, /Ramo \/ Seção organizadora<\/dt><dd>Pioneiro · Clã Aurora<\/dd><\/div><div class="coluna-direita"><dt>Chefe responsável<\/dt><dd>Luís do Vale/);
  assert.match(html, /Endereço<\/dt><dd>Rua do Pinhão, 10 · Indaial\/SC<\/dd>/);
  assert.match(html, /class="inicio"><dt>Início.*class="termino"><dt>Término.*class="coluna-direita"><dt>Horário/s);
});

const secoesConvidadas = [
  { id: 2, nome: 'Seonee', ramo: 'Lobinho', responsavel: 'Chefia Seonee' },
  { id: 3, nome: 'Alcateia Waigunga', ramo: 'Lobinho' },
  { id: 4, nome: 'Roca', ramo: 'Lobinho' },
];

test('novo padrão acrescenta os nomes das seções e preserva o texto base por ramo', () => {
  const doc = { ...entrada.doc, tipoCompartilhada: true, ramo: 'Escoteiro', secao: 'Tropa Fênix' };
  assert.match(htmlAutorizacao({ ...entrada, doc }), /Patrulheiros e chefia\./);
  const padrao = (secoes) => htmlAutorizacao({ ...entrada, doc: { ...doc, secoes } });
  assert.match(padrao(secoesConvidadas.slice(0, 1)), /Patrulheiros e chefia e jovens da Alcateia Seonee\./);
  assert.match(padrao(secoesConvidadas.slice(0, 2)), /jovens das seções Alcateia Seonee e Alcateia Waigunga\./);
  assert.match(padrao(secoesConvidadas), /Alcateia Seonee, Alcateia Waigunga e Alcateia Roca\./);
  assert.doesNotMatch(padrao(secoesConvidadas), /Chefia Seonee/);
  assert.match(padrao([{ ...secoesConvidadas[0], somenteAdultos: true }]), /adultos responsáveis da Alcateia Seonee\./);
  assert.match(htmlAutorizacao({ ...entrada, doc: { ...doc, ramo: 'Lobinho', secao: 'Alcateia Seonee' } }), /Lobinhos e chefia\./);
});

test('detalhado agrupa por ramo e seção, deduplica jovens e exibe a organizadora na derivada', () => {
  const doc = { ...entrada.doc, secaoId: 1, secao: 'Tropa Fênix', ramo: 'Escoteiro', tipoCompartilhada: true, secoes: secoesConvidadas };
  const jovem = (id, secaoId, nome) => ({ id, secaoId, nome, tipo: 'PARTICIPANTE' });
  const membros = [jovem(1, 1, 'Jovem Fênix'), jovem(2, 2, 'Jovem Seonee'), jovem(2, 2, 'Jovem Seonee'), jovem(3, 3, 'Jovem Waigunga')];
  const detalhado = htmlAutorizacao({ ...entrada, doc, membros, modelo: DETALHADO });
  assert.match(detalhado, /Participantes — Seção organizadora.*Tropa Fênix \(1\).*Jovem Fênix/s);
  assert.match(detalhado, /Participantes — Seções participantes.*Lobinho · Alcateia Seonee \(1\).*Jovem Seonee/s);
  assert.match(detalhado, /Alcateia Waigunga \(1\).*Jovem Waigunga.*Total geral de jovens distintos: 3/s);
  assert.equal(detalhado.match(/Jovem Seonee/g).length, 1);
  const derivado = htmlAutorizacao({ ...entrada, modelo: DETALHADO, membros: [membros[1]],
    doc: { ...doc, secaoId: 2, secoes: [], secao: 'Alcateia Seonee', ramo: 'Lobinho',
      organizadora: 'Tropa Fênix', ramoOrganizadora: 'Escoteiro' } });
  assert.match(derivado, /Ramo \/ Seção organizadora<\/dt><dd>Escoteiro · Tropa Fênix/);
  assert.match(derivado, /Seção responsável<\/dt><dd>Lobinho · Alcateia Seonee/);
  assert.doesNotMatch(derivado, /Jovem Waigunga|Jovem Fênix/);
});
