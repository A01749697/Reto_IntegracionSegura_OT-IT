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
  Latidos,
  Serie,
  UltimaLectura,
} from '../repositorios/lecturas.repositorio'
import {
  calcularIndicadores,
  eventosDeFalla,
  repartirCiclos,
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

// Cada corte de la comunicación con la línea; el que sigue abierto va primero.
export type CorteConexion = { desde: Date; hasta: Date; enCurso: boolean }

export type ResultadoConexion =
  | {
      ok: true
      conectada: boolean | null // null: nunca ha llegado un latido
      segundos: number | null // desde el último latido
      porcentaje: number | null // del tiempo con comunicación
      total: number
      cortes: CorteConexion[]
    }
  | { ok: false; error: string }

const VENTANAS_CONEXION: Record<string, number> = {
  '24h': 24 * 3600_000,
  '7d': 7 * 24 * 3600_000,
}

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
    cadaSegundos?: number,
  ) => Promise<Serie>
  obtenerLatidos?: (
    plc: PlcHistorian,
    nodo: string,
    desde: Date,
    limite: number,
    maximo: number,
  ) => Promise<Latidos>
  obtenerCambios: (
    plc: PlcHistorian,
    nodos: string[],
    desde: Date,
    limite: number,
  ) => Promise<{ cambios: Cambio[]; truncado: boolean }>
  ahora?: () => number
}

// Los nodos de los que salen los indicadores de cada estación (los mismos que usa el gemelo).
// La clasificadora (S7-300) no manda marcha ni paro: de ella solo se cuentan piezas,
// una por ciclo: sus contadores por material (PIEZAS_*) dejan de subir aunque siga trabajando.
// El material es el que ya dijo el tablero: son las mismas piezas.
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
  'S7-300': { sinMaterial: 'CICLOS_COMPLETADOS' },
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
  obtenerLatidos,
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
            ...(clave === 'latido'
              ? [seguridad.lecturas.muestreoLatidoSegundos]
              : []),
          ),
        ),
      )
      const series: Series = {
        aluminio: [],
        otras: [],
        sinMaterial: [],
        pasos: [],
        torreta: [],
        latido: [],
        falla: [],
        codFalla: [],
        ...Object.fromEntries(
          claves.map((clave, i) => [clave, leidas[i]?.puntos ?? []]),
        ),
      }
      if (estacion === 'S7-300') {
        const { aluminio, otras } = NODOS_INDICADORES['S7-1500'] ?? {}
        // desde antes, para saber qué pieza traía la celda al empezar
        const antes = new Date(desde.getTime() - 24 * 3600_000)
        const [al, pl] = await Promise.all(
          [aluminio, otras].map((nodo) =>
            obtenerSerie(
              'S7-1500',
              nodo as string,
              antes,
              hasta,
              seguridad.lecturas.maximoPuntosIndicadores,
            ),
          ),
        )
        Object.assign(
          series,
          repartirCiclos(series.sinMaterial, {
            aluminio: al?.puntos ?? [],
            otras: pl?.puntos ?? [],
          }),
        )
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

    // La comunicación con la línea, por el LATIDO que manda el S7-1516 cada 10 s.
    async conexion(consulta: unknown): Promise<ResultadoConexion> {
      const ventana =
        typeof consulta === 'object' &&
        consulta !== null &&
        Object.keys(consulta).length === 1
          ? (consulta as Record<string, unknown>).ventana
          : undefined
      if (
        typeof ventana !== 'string' ||
        !Object.hasOwn(VENTANAS_CONEXION, ventana) ||
        !obtenerLatidos
      )
        return { ok: false, error: 'ventana debe ser 24h o 7d' }
      const limite = seguridad.lecturas.latidoPerdidoSegundos
      const l = await obtenerLatidos(
        'S7-1500',
        'LATIDO',
        new Date(ahora() - (VENTANAS_CONEXION[ventana] as number)),
        limite,
        seguridad.lecturas.maximoCortes,
      )
      if (l.primero === null || l.ultimo === null || l.segundos === null)
        return {
          ok: true,
          conectada: null,
          segundos: null,
          porcentaje: null,
          total: 0,
          cortes: [],
        }
      const conectada = l.segundos <= limite
      // el final de la ventana en el reloj del PLC
      const fin = new Date(l.ultimo.getTime() + l.segundos * 1000)
      const largo = (fin.getTime() - l.primero.getTime()) / 1000
      const perdido = l.segundosCortados + (conectada ? 0 : l.segundos)
      return {
        ok: true,
        conectada,
        segundos: l.segundos,
        porcentaje:
          largo > 0
            ? Math.max(0, Math.min(100, 100 - (perdido / largo) * 100))
            : null,
        total: l.totalCortes + (conectada ? 0 : 1),
        cortes: [
          ...(conectada
            ? []
            : [{ desde: l.ultimo, hasta: fin, enCurso: true }]),
          ...l.cortes.map((c) => ({ ...c, enCurso: false })),
        ],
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
