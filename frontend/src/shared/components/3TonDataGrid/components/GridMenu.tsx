import { Paper, Popover, Popper, useMediaQuery, type PopoverPosition } from '@mui/material'
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { GridMenuList } from './GridMenuList'
import { type GridMenuActionItem, type GridMenuItem, type GridMenuSubmenuItem } from './gridMenuTypes'

export type { GridMenuActionItem, GridMenuItem, GridMenuSubmenuItem } from './gridMenuTypes'

interface GridMenuProps {
  open: boolean
  items: readonly GridMenuItem[]
  onClose: () => void
  anchorEl?: HTMLElement | null
  anchorPosition?: PopoverPosition | null
  ariaLabel: string
}

interface SubmenuState { id: string; anchor: HTMLElement; compact: boolean; focusFirst: boolean }
const panelSx = { minWidth: 'min(240px, calc(100vw - 32px))', maxWidth: 'calc(100vw - 32px)', maxHeight: '70vh', overflowX: 'hidden', overflowY: 'auto' } as const

/** Menu com um nível opcional de ferramentas, sem empilhar modais/focus traps. */
export function GridMenu({ open, items, onClose, anchorEl, anchorPosition, ariaLabel }: GridMenuProps) {
  const menuId = useId()
  const submenuId = `${menuId}-options`
  const narrow = useMediaQuery('(max-width:600px)')
  const [state, setState] = useState<{ submenu: SubmenuState | null; returnTo: string | null }>({ submenu: null, returnTo: null })
  const submenu = state.submenu
  const rootItems = useRef(new Map<string, HTMLElement>())
  const rootList = useRef<HTMLUListElement | null>(null)
  const childList = useRef<HTMLUListElement | null>(null)
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const activeItem = open && submenu ? items.find((item) => item.id === submenu.id && item.children !== undefined && !item.disabled) : undefined
  const activeSubmenu = activeItem?.children !== undefined ? activeItem : undefined
  const activeSubmenuId = activeSubmenu?.id
  const compact = Boolean(activeSubmenu && (narrow || submenu?.compact))
  // O menu pode ser fechado/ter seu catálogo substituído pela tela. Ajustar
  // apenas o estado obsoleto evita reabrir um submenu ao reabrir o popup.
  if ((!open && (submenu !== null || state.returnTo !== null)) || (submenu && !activeSubmenu)) {
    setState({ submenu: null, returnTo: open && submenu ? submenu.id : null })
  }
  const cancelCloseTimer = useCallback(() => {
    if (closeTimer.current !== null) clearTimeout(closeTimer.current)
    closeTimer.current = null
  }, [])
  const closeSubmenu = useCallback(() => {
    cancelCloseTimer()
    setState({ submenu: null, returnTo: submenu?.id ?? null })
  }, [cancelCloseTimer, submenu?.id])
  const closeAll = () => {
    cancelCloseTimer()
    setState({ submenu: null, returnTo: null })
    onClose()
  }

  useEffect(() => cancelCloseTimer, [cancelCloseTimer])
  useEffect(() => {
    if (!open || !activeSubmenu) cancelCloseTimer()
  }, [open, activeSubmenu, cancelCloseTimer])
  useLayoutEffect(() => {
    if (state.returnTo === null || !open) return
    const trigger = rootItems.current.get(state.returnTo)
    if (trigger && trigger.getAttribute('aria-disabled') !== 'true') trigger.focus()
    else rootList.current?.focus()
  }, [state.returnTo, open])
  useLayoutEffect(() => {
    if (!activeSubmenuId || (!submenu?.focusFirst && !compact)) return
    const list = compact ? rootList.current : childList.current
    const first = list?.querySelector<HTMLElement>('[role^="menuitem"]:not([aria-disabled="true"]):not([data-grid-menu-back])')
    const target = first ?? list
    target?.focus()
  }, [activeSubmenuId, submenu?.focusFirst, compact])

  const openSubmenu = (item: GridMenuSubmenuItem, anchor: HTMLElement, focusFirst: boolean) => {
    cancelCloseTimer()
    const bounds = anchor.getBoundingClientRect()
    const fits = Math.max(bounds.left, window.innerWidth - bounds.right) >= 256
    setState({ submenu: { id: item.id, anchor, compact: narrow || window.innerWidth <= 600 || !fits, focusFirst }, returnTo: null })
  }
  const onAction = (item: GridMenuActionItem) => {
    if (item.disabled) return
    closeAll()
    item.onSelect()
  }
  const onSubmenuKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    if (event.nativeEvent.isComposing) return
    if (activeSubmenu && (event.key === 'Escape' || event.key === 'ArrowLeft')) {
      event.preventDefault()
      event.stopPropagation()
      closeSubmenu()
    } else if (event.key === 'Tab') {
      event.preventDefault()
      event.stopPropagation()
      closeAll()
    }
  }

  return <>
    <Popover open={open} onClose={(_event, reason) => {
      if (reason === 'escapeKeyDown' && activeSubmenu) closeSubmenu()
      else closeAll()
    }} disableEnforceFocus={Boolean(activeSubmenu && !compact)}
      anchorEl={anchorPosition ? undefined : anchorEl}
      anchorReference={anchorPosition ? 'anchorPosition' : 'anchorEl'}
      anchorPosition={anchorPosition ?? undefined}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
      transformOrigin={{ vertical: 'top', horizontal: 'left' }}
      slotProps={{
        paper: { sx: panelSx },
      }}>
      {/* A transição do Popover conserva a lista. Recriar ao abrir/fechar evita
          restaurar o item roving antigo numa reabertura antes do exit. */}
      <GridMenuList key={open ? 'open' : 'closed'} listRef={rootList} id={compact ? submenuId : undefined}
        ariaLabel={compact && activeSubmenu ? activeSubmenu.label : ariaLabel}
        autoFocusItem={open} items={compact && activeSubmenu ? activeSubmenu.children : items}
        submenuId={submenuId} activeSubmenuId={activeSubmenu?.id}
        back={compact ? closeSubmenu : undefined} onKeyDown={onSubmenuKeyDown}
        registerItem={compact ? undefined : (id, element) => {
          if (element) rootItems.current.set(id, element)
          else rootItems.current.delete(id)
        }}
        onSubmenu={openSubmenu} onAction={onAction}
        onLeafHover={() => {
          if (!activeSubmenu || compact) return
          cancelCloseTimer()
          closeTimer.current = setTimeout(closeSubmenu, 200)
        }} />
    </Popover>
    {activeSubmenu && submenu && !compact && <Popper open anchorEl={submenu.anchor} placement="right-start"
      modifiers={[
        { name: 'offset', options: { offset: [0, 4] } },
        { name: 'flip', options: { fallbackPlacements: ['left-start'] } },
        { name: 'preventOverflow', options: { padding: 16, altAxis: true } },
      ]} sx={(theme) => ({ zIndex: theme.zIndex.modal + 1, maxWidth: 'calc(100vw - 32px)' })}>
      <Paper elevation={8} sx={panelSx} onMouseEnter={cancelCloseTimer}>
        <GridMenuList listRef={childList} id={submenuId} ariaLabel={activeSubmenu.label}
          autoFocusItem={submenu.focusFirst} items={activeSubmenu.children} submenuId={submenuId}
          onSubmenu={openSubmenu} onAction={onAction} onKeyDown={onSubmenuKeyDown} />
      </Paper>
    </Popper>}
  </>
}
