const { createElement: h } = require('react');
const montarCabecalho = require('../../frontend/src/components/relatorio/montarCabecalhoRelatorio');

const estilos = `
  @page { size: A4 portrait; margin: 20mm 20mm 18mm 17.5mm; }
  * { box-sizing: border-box; }
  body { margin: 0; font: 12pt/1.28 "Times New Roman", "Liberation Serif", serif; overflow-wrap: anywhere; }
  .cabecalho-institucional { display: grid; grid-template-columns: 20mm minmax(0, 1fr) 20mm;
    column-gap: 2mm; align-items: center; width: 166mm; max-width: 100%; min-height: 24mm; margin: 0 auto 6mm;
    text-align: center; font-size: 9pt; font-weight: 700; white-space: pre-line; break-inside: avoid; }
  .cabecalho-institucional strong { display: block; font-size: 10pt; text-transform: uppercase; }
  .cabecalho-institucional img { display: block; width: 100%; height: 24mm; object-fit: contain; }
  h1 { margin: 0 0 7mm; text-align: center; font-size: 12pt; break-inside: avoid; break-after: avoid; }
  .introducao { margin: 0 0 5mm; text-align: justify; }
  table { width: 100%; table-layout: fixed; border-collapse: collapse; }
  th, td { padding: 0.55mm 0; text-align: left; vertical-align: top; }
  th { width: 50mm; padding-right: 2mm; font-weight: 700; }
  td { white-space: pre-wrap; }
  .atividade td { font-weight: 700; text-transform: uppercase; padding-bottom: 3mm; }
  .transporte > *, .participantes > * { padding-top: 3.2mm; }
  .emissao { text-align: right; margin: 5mm 0 4mm; }
  .decisao { break-inside: avoid; }
  .decisao strong { white-space: pre-wrap; }
  .justificativa { white-space: pre-wrap; margin: 3mm 0 0; }
  .assinaturas { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 3mm 5mm;
    margin-top: 1mm; break-inside: avoid; font: 10.5pt/1.38 Calibri, Arial, sans-serif; }
  .assinaturas > :first-child { grid-column: 1 / -1; max-width: calc((100% - 5mm) / 2); }
  .espaco-assinatura { height: 21mm; }
  .aviso { text-align: center; margin: 0 0 3mm; font-weight: 700; font-size: 10pt; }
`;

function templatePadrao({ grupo, titulo, aviso, introducao, campos, emissao, justificativa, signatarios }) {
  return h('main', { className: 'relatorio-print' },
    montarCabecalho(h, { grupo, logoUrl: grupo.logoUrl, institucional: true }),
    aviso && h('p', { className: 'aviso' }, aviso),
    h('h1', null, titulo.map((linha) => h('div', { key: linha }, linha))),
    h('p', { className: 'introducao' }, introducao),
    h('table', null, h('tbody', null, campos.map(({ campo, rotulo, valor }) =>
      h('tr', { key: campo, className: campo }, h('th', { scope: 'row' }, rotulo), h('td', null, valor))))),
    h('section', { className: 'decisao' },
      emissao && h('p', { className: 'emissao' }, emissao),
      h('strong', null, 'A atividade foi: [X] Deferida    [  ] Indeferida')),
    justificativa && h('p', { className: 'justificativa' }, h('strong', null, 'Justificativa: '), justificativa),
    h('section', { className: 'assinaturas', 'aria-label': 'Espaços para assinaturas digitais' },
      signatarios.map(({ papel, nome, ueb, funcao }) => h('div', { key: papel },
        h('div', { className: 'espaco-assinatura', 'aria-hidden': true }),
        h('div', null, nome),
        ueb && h('div', null, `Cad. UEB ${ueb}`),
        h('div', null, funcao)))),
  );
}

module.exports = { estilos, templatePadrao };
