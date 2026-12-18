import { type CSSProperties } from 'react'
import { type GridAppearance } from '../types'

export function mergeAppearance(row: GridAppearance | null | undefined, cell: GridAppearance | null | undefined): GridAppearance {
  return {
    backgroundColor: cell?.backgroundColor ?? row?.backgroundColor,
    color: cell?.color ?? row?.color,
    fontWeight: cell?.fontWeight ?? row?.fontWeight,
    fontStyle: cell?.fontStyle ?? row?.fontStyle,
    description: cell?.description ?? row?.description,
  }
}

/** Fundo explícito permanece exato; barra de seleção e contorno de foco são camadas independentes. */
export function appearanceStyle(appearance: GridAppearance | null | undefined): CSSProperties | undefined {
  if (!appearance || [appearance.backgroundColor, appearance.color, appearance.fontWeight, appearance.fontStyle].every((value) => value === undefined)) return undefined
  return {
    backgroundColor: appearance.backgroundColor,
    backgroundImage: appearance.backgroundColor ? 'none' : undefined,
    color: appearance.color,
    fontWeight: appearance.fontWeight,
    fontStyle: appearance.fontStyle,
  }
}
