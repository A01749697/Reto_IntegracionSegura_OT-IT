// Metas del tablero. Son PROPUESTAS: falta confirmarlas con el equipo. Se cambian solo aquí.
export const METAS = {
  piezasSemana: 3000,
  diasPorSemana: 7, // para la meta diaria: el plan se reparte entre estos días
  oee: 85, // %
  disponibilidad: 90, // %
  mttrMinutos: 5, // o menos
  cicloIdeal: 8.5, // segundos por pieza
}

// Costo de cada pieza que no se produjo, en pesos. Sin definir, las pérdidas van en piezas.
export const COSTO_POR_PIEZA: number | null = null

// De aquí (parte de la meta) hacia arriba, sin llegar a ella, el indicador está en riesgo.
export const RIESGO = 0.9
