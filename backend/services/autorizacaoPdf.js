const { createElement: h } = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const montarCabecalho = require('../../frontend/src/components/relatorio/montarCabecalhoRelatorio');
const { abrirNavegador, estilosRelatorio } = require('./reciboCreditoPdf');
const { grupoDoRelatorio } = require('./creditoService');
const { municipio } = require('./municipiosIbge');
const sugerirDescricaoParticipantes = require('../../frontend/src/components/autorizacoes/descricaoParticipantes');
const { secaoCompleta, artigoSecao } = sugerirDescricaoParticipantes;
const padrao = require('./autorizacaoPadraoTemplate');

const PADRAO = 'PADRAO';
const DETALHADO = 'DETALHADO';
const VERSAO_PADRAO = 5;
const tituloDetalhado = 'AUTORIZAÇÃO DE ATIVIDADE EXTERNA — MODELO DETALHADO';
const formatar = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo',
});
const dia = (data) => data?.split('-').reverse().join('/');
const dataExtenso = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'long', timeZone: 'America/Sao_Paulo' });
const lista = new Intl.ListFormat('pt-BR');
const estilos = `
  @page { size: A4; margin: 14mm 15mm 20mm; }
  * { box-sizing: border-box; }
  body { color: #143028; margin: 0; font: 12px/1.5 Manrope, "Segoe UI", sans-serif; overflow-wrap: anywhere; }
  header, tr, .assinaturas, .campos > div { break-inside: avoid; }
  h3 { font-size: 14px; margin: 16px 0 6px; break-after: avoid; }
  .campos { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px 20px; }
  .campos > div { grid-column: span 2; }
  .campos > .largura-total { grid-column: 1 / -1; }
  .campos > .coluna-direita { grid-column: 3 / -1; }
  .campos > .inicio { grid-column: 1; }
  .campos > .termino { grid-column: 2; }
  dt { font-weight: 700; } dd { margin: 0; white-space: pre-wrap; }
  table { width: 100%; border-collapse: collapse; } thead { display: table-header-group; }
  th, td { padding: 1px 7px; text-align: left; line-height: 1.25; }
  th { padding-block: 3px; border-bottom: 1px solid #d5e3db; }
  .rascunho { padding: 8px; border: 1px solid #922b22; color: #922b22; font-weight: 700; }
  .assinaturas .areas { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; text-align: center; }
  .assinaturas .espaco { height: 32mm; border: 1px dashed #acbdb4; margin-bottom: 5px; }
`;

function tabela(colunas, linhas) {
  if (!linhas.length) return h('p', null, 'Nenhum registro.');
  return h('table', null,
    h('thead', null, h('tr', null, colunas.map((coluna) => h('th', { key: coluna, scope: 'col' }, coluna)))),
    h('tbody', null, linhas.map((linha, i) => h('tr', { key: i },
      [i + 1, ...linha].map((valor, j) => h('td', { key: j }, valor))))));
}

