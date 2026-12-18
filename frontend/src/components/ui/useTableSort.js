import { useCallback, useMemo, useState } from 'react';

const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true });
const STORAGE_PREFIX = 'scountas-sort:';

function isEmpty(value) {
  return value === null || value === undefined || (typeof value === 'string' && value.trim() === '');
}

// Aceita número, "1234.56", "R$ 1.234,56" e "-12,5"; devolve null quando não há número.
export function toNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (isEmpty(value)) return null;
  let text = String(value).replace(/[^\d,.-]/g, '');
  if (text.includes(',')) {
    text = text.replace(/\./g, '').replace(',', '.');
  }
  const parsed = parseFloat(text);
  return Number.isFinite(parsed) ? parsed : null;
}

// Aceita AAAA-MM-DD (com ou sem hora), dd/mm/aaaa e Date; devolve timestamp ou null.
export function toTimestamp(value) {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.getTime();
  if (isEmpty(value)) return null;
  const text = String(value).trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})(.*)$/.exec(text);
  if (iso) {
    if (iso[4]) {
      const full = Date.parse(text);
      return Number.isNaN(full) ? null : full;
    }
    return Date.UTC(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
  }
  const br = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text);
  if (br) return Date.UTC(Number(br[3]), Number(br[2]) - 1, Number(br[1]));
  return null;
}

function normalize(column, raw) {
  if (isEmpty(raw)) return null;
  switch (column.sortType) {
    case 'number':
      return toNumber(raw);
    case 'date':
      return toTimestamp(raw);
    case 'status': {
      const index = (column.sortOrder || []).indexOf(raw);
      return index === -1 ? null : index;
    }
    default:
      return String(raw);
  }
}

function compareValues(column, a, b) {
  if (column.sortType === 'number' || column.sortType === 'date' || column.sortType === 'status') {
    return a - b;
  }
  return collator.compare(a, b);
}

export function sortValueOf(column, row) {
  return column.sortValue ? column.sortValue(row) : row[column.key];
}

export function isSortable(column) {
  return column.sortable !== false;
}

/**
 * Ordena uma lista conforme a coluna escolhida.
 * Vazios ficam sempre no fim, em qualquer direção.
 */
export function sortRows(rows, columns, orderBy, order) {
  const column = columns.find((item) => item.key === orderBy && isSortable(item));
  if (!column || !rows) return rows || [];
  const direction = order === 'desc' ? -1 : 1;
  return rows
    .map((row, index) => ({ row, index, value: normalize(column, sortValueOf(column, row)) }))
    .sort((left, right) => {
      if (left.value === null && right.value === null) return left.index - right.index;
      if (left.value === null) return 1;
      if (right.value === null) return -1;
      const result = compareValues(column, left.value, right.value);
      return result === 0 ? left.index - right.index : result * direction;
    })
    .map((item) => item.row);
}

function readStored(storageKey) {
  if (!storageKey || typeof window === 'undefined') return null;
  try {
    const stored = JSON.parse(window.localStorage.getItem(STORAGE_PREFIX + storageKey));
    if (stored && typeof stored.orderBy === 'string' && (stored.order === 'asc' || stored.order === 'desc')) {
      return stored;
    }
  } catch (err) {
    return null;
  }
  return null;
}

/**
 * Estado de ordenação de uma tabela.
 * Coluna nova começa em 'asc'; clicar de novo na mesma coluna alterna asc/desc.
 * Com storageKey, a última escolha da tela fica salva no localStorage.
 */
export default function useTableSort(rows, columns, {
  defaultOrderBy,
  defaultOrder = 'asc',
  storageKey,
  onSortChange,
} = {}) {
  const [sort, setSortState] = useState(() => readStored(storageKey) || { orderBy: defaultOrderBy, order: defaultOrder });

  const validColumn = columns.some((column) => column.key === sort.orderBy && isSortable(column));
  const orderBy = validColumn ? sort.orderBy : defaultOrderBy;
  const order = validColumn ? sort.order : defaultOrder;

  const setSort = useCallback((nextOrderBy, nextOrder) => {
    const next = { orderBy: nextOrderBy, order: nextOrder };
    setSortState(next);
    if (storageKey) {
      try {
        window.localStorage.setItem(STORAGE_PREFIX + storageKey, JSON.stringify(next));
      } catch (err) {
        // localStorage indisponível (modo privado): a ordenação vale só para a seção.
      }
    }
    if (onSortChange) onSortChange(next);
  }, [storageKey, onSortChange]);

  const handleSort = useCallback((columnKey) => {
    if (columnKey === orderBy) {
      setSort(columnKey, order === 'asc' ? 'desc' : 'asc');
    } else {
      setSort(columnKey, 'asc');
    }
  }, [orderBy, order, setSort]);

  const sortedRows = useMemo(() => sortRows(rows, columns, orderBy, order), [rows, columns, orderBy, order]);

  return { rows: sortedRows, orderBy, order, handleSort, setSort };
}
