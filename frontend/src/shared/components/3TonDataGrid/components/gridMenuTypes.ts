import { type ReactNode } from 'react'
import { type GridActionKind } from '../types'

interface GridMenuItemBase {
  id: string
  label: string
  icon?: ReactNode
  shortcut?: string
  disabled?: boolean
  checked?: boolean
  divider?: boolean
  section?: string
}

export interface GridMenuActionItem extends GridMenuItemBase {
  kind?: GridActionKind
  tooltip?: string
  onSelect: () => void
  children?: never
}

/** Um único nível: as opções internas são sempre ações, sem novos submenus. */
export interface GridMenuSubmenuItem extends GridMenuItemBase {
  children: readonly GridMenuActionItem[]
  onSelect?: never
}

export type GridMenuItem = GridMenuActionItem | GridMenuSubmenuItem
