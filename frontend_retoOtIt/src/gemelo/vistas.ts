import { mesaAMundo, type P3 } from './medidas'

// Los encuadres de detalle se pensaron sobre la mesa (y = 0.8 era la placa): se pasan al
// mundo con la escala de la máquina, así se ve lo mismo del mecanismo, solo más grande.
const enMaquina = (desde: P3, hacia: P3) => ({
  desde: mesaAMundo([desde[0], desde[1] - 0.8, desde[2]]),
  hacia: mesaAMundo([hacia[0], hacia[1] - 0.8, hacia[2]]),
})

// Encuadres de la cámara: desde dónde mira y hacia qué punto (metros del mundo).
export const VISTAS = {
  General: { desde: [4.3, 3.1, 5.0], hacia: [0.35, 1.15, 0.1] },
  Planta: { desde: [8.2, 5.6, 9.3], hacia: [0.3, 1.2, -0.4] },
  Alimentador: enMaquina([-1.45, 1.5, 0.85], [-0.66, 1.08, -0.08]),
  Sensores: enMaquina([-0.05, 1.45, 0.7], [-0.3, 1.05, -0.08]),
  Marcado: enMaquina([0.5, 1.45, 0.7], [0.02, 1.07, -0.1]),
  Portico: enMaquina([1.3, 1.75, 1], [0.58, 1.12, -0.05]),
  Empaque: { desde: [3.55, 2.55, 3.3], hacia: [2.2, 0.95, 0.3] },
  Tablero: enMaquina([-0.45, 1.3, 0.85], [-0.4, 1.03, -0.44]),
} satisfies Record<string, { desde: P3; hacia: P3 }>

export type Vista = keyof typeof VISTAS

export const NOMBRES_VISTAS = Object.keys(VISTAS) as Vista[]
