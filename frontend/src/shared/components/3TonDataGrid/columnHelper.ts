import { type GridColumnDef } from './types'

type ColumnOptions<TRow, TValue> = Omit<GridColumnDef<TRow, TValue>, 'id' | 'accessor'> & {
  id?: string
}

/**
 * Helper tipado para declarar colunas: o `value` recebido em `format`,
 * `textValue`, `validateEditValue` etc. é inferido a partir da chave.
 *
 * @example
 * const col = createColumnHelper<Pedido>()
 * const columns = [
 *   col.accessor('numero', { header: 'Número', valueType: 'integer' }),
 *   col.compute('cliente', (p) => p.cliente.nome, { header: 'Cliente' }),
 * ]
 */
export function createColumnHelper<TRow>() {
  return {
    accessor<K extends keyof TRow & string>(
      key: K,
      options: ColumnOptions<TRow, TRow[K]>,
    ): GridColumnDef<TRow> {
      const def: GridColumnDef<TRow, TRow[K]> = { ...options, id: options.id ?? key, accessor: key }
      return def
    },
    compute<TValue>(
      id: string,
      accessor: (row: TRow) => TValue,
      options: Omit<ColumnOptions<TRow, TValue>, 'id' | 'editable'>,
    ): GridColumnDef<TRow> {
      const def: GridColumnDef<TRow, TValue> = { ...options, id, accessor }
      return def
    },
  }
}
