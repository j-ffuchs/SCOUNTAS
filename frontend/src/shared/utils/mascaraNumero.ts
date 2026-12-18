type TokenNumero =
  | { tipo: 'digito'; obrigatorio: boolean }
  | { tipo: 'decimal' | 'milhar' }
  | { tipo: 'literal'; valor: string }
  | { tipo: 'expoente'; letra: string; sinal: string; casas: number }

export type SecaoNumero = {
  tokens: readonly TokenNumero[]
  casas: number
  casasMinimas: number
  inteirosMinimos: number
  milhar: boolean
  numerica: boolean
}

export type MascaraNumero = { secoes: readonly (SecaoNumero | null)[] }

function separarSecoes(mascara: string): string[] | null {
  const secoes = ['']
  let aspas = ''
  for (const char of mascara) {
    if (aspas !== '') {
      secoes[secoes.length - 1] += char
      if (char === aspas) aspas = ''
    } else if (char === '"' || char === "'") {
      aspas = char
      secoes[secoes.length - 1] += char
    } else if (char === ';') secoes.push('')
    else secoes[secoes.length - 1] += char
  }
  return aspas === '' && secoes.length <= 3 ? secoes : null
}

function lerSecao(raw: string): SecaoNumero | null {
  const tokens: TokenNumero[] = []
  for (let index = 0; index < raw.length; index += 1) {
    const char = raw[index]
    if (char === '"' || char === "'") {
      const fim = raw.indexOf(char, index + 1)
      if (fim < 0) return null
      tokens.push({ tipo: 'literal', valor: raw.slice(index + 1, fim) })
      index = fim
    } else if (char === '0' || char === '#')
      tokens.push({ tipo: 'digito', obrigatorio: char === '0' })
    else if (char === '.') tokens.push({ tipo: 'decimal' })
    else if (char === ',') tokens.push({ tipo: 'milhar' })
    else {
      const expoente = /^[Ee][+-](0{1,4})(?!0)/.exec(raw.slice(index))
      if (expoente) {
        tokens.push({
          tipo: 'expoente',
          letra: char,
          sinal: raw[index + 1],
          casas: expoente[1].length,
        })
        index += expoente[0].length - 1
      } else {
        // Não aproximar uma notação científica malformada como texto literal.
        if ((char === 'E' || char === 'e') && /[+-]/.test(raw[index + 1] ?? '')) return null
        tokens.push({ tipo: 'literal', valor: char })
      }
    }
  }
  const ponto = tokens.findIndex((token) => token.tipo === 'decimal')
  const expoente = tokens.findIndex((token) => token.tipo === 'expoente')
  const fimNumero = expoente < 0 ? tokens.length : expoente
  if (expoente >= 0 && tokens.slice(expoente + 1).some((token) => token.tipo !== 'literal'))
    return null
  const inteiros = tokens
    .slice(0, ponto < 0 ? fimNumero : ponto)
    .filter((token) => token.tipo === 'digito')
  const fracao =
    ponto < 0 ? [] : tokens.slice(ponto + 1, fimNumero).filter((token) => token.tipo === 'digito')
  // A notação 0.00E+00 é normalizada sem converter a mantissa para Number.
  // Padrões de engenharia com várias posições inteiras ficam explicitamente desconhecidos.
  if (expoente >= 0 && (inteiros.length !== 1 || !inteiros[0].obrigatorio)) return null
  const primeiroZero = inteiros.findIndex((token) => token.obrigatorio)
  const ultimoZero = fracao.reduce(
    (ultimo, token, index) => (token.obrigatorio ? index : ultimo),
    -1,
  )
  if (fracao.length > 100 || inteiros.length > 100) return null
  return {
    tokens,
    casas: fracao.length,
    casasMinimas: ultimoZero + 1,
    inteirosMinimos: primeiroZero < 0 ? 0 : inteiros.length - primeiroZero,
    milhar: tokens.some((token) => token.tipo === 'milhar'),
    numerica: inteiros.length + fracao.length > 0,
  }
}

export function adaptarMascaraNumero(raw: string): MascaraNumero | null {
  const partes = separarSecoes(raw)
  if (!partes || partes[0] === '') return null
  const secoes: (SecaoNumero | null)[] = []
  for (const parte of partes) {
    if (parte === '') {
      secoes.push(null)
      continue
    }
    const secao = lerSecao(parte)
    if (!secao) return null
    secoes.push(secao)
  }
  // Uma máscara de outro domínio (ex.: dd/mm/yy em uma coluna numérica)
  // não pode virar um literal e ocultar o valor original silenciosamente.
  if (!secoes[0]?.numerica) return null
  return { secoes }
}

function incrementar(digitos: string): string {
  const result = digitos.split('')
  for (let index = result.length - 1; index >= 0; index -= 1) {
    if (result[index] !== '9') {
      result[index] = String.fromCharCode(result[index].charCodeAt(0) + 1)
      return result.join('')
    }
    result[index] = '0'
  }
  return `1${result.join('')}`
}

