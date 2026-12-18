// Compartilhado entre a impressão no React e a renderização de PDFs no servidor.
module.exports = function montarCabecalhoRelatorio(h, {
  titulo, grupo, logoUrl, logoUebUrl = grupo.logoUebUrl, emitido, institucional = false,
}) {
  if (institucional) {
    return h('header', { className: 'cabecalho-institucional' },
      h('div', null, logoUebUrl && h('img', { src: logoUebUrl, alt: 'Escoteiros do Brasil' })),
      h('div', null,
        grupo.identificacao && h('strong', null, grupo.identificacao),
        grupo.endereco && h('div', null, grupo.endereco),
        grupo.contato && h('div', null, grupo.contato)),
      h('div', null, logoUrl && h('img', { src: logoUrl, alt: 'Grupo Escoteiro' })));
  }
  const identificacao = [
    grupo.numeral,
    grupo.cnpj ? `CNPJ ${grupo.cnpj}` : '',
  ].filter(Boolean).join(' · ');

  return h('header', { className: 'relatorio-cabecalho' },
    h('div', { className: 'relatorio-marca' },
      logoUrl
        ? h('img', { className: 'relatorio-logo', src: logoUrl, alt: '' })
        : h('div', { className: 'relatorio-selo', 'aria-hidden': true }, 'GE'),
      h('div', { className: 'relatorio-identidade' },
        h('div', { className: 'relatorio-kicker' }, 'Grupo Escoteiro'),
        h('div', { className: 'relatorio-nome' }, grupo.nome || 'Nome do grupo não informado'),
        identificacao && h('div', { className: 'relatorio-linha' }, identificacao),
        grupo.endereco && h('div', { className: 'relatorio-endereco' }, grupo.endereco),
      ),
      logoUebUrl && h('img', { className: 'relatorio-logo relatorio-logo-ueb', src: logoUebUrl, alt: 'União dos Escoteiros do Brasil' }),
    ),
    h('div', { className: 'relatorio-faixa' },
      h('h2', null, titulo),
      h('span', null, `Emitido em ${emitido}`),
    ),
  );
};
