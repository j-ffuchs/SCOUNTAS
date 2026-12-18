const fs = require('node:fs');
const path = require('node:path');
const { createElement: h } = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { zipSync } = require('fflate');
const { ReciboCreditoLote, ReciboCreditoPdf } = require('../models');
const { fail } = require('./httpError');
const montarCabecalho = require('../../frontend/src/components/relatorio/montarCabecalhoRelatorio');

const styles = fs.readFileSync(path.join(__dirname, '../../frontend/src/components/relatorio/cabecalhoRelatorio.css'), 'utf8');
const fonts = [400, 700, 800].flatMap((peso) => ['latin-ext', 'latin'].map((subset) => {
  const fonte = fs.readFileSync(require.resolve('@fontsource/manrope/files/manrope-' + subset + '-' + peso + '-normal.woff2'));
  const intervalo = subset === 'latin-ext' ? 'unicode-range: U+0100-024F, U+1E00-1EFF;' : '';
  return '@font-face { font-family: Manrope; font-weight: ' + peso + '; ' + intervalo +
    'src: url(data:font/woff2;base64,' + fonte.toString('base64') + ') format("woff2"); }';
})).join('\n');
const CSS_RECIBO = [
  '@page { size: A4; margin: 16mm; }',
  '* { box-sizing: border-box; }',
  'body { margin: 0; color: #143028; font: 12px/1.5 Manrope, "Segoe UI", sans-serif; overflow-wrap: anywhere; }',
  'header, .dados, .resumo, .declaracao, .assinaturas, footer { break-inside: avoid; }',
  'h3 { font-size: 13px; margin: 18px 0 6px; break-after: avoid; }',
  'p, dl { margin: 0 0 8px; }',
  '.dados { display: grid; grid-template-columns: 1fr 1fr; gap: 5px 20px; margin-top: 8px; }',
  'dt, .numero { font-weight: 700; }',
  'dd { margin: 0; }',
  'table { width: 100%; border-collapse: collapse; }',
  'thead { display: table-header-group; }',
  'th, td { text-align: left; padding: 5px 8px; border-bottom: 1px solid #d5e3db; }',
  'th:last-child, td:last-child { text-align: right; white-space: nowrap; }',
  'tr { break-inside: avoid; }',
  '.declaracao { margin-top: 18px; }',
  '.assinaturas { display: grid; grid-template-columns: 1fr 1fr; gap: 36px; padding-top: 36px; text-align: center; }',
  '.assinaturas div { border-top: 1px solid #3d5248; padding: 5px; }',
  'footer { border-top: 1px solid #d5e3db; margin-top: 18px; padding-top: 8px; font-size: 11px; }',
  '.estorno { padding: 7px 9px; border: 1px solid #922b22; color: #922b22; font-weight: 800; }',
].join('\n');

const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const dataHora = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short', timeStyle: 'medium', timeZone: 'America/Sao_Paulo',
});
const titulo = 'RECIBO DE UTILIZAÇÃO DE CRÉDITOS';
const valorBRL = (centavos) => moeda.format(centavos / 100);
const dataBR = (iso) => iso?.split('-').reverse().join('/') || '—';
const sequencial = (recibo) => String(recibo.ID_RECIBO_CREDITO).padStart(6, '0');

function agruparOrigens(origens) {
  const eventos = new Map();
  for (const origem of origens) {
    const chave = origem.eventoId ?? null;
    if (!eventos.has(chave)) {
      eventos.set(chave, {
        evento: origem.data ? origem.descricao + ' (' + dataBR(origem.data) + ')' : origem.descricao,
        valor: 0,
      });
    }
    eventos.get(chave).valor += origem.valor;
  }
  return [...eventos.values()];
}

function tabela(colunas, linhas, { resumo = false } = {}) {
  return h('table', null,
    h('thead', null, h('tr', null, colunas.map((coluna) => h('th', { key: coluna, scope: 'col' }, coluna)))),
    h('tbody', null, linhas.map(([rotulo, valor, destaque], index) => h('tr', { key: index },
      resumo || destaque
        ? h('th', { scope: 'row' }, rotulo)
        : h('td', null, rotulo),
      h('td', null, destaque ? h('strong', null, valorBRL(valor)) : valorBRL(valor)),
    ))),
  );
}

