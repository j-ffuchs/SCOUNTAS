import { gridBadge } from './InfoBadge';

export default function toGridColumns(columns) {
  return columns.map((column) => ({
    id: column.key,
    header: column.label,
    accessor: (row) => (typeof column.searchValue === 'function' ? column.searchValue(row) : row[column.key]),
    valueType: column.sortType === 'date' ? 'date' : column.sortType === 'number' ? 'decimal' : 'text',
    align: column.align === 'right' ? 'right' : 'left',
    format: typeof column.render === 'function' ? (_value, row) => column.render(row) : undefined,
    textValue: typeof column.render === 'function'
      ? (_value, row) => {
        const text = column.render(row);
        return text == null || typeof text === 'object' ? String(_value ?? '') : String(text);
      }
      : undefined,
    ...(column.badge ? gridBadge(column.badge) : undefined),
  }));
}
