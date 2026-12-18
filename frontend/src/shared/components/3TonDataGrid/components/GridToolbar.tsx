import {
  Add,
  Cancel,
  CloudDone,
  CloudOff,
  DensityMedium,
  DensitySmall,
  FileDownload,
  FilterAltOff,
  HelpOutlined,
  MoreHoriz,
  MoreVert,
  Refresh,
  ViewColumn,
  WrapText,
  Workspaces,
} from '@mui/icons-material'
import { Box, Button, Chip, IconButton, Stack, Tooltip, Typography } from '@mui/material'
import { type ReactNode } from 'react'
import { type GridSaveStatus } from '../hooks/useGridPreferences'
import { type GridAdditionalFilters, type GridDensity } from '../types'
import { GridAdditionalFilterActions } from './GridAdditionalFilterActions'
import { type GridMenuActionItem } from './gridMenuTypes'

export interface ToolbarFilterChip {
  key: string
  label: string
  onDelete?: () => void
}

interface GridToolbarProps {
  compact?: boolean
  additionalFilters?: GridAdditionalFilters
  canChangeFilters: () => boolean
  resetPage: () => void
  startSlot?: ReactNode
  slot?: ReactNode
  onAdd?: () => void
  onOpenActions?: (anchor: HTMLElement) => void
  actionsMenuOpen?: boolean
  recordActions: readonly GridMenuActionItem[]
  onOpenMoreActions?: (anchor: HTMLElement) => void
  moreActionsOpen?: boolean
  onRefresh?: () => void
  disabled: boolean
  filterChips: readonly ToolbarFilterChip[]
  onClearFilters: () => void
  onOpenColumns: (anchor: HTMLElement) => void
  onOpenGrouping: () => void
  groupingActive: boolean
  density: GridDensity
  onToggleDensity: () => void
  wrapCells: boolean
  onToggleWrap: () => void
  onOpenExport?: () => void
  onOpenHelp: () => void
  onOpenMore: (anchor: HTMLElement) => void
  saveStatus: GridSaveStatus | null
}

const SAVE_TEXT: Readonly<Record<GridSaveStatus, string>> = {
  idle: '',
  saving: 'Salvando visão…',
  saved: 'Visão salva',
  error: 'Falha ao salvar visão',
}

