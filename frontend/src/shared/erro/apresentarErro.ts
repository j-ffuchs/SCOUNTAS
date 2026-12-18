export interface ErroApresentavel {
  mensagem: string
  detalhe: string | null
}

export function apresentarErro(error: unknown, mensagemPadrao: string): ErroApresentavel {
  const mensagem = error instanceof Error && error.message.trim() !== ''
    ? error.message
    : mensagemPadrao
  return { mensagem, detalhe: null }
}
