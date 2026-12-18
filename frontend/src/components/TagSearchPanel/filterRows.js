function normalize(value) {
  return String(value ?? '')
    .replace(/[\u00a0\u202f]/g, ' ')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function cellText(row, column) {
  if (typeof column.searchValue === 'function') return String(column.searchValue(row) ?? '');
  if (typeof column.render === 'function') {
    const rendered = column.render(row);
    if (rendered == null || typeof rendered === 'string' || typeof rendered === 'number') {
      return String(rendered ?? '');
    }
  }
  const value = row[column.key];
  return value == null ? '' : String(value);
}

function parseNumber(text) {
  let clean = String(text).replace(/[^\d,.-]/g, '').trim();
  if (!clean || clean === '-' || clean === ',' || clean === '.') return null;
  if (clean.includes(',')) clean = clean.replace(/\./g, '').replace(',', '.');
  const n = Number(clean);
  return Number.isFinite(n) ? n : null;
}

function sameNumber(a, b) {
  return Math.abs(a - b) < 0.0005;
}

function compareNumber(value, operator, target) {
  switch (operator) {
    case '>': return value > target;
    case '<': return value < target;
    case '>=': return value >= target;
    case '<=': return value <= target;
    case '=': return sameNumber(value, target);
    case '<>': return !sameNumber(value, target);
    default: return false;
  }
}

function numericColumns(columns) {
  return columns.filter((column) => column.sortType === 'number' || column.valueType === 'currency' || column.valueType === 'decimal' || column.valueType === 'integer');
}

function rowMatches(row, columns, tag) {
  if (tag.tipo === '*') return true;
  if (tag.columnId) {
    const scoped = columns.filter((column) => column.key === tag.columnId);
    if (!scoped.length) return false;
    return rowMatches(row, scoped, { ...tag, columnId: undefined });
  }
  if ((tag.tipo === 'I' || tag.tipo === 'F') && tag.operador !== '=' && tag.operador !== '<>') {
    const target = parseNumber(tag.valor);
    if (target === null) return true;
    const values = numericColumns(columns)
      .map((column) => parseNumber(cellText(row, column)))
      .filter((value) => value !== null);
    return values.some((value) => compareNumber(value, tag.operador, target));
  }
  const search = normalize(tag.valor);
  const textHit = search !== '' && columns.some((column) => normalize(cellText(row, column)).includes(search));
  const found = textHit;
  return tag.operador === '<>' ? !found : found;
}

export function filterRowsByTags(rows, columns, tags) {
  const active = (tags || []).filter((tag) => !(tag.tipo === '*' && tag.valor === '*'));
  if (!active.length) return rows;
  const searchable = columns.filter((column) => column.searchable !== false && column.key);
  return rows.filter((row) => active.every((tag) => rowMatches(row, searchable, tag)));
}

export function searchColumns(columns) {
  return columns
    .filter((column) => column.searchable !== false && column.key && column.label)
    .map((column) => ({ id: column.key, label: column.label }));
}
