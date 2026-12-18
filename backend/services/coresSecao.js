const { fail } = require('./httpError');

const coresPadrao = new Map([
  ['TROPA FENIX', '#2D7067'],
  ['ALCATEIA SEONEE', '#C65D18'],
  ['ALCATEIA WAIGUNGA', '#C65D18'],
  ['TROPA MASSAI', '#781C46'],
  ['CLA DRAGOES DO VALE', '#BC2C35'],
]);

const paleta = ['#285B9C', '#7252A3', '#487027', '#8B6222', '#365A69', '#96548E', '#4A5099', '#5B6F18'];

function corPadrao(nome) {
  const chave = String(nome || '').normalize('NFD').replace(/\p{M}/gu, '').trim().replace(/\s+/g, ' ').toUpperCase();
  return coresPadrao.get(chave) || null;
}

function corNaAgenda(id, nome, cor) {
  return cor || corPadrao(nome) || paleta[(id || 0) % paleta.length];
}

function corParaGravar(valor, nome) {
  if (valor === undefined || valor === null || valor === '') return corPadrao(nome);
  if (typeof valor !== 'string' || !/^#[0-9a-f]{6}$/i.test(valor.trim())) {
    fail(400, 'Informe uma cor no formato #RRGGBB.');
  }
  return valor.trim().toUpperCase();
}

module.exports = { corPadrao, corNaAgenda, corParaGravar };
