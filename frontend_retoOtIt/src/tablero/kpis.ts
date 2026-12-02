// Las cuentas del tablero: los cinco indicadores con su meta y las piezas perdidas.
import { SEGUNDOS_ATRASO } from '../gemelo/enVivo'
import { disponibilidad, type Totales } from '../indicadores/resumen'
import { METAS, RIESGO } from './metas'

export type Estado = 'cumple' | 'riesgo' | 'noCumple' | 'sinDato'
export type ClaveKpi =
  'produccion' | 'oee' | 'disponibilidad' | 'mttr' | 'informacion'

// valor y meta van en la misma unidad: piezas, %, minutos o segundos de atraso.
export type Kpi = {
  clave: ClaveKpi
  valor: number | null
  meta: number
  avance: number // 0 a 1, qué tanto se llega a la meta
  estado: Estado
}

function kpi(
  clave: ClaveKpi,
  valor: number | null,
  meta: number,
  menosEsMejor = false,
): Kpi {
  if (valor === null)
    return { clave, valor, meta, avance: 0, estado: 'sinDato' }
  const razon = menosEsMejor ? (valor <= meta ? 1 : meta / valor) : valor / meta
  return {
    clave,
    valor,
    meta,
    avance: Math.min(1, Math.max(0, razon)),
    estado: razon >= 1 ? 'cumple' : razon >= RIESGO ? 'riesgo' : 'noCumple',
  }
}

// Rendimiento: lo producido contra lo que cabía en el tiempo en marcha (a lo más 100 %).
const rendimiento = (t: Totales): number | null =>
  t.marcha > 0
    ? Math.min(100, ((t.piezas * METAS.cicloIdeal) / t.marcha) * 100)
    : null

export const metaDePiezas = (dias: number) =>
  (METAS.piezasSemana / METAS.diasPorSemana) * dias

// dias: cuántos cubre el periodo. atraso: segundos desde la última lectura.
export function calcularKpis(
  t: Totales,
  dias: number,
  atraso: number | null,
): Kpi[] {
  const disp = disponibilidad(t)
  const rend = rendimiento(t)
  // sin paros contados pero con tiempo detenido (venía parada) no se sabe cuánto tardó
  const mttr =
    t.paros > 0
      ? t.paro / t.paros / 60
      : t.marcha > 0 && t.paro === 0
        ? 0
        : null
  const informacion = kpi('informacion', atraso, SEGUNDOS_ATRASO, true)
  // o está al día o no: aquí no hay punto medio
  if (informacion.estado === 'riesgo') informacion.estado = 'noCumple'
  return [
    kpi('produccion', t.piezas, metaDePiezas(dias)),
    kpi(
      'oee',
      disp === null || rend === null ? null : (disp * rend) / 100,
      METAS.oee,
    ),
    kpi('disponibilidad', disp, METAS.disponibilidad),
    kpi('mttr', mttr, METAS.mttrMinutos, true),
    informacion,
  ]
}

export type Perdidas = { posibles: number; paros: number; velocidad: number }

// Las piezas que cabían en el tiempo planeado (marcha + paro) y por qué no salieron.
export function perdidas(t: Totales): Perdidas | null {
  if (t.marcha + t.paro <= 0) return null
  return {
    posibles: Math.round((t.marcha + t.paro) / METAS.cicloIdeal),
    paros: Math.round(t.paro / METAS.cicloIdeal),
    velocidad: Math.max(0, Math.round(t.marcha / METAS.cicloIdeal) - t.piezas),
  }
}
