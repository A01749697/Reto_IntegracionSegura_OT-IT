// Es el único archivo que lee el historian (conexión del rol app_lectura, que solo puede SELECT).
// Las tablas son las de docker_retoOtIt/db/historian.sql: una por estación, con ts_pi, ts_plc, nodo y valor.
// Hacia el resto del panel cada fila se entrega como { plc, variable, valor, ts }:
//   plc = la estación (S7-300, S7-1500, S7-1200), variable = el nodo OPC UA,
//   valor = el texto convertido a número (True = 1, False = 0), ts = ts_plc.
// Las consultas usan el índice (nodo, ts_plc DESC) de cada tabla; por eso piden ts_plc no vacío.
import type { Pool } from 'pg'
import {
  PLCS_HISTORIAN,
  TABLAS_POR_PLC,
  type PlcHistorian,
} from '../configuracion/historian'

export type UltimaLectura = {
  plc: string
  variable: string
  valor: number
  ts: Date
}

export type PuntoHistorial = { ts: Date; valor: number }

export type FiltrosHistorial = {
  plc: PlcHistorian
  variable: string
  desde: Date
  hasta: Date
  limite: number
}

export type Historial = { puntos: PuntoHistorial[]; truncado: boolean }

// El historian guarda el valor como texto. Lo que no sea booleano ni número no se puede graficar.
export function valorNumerico(texto: string): number | null {
  const limpio = texto.trim()
  const minusculas = limpio.toLowerCase()
  if (minusculas === 'true') return 1
  if (minusculas === 'false') return 0
  if (limpio === '') return null
  const numero = Number(limpio)
  return Number.isFinite(numero) ? numero : null
}

type FilaUltima = {
  nodo: string
  valor: string
  ts_plc: Date
  segundos: string
}

// La fila más reciente de cada nodo de una tabla.
// Primero recorre los nodos distintos saltando por el índice (sin leer toda la tabla)
// y luego toma la fila más nueva de cada uno.
function consultaUltimas(tabla: string): string {
  return `WITH RECURSIVE nodos AS (
            (SELECT nodo FROM ${tabla} ORDER BY nodo LIMIT 1)
            UNION ALL
            SELECT (SELECT t.nodo FROM ${tabla} t WHERE t.nodo > n.nodo ORDER BY t.nodo LIMIT 1)
            FROM nodos n WHERE n.nodo IS NOT NULL
          )
          SELECT u.nodo, u.valor, u.ts_plc,
                 EXTRACT(EPOCH FROM (now() - u.ts_pi)) AS segundos
          FROM nodos n
          CROSS JOIN LATERAL (
            SELECT t.nodo, t.valor, t.ts_plc, t.ts_pi
            FROM ${tabla} t
            WHERE t.nodo = n.nodo AND t.ts_plc IS NOT NULL
            ORDER BY t.ts_plc DESC
            LIMIT 1
          ) u
          WHERE n.nodo IS NOT NULL`
}

async function ultimasFilas(
  pool: Pool,
): Promise<{ plc: PlcHistorian; fila: FilaUltima }[]> {
  const resultados = await Promise.all(
    PLCS_HISTORIAN.map(async (plc) => {
      const { rows } = await pool.query<FilaUltima>(
        consultaUltimas(TABLAS_POR_PLC[plc]),
      )
      return rows.map((fila) => ({ plc, fila }))
    }),
  )
  return resultados.flat()
}

// La lectura más reciente de cada nodo de cada estación. Los valores que no son número se omiten.
export async function obtenerUltimasLecturas(
  pool: Pool,
): Promise<UltimaLectura[]> {
  const lecturas: UltimaLectura[] = []
  for (const { plc, fila } of await ultimasFilas(pool)) {
    const valor = valorNumerico(fila.valor)
    if (valor === null) continue
    lecturas.push({ plc, variable: fila.nodo, valor, ts: fila.ts_plc })
  }
  return lecturas
}

// Las lecturas de un nodo entre dos fechas, de la más antigua a la más reciente.
// Si hay más puntos que el límite, se entregan los más recientes y se avisa con "truncado".
export async function obtenerHistorial(
  pool: Pool,
  filtros: FiltrosHistorial,
): Promise<Historial> {
  // Se pide uno más que el límite solo para saber si había más.
  const resultado = await pool.query<{ ts: Date; valor: string }>(
    `SELECT ts_plc AS ts, valor
     FROM ${TABLAS_POR_PLC[filtros.plc]}
     WHERE nodo = $1 AND ts_plc >= $2 AND ts_plc <= $3
     ORDER BY ts_plc DESC
     LIMIT $4`,
    [
      filtros.variable,
      filtros.desde.toISOString(),
      filtros.hasta.toISOString(),
      filtros.limite + 1,
    ],
  )
  const truncado = resultado.rows.length > filtros.limite
  const puntos: PuntoHistorial[] = []
  for (const fila of resultado.rows.slice(0, filtros.limite).reverse()) {
    const valor = valorNumerico(fila.valor)
    if (valor !== null) puntos.push({ ts: fila.ts, valor })
  }
  return { puntos, truncado }
}

