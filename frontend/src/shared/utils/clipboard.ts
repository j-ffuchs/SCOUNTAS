/**
 * Clipboard API com fallback para `execCommand`, necessário em contextos
 * não seguros (http) e em versões antigas do Chromium embarcado.
 */
export async function writeClipboardText(text: string): Promise<void> {
  const clipboard: Clipboard | undefined =
    typeof navigator === 'undefined' || !('clipboard' in navigator)
      ? undefined
      : navigator.clipboard
  if (clipboard && window.isSecureContext) {
    await clipboard.writeText(text)
    return
  }
  const textarea = document.createElement('textarea')
  textarea.value = text
  textarea.setAttribute('readonly', '')
  textarea.style.position = 'fixed'
  textarea.style.opacity = '0'
  const active = document.activeElement
  // A modal mantém o foco dentro dela; o fallback precisa respeitar esse contêiner.
  const container =
    active instanceof Element ? (active.closest('[role="dialog"]') ?? document.body) : document.body
  container.appendChild(textarea)
  try {
    textarea.focus()
    textarea.select()
    // execCommand é o fallback para HTTP/Chromium sem Clipboard API segura.
    const ok = document.execCommand('copy')
    if (!ok) throw new Error('Não foi possível copiar para a área de transferência.')
  } finally {
    textarea.remove()
    if (active instanceof HTMLElement) active.focus()
  }
}
