import { Box, Stack } from '@mui/material'
import { useLayoutEffect, useRef, useState } from 'react'
import {
  TagSearchPanel,
  type TagFilter,
  type TagSearchPanelHandle,
  type TagSearchPanelProps,
} from 'shared/components/TagSearchPanel'
import { ThreeTonDataGrid } from './3TonDataGrid'
import { type ThreeTonDataGridProps } from './types'

export interface ThreeTonDataGridWithSearchProps<TRow extends object>
  extends ThreeTonDataGridProps<TRow> {
  search?: TagSearchPanelProps
  /** Oculta somente o painel, preservando seus critérios e preferências. */
  searchVisible?: boolean
  /** Solicita abrir o painel ao pesquisar pela grid. A tela controla searchVisible. */
  onSearchVisibilityChange?: (visible: boolean) => void
}

/**
 * Composição oficial: `TagSearchPanel` + `ThreeTonDataGrid`.
 * As tags filtram, dentro do grid, o texto exibido em qualquer coluna.
 * Ctrl+F no grid foca o campo de pesquisa. `search.onChange` continua disponível para a tela.
 */
export function ThreeTonDataGridWithSearch<TRow extends object>(props: ThreeTonDataGridWithSearchProps<TRow>) {
  const scope = JSON.stringify([props.gridId, props.preferences?.key, props.stateVersion ?? props.preferences?.schemaVersion])
  return <GridWithSearchInstance key={scope} {...props} />
}

function GridWithSearchInstance<TRow extends object>({
  search,
  searchVisible = true,
  onSearchVisibilityChange,
  ...gridProps
}: ThreeTonDataGridWithSearchProps<TRow>) {
  const searchRef = useRef<TagSearchPanelHandle | null>(null)
  const [tags, setTags] = useState<readonly TagFilter[]>([])
  const [loadingPreferences, setLoadingPreferences] = useState(false)
  const pendingFocus = useRef<{ initialText?: string; columnId?: string | null }[]>([])
  const previousSearchVisible = useRef(searchVisible)
  useLayoutEffect(() => {
    const opened = searchVisible && !previousSearchVisible.current
    previousSearchVisible.current = searchVisible
    if (!searchVisible) return
    const requests = pendingFocus.current
    pendingFocus.current = []
    if (opened && requests.length === 0) searchRef.current?.focus()
    for (const { initialText, columnId } of requests) {
      searchRef.current?.focus(initialText, columnId)
    }
  }, [searchVisible])
  return (
    <Stack spacing={searchVisible ? 2 : 0} useFlexGap
      sx={{ minWidth: 0, ...(gridProps.fillHeight ? { flex: '1 1 0px', minHeight: 'min-content' } : {}) }}>
      <Box inert={(loadingPreferences && gridProps.searchTagsMode !== 'server') || undefined}
        sx={{ display: searchVisible ? 'flex' : 'none', minWidth: 0, flexShrink: 0, position: 'relative', zIndex: 4 }}>
        <TagSearchPanel
          ref={searchRef}
          {...search}
          columns={gridProps.columns.filter((column) => column.searchable !== false)
            .map((column) => ({ id: column.id, label: column.header }))}
          onChange={(next) => {
            setTags(next)
            search?.onChange?.(next)
          }}
        />
      </Box>
      <ThreeTonDataGrid
        {...gridProps}
        onPreferencesStatusChange={(status) => {
          setLoadingPreferences(status === 'loading')
          gridProps.onPreferencesStatusChange?.(status)
        }}
        searchTags={tags}
        onSearchTagsRestore={(next) => {
          setTags(next)
          searchRef.current?.restore(next)
          search?.onChange?.(next)
          gridProps.onSearchTagsRestore?.(next)
        }}
        onSearchFocusRequest={(initialText, columnId) => {
          if (searchVisible) {
            searchRef.current?.focus(initialText, columnId)
          } else {
            pendingFocus.current.push({ initialText, columnId })
            onSearchVisibilityChange?.(true)
          }
          gridProps.onSearchFocusRequest?.(initialText, columnId)
        }}
      />
    </Stack>
  )
}
