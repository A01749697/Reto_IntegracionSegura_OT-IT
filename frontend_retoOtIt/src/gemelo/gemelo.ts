// Junta las señales, la planta y los PLC, y los hace avanzar en el tiempo. No hay mandos.
//   - Simulación: los pistones son un PLC simulado que arranca y se detiene con la torreta
//     (verde = marcha, roja = paro) y el material de cada pieza es al azar.
//   - En vivo: los pistones siguen a TAB_PASO, el paso real del S7-1516, unos segundos
//     después (ver repeticion.ts y seguidor.ts). El material de cada pieza sale de los
//     contadores TAB_ALUMINIO / TAB_OTRAS; mientras no se sabe, la pieza se ve gris.
// La garra (S7-300) va aparte. En simulación trabaja sola cuando hay pieza en el depósito.
// En vivo solo repite lo que hace la real (ver garraReal.ts): si el S7-300 no trabaja, la
// garra se queda quieta y las piezas se apilan en el depósito. Cada estación se repite con
// su propio reloj: los datos del S7-300 nunca mueven los de los pistones.
import { ESTADOS_TORRETA, NODOS_EMPUJADOR } from './nodos'
import {
  avanzarPlanta,
  crearPlanta,
  despejarLinea,
  estaEmpacando,
  identificarEnLinea,
  limpiarDeposito,
  pintarAlmacen,
  type Planta,
  prepararDeposito,
  type Tipo,
  type Traza,
} from './planta'
import {
  apagarSalidas,
  avanzarPlc,
  crearPlc,
  reiniciarPlc,
  type Plc,
} from './plc'
import {
  crearRepeticion,
  pasoEn,
  recibirNodo,
  recibirPasos,
  valoresEn,
  type PuntoPaso,
  type Repeticion,
} from './repeticion'
import {
  crearVigiaGarra,
  GARRA_INACTIVA,
  hayDatosDeGarra,
  NODOS_GARRA,
  vigilarGarra,
  type VigiaGarra,
} from './garraReal'
import { avanzarSeguidor, crearSeguidor, type Seguidor } from './seguidor'
import { senalesIniciales, type Senales } from './senales'

export type Modo = 'vivo' | 'simulacion'

export type Gemelo = {
  lote: string // prefijo de las series que graba la marcadora (línea y fecha)
  senales: Senales
  planta: Planta
  plc: Plc
  modo: Modo
  velocidad: number
  acumulado: number
  reloj: number // segundos de tiempo real desde que se creó (no lo afecta la velocidad)
  porEntrar: Tipo[] // en vivo: materiales ya contados que aún no tienen pieza
  repeticion: Repeticion // S7-1516: el paso y el empujador
  repeticionGarra: Repeticion // S7-300, con su propio reloj
  seguidor: Seguidor
  vigiaGarra: VigiaGarra // en vivo, lo que va haciendo la garra real (S7-300)
}

// Lo que necesita la pantalla en cada refresco.
export type Instantanea = Senales & {
  empacando: boolean
  garraReal: boolean // en vivo, el S7-300 está mandando cambios (si no, la garra no se mueve)
  lote: string // prefijo de las series: línea y fecha
  trazas: Traza[] // las piezas marcadas más recientes
}

const PASO_FIJO = 1 / 120

export function crearGemelo(
  modo: Modo = 'vivo',
  azar: () => number = Math.random,
): Gemelo {
  const gemelo: Gemelo = {
    lote: loteDeHoy(),
    senales: senalesIniciales(),
    planta: crearPlanta(azar),
    plc: crearPlc(),
    modo,
    velocidad: 1,
    acumulado: 0,
    reloj: 0,
    porEntrar: [],
    repeticion: crearRepeticion(),
    repeticionGarra: crearRepeticion(),
    seguidor: crearSeguidor(),
    vigiaGarra: crearVigiaGarra(),
  }
  ponerModo(gemelo, modo)
  return gemelo
}