function htmlRecibo(recibo, grupo, estorno) {
  const dados = recibo.RCC_DADOS;
  const campos = [
    ['Nome completo', dados.nome],
    ['Nº Inscrição', dados.inscricao],
    ['Seção', dados.secao],
    ['Atividade', dados.atividade],
    ['Data inicial', dataBR(dados.inicio)],
    ['Data final', dataBR(dados.fim)],
    ['Data da utilização', dataBR(dados.baixa)],
    ['Responsável pela baixa', dados.operador],
  ];
  return '<!DOCTYPE html>' + renderToStaticMarkup(h('html', { lang: 'pt-BR' },
    h('head', null,
      h('meta', { charSet: 'utf-8' }),
      h('meta', { httpEquiv: 'Content-Security-Policy', content: "default-src 'none'; font-src data:; img-src data:; style-src 'unsafe-inline'" }),
      h('title', null, titulo),
      h('style', null, fonts + '\n' + styles + '\n' + CSS_RECIBO),
    ),
    h('body', null, h('main', { className: 'relatorio-print' },
      montarCabecalho(h, { titulo, grupo, logoUrl: grupo.logoUrl, emitido: dataHora.format(recibo.RCC_EMITIDO_EM) }),
      h('p', { className: 'numero' }, 'Número do recibo: ' + sequencial(recibo) + '/' + recibo.RCC_ANO),
      estorno && h('p', { className: 'estorno' }, 'UTILIZAÇÃO ESTORNADA em ' + dataBR(estorno.data) + ' · Estorno nº ' + estorno.id),
      h('dl', { className: 'dados' }, campos.map(([rotulo, valor]) => h('div', { key: rotulo },
        h('dt', null, rotulo),
        h('dd', null, valor || '—'),
      ))),
      h('h3', null, 'ORIGEM DOS CRÉDITOS UTILIZADOS'),
      tabela(['Evento gerador', 'Valor utilizado'], [
        ...agruparOrigens(recibo.RCC_ORIGENS).map(({ evento, valor }) => [evento, valor]),
        ['Total', dados.total, true],
      ]),
      h('section', { className: 'resumo' },
        h('h3', null, 'Resumo financeiro'),
        tabela(['Descrição', 'Valor'], [
          ['Saldo anterior disponível', dados.saldoAntes],
          ['Créditos utilizados', dados.total],
          ['Saldo disponível após utilização', dados.saldoDepois, true],
        ], { resumo: true }),
      ),
      h('p', { className: 'declaracao' }, 'Declaramos, para fins de controle financeiro interno, que foram utilizados ' +
        valorBRL(dados.total) + ' em créditos pertencentes ao associado acima identificado, destinados à atividade descrita neste recibo.'),
      h('div', { className: 'assinaturas' }, h('div', null, 'Diretor Financeiro'), h('div', null, 'Diretor Presidente')),
      h('footer', null, 'Documento emitido eletronicamente pelo sistema financeiro do Grupo Escoteiro Curt Hering.'),
    )),
  ));
}

async function abrirNavegador() {
  const { launch } = await import('puppeteer-core');
  const pastasWindows = [process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter(Boolean);
  const candidatos = [
    ...pastasWindows.flatMap((pasta) => [
      path.join(pasta, 'Google/Chrome/Application/chrome.exe'),
      path.join(pasta, 'Microsoft/Edge/Application/msedge.exe'),
    ]),
    '/usr/bin/google-chrome-stable',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ];
  const executablePath = process.env.PUPPETEER_EXECUTABLE_PATH || candidatos.find((arquivo) => fs.existsSync(arquivo));
  if (!executablePath) fail(503, 'O navegador para gerar PDFs não está disponível no servidor.');
  try {
    return await launch({ executablePath, headless: true, pipe: true, args: ['--disable-gpu'], timeout: 20000 });
  } catch (erro) {
    console.error('Falha ao iniciar o navegador para gerar recibos:', erro.message);
    fail(503, 'O navegador do servidor não pôde iniciar a geração dos recibos.');
  }
}

function nomePdf(recibo) {
  const nome = recibo.RCC_DADOS.nome.normalize('NFD').replace(/\p{M}/gu, '')
    .replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 90);
  return 'Recibo_' + sequencial(recibo) + '_' + (nome || 'Associado') + '.pdf';
}

async function gerarArquivos(doc, recibos) {
  const estorno = doc.situacao === 'ESTORNADA' ? { id: doc.estornoId, data: doc.dataEstorno } : null;
  if (estorno && (!estorno.id || !estorno.data)) fail(409, 'O vínculo com o estorno está incompleto.');
  const existentes = await ReciboCreditoPdf.findAll({
    where: { RCP_FK_RECIBO: recibos.map((recibo) => recibo.ID_RECIBO_CREDITO), RCP_ESTORNADO: Boolean(estorno) },
  });
  const arquivos = new Map(existentes.map((arq) => [arq.RCP_FK_RECIBO, arq.RCP_ARQUIVO]));
  const pendentes = recibos.filter((recibo) => !arquivos.has(recibo.ID_RECIBO_CREDITO));
  if (pendentes.length) {
    const lote = await ReciboCreditoLote.findByPk(doc.baixaId);
    if (!lote) fail(409, 'Faltam os dados institucionais da baixa.');
    const browser = await abrirNavegador();
    try {
      const pagina = await browser.newPage();
      await pagina.setJavaScriptEnabled(false);
      for (const recibo of pendentes) {
        await pagina.setContent(htmlRecibo(recibo, lote.RCL_GRUPO, estorno), { timeout: 20000 });
        const pdf = await pagina.pdf({ preferCSSPageSize: true, printBackground: true, timeout: 20000 });
        const [salvo] = await ReciboCreditoPdf.findOrCreate({
          where: { RCP_FK_RECIBO: recibo.ID_RECIBO_CREDITO, RCP_ESTORNADO: Boolean(estorno) },
          defaults: { RCP_ARQUIVO: Buffer.from(pdf) },
        });
        arquivos.set(recibo.ID_RECIBO_CREDITO, salvo.RCP_ARQUIVO);
      }
    } finally {
      await browser.close();
    }
  }

  const arquivosNomeados = recibos.map((recibo) => [nomePdf(recibo), arquivos.get(recibo.ID_RECIBO_CREDITO)]);
  if (arquivosNomeados.length === 1) {
    const [[nome, conteudo]] = arquivosNomeados;
    return { nome, conteudo, tipo: 'application/pdf' };
  }
  return {
    nome: 'Recibos_solicitacao_' + doc.id + '.zip',
    conteudo: Buffer.from(zipSync(Object.fromEntries(arquivosNomeados), {
      level: 0, mtime: recibos[0].RCC_EMITIDO_EM,
    })),
    tipo: 'application/zip',
  };
}

module.exports = { agruparOrigens, gerarArquivos, htmlRecibo, abrirNavegador, estilosRelatorio: fonts + '\n' + styles };
