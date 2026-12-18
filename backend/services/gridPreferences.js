const { randomUUID } = require('node:crypto');
const { Op } = require('sequelize');
const { fail } = require('./httpError');

const gridIdPattern = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const oneOf = (...values) => (value) => values.includes(value);
const bool = (value) => typeof value === 'boolean';
const integer = (min, max) => (value) => Number.isInteger(value) && value >= min && value <= max;
const text = (min, max) => (value) => typeof value === 'string' && value.length >= min && value.length <= max;
const optional = (validate) => (value) => value === undefined || validate(value);
const nullable = (validate) => (value) => value === null || validate(value);
const list = (max, validate) => (value) => Array.isArray(value) && value.length <= max && value.every(validate);
const object = (fields) => (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).every((key) => Object.hasOwn(fields, key))
  && Object.entries(fields).every(([key, validate]) => validate(value[key]));
const id = (value) => text(1, 160)(value) && !/[\x00-\x1f]/.test(value);
const version = integer(1, 2147483647);
const scalar = (value) => text(0, 1024)(value) || bool(value) || Number.isFinite(value);

const column = object({
  id,
  width: optional(nullable(integer(1, 10000))),
  visible: bool,
  pinned: optional(nullable(oneOf('left'))),
  aggregate: optional(oneOf('none', 'sum', 'avg', 'min', 'max', 'count', 'countAll')),
});
const filter = object({
  columnId: id,
  valueType: oneOf('text', 'integer', 'decimal', 'currency', 'date', 'datetime', 'boolean', 'enum', 'image', 'custom'),
  operator: oneOf('contains', 'startsWith', 'equals', 'notEquals', 'gt', 'gte', 'lt', 'lte', 'between', 'isEmpty', 'isNotEmpty'),
  value: optional(scalar),
  valueTo: optional(scalar),
});
const layout = object({
  columns: (value) => list(500, column)(value) && new Set(value.map((entry) => entry.id)).size === value.length,
  density: oneOf('compact', 'comfortable'),
  wrapCells: bool,
  totalsScope: oneOf('filtered', 'page', 'selected'),
});
const query = object({
  sorting: list(20, object({ columnId: id, direction: oneOf('asc', 'desc') })),
  groupBy: list(500, id),
  groupsExpanded: bool,
  filterMode: oneOf('disabled', 'locate', 'filter-loaded', 'server'),
  locateOperator: oneOf('contains', 'startsWith', 'equals'),
  pageSize: optional(integer(1, 10000)),
  filters: optional(list(100, filter)),
  serverFilters: optional(list(100, filter)),
  searchTags: optional(list(40, object({
    valor: text(1, 100),
    tipo: oneOf('M', 'A', 'D', 'I', 'F', 'S', '*'),
    operador: oneOf('=', '>', '<', '>=', '<=', '<>'),
    columnId: optional(id),
  }))),
});
const validPayload = object({
  stateVersion: version,
  revision: nullable((value) => typeof value === 'string' && uuidPattern.test(value)),
  layout: nullable(layout),
  query: nullable(query),
});

function validateGridId(gridId) {
  if (typeof gridId !== 'string' || !gridIdPattern.test(gridId)) fail(400, 'Identificador de grade inválido.');
}

function validatePayload(body) {
  if (!validPayload(body)) fail(400, 'Preferências da grade inválidas.');
  if (Buffer.byteLength(JSON.stringify(body)) > 65536) fail(413, 'Preferências da grade excedem 64 KiB.');
}

function createGridPreferencesService(model) {
  const identity = (userId, gridId) => ({ FK_USUARIO: userId, GRID_ID: gridId });
  return {
    async load(userId, gridId) {
      const row = await model.findOne({ where: identity(userId, gridId) });
      if (!row) return { revision: null, stateVersion: null, layout: null, query: null };
      return {
        revision: row.REVISAO,
        stateVersion: row.STATE_VERSION,
        layout: row.CONFIGURACAO_LAYOUT,
        query: row.CONFIGURACAO_CONSULTA,
      };
    },
    async save(userId, gridId, body) {
      const where = identity(userId, gridId);
      const revision = randomUUID();
      const changes = {
        REVISAO: revision,
        STATE_VERSION: body.stateVersion,
        CONFIGURACAO_LAYOUT: body.layout,
        CONFIGURACAO_CONSULTA: body.query,
      };
      if (body.revision === null) {
        const [, created] = await model.findOrCreate({ where, defaults: changes });
        if (created) return { revision };
      } else {
        const [updated] = await model.update(changes, {
          where: { ...where, REVISAO: body.revision, STATE_VERSION: { [Op.lte]: body.stateVersion } },
        });
        if (updated === 1) return { revision };
      }
      fail(409, 'As preferências da grade foram alteradas em outra sessão ou versão.');
    },
  };
}

module.exports = { createGridPreferencesService, validateGridId, validatePayload };
