import type { UltimaLectura } from '../gemelo/apiLecturas'

export type Valores = Record<string, number>

// Lo último que dijo una estación: el valor de cada nodo y cuándo llegó.
export type Lecturas = {
  ahora: Valores
  ultimaCelda: number | null // ts (ms) de su lectura más reciente
  atraso: number | null // segundos desde esa lectura, al consultar
}

export function leerLecturas(
  lecturas: readonly UltimaLectura[],
  ahoraMs = Date.now(),
  plc = 'S7-1500',
): Lecturas {
  const ahora: Valores = {}
  let ultimaCelda: number | null = null
  for (const l of lecturas) {
    const ms = Date.parse(l.ts)
    if (l.plc !== plc || Number.isNaN(ms)) continue
    ahora[l.variable] = l.valor
    if (ultimaCelda === null || ms > ultimaCelda) ultimaCelda = ms
  }
  return {
    ahora,
    ultimaCelda,
    atraso:
      ultimaCelda === null
        ? null
        : Math.max(0, Math.round((ahoraMs - ultimaCelda) / 1000)),
  }
}