// Al cambiar de modo se empieza limpio: la linea vacia y la torreta en rojo.
export function ponerModo(gemelo: Gemelo, modo: Modo) {
  const { senales, planta, plc } = gemelo
  senales.marcha = false
  senales.material = ''
  senales.materialGarra = ''
  senales.pasoReal = null
  senales.paso = 0
  apagarSalidas(senales)
  reiniciarPlc(plc)
  gemelo.modo = modo
  planta.enVivo = modo === 'vivo'
  despejarLinea(planta)
  gemelo.porEntrar = []
  gemelo.repeticion = crearRepeticion()
  gemelo.repeticionGarra = crearRepeticion()
  gemelo.seguidor = crearSeguidor()
  gemelo.vigiaGarra = crearVigiaGarra()
  pintarAlmacen(planta, [])
  // la simulación arranca en verde; en vivo la torreta real solo prende las luces
  ponerTorreta(gemelo, modo === 'simulacion' ? ESTADOS_TORRETA.verde : null)
}

export function ponerVelocidad(gemelo: Gemelo, velocidad: number) {
  gemelo.velocidad = velocidad
}

// La torreta (valor de TAB_TORRETA): solo el verde es marcha. En simulación, cualquier otro
// detiene a los pistones (si hay una pieza a medio camino, la terminan); en vivo solo
// prende las luces.
export function ponerTorreta(gemelo: Gemelo, valor: number | null) {
  gemelo.senales.torreta = valor
  gemelo.senales.marcha = valor === ESTADOS_TORRETA.verde
}

// Los cambios de TAB_PASO que trajo la última consulta al historial.
export function recibirPasosReales(
  gemelo: Gemelo,
  puntos: readonly PuntoPaso[],
) {
  if (gemelo.modo !== 'vivo') return
  recibirPasos(gemelo.repeticion, puntos, gemelo.reloj)
}

const ES_DE_GARRA = new Set(Object.values(NODOS_GARRA).map((n) => n.nodo))

// Los cambios de otro nodo: las salidas del empujador se repiten junto con el paso; los de
// la garra, en la repetición del S7-300.
export function recibirNodoReal(
  gemelo: Gemelo,
  nodo: string,
  puntos: readonly PuntoPaso[],
) {
  if (gemelo.modo !== 'vivo') return
  const repeticion = ES_DE_GARRA.has(nodo)
    ? gemelo.repeticionGarra
    : gemelo.repeticion
  recibirNodo(repeticion, nodo, puntos, gemelo.reloj)
}

// En vivo: ¿el S7-300 está mandando cambios? Si no, la garra del gemelo se queda quieta.
export function garraEnVivo(gemelo: Gemelo) {
  const { ultimoCambio } = gemelo.repeticionGarra
  return (
    gemelo.modo === 'vivo' &&
    ultimoCambio !== null &&
    gemelo.reloj - ultimoCambio < GARRA_INACTIVA
  )
}

// El paso en que está la celda según la última lectura. Solo sirve mientras el historial
// todavía no dice nada: así el gemelo muestra dónde quedó aunque la celda no se mueva.
export function ponerPasoInicial(gemelo: Gemelo, paso: number | null) {
  if (gemelo.modo !== 'vivo' || paso === null) return
  if (gemelo.repeticion.paso === null && gemelo.repeticion.eventos.length === 0)
    gemelo.repeticion.paso = paso
}

// Las piezas que el S7-1516 contó desde la consulta anterior. Si ya hay una pieza gris en
// la línea, toma ese material; si no, lo toma la siguiente que salga del almacén.
export const MAXIMO_POR_ENTRAR = 6

export function meterPiezas(gemelo: Gemelo, tipos: readonly Tipo[]) {
  if (gemelo.modo !== 'vivo') return
  for (const tipo of tipos) {
    if (!identificarEnLinea(gemelo.planta, tipo)) gemelo.porEntrar.push(tipo)
  }
  gemelo.porEntrar = gemelo.porEntrar.slice(-MAXIMO_POR_ENTRAR)
  pintarAlmacen(gemelo.planta, gemelo.porEntrar)
}