export function GridToolbar(props: GridToolbarProps) {
  const { saveStatus } = props
  return (
    <Box
      role="toolbar"
      aria-label="Ferramentas do grid"
      sx={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        columnGap: 2,
        rowGap: 1,
        px: 2,
        py: 1,
        '& .MuiButton-startIcon .MuiSvgIcon-root': { fontSize: 20 },
        borderBottom: 1,
        borderColor: 'divider',
        minWidth: 0,
      }}
    >
      {props.additionalFilters && <GridAdditionalFilterActions filters={props.additionalFilters}
        disabled={props.disabled} canChange={props.canChangeFilters} resetPage={props.resetPage} />}
      {props.startSlot}
      {props.onOpenActions ? (
        <Tooltip title="Ações da lista">
          <IconButton
            size="small"
            aria-label="Ações da lista"
            aria-haspopup="menu"
            aria-expanded={props.actionsMenuOpen ?? false}
            disabled={props.disabled}
            onClick={(e) => { props.onOpenActions?.(e.currentTarget) }}
          >
            <MoreVert fontSize="small" />
          </IconButton>
        </Tooltip>
      ) : props.onAdd && (
        <Button size="small" variant="contained" startIcon={<Add />} onClick={props.onAdd} disabled={props.disabled}>
          Incluir
        </Button>
      )}
      {props.recordActions.map((action) => (
        <Tooltip key={action.id} title={action.tooltip ?? action.label} describeChild>
          <span style={{ display: 'inline-flex' }}>
            {props.compact && action.icon
              ? <IconButton size="small" aria-label={action.label} color={action.kind === 'delete' ? 'error' : 'default'}
                disabled={action.disabled} onClick={action.onSelect}>
                {action.icon}
              </IconButton>
              : <Button size="small" color={action.kind === 'delete' ? 'error' : 'primary'} startIcon={action.icon}
                disabled={action.disabled} onClick={action.onSelect}>
                {action.label}
              </Button>}
          </span>
        </Tooltip>
      ))}
      {props.onOpenMoreActions && (
        <Tooltip title="Mais ações">
          <IconButton size="small" aria-label="Mais ações" aria-haspopup="menu"
            aria-expanded={props.moreActionsOpen ?? false}
            onClick={(e) => { props.onOpenMoreActions?.(e.currentTarget) }}>
            <MoreHoriz fontSize="small" />
          </IconButton>
        </Tooltip>
      )}
      {props.onRefresh && (
        <Tooltip title="Atualizar (F5)">
          <span>
            <IconButton size="small" aria-label="Atualizar" onClick={props.onRefresh} disabled={props.disabled}>
              <Refresh fontSize="small" />
            </IconButton>
          </span>
        </Tooltip>
      )}
      {props.slot}
      <Stack direction="row" useFlexGap sx={{ flexWrap: 'wrap', gap: 0.5, flex: 1, minWidth: 0 }}>
        {props.filterChips.map((chip) => (
          <Chip
            key={chip.key}
            size="small"
            color="primary"
            variant="outlined"
            label={chip.label}
            onDelete={chip.onDelete}
            deleteIcon={<Cancel aria-label={`Remover filtro ${chip.label}`} aria-hidden={false} />}
          />
        ))}
        {props.filterChips.length > 1 && (
          <Button size="small" startIcon={<FilterAltOff />} onClick={props.onClearFilters}>
            Limpar filtros das colunas
          </Button>
        )}
      </Stack>
      {saveStatus && saveStatus !== 'idle' && (
        <Typography
          variant="caption"
          role="status"
          color={saveStatus === 'error' ? 'error' : 'text.secondary'}
          sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}
        >
          {saveStatus === 'error' ? <CloudOff sx={{ fontSize: 14 }} /> : <CloudDone sx={{ fontSize: 14 }} />}
          {SAVE_TEXT[saveStatus]}
        </Typography>
      )}
      {!props.compact && <>
      {props.onOpenExport && (
        <Tooltip title="Exportar">
          <IconButton size="small" aria-label="Exportar" onClick={props.onOpenExport}>
            <FileDownload fontSize="small" />
          </IconButton>
        </Tooltip>
      )}
      <Tooltip title="Colunas">
        <IconButton
          size="small"
          aria-label="Colunas"
          onClick={(e) => {
            props.onOpenColumns(e.currentTarget)
          }}
        >
          <ViewColumn fontSize="small" />
        </IconButton>
      </Tooltip>
      <Tooltip title="Agrupar colunas">
        <IconButton size="small" aria-label="Agrupar colunas" aria-haspopup="dialog"
          color={props.groupingActive ? 'primary' : 'default'} onClick={props.onOpenGrouping}>
          <Workspaces fontSize="small" />
        </IconButton>
      </Tooltip>
      <Tooltip title={props.density === 'compact' ? 'Densidade confortável' : 'Densidade compacta'}>
        <IconButton size="small" aria-label="Alternar densidade" onClick={props.onToggleDensity}>
          {props.density === 'compact' ? <DensityMedium fontSize="small" /> : <DensitySmall fontSize="small" />}
        </IconButton>
      </Tooltip>
      <Tooltip title="Quebra de linha nas células">
        <IconButton
          size="small"
          aria-label="Quebra de linha"
          aria-pressed={props.wrapCells}
          color={props.wrapCells ? 'primary' : 'default'}
          onClick={props.onToggleWrap}
        >
          <WrapText fontSize="small" />
        </IconButton>
      </Tooltip>
      <Tooltip title="Ajuda do grid">
        <IconButton size="small" aria-label="Ajuda do grid" onClick={props.onOpenHelp}>
          <HelpOutlined fontSize="small" />
        </IconButton>
      </Tooltip>
      </>}
      <Tooltip title="Mais opções">
        <IconButton
          size="small"
          aria-label="Mais opções do grid"
          aria-haspopup="menu"
          onClick={(e) => {
            props.onOpenMore(e.currentTarget)
          }}
        >
          <MoreVert fontSize="small" />
        </IconButton>
      </Tooltip>
    </Box>
  )
}