function arredondar(raw: string, casas: number): { inteiro: string; fracao: string } {
  const [inteiro, fracao = ''] = raw.split('.')
  let digitos = `${inteiro}${fracao.slice(0, casas).padEnd(casas, '0')}`
  if (fracao.length > casas && fracao[casas] >= '5') digitos = incrementar(digitos)
  const corte = digitos.length - casas
  return { inteiro: digitos.slice(0, corte).replace(/^0+(?=\d)/, ''), fracao: digitos.slice(corte) }
}

function mantissaCientifica(raw: string, casas: number) {
  const [intRaw, fracao = ''] = raw.split('.')
  const inteiro = intRaw.replace(/^0+/, '')
  const primeiroFracionario = fracao.search(/[1-9]/)
  let expoente = inteiro
    ? inteiro.length - 1
    : primeiroFracionario < 0
      ? 0
      : -primeiroFracionario - 1
  const significativos = inteiro
    ? `${inteiro}${fracao}`
    : primeiroFracionario < 0
      ? '0'
      : fracao.slice(primeiroFracionario)
  let partes = arredondar(`${significativos[0]}.${significativos.slice(1)}`, casas)
  if (partes.inteiro.length > 1) {
    expoente += partes.inteiro.length - 1
    partes = arredondar(`${partes.inteiro[0]}.${partes.inteiro.slice(1)}${partes.fracao}`, casas)
  }
  return { ...partes, expoente }
}

function renderizarSecao(raw: string, secao: SecaoNumero): string {
  const cientifica = secao.tokens.some((token) => token.tipo === 'expoente')
  const partes = cientifica
    ? mantissaCientifica(raw, secao.casas)
    : { ...arredondar(raw, secao.casas), expoente: 0 }
  let inteiro = partes.inteiro === '0' && secao.inteirosMinimos === 0 ? '' : partes.inteiro
  inteiro = inteiro.padStart(secao.inteirosMinimos, '0')
  let fracao = partes.fracao
  while (fracao.length > secao.casasMinimas && fracao.endsWith('0')) fracao = fracao.slice(0, -1)
  const ponto = secao.tokens.findIndex((token) => token.tipo === 'decimal')
  const expoente = secao.tokens.findIndex((token) => token.tipo === 'expoente')
  const fimInteiro = ponto < 0 ? (expoente < 0 ? secao.tokens.length : expoente) : ponto
  const posicoesInteiras = secao.tokens
    .slice(0, fimInteiro)
    .flatMap((token, index) => (token.tipo === 'digito' ? [index] : []))
  const valores = new Map<number, string>()
  let cursor = inteiro.length
  for (let index = posicoesInteiras.length - 1; index >= 0; index -= 1) {
    valores.set(posicoesInteiras[index], cursor > 0 ? inteiro[--cursor] : '')
  }
  const primeiro = posicoesInteiras.length === 0 ? undefined : posicoesInteiras[0]
  if (primeiro !== undefined && cursor > 0)
    valores.set(primeiro, `${inteiro.slice(0, cursor)}${valores.get(primeiro) ?? ''}`)
  let restante = inteiro.length
  let fracionario = 0
  let decimalEmitido = false
  let result = ''
  secao.tokens.forEach((token, index) => {
    if (token.tipo === 'literal') result += token.valor
    else if (token.tipo === 'decimal') {
      if (!decimalEmitido && fracao.length > 0) {
        if (posicoesInteiras.length === 0) result += inteiro
        result += ','
      }
      decimalEmitido = true
    } else if (token.tipo === 'digito' && (ponto < 0 || index < ponto)) {
      for (const digito of valores.get(index) ?? '') {
        result += digito
        restante -= 1
        if (secao.milhar && restante > 0 && restante % 3 === 0) result += '.'
      }
    } else if (token.tipo === 'digito') result += fracao[fracionario++] ?? ''
    else if (token.tipo === 'expoente') {
      const sinal = partes.expoente < 0 ? '-' : token.sinal === '+' ? '+' : ''
      result += `${token.letra}${sinal}${String(Math.abs(partes.expoente)).padStart(token.casas, '0')}`
    }
  })
  return result
}

/** Apenas apresentação. A string decimal original não sofre conversão binária. */
export function formatarNumeroMascarado(
  raw: string,
  mascara: MascaraNumero,
  moeda: boolean,
): string | null {
  if (!/^-?\d+(\.\d+)?$/.test(raw)) return null
  const negativo = raw.startsWith('-')
  const magnitude = negativo ? raw.slice(1) : raw
  const zero = !/[1-9]/.test(magnitude)
  const indice =
    zero && mascara.secoes.length === 3
      ? 2
      : negativo && !zero && mascara.secoes.length >= 2
        ? 1
        : 0
  const propria = mascara.secoes[indice]
  const secao = propria ?? mascara.secoes[0]
  if (!secao) return null
  const literal = secao.tokens
    .filter((token) => token.tipo === 'literal')
    .map((token) => token.valor)
    .join('')
  const sinal = negativo && (indice === 0 || propria === null) ? '-' : ''
  const prefixoMoeda = moeda && secao.numerica && !literal.includes('R$') ? 'R$ ' : ''
  return `${prefixoMoeda}${sinal}${renderizarSecao(magnitude, secao)}`
}
