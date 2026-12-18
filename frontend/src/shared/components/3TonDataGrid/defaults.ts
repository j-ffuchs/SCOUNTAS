import { type GridDensity } from './types'

export const NULL_DISPLAY = '—'
export const DEFAULT_COLUMN_WIDTH = 140
export const DEFAULT_MIN_COLUMN_WIDTH = 48
export const DEFAULT_MAX_COLUMN_WIDTH = 800
export const AUTO_FIT_PADDING = 32
export const AUTO_FIT_SAMPLE_SIZE = 300
export const RESIZE_KEYBOARD_STEP = 10

export const DEFAULT_PAGE_SIZE_OPTIONS: readonly number[] = [25, 50, 100, 200]
export const DEFAULT_PAGE_SIZE = 50
export const DEFAULT_HEIGHT = 560
export const HEADER_HEIGHT = 36
export const VIRTUALIZATION_THRESHOLD = 150
export const VIRTUAL_OVERSCAN = 8

export const ROW_HEIGHT: Readonly<Record<GridDensity, number>> = {
  compact: 32,
  comfortable: 44,
}

export const SELECTION_COLUMN_WIDTH = 44
export const DETAIL_COLUMN_WIDTH = 40
export const GROUP_INDENT = 20

export const DEFAULT_AUTO_SAVE_DELAY_MS = 1000
export const PREFERENCES_NAMESPACE = '3ton:grid-prefs'
export const PREFERENCES_FORMAT_VERSION = 1

export const DEFAULT_EMPTY_MESSAGE = 'Nenhum registro encontrado.'
export const FILTERED_EMPTY_MESSAGE =
  'Nenhum registro corresponde aos filtros aplicados.'

/**
 * Filtro por coluna (editor, modos, chips e ícone no cabeçalho).
 * Desligado: quem tenta filtrar ou localizar uma coluna vai para a pesquisa geral do grid.
 * O motor de filtro permanece no código; volte isto para `true` para reativar.
 */
export const COLUMN_FILTER_ENABLED: boolean = false