function templateDetalhado(doc, grupo, signatarios, membros, emitido) {
  const periodo = (data, hora) => [dia(data), hora].filter(Boolean).join(' às ');
  const cidade = doc.municipio && `${doc.municipio.nome}/${doc.municipio.uf}`;
  const ramoOrganizador = doc.organizadora ? doc.ramoOrganizadora : doc.ramo;
  const organizadora = [ramoOrganizador, doc.organizadora || doc.secao].filter(Boolean).join(' · ');
  const secaoResponsavel = doc.organizadora && [doc.ramo, doc.secao].filter(Boolean).join(' · ');
  const multiplas = doc.secoes.length > 0;
  const registro = (item) => [item.ueb, item.nome];
  const vistos = new Set();
  const jovens = membros.filter((m) => {
    if (m.tipo !== 'PARTICIPANTE' || vistos.has(m.id)) return false;
    vistos.add(m.id);
    return true;
  });
  const grupos = [{ id: doc.secaoId, nome: doc.secao, ramo: doc.ramo }, ...doc.secoes]
    .map((secao, i) => ({
      ...secao, i, pessoas: jovens.filter((m) => m.secaoId != null && secao.id != null
        ? m.secaoId === secao.id : m.secao ? m.secao === secao.nome : i === 0),
    }));
  const campos = [
    ['Número da autorização', doc.numero], ['Distrito escoteiro', doc.distrito],
    ['Atividade', doc.descricao, 'largura-total'],
    ['Ramo / Seção organizadora', organizadora], ['Chefe responsável', doc.chefe, 'coluna-direita'],
    ['Seção responsável', secaoResponsavel],
    ['Seções participantes', doc.secoes.map((s) => `${s.nome} · ${s.responsavel}`).join('\n'), 'largura-total'],
    ['Endereço', [doc.endereco, doc.local, doc.referencia, cidade].filter(Boolean).join(' · '), 'largura-total'],
    ['Início', periodo(doc.dataInicio, doc.horaInicio), 'inicio'],
    ['Término', periodo(doc.dataFim, doc.horaFim), 'termino'],
    ['Horário', doc.horarioDescritivo, 'coluna-direita'], ['Transporte', doc.transporte, 'largura-total'],
    ['Objetivo', doc.objetivo, 'largura-total'], ['Observações', doc.observacoes, 'largura-total'],
    ['Observações da seção', doc.observacoesSecao, 'largura-total'],
    ['Contato de emergência', [doc.emergenciaNome, doc.emergenciaTelefone].filter(Boolean).join(' · '), 'largura-total'],
  ];
  return h('main', { className: 'relatorio-print' },
      montarCabecalho(h, { titulo: tituloDetalhado, grupo, logoUrl: grupo.logoUrl, emitido: formatar.format(emitido) }),
      !doc.numero && h('p', { className: 'rascunho' }, 'RASCUNHO'),
      h('p', null, h('small', null, 'Documento complementar — não substitui a autorização oficial.')),
      h('dl', { className: 'campos' }, campos.filter(([, valor]) => valor).map(([rotulo, valor, classe]) =>
        h('div', { key: rotulo, className: classe }, h('dt', null, rotulo), h('dd', null, valor)))),
      h('h3', null, doc.organizadora ? 'Participantes — Seção responsável' : 'Participantes — Seção organizadora'),
      ...grupos.flatMap(({ id, nome, ramo, i, pessoas }) => [
        i === 1 && h('h3', { key: 'adicionais' }, 'Participantes — Seções participantes'),
        h('section', { key: id ?? i }, h('h3', null, [ramo, secaoCompleta(nome, ramo)].filter(Boolean).join(' · '),
          ` (${pessoas.length})`), tabela(['Nº', 'Registro UEB', 'Nome completo'], pessoas.map(registro))),
      ]),
      h('p', null, `Total geral de jovens distintos: ${jovens.length}`),
      h('h3', null, 'Chefes assistentes'),
      tabela(['Nº', 'Registro UEB', 'Nome completo', 'Função', ...(multiplas ? ['Seção'] : [])],
        membros.filter((m) => m.tipo === 'ASSISTENTE').map((m) => [...registro(m), m.funcao, ...(multiplas ? [m.secao] : [])])),
      h('section', { className: 'assinaturas' }, h('h3', null, 'Assinaturas digitais'),
        h('div', { className: 'areas' }, signatarios.map((s) => h('div', { key: s.papel },
          h('div', { className: 'espaco' }), h('strong', null, s.nome), h('div', null, s.funcao)))),
      ));
}

async function carregarIdentidade(config, transaction) {
  const grupo = await grupoDoRelatorio(transaction);
  return { ...grupo, sede: municipio(config.sedeId), distrito: config.distrito };
}