export type EstadoVariable = {
  plc: string
  variable: string
  ts: Date
  segundosDesdeRecibida: number
}

// Por cada nodo, su lectura más reciente y hace cuánto la guardó el historian (ts_pi, reloj de la base).
export async function obtenerEstadoLecturas(
  pool: Pool,
): Promise<EstadoVariable[]> {
  return (await ultimasFilas(pool)).map(({ plc, fila }) => ({
    plc,
    variable: fila.nodo,
    ts: fila.ts_plc,
    segundosDesdeRecibida: Math.max(0, Math.round(Number(fila.segundos))),
  }))
}

export type ActividadCubeta = { inicio: Date; lecturas: number }

export type ActividadLecturas = {
  ahora: Date
  primera: Date | null
  cubetas: ActividadCubeta[]
}

type FilaReferencia = { ahora: Date; primera: Date | null }

const TODAS = Object.values(TABLAS_POR_PLC)

// Cuántas lecturas hubo en cada tramo de tiempo (por ts_plc), sumando las tres estaciones.
// Cada tramo dura "cubetaSegundos" y se piden los últimos "cantidad", contando el que está en curso.
// Solo regresa los tramos donde llegó algo; quien llama completa los vacíos.
export async function obtenerActividadLecturas(
  pool: Pool,
  cubetaSegundos: number,
  cantidad: number,
): Promise<ActividadLecturas> {
  const minimos = TODAS.map((t) => `(SELECT min(ts_plc) FROM ${t})`).join(', ')
  const referencia = await pool.query<FilaReferencia>(
    `SELECT now() AS ahora, LEAST(${minimos}) AS primera`,
  )
  const fila = referencia.rows[0]
  if (!fila) throw new Error('La base no devolvió la hora actual')
  const { ahora, primera } = fila

  const union = TODAS.map(
    (t) =>
      `SELECT ts_plc FROM ${t} WHERE ts_plc >= (SELECT desde FROM rango) AND ts_plc <= $3::timestamptz`,
  ).join(' UNION ALL ')

  // La hora de la base se pasa de vuelta para que las dos consultas hablen del mismo instante.
  const resultado = await pool.query<ActividadCubeta>(
    `WITH rango AS (
       SELECT to_timestamp(
         (floor(extract(epoch FROM $3::timestamptz) / $1::double precision) - $2::double precision + 1) * $1::double precision
       ) AS desde
     )
     SELECT to_timestamp(floor(extract(epoch FROM ts_plc) / $1::double precision) * $1::double precision) AS inicio,
            count(*)::int AS lecturas
     FROM (${union}) filas
     GROUP BY 1
     ORDER BY 1`,
    [cubetaSegundos, cantidad, ahora.toISOString()],
  )
  return { ahora, primera, cubetas: resultado.rows }
}

export type Serie = { puntos: PuntoHistorial[]; truncado: boolean }

// Todos los cambios de un nodo entre dos fechas, más el último de antes (para saber cómo
// estaba al empezar). Sin el tope de 1000 del historial: es para calcular, no para graficar.
export async function obtenerSerie(
  pool: Pool,
  plc: PlcHistorian,
  nodo: string,
  desde: Date,
  hasta: Date,
  limite: number,
  // con valor: a lo más un punto (el último) de cada tramo de estos segundos
  cadaSegundos?: number,
): Promise<Serie> {
  const tabla = TABLAS_POR_PLC[plc]
  const resultado = await pool.query<{
    ts: Date
    valor: string
    antes: boolean
  }>(
    `(SELECT ts_plc AS ts, valor, true AS antes FROM ${tabla}
       WHERE nodo = $1 AND ts_plc < $2 ORDER BY ts_plc DESC LIMIT 1)
     UNION ALL
     ${
       cadaSegundos === undefined
         ? `(SELECT ts_plc AS ts, valor, false AS antes FROM ${tabla}
       WHERE nodo = $1 AND ts_plc >= $2 AND ts_plc <= $3 ORDER BY ts_plc LIMIT $4)`
         : `(SELECT max(ts_plc) AS ts, '1'::text AS valor, false AS antes FROM ${tabla}
       WHERE nodo = $1 AND ts_plc >= $2 AND ts_plc <= $3
       GROUP BY floor(extract(epoch FROM ts_plc) / $5::double precision)
       ORDER BY 1 LIMIT $4)`
     }`,
    [
      nodo,
      desde.toISOString(),
      hasta.toISOString(),
      limite,
      ...(cadaSegundos === undefined ? [] : [cadaSegundos]),
    ],
  )
  const puntos: PuntoHistorial[] = []
  for (const fila of resultado.rows) {
    const valor = valorNumerico(fila.valor)
    if (valor !== null) puntos.push({ ts: fila.ts, valor })
  }
  puntos.sort((a, b) => a.ts.getTime() - b.ts.getTime())
  const enVentana = resultado.rows.filter((f) => !f.antes).length
  return { puntos, truncado: enVentana >= limite }
}

