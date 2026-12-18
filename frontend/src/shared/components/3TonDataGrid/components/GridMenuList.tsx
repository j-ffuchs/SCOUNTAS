import { ArrowBack } from '@mui/icons-material'
import { Divider, ListItemIcon, ListItemText, MenuItem, MenuList } from '@mui/material'
import { type KeyboardEvent, type Ref } from 'react'
import { renderGridMenuEntries } from './GridMenuEntries'
import { type GridMenuActionItem, type GridMenuItem, type GridMenuSubmenuItem } from './gridMenuTypes'

interface GridMenuListProps {
  items: readonly GridMenuItem[]
  ariaLabel: string
  id?: string
  listRef: Ref<HTMLUListElement>
  autoFocusItem: boolean
  submenuId: string
  activeSubmenuId?: string
  back?: () => void
  registerItem?: (id: string, element: HTMLElement | null) => void
  onSubmenu: (item: GridMenuSubmenuItem, anchor: HTMLElement, focusFirst: boolean) => void
  onAction: (item: GridMenuActionItem) => void
  onLeafHover?: () => void
  onKeyDown: (event: KeyboardEvent<HTMLUListElement>) => void
}

export function GridMenuList({ items, ariaLabel, id, listRef, autoFocusItem, back, onKeyDown, ...entries }: GridMenuListProps) {
  return <MenuList ref={listRef} id={id} aria-label={ariaLabel} dense variant="menu" onKeyDown={onKeyDown}
    autoFocusItem={autoFocusItem} autoFocus={autoFocusItem && items.every((item) => item.disabled)}>
    {back && [
      <MenuItem key="grid-options-back" dense data-grid-menu-back onClick={back}>
        <ListItemIcon sx={{ minWidth: 30 }}><ArrowBack fontSize="small" /></ListItemIcon>
        <ListItemText primary="Voltar às ações" />
      </MenuItem>,
      <Divider key="grid-options-back-divider" component="li" role="separator" />,
    ]}
    {renderGridMenuEntries({ items, ...entries })}
  </MenuList>
}
