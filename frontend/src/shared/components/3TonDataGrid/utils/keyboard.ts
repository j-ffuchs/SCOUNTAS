interface KeyLike {
  key: string
  ctrlKey: boolean
  metaKey: boolean
  shiftKey: boolean
  altKey: boolean
}

interface ParsedShortcut {
  key: string
  ctrl: boolean
  shift: boolean
  alt: boolean
}

const KEY_ALIASES: Readonly<Record<string, string>> = {
  space: ' ',
  esc: 'escape',
  del: 'delete',
  ins: 'insert',
  return: 'enter',
}

export function parseShortcut(shortcut: string): ParsedShortcut {
  const parts = shortcut.split('+').map((p) => p.trim().toLowerCase())
  const keyPart = parts[parts.length - 1] ?? ''
  return {
    key: KEY_ALIASES[keyPart] ?? keyPart,
    ctrl: parts.includes('ctrl') || parts.includes('cmd'),
    shift: parts.includes('shift'),
    alt: parts.includes('alt'),
  }
}

export function matchesShortcut(event: KeyLike, shortcut: string): boolean {
  const parsed = parseShortcut(shortcut)
  return (
    event.key.toLowerCase() === parsed.key &&
    (event.ctrlKey || event.metaKey) === parsed.ctrl &&
    event.shiftKey === parsed.shift &&
    event.altKey === parsed.alt
  )
}

/** Tecla imprimível que deve abrir o filtro rápido (letra, número, espaço...). */
export function isPrintableKey(event: KeyLike): boolean {
  return event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey
}

/**
 * Evento de mouse originado em controle interativo dentro da célula
 * (input, botão, link, checkbox...) ou fora do DOM do grid (portais).
 */
export function isInteractiveTarget(target: EventTarget | null, container: Element): boolean {
  if (!(target instanceof Element)) return false
  if (!container.contains(target)) return true
  const interactive = target.closest(
    'input, textarea, select, button, a[href], label, [contenteditable="true"], [role="checkbox"], [role="button"], [role="textbox"], [role="combobox"]',
  )
  return interactive !== null && interactive !== container && container.contains(interactive)
}