function dadosPadrao(doc, identidade, signatarios, membros, emitido, complementar) {
  const secao = secaoCompleta(doc.secao, doc.ramo);
  const conjunta = !doc.tipoCompartilhada && doc.secoes.length > 0;
  const sede = identidade.sede;
  const aviso = complementar ? 'VISUALIZAÇÃO COMPLEMENTAR — não substitui o documento oficial.'
    : !doc.numero ? 'RASCUNHO' : doc.versaoPadrao ? `${doc.numero} · Versão ${doc.versaoPadrao}` : '';
  const responsavel = (nome, ueb, unidade, funcao) =>
    `${nome || 'A definir'}${ueb ? `, registro UEB sob nº ${ueb}` : ''}, ${funcao} ${artigoSecao(unidade)} ${unidade}`;
  const responsaveis = [
    responsavel(doc.chefe, doc.chefeUeb, secao, 'chefe de seção'),
    ...(conjunta ? doc.secoes.map((item) => responsavel(item.responsavel, item.ueb, secaoCompleta(item.nome, item.ramo), 'responsável')) : []),
  ];
  const nomesResponsaveis = lista.format(responsaveis);
  const introducao = `Solicitação apresentada por ${nomesResponsaveis} deste Grupo Escoteiro para a seguinte atividade:`;
  const periodo = doc.dataInicio === doc.dataFim ? dia(doc.dataInicio) : [dia(doc.dataInicio), dia(doc.dataFim)].filter(Boolean).join(' a ');
  const assistentes = membros.filter(({ tipo }) => tipo === 'ASSISTENTE').map((m) => m.nomeUsual?.trim() || m.nome)
    .sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const rotular = ([campo, rotulo, valor]) => ({ campo, rotulo, valor: valor || '—' });
  const local = doc.municipio && `${doc.municipio.nome} / ${doc.municipio.uf}`;
  const enderecoDoGrupo = identidade.endereco || '';
  const cep = identidade.cep?.replace(/^(\d{5})(\d{3})$/, '$1-$2');
  const temCep = cep && enderecoDoGrupo.replace(/\D/g, '').includes(cep.replace(/\D/g, ''));
  return {
    grupo: {
      ...identidade,
      identificacao: [identidade.numeral, identidade.nome].filter(Boolean).join(' – '),
      endereco: [enderecoDoGrupo, sede && !enderecoDoGrupo.toLowerCase().includes(sede.nome.toLowerCase())
        && `${sede.nome} / ${sede.uf}`, cep && !temCep && `CEP ${cep}`].filter(Boolean).join(' – '),
      contato: [identidade.telefone && `Tel: ${identidade.telefone}`, identidade.email && `E-mail: ${identidade.email}`].filter(Boolean).join(' – '),
    },
    aviso,
    titulo: ['AUTORIZAÇÃO DA DIRETORIA DO GRUPO',
      `PARA ATIVIDADE EXTERNA DA SEDE ${conjunta ? 'DAS' : artigoSecao(secao).toUpperCase()}`,
      conjunta ? 'SEÇÕES PARTICIPANTES' : (secao || 'SEÇÃO ORGANIZADORA').toLocaleUpperCase('pt-BR')],
    introducao,
    campos: [
      ['atividade', 'ATIVIDADE:', doc.descricao], ['local', 'LOCAL:', local],
      ['endereco', 'ENDEREÇO:', doc.endereco], ['data', 'DATA:', periodo],
      ['horario', 'HORÁRIO:', doc.horarioDescritivo], ['transporte', 'TRANSPORTE:', doc.transporte],
      ['participantes', 'PARTICIPANTES:', sugerirDescricaoParticipantes(doc.ramo,
        doc.tipoCompartilhada ? doc.secoes : conjunta, doc.descricaoParticipantes, doc.somenteAdultos)],
      ['assistentes', 'CHEFES ASSISTENTES:', assistentes.length ? assistentes.join(', ') + '.' : 'Nenhum.'],
    ].map(rotular),
    emissao: doc.numero ? `${sede ? sede.nome + ', ' : ''}${dataExtenso.format(emitido)}.` : null,
    justificativa: doc.parecer?.justificativa,
    signatarios: ['METODOS', 'PRESIDENTE', 'CHEFE'].flatMap((papel) => {
      const s = signatarios.find((item) => item.papel === papel);
      if (!s) return [];
      return [{ ...s, funcao: papel === 'CHEFE' ? `Chefe de Seção ${artigoSecao(secao)} ${secao}` : s.funcao }];
    }),
  };
}

function htmlAutorizacao({ doc, grupo, signatarios, membros, emitido, modelo, complementar }) {
  const detalhado = modelo === DETALHADO;
  const conteudo = detalhado ? templateDetalhado(doc, grupo, signatarios, membros, emitido)
    : padrao.templatePadrao(dadosPadrao(doc, grupo, signatarios, membros, emitido, complementar));
  return '<!DOCTYPE html>' + renderToStaticMarkup(h('html', { lang: 'pt-BR' },
    h('head', null, h('meta', { charSet: 'utf-8' }),
      h('meta', { httpEquiv: 'Content-Security-Policy', content: "default-src 'none'; font-src data:; img-src data:; style-src 'unsafe-inline'" }),
      h('title', null, detalhado ? tituloDetalhado : 'Autorização de Atividade Externa'),
      h('style', null, detalhado ? estilosRelatorio + '\n' + estilos : padrao.estilos)),
    h('body', null, conteudo)));
}

async function gerar(entrada) {
  const { doc, emitido, modelo, complementar } = entrada;
  const html = htmlAutorizacao(entrada);
  const detalhado = modelo === DETALHADO;
  const browser = await abrirNavegador();
  try {
    const pagina = await browser.newPage();
    await pagina.setJavaScriptEnabled(false);
    await pagina.setContent(html, { timeout: 20000 });
    const pdf = await pagina.pdf({
      preferCSSPageSize: true, printBackground: true, timeout: 20000, displayHeaderFooter: detalhado,
      headerTemplate: '<span></span>',
      footerTemplate: `<div style="font:9px sans-serif;color:#284338;width:100%;margin:0 15mm;display:flex;justify-content:space-between">
        <span>SCOUNTAS · ${doc.numero || 'Rascunho'} · Revisão ${doc.revisao} · ${formatar.format(emitido)}</span>
        <span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`,
    });
    const sufixo = detalhado ? '_Detalhada' : complementar ? '_Padrao_Consulta' : '';
    return { nome: `${doc.numero || 'Rascunho_AAE'}${sufixo}.pdf`, conteudo: Buffer.from(pdf), tipo: 'application/pdf' };
  } finally {
    await browser.close();
  }
}

module.exports = { PADRAO, DETALHADO, VERSAO_PADRAO, carregarIdentidade, gerar, htmlAutorizacao };