const contarAlmacen = (planta: Planta) =>
  planta.piezas.filter((p) => p.estado === 'almacen').length

// El material de la pieza que está en proceso, si ya se sabe.
function materialEnProceso(planta: Planta): Tipo | null {
  const pieza = planta.ultimaSacada
  return pieza && pieza.conocida ? pieza.tipo : null
}

// Avanza con paso fijo para que la secuencia salga igual sin importar los cuadros por segundo.
export function avanzarGemelo(gemelo: Gemelo, segundos: number) {
  const { senales, planta, plc } = gemelo
  const vivo = gemelo.modo === 'vivo'
  gemelo.reloj += segundos
  // en vivo manda el ritmo real de la celda: la velocidad solo cuenta en simulación
  gemelo.acumulado = Math.min(
    gemelo.acumulado + segundos * (vivo ? 1 : gemelo.velocidad),
    0.5,
  )
  const objetivo = vivo ? pasoEn(gemelo.repeticion, gemelo.reloj) : null
  const valores = vivo ? valoresEn(gemelo.repeticion, gemelo.reloj) : {}
  // la garra va aparte: en vivo solo trabaja cuando la pinza real cierra (un trabajo); si
  // el S7-300 no hace nada, la del gemelo tampoco
  const valoresGarra = vivo
    ? valoresEn(gemelo.repeticionGarra, gemelo.reloj)
    : {}
  if (vivo && hayDatosDeGarra(valoresGarra))
    vigilarGarra(gemelo.vigiaGarra, valoresGarra, plc.garra.trabajos)
  plc.garra.porTrabajos = vivo
  // si el S7-300 dejó de mandar, los trabajos que quedaron ya son viejos
  if (vivo && !garraEnVivo(gemelo)) plc.garra.trabajos.length = 0
  const empujador = {
    ext: valores[NODOS_EMPUJADOR.ext.nodo],
    ret: valores[NODOS_EMPUJADOR.ret.nodo],
  }
  while (gemelo.acumulado >= PASO_FIJO) {
    if (vivo)
      avanzarSeguidor(
        gemelo.seguidor,
        objetivo,
        senales,
        materialEnProceso(planta),
        PASO_FIJO,
        empujador,
      )
    const enAlmacen = contarAlmacen(planta)
    if (vivo && plc.garra.porTrabajos) {
      limpiarDeposito(planta)
      const [siguiente] = plc.garra.trabajos
      if (plc.garra.estado === 'REPOSO' && siguiente)
        siguiente.material = prepararDeposito(planta, siguiente.material)
    }
    avanzarPlc(plc, senales, planta.carriles, PASO_FIJO, !vivo)
    avanzarPlanta(planta, senales, PASO_FIJO)
    // salió una pieza del almacén: si ya se había contado, se lleva ese material
    if (vivo && contarAlmacen(planta) < enAlmacen && gemelo.porEntrar.length) {
      gemelo.porEntrar = gemelo.porEntrar.slice(1)
      pintarAlmacen(planta, gemelo.porEntrar)
    }
    gemelo.acumulado -= PASO_FIJO
  }
}

export function tomarInstantanea(gemelo: Gemelo): Instantanea {
  return {
    ...gemelo.senales,
    empacando: estaEmpacando(gemelo.planta),
    garraReal: garraEnVivo(gemelo),
    lote: gemelo.lote,
    trazas: gemelo.planta.trazas.map((t) => ({ ...t })),
  }
}

// La serie como va grabada en la pieza: L3-251129-000123.
export const serieGrabada = (lote: string, serie: number) =>
  `${lote}-${String(serie).padStart(6, '0')}`

function loteDeHoy() {
  const hoy = new Date()
  const dos = (n: number) => String(n).padStart(2, '0')
  return `L3-${dos(hoy.getFullYear() % 100)}${dos(hoy.getMonth() + 1)}${dos(hoy.getDate())}`
}