export type Corte = { desde: Date; hasta: Date }

export type Latidos = {
  primero: Date | null // el primero de la ventana (o su inicio, si ya venía latiendo)
  ultimo: Date | null
  segundos: number | null // hace cuánto se guardó el último (reloj de la base)
  cortes: Corte[] // los más recientes
  totalCortes: number
  segundosCortados: number
}

// Los huecos entre latidos desde una fecha: cada uno de más de `limite` segundos es un corte.
export async function obtenerLatidos(
  pool: Pool,
  plc: PlcHistorian,
  nodo: string,
  desde: Date,
  limite: number,
  maximo: number,
): Promise<Latidos> {
  const tabla = TABLAS_POR_PLC[plc]
  // incluye el último latido antes de la ventana, recortado a su inicio
  const latidos = `
    SELECT GREATEST(ts_plc, $2::timestamptz) AS t FROM (
      (SELECT ts_plc FROM ${tabla} WHERE nodo = $1 AND ts_plc < $2::timestamptz
       ORDER BY ts_plc DESC LIMIT 1)
      UNION ALL
      SELECT ts_plc FROM ${tabla} WHERE nodo = $1 AND ts_plc >= $2::timestamptz
    ) x`
  const parametros = [nodo, desde.toISOString()]
  const [extremos, huecos] = await Promise.all([
    pool.query<{
      primero: Date | null
      ultimo: Date | null
      segundos: string | null
    }>(
      `WITH latidos AS (${latidos})
       SELECT min(t) AS primero, max(t) AS ultimo,
         (SELECT extract(epoch FROM now() - ts_pi) FROM ${tabla}
          WHERE nodo = $1 AND ts_plc IS NOT NULL
          ORDER BY ts_plc DESC LIMIT 1) AS segundos
       FROM latidos`,
      parametros,
    ),
    pool.query<{ desde: Date; hasta: Date; total: string; cortado: string }>(
      `WITH latidos AS (${latidos}),
       pares AS (SELECT lag(t) OVER (ORDER BY t) AS desde, t AS hasta FROM latidos)
       SELECT desde, hasta, count(*) OVER () AS total,
         sum(extract(epoch FROM hasta - desde)) OVER () AS cortado
       FROM pares WHERE hasta - desde > make_interval(secs => $3::double precision)
       ORDER BY hasta DESC LIMIT $4`,
      [...parametros, limite, maximo],
    ),
  ])
  const e = extremos.rows[0]
  return {
    primero: e?.primero ?? null,
    ultimo: e?.ultimo ?? null,
    segundos:
      e?.segundos == null ? null : Math.max(0, Math.round(Number(e.segundos))),
    cortes: huecos.rows.map((f) => ({ desde: f.desde, hasta: f.hasta })),
    totalCortes: Number(huecos.rows[0]?.total ?? 0),
    segundosCortados: Number(huecos.rows[0]?.cortado ?? 0),
  }
}

export type Cambio = { nodo: string; ts: Date; valor: number }

// Los cambios de varios nodos desde una fecha (incluida), del más viejo al más nuevo.
// Usa el índice (nodo, ts_plc) de la tabla: nunca recorre la tabla completa.
export async function obtenerCambios(
  pool: Pool,
  plc: PlcHistorian,
  nodos: string[],
  desde: Date,
  limite: number,
): Promise<{ cambios: Cambio[]; truncado: boolean }> {
  const resultado = await pool.query<{ nodo: string; ts: Date; valor: string }>(
    `SELECT nodo, ts_plc AS ts, valor
     FROM ${TABLAS_POR_PLC[plc]}
     WHERE nodo = ANY($1::text[]) AND ts_plc >= $2
     ORDER BY ts_plc, nodo
     LIMIT $3`,
    [nodos, desde.toISOString(), limite + 1],
  )
  const cambios: Cambio[] = []
  for (const fila of resultado.rows.slice(0, limite)) {
    const valor = valorNumerico(fila.valor)
    if (valor !== null) cambios.push({ nodo: fila.nodo, ts: fila.ts, valor })
  }
  return { cambios, truncado: resultado.rows.length > limite }
}
