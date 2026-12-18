const sugestoes = {
  lobinho: 'Lobinhos e chefia.',
  escoteiro: 'Patrulheiros e chefia.',
  senior: 'Seniores, guias e chefia.',
  pioneiro: 'Pioneiros e equipe de mestres.',
};

const lista = new Intl.ListFormat('pt-BR');

function secaoCompleta(nome = '', ramo = '') {
  if (/^(alcateia|tropa|cl[ãa]|se[çc][ãa]o)(?:\s|$)/i.test(nome)) return nome;
  const prefixos = { lobinho: 'Alcateia', escoteiro: 'Tropa Escoteira', sênior: 'Tropa Sênior', senior: 'Tropa Sênior', pioneiro: 'Clã Pioneiro' };
  const prefixo = prefixos[(ramo || '').toLowerCase().replace(/^ramo\s+/, '')];
  return [prefixo, nome].filter(Boolean).join(' ');
}

function artigoSecao(secao) {
  return /^cl[ãa](?:\s|$)/i.test(secao) ? 'do' : 'da';
}

function sugerirDescricaoParticipantes(ramo, conjunta, descricao, somenteAdultos = false) {
  if (conjunta === true) return descricao || 'Jovens e chefias das seções participantes.';
  if (!ramo && !descricao) return '';
  ramo ||= '';
  const chave = ramo.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/^ramo\s+/, '').trim();
  const base = descricao || (somenteAdultos ? 'Chefia.' : sugestoes[chave] || 'Jovens e chefia.');
  if (!Array.isArray(conjunta) || !conjunta.length) return base;
  const grupos = [
    [false, 'jovens'], [true, 'adultos responsáveis'],
  ].flatMap(([adultos, pessoa]) => {
    const secoes = conjunta.filter((s) => Boolean(s.somenteAdultos) === adultos).map((s) => secaoCompleta(s.nome, s.ramo));
    if (!secoes.length) return [];
    return [secoes.length === 1 ? `${pessoa} ${artigoSecao(secoes[0])} ${secoes[0]}`
      : `${pessoa} das seções ${lista.format(secoes)}`];
  });
  return `${base.trimEnd().replace(/[.!?]+$/, '')} e ${lista.format(grupos)}.`;
}

module.exports = sugerirDescricaoParticipantes;
module.exports.secaoCompleta = secaoCompleta;
module.exports.artigoSecao = artigoSecao;
