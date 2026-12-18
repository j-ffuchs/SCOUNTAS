import { z } from 'zod'
import { PREFERENCES_FORMAT_VERSION } from '../defaults'

const sortSchema = z.object({
  columnId: z.string().min(1),
  direction: z.enum(['asc', 'desc']),
})

const valueTypeSchema = z.enum([
  'text',
  'integer',
  'decimal',
  'currency',
  'date',
  'datetime',
  'boolean',
  'enum',
  'image',
  'custom',
])

const filterValueSchema = z.union([z.string(), z.number(), z.boolean()])

const filterSchema = z.object({
  columnId: z.string().min(1),
  serverField: z.string().optional(),
  valueType: valueTypeSchema,
  operator: z.enum([
    'contains',
    'startsWith',
    'equals',
    'notEquals',
    'gt',
    'gte',
    'lt',
    'lte',
    'between',
    'isEmpty',
    'isNotEmpty',
  ]),
  value: filterValueSchema.optional(),
  valueTo: filterValueSchema.optional(),
})

const contextKey = /^[A-Za-z][A-Za-z0-9_.:-]{0,99}$/
const blockedContextKeys = new Set(['__proto__', 'constructor', 'prototype'])

/** Valida as chaves antes do record para não omitir silenciosamente __proto__. */
const preferenceContextSchema = z.preprocess((value) => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const prototype: unknown = Object.getPrototypeOf(value)
  if (prototype !== Object.prototype && prototype !== null) return null
  const keys = Object.keys(value)
  return keys.length <= 20 && keys.every((key) => contextKey.test(key) && !blockedContextKeys.has(key.toLowerCase()))
    ? value
    : null
}, z.record(z.string(), z.string().max(100)))

/** Payload persistido. Nunca contém linhas, valores de célula ou permissões. */
export const gridSavedStateSchema = z.object({
  formatVersion: z.literal(PREFERENCES_FORMAT_VERSION),
  schemaVersion: z.number().int().nonnegative(),
  columns: z
    .array(
      z.object({
        id: z.string().min(1),
        width: z.number().positive().nullable().optional(),
        visible: z.boolean(),
        pinned: z.literal('left').nullable().optional(),
        aggregate: z.enum(['none', 'sum', 'avg', 'min', 'max', 'count', 'countAll']).optional(),
      }),
    )
    .max(500),
  density: z.enum(['compact', 'comfortable']),
  wrapCells: z.boolean(),
  sorting: z.array(sortSchema).max(20),
  groupBy: z.array(z.string()).max(500),
  groupsExpanded: z.boolean(),
  filterMode: z.enum(['disabled', 'locate', 'filter-loaded', 'server']),
  locateOperator: z.enum(['contains', 'startsWith', 'equals']),
  totalsScope: z.enum(['filtered', 'page', 'selected']),
  pageSize: z.number().int().positive().optional(),
  filters: z.array(filterSchema).max(100).optional(),
  serverFilters: z.array(filterSchema).max(100).optional(),
  searchTags: z.array(z.object({
    valor: z.string().min(1).max(100),
    tipo: z.enum(['M', 'A', 'D', 'I', 'F', 'S', '*']),
    operador: z.enum(['=', '>', '<', '>=', '<=', '<>']),
    columnId: z.string().min(1).optional(),
  })).max(40).optional(),
  preferenceContext: preferenceContextSchema.optional(),
  savedAt: z.string(),
})

/** Extrai `schemaVersion` sem validar o restante (para migrações). */
export const schemaVersionProbe = z.object({ schemaVersion: z.number().int() })
