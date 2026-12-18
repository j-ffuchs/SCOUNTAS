/** Decimal exato, separado das regras de domínio, máscaras e política de nulos. */
export interface DecimalExato {
  coefficient: bigint
  scale: number
}
export interface OpcoesDecimalExato {
  maxInputLength?: number
  maxDigits?: number
  maxScale?: number
  maxExponent?: number
  errorMessage?: string
}
export class ErroDecimal extends Error {
  constructor(readonly motivo: 'tipo' | 'formato' | 'limite', message = 'Valor decimal inválido ou fora dos limites permitidos.') {
    super(message)
    this.name = 'ErroDecimal'
  }
}

/** Ponto/vírgula únicos são decimais; agrupamento de milhares não pertence ao contrato. */
export function parseDecimalExato(value: unknown, options: OpcoesDecimalExato = {}): DecimalExato {
  const maxInputLength = options.maxInputLength ?? 4096
  const maxDigits = options.maxDigits ?? 1000
  const maxScale = options.maxScale ?? 1000
  const maxExponent = options.maxExponent ?? 1000
  const falhar = (motivo: ErroDecimal['motivo']): never => { throw new ErroDecimal(motivo, options.errorMessage) }
  if ([maxInputLength, maxDigits, maxScale, maxExponent].some((limit) => !Number.isSafeInteger(limit) || limit < 0))
    falhar('limite')
  if (typeof value === 'number' && (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value))))
    falhar('tipo')
  if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'bigint') falhar('tipo')
  const raw = String(value).trim()
  if (raw.length > maxInputLength) falhar('limite')
  const match = /^([+-]?)(?:(\d+)(?:[.,](\d*))?|[.,](\d+))(?:[eE]([+-]?\d+))?$/.exec(raw)
  if (!match) return falhar('formato')
  const captures: readonly (string | undefined)[] = match
  const fraction = captures[3] ?? captures[4] ?? ''
  let digits = ((captures[2] ?? '0') + fraction).replace(/^0+(?=\d)/, '')
  // Só o expoente/limite de alocação usa Number; a mantissa permanece textual/BigInt.
  const exponent = Number(captures[5] ?? '0')
  if (!Number.isSafeInteger(exponent) || Math.abs(exponent) > maxExponent) falhar('limite')
  if (digits === '0') return { coefficient: 0n, scale: 0 }
  let scale = fraction.length - exponent
  if (scale < 0) {
    if (digits.length - scale > maxDigits) falhar('limite')
    digits += '0'.repeat(-scale)
    scale = 0
  }
  if (scale > maxScale || digits.length > maxDigits) falhar('limite')
  return { coefficient: BigInt((captures[1] === '-' ? '-' : '') + digits), scale }
}

export function decimalCanonico({ coefficient, scale }: DecimalExato): string {
  if (coefficient === 0n) return '0'
  const negative = coefficient < 0n
  const magnitude = (negative ? -coefficient : coefficient).toString().padStart(scale + 1, '0')
  const split = magnitude.length - scale
  const fraction = scale === 0 ? '' : magnitude.slice(split).replace(/0+$/, '')
  return (negative ? '-' : '') + magnitude.slice(0, split) + (fraction ? '.' + fraction : '')
}

function alinharDecimais(left: DecimalExato, right: DecimalExato): { left: bigint; right: bigint; scale: number } {
  const scale = Math.max(left.scale, right.scale)
  return { left: left.coefficient * 10n ** BigInt(scale - left.scale),
    right: right.coefficient * 10n ** BigInt(scale - right.scale), scale }
}

/** Soma exata; a escolha da aritmética pertence ao adapter, não ao parser. */
export function somarDecimaisExatos(values: readonly DecimalExato[]): DecimalExato {
  return values.reduce<DecimalExato>((result, value) => {
    const aligned = alinharDecimais(result, value)
    return { coefficient: aligned.left + aligned.right, scale: aligned.scale }
  }, { coefficient: 0n, scale: 0 })
}
export function compararDecimaisExatos(left: DecimalExato, right: DecimalExato): -1 | 0 | 1 {
  const aligned = alinharDecimais(left, right)
  return aligned.left < aligned.right ? -1 : aligned.left > aligned.right ? 1 : 0
}
export function subtrairDecimaisExatos(left: DecimalExato, right: DecimalExato): DecimalExato {
  const aligned = alinharDecimais(left, right)
  return { coefficient: aligned.left - aligned.right, scale: aligned.scale }
}
