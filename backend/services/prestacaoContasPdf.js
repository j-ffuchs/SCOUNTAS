const { createElement: h } = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const montarCabecalho = require('../../frontend/src/components/relatorio/montarCabecalhoRelatorio');
const { abrirNavegador, estilosRelatorio } = require('./reciboCreditoPdf');
const { detalhar, grupoDoRelatorio } = require('./prestacaoContasService');
const { fail } = require('./httpError');

const titulo = 'PRESTAÇÃO DE CONTAS DE ATIVIDADE';
const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const dataHora = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });
const dinheiro = (valor) => moeda.format(valor / 100);
const dia = (valor) => valor?.split('-').reverse().join('/') || '—';
const estilos = `
  @page { size: A4; margin: 16mm; }
  * { box-sizing: border-box; }
  body { margin: 0; color: #143028; font: 12px/1.5 Manrope, "Segoe UI", sans-serif; overflow-wrap: anywhere; }
  h3 { font-size: 13px; margin: 16px 0 5px; break-after: avoid; }
  .campos { display: grid; grid-template-columns: 1fr 1fr; gap: 5px 20px; }
  .campos div, header, tr, .assinaturas { break-inside: avoid; }
  p { margin: 4px 0; } dt { font-weight: 700; } dd { margin: 0; }
  table { width: 100%; border-collapse: collapse; } thead { display: table-header-group; }
  th, td { text-align: left; padding: 5px 7px; border-bottom: 1px solid #d5e3db; }
  .alerta { border: 1px solid #922b22; padding: 8px; color: #922b22; font-weight: 700; }
  .assinaturas { display: grid; grid-template-columns: 1fr 1fr; gap: 25px; margin-top: 35px; text-align: center; }
  .assinaturas div { border-top: 1px solid #3d5248; padding: 5px; }
`;

function tabela(colunas, linhas) {
  if (!linhas.length) return h('p', null, 'Nenhum registro.');
  return h('table', null,
    h('thead', null, h('tr', null, colunas.map((coluna) => h('th', { key: coluna, scope: 'col' }, coluna)))),
    h('tbody', null, linhas.map((linha, i) => h('tr', { key: i },
      linha.map((valor, j) => h('td', { key: j }, valor))))),
  );
}

