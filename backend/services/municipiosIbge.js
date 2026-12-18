const catalogo = require('../data/municipios-ibge.json');
const { idDoFiltro } = require('./userAccessScope');
const { fail } = require('./httpError');

const municipios = catalogo.map(([id, nome, uf]) => ({ id, nome, uf }));
const porCodigo = new Map(municipios.map((municipio) => [municipio.id, municipio]));

function municipioId(valor) {
  const id = idDoFiltro(valor, 'Município');
  if (id && !porCodigo.has(id)) fail(400, 'Selecione um município do cadastro do IBGE.');
  return id;
}

module.exports = { municipios, municipioId, municipio: (id) => porCodigo.get(id) || null };
