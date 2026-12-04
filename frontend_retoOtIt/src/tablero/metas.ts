// Metas del tablero. Son PROPUESTAS: falta confirmarlas con el equipo. Se cambian solo aquí.
import type { EstacionIndicadores } from '../indicadores/apiIndicadores'
import type { Periodo } from '../indicadores/resumen'

export const METAS = {
  // Piezas por día de trabajo. Cada estación tiene su ritmo: se fijaron cerca de lo que ya
  // se ha visto (marcado, unas 1,350 por semana; clasificadora, unos 655 ciclos en dos).
  piezasDia: {
    'S7-1500': 200,
    'S7-300': 50,
  } satisfies Record<EstacionIndicadores, number>,
  oee: 85, // %
  disponibilidad: 90, // %
  mttrMinutos: 5, // o menos
  cicloIdeal: 8.5, // segundos por pieza (estación de marcado)
}

// Días de trabajo que se cuentan en cada periodo.
export const DIAS_DE_TRABAJO: Record<Periodo, number> = {
  hoy: 1,
  '7d': 5,
  '30d': 22,
}

export const metaDePiezas = (estacion: EstacionIndicadores, periodo: Periodo) =>
  METAS.piezasDia[estacion] * DIAS_DE_TRABAJO[periodo]

// Costo de cada pieza que no se produjo, en pesos. Sin definir, las pérdidas van en piezas.
export const COSTO_POR_PIEZA: number | null = null

// De aquí (parte de la meta) hacia arriba, sin llegar a ella, el indicador está en riesgo.
export const RIESGO = 0.9
