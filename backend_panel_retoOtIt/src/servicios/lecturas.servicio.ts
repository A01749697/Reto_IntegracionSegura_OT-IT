// Lógica de las lecturas para el dashboard: último valor de cada variable e historial de una variable.
// En el historial, primero se validan los filtros y, solo si son válidos, se consulta la base.
import { seguridad } from '../configuracion/seguridad'
import {
  validarConsultaCambios,
  validarConsultaHistorial,
  validarConsultaIndicadores,
} from '../esquemas/lecturas.esquema'
import { esPlcHistorian, type PlcHistorian } from '../configuracion/historian'
import type {
  Cambio,
  FiltrosHistorial,
  Historial,
  Serie,
  UltimaLectura,
} from '../repositorios/lecturas.repositorio'
import {
  calcularIndicadores,
  eventosDeFalla,
  type CubetaIndicadores,
  type EventoFalla,
  type Series,
} from '../utilidades/indicadores'

export type ResultadoHistorial =
  ({ ok: true } & Historial) | { ok: false; error: string }

export type ResultadoIndicadores =
  | {
      ok: true
      cubetas: CubetaIndicadores[]
      fallas: EventoFalla[]
      truncado: boolean
    }
  | { ok: false; error: string }

export type ResultadoCambios =
  | { ok: true; cambios: Cambio[]; truncado: boolean }
  | { ok: false; error: string }

type Dependencias = {
  obtenerUltimasLecturas: () => Promise<UltimaLectura[]>
  obtenerHistorial: (filtros: FiltrosHistorial) => Promise<Historial>
  obtenerSerie: (
    plc: PlcHistorian,
    nodo: string,
    desde: Date,
    hasta: Date,
    limite: number,
  ) => Promise<Serie>
  obtenerCambios: (
    plc: PlcHistorian,
    nodos: string[],
    desde: Date,
    limite: number,
  ) => Promise<{ cambios: Cambio[]; truncado: boolean }>
  ahora?: () => number
}

// Los nodos de los que salen los indicadores de cada estación (los mismos que usa el gemelo).
// La clasificadora (S7-300) no manda marcha ni paro: de ella solo se cuentan piezas.
const NODOS_INDICADORES: Partial<
  Record<PlcHistorian, Partial<Record<keyof Series, string>>>
> = {
  'S7-1500': {
    aluminio: 'TAB_ALUMINIO',
    otras: 'TAB_OTRAS',
    pasos: 'TAB_PASO',
    torreta: 'TAB_TORRETA',
    latido: 'LATIDO',
    falla: 'TAB_FALLA',
    codFalla: 'TAB_COD_FALLA',
  },
  'S7-300': { aluminio: 'PIEZAS_ALUMINIO', otras: 'PIEZAS_OTRAS' },
}

// Separa la estación (opcional; sin ella, el tablero neumático) del resto de la consulta.
function separarEstacion(consulta: unknown): {
  estacion: unknown
  resto: unknown
} {
  if (
    typeof consulta !== 'object' ||
    consulta === null ||
    !Object.hasOwn(consulta, 'estacion')
  )
    return { estacion: 'S7-1500', resto: consulta }
  const { estacion, ...resto } = consulta as Record<string, unknown>
  return { estacion, resto }
}

export function crearServicioLecturas({
  obtenerUltimasLecturas,
  obtenerHistorial,
  obtenerSerie,
  obtenerCambios,
  ahora = Date.now,
}: Dependencias) {
  return {
    async ultimas(): Promise<UltimaLectura[]> {
      return obtenerUltimasLecturas()
    },

    async historial(consulta: unknown): Promise<ResultadoHistorial> {
      const validacion = validarConsultaHistorial(consulta)
      if (!validacion.ok) return validacion

      const historial = await obtenerHistorial({
        ...validacion.consulta,
        limite: seguridad.lecturas.maximoPuntosHistorial,
      })
      return { ok: true, ...historial }
    },

    // Producción, uso del tiempo y ciclos por tramo, calculados con todos los cambios.
    async indicadores(consulta: unknown): Promise<ResultadoIndicadores> {
      const { estacion, resto } = separarEstacion(consulta)
      const nodos = esPlcHistorian(estacion)
        ? NODOS_INDICADORES[estacion]
        : undefined
      if (!esPlcHistorian(estacion) || !nodos)
        return { ok: false, error: 'estacion debe ser S7-1500 o S7-300' }
      const validacion = validarConsultaIndicadores(resto, {
        maximoDias: seguridad.lecturas.maximoDiasIndicadores,
        maximoCubetas: seguridad.lecturas.maximoCubetasIndicadores,
      })
      if (!validacion.ok) return validacion
      const { desde, hasta, cubetaSegundos } = validacion.consulta
      const claves = Object.keys(nodos) as (keyof Series)[]
      const leidas = await Promise.all(
        claves.map((clave) =>
          obtenerSerie(
            estacion,
            nodos[clave] as string,
            desde,
            hasta,
            seguridad.lecturas.maximoPuntosIndicadores,
          ),
        ),
      )
      const series: Series = {
        aluminio: [],
        otras: [],
        pasos: [],
        torreta: [],
        latido: [],
        falla: [],
        codFalla: [],
        ...Object.fromEntries(
          claves.map((clave, i) => [clave, leidas[i]?.puntos ?? []]),
        ),
      }
      const cubetas = calcularIndicadores(series, {
        desde,
        hasta,
        cubetaSegundos,
        ahora: new Date(ahora()),
      })
      return {
        ok: true,
        cubetas,
        fallas: eventosDeFalla(series, { desde, hasta }),
        truncado: leidas.some((l) => l.truncado),
      }
    },

    // Lo que cambió en varios nodos desde una fecha, en orden, para que el gemelo lo repita.
    async cambios(consulta: unknown): Promise<ResultadoCambios> {
      const validacion = validarConsultaCambios(
        consulta,
        seguridad.lecturas.maximoNodosCambios,
      )
      if (!validacion.ok) return validacion
      const { plc, nodos, desde } = validacion.consulta
      const resultado = await obtenerCambios(
        plc,
        nodos,
        desde,
        seguridad.lecturas.maximoCambios,
      )
      return { ok: true, ...resultado }
    },
  }
}

export type ServicioLecturas = ReturnType<typeof crearServicioLecturas>