function htmlPrestacao(doc, grupo, emitido = new Date()) {
  const resumo = doc.resumo;
  const aprovado = doc.situacao === 'APROVADA';
  const campos = [
    ['Número', doc.numero], ['Situação', aprovado ? 'Aprovada' : 'Aberta'],
    ['Atividade', doc.atividade], ['Ramo', doc.ramo], ['Seção', doc.secao],
    ['Período da atividade', dia(doc.inicio) + ' a ' + dia(doc.fim)], ['Data da prestação', dia(doc.data)],
    ['Responsável', doc.responsavel], ['Valor individual', dinheiro(doc.valorIndividual)],
  ];
  const destino = doc.aprovacao?.destino;
  const caixas = doc.financeiroAtividade?.apuracao?.caixas;
  return '<!DOCTYPE html>' + renderToStaticMarkup(h('html', { lang: 'pt-BR' },
    h('head', null,
      h('meta', { charSet: 'utf-8' }),
      h('meta', { httpEquiv: 'Content-Security-Policy', content: "default-src 'none'; font-src data:; img-src data:; style-src 'unsafe-inline'" }),
      h('title', null, titulo),
      h('style', null, estilosRelatorio + '\n' + estilos),
    ),
    h('body', null, h('main', { className: 'relatorio-print' },
      montarCabecalho(h, { titulo, grupo, logoUrl: grupo.logoUrl, emitido: dataHora.format(emitido) }),
      !aprovado && h('p', { className: 'alerta' }, 'PRESTAÇÃO DE CONTAS NÃO APROVADA'),
      h('dl', { className: 'campos' }, campos.map(([rotulo, valor]) => h('div', { key: rotulo },
        h('dt', null, rotulo), h('dd', null, valor)))),
      doc.observacao && h('p', null, doc.observacao),
      h('h3', null, 'Participantes'),
      tabela(['Nome', 'Créditos utilizados', 'Valor pago', 'Pendente'], doc.participantes.filter((item) => item.participou)
        .map((item) => [item.nome, dinheiro(item.creditoUtilizado), dinheiro(item.valorPago), dinheiro(item.pendente)])),
      h('h3', null, 'Outras receitas'),
      tabela(['Descrição', 'Origem', 'Valor'], doc.receitas.map((item) => [item.descricao, item.origem, dinheiro(item.valor)])),
      h('h3', null, 'Despesas'),
      tabela(['Descrição', 'Quantidade', 'Valor unitário', 'Total'], doc.despesas.map((item) => [
        item.descricao, (item.quantidadeMil / 1000).toLocaleString('pt-BR'), dinheiro(item.unitario), dinheiro(item.total),
      ])),
      h('h3', null, 'Resumo financeiro'),
      tabela(['Descrição', 'Total'], [
        ['Participantes', resumo.participantes],
        ...[['Créditos utilizados', 'creditos'], ['Valores pagos', 'pagos'], ['Outras receitas', 'outrasReceitas'],
          ['Receitas', 'receitas'], ['Despesas', 'despesas'], ['Saldo final', 'saldo'], ['Pagamentos pendentes', 'pendentes']]
          .map(([rotulo, campo]) => [rotulo, dinheiro(resumo[campo])]),
      ]),
      doc.divergencias.length > 0 && h('section', null,
        h('h3', null, 'Divergências na conciliação'),
        h('ul', null, doc.divergencias.map((item, index) => h('li', { key: index }, item.mensagem))),
        tabela(['Não participante', 'Créditos utilizados', 'Valor pago', 'Justificativa'],
          doc.divergencias.filter((item) => item.tipo === 'NAO_PARTICIPANTE' && item.nome)
            .map((item) => [item.nome, dinheiro(item.creditoUtilizado), dinheiro(item.valorPago ?? 0), item.justificativa])),
      ),
      h('h3', null, 'Destinação do saldo'),
      caixas?.length ? tabela(['Caixa', 'Resultado', 'Para o caixa', 'Créditos individuais'], caixas.map((item) => [
        item.nome, dinheiro(item.resultado), dinheiro(item.paraCaixa), dinheiro(item.paraCreditos),
      ])) : destino?.destinacoes.length
        ? tabela(['Destinação', 'Valor'], destino.destinacoes.map((item) => [item.tipo, dinheiro(item.valor)]))
        : h('p', null, resumo.saldo ? 'Destinação pendente na emissão.' : 'Não se aplica.'),
      destino?.responsavel && h('p', null, 'Responsável pela regularização — ', destino.responsavel),
      destino?.observacao && h('p', null, destino.observacao),
      aprovado && h('section', null, h('h3', null, 'Aprovação'), h('p', null,
        doc.aprovacao.usuario, ' · ', dataHora.format(new Date(doc.aprovacao.data)))),
      h('div', { className: 'assinaturas' },
        h('div', null, 'Responsável pela prestação'), h('div', null, 'Responsável pela aprovação')),
    )),
  ));
}

async function gerar(id, user) {
  const doc = await detalhar(id, user, { incluirGrupo: true });
  if (!doc.acoes.pdf) fail(403, 'O relatório não está disponível nesta situação.');
  if (doc.financeiroAtividade?.apuracao) return { ...await require('./caixaRelatorios').relatorioPrestacao('atividade', doc.id, user),
    tipo: 'application/pdf' };
  const grupo = doc.aprovacao?.grupo || await grupoDoRelatorio();
  const browser = await abrirNavegador();
  try {
    const pagina = await browser.newPage();
    await pagina.setJavaScriptEnabled(false);
    await pagina.setContent(htmlPrestacao(doc, grupo, doc.aprovacao ? new Date(doc.aprovacao.data) : new Date()), { timeout: 20000 });
    const pdf = await pagina.pdf({ preferCSSPageSize: true, printBackground: true, timeout: 20000 });
    return { nome: `Prestacao_${doc.numero}.pdf`, conteudo: Buffer.from(pdf), tipo: 'application/pdf' };
  } finally {
    await browser.close();
  }
}

module.exports = { gerar, htmlPrestacao };
