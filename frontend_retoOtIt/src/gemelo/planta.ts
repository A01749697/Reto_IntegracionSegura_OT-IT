// La parte física de la celda: mueve cilindros, carro, piezas y cajas según las salidas de los PLC
// y deja en las señales lo que verían los sensores. No dibuja nada.
// No hay banda: la pieza baja sola por la guía inclinada, se detiene en el tope del marcado
// y, cuando el tope baja, cae al depósito donde la toma la garra.
import {
  ACELERACION_GUIA,
  alturaCarril,
  BANDA,
  CAJA_Y,
  CAJAS,
  CAJAS_POR_TARIMA,
  CARRERA,
  CARRILES,
  ESCALA,
  lugarEnTarima,
  GUIA_X0,
  GUIA_X1,
  PARADAS_CARRO,
  enFila,
  lugarEnCaja,
  MANIPULADOR,
  PIEZAS_POR_CAJA,
  PIEZAS_POR_CARRIL,
  SOLTAR_CADA,
  RAMPA,
  SURTIDOR,
  TARIMA,
  TOTAL_PIEZAS,
  VELOCIDAD_MAXIMA_GUIA,
  X_ALMACEN,
  X_IDENTIFICACION,
  X_MARCADO,
  X_TOMA,
  X_TOPE,
  Y_PIEZA,
  Y_PIEZA_TOMA,
  SOBRE_RAMPA,
  Y_PIEZA_BANDA,
  Y_PINZA_ARRIBA,
  yPiezaEn,
  Z_LINEA,
  type P3,
} from './medidas'
import type { Senales } from './senales'

export type Tipo = 'al' | 'pl'

export type Pieza = {
  tipo: Tipo
  estado:
    | 'almacen'
    | 'linea'
    | 'pinza'
    | 'carril'
    | 'banda'
    | 'empaque' // en la pinza del pick & place
    | 'caja'
  fila: number // lugar en el almacen; 0 es la de abajo
  x: number
  y: number
  z: number
  v: number
  vy: number
  giro: number
  carril: number
  lugar: number // en el carril: 0 es la de hasta abajo
  caja: number
  destino: P3 // lugar dentro de su caja
  marcada: boolean
  sello: Tipo | null // qué programa de marcado le tocó (uno por número de parte)
  conocida: boolean // en vivo: ya se sabe su material (si no, se ve gris)
  serie: number | null // número de serie que le grabó la marcadora
}

// Lo que se sabe de cada pieza marcada, para la trazabilidad: su serie, qué es, qué programa
// la marcó, a qué canaleta fue y en qué contenedor quedó.
export type Traza = {
  serie: number
  tipo: Tipo
  conocida: boolean
  sello: Tipo
  carril: number | null // 1 a 4
  contenedor: number | null // consecutivo del contenedor de su número de parte
}

// Contenedor KLT en la mesa de empaque: se llena con 4 piezas, se le pone la tapa y espera
// a que el surtidor se lo lleve; en su lugar aparece uno vacío.
export type Caja = {
  tipo: Tipo
  piezas: number
  estado: 'llenando' | 'cerrando' | 'lista' | 'cargada' | 'entra'
  t: number
  escala: number
  cierre: number // 0 = sin tapa, 1 = tapado
}

// El surtidor: espera viendo la línea; cuando hay un contenedor tapado va por él, lo lleva a
// la tarima, lo acomoda y regresa. Siempre por los mismos puntos, para no atravesar nada.
export type Empacador = {
  estado: 'espera' | 'va' | 'toma' | 'lleva' | 'deja' | 'regresa'
  t: number
  caja: number // el contenedor que está atendiendo
  x: number
  z: number
  giro: number // hacia dónde ve (0 = +z)
  anda: boolean
  pasos: number // distancia caminada, para mover las piernas
}

// Un carril de la rampa: las piezas bajan y se forman una tras otra contra el tope de
// escape. Cuando hay PIEZAS_POR_CARRIL, el tope las suelta a la banda de una en una: baja,
// pasa la de adelante y sube antes de que llegue la siguiente.
export type Carril = {
  piezas: number
  lleno: number // segundos que lleva lleno y formado
  soltando: boolean
  t: number // segundos desde que soltó la última
  abre: boolean // el tope de escape está bajando para soltar
  compuerta: number // 0 = tope arriba (detiene), 1 = abajo (deja pasar)
}

// Pick & place del empaque: toma la pieza que llega al final de la banda, la sube, la lleva
// sobre su lugar en el contenedor, la baja y la suelta; luego regresa a su casa.
export type Manipulador = {
  estado:
    | 'espera'
    | 'baja'
    | 'toma'
    | 'sube'
    | 'lleva'
    | 'deja'
    | 'suelta'
    | 'regresa'
  x: number
  y: number
  z: number
  pinza: number // 0 = abierta, 1 = cerrada
  pieza: Pieza | null
}

export type Planta = {
  // 0 = atras, 1 = afuera. El tope (T) esta afuera, deteniendo piezas, hasta que yT lo baja.
  extension: { A: number; B: number; C: number; Z: number; T: number }
  carro: { x: number; pinza: number; lleva: Pieza | null }
  piezas: Pieza[]
  carriles: Carril[]
  cajas: Caja[]
  tarima: Tipo[] // cajas ya apiladas
  caida: number // la pila del almacen baja suave despues de alimentar
  alimentaba: boolean
  // en vivo el material de una pieza no se sabe hasta que lo cuenta el S7-1516
  enVivo: boolean
  ultimaSacada: Pieza | null // la pieza que está en proceso en los pistones
  manipulador: Manipulador
  empacador: Empacador
  consecutivo: number // última serie grabada
  trazas: Traza[] // las piezas marcadas más recientes, la más nueva primero
  contenedores: [number, number] // contenedores KLT completados de cada número de parte
  lecturas: number // veces que el lector verificó una marca (para el foco del lector)
  azar: () => number
}

export const TRAZAS_GUARDADAS = 8

const ORDEN_INICIAL: Tipo[] = [
  'al',
  'pl',
  'pl',
  'al',
  'pl',
  'al',
  'al',
  'pl',
  'al',
  'pl',
  'pl',
  'al',
]

const carrilVacio = (): Carril => ({
  piezas: 0,
  lleno: 0,
  soltando: false,
  t: 0,
  abre: false,
  compuerta: 0,
})

export function hacia(valor: number, objetivo: number, paso: number): number {
  return valor < objetivo
    ? Math.min(objetivo, valor + paso)
    : Math.max(objetivo, valor - paso)
}

function cajaVacia(tipo: Tipo): Caja {
  return {
    tipo,
    piezas: 0,
    estado: 'llenando',
    t: 0,
    escala: 1,
    cierre: 0,
  }
}

export function crearPlanta(azar: () => number = Math.random): Planta {
  const piezas: Pieza[] = []
  for (let i = 0; i < TOTAL_PIEZAS; i++) {
    piezas.push({
      tipo: ORDEN_INICIAL[i % ORDEN_INICIAL.length],
      estado: 'almacen',
      fila: i,
      x: X_ALMACEN,
      y: 0,
      z: Z_LINEA,
      v: 0,
      vy: 0,
      giro: 0,
      carril: 0,
      lugar: 0,
      caja: -1,
      destino: [0, 0, 0],
      marcada: false,
      sello: null,
      conocida: true,
      serie: null,
    })
  }
  return {
    extension: { A: 0, B: 0, C: 0, Z: 0, T: 1 },
    carro: { x: X_TOMA, pinza: 0, lleva: null },
    piezas,
    carriles: CARRILES.map(() => carrilVacio()),
    manipulador: {
      estado: 'espera',
      x: MANIPULADOR.casa.x,
      y: MANIPULADOR.arriba,
      z: MANIPULADOR.casa.z,
      pinza: 0,
      pieza: null,
    },
    empacador: {
      estado: 'espera',
      t: 0,
      caja: 0,
      x: SURTIDOR.casa.x,
      z: SURTIDOR.casa.z,
      giro: -Math.PI / 2,
      anda: false,
      pasos: 0,
    },
    consecutivo: 0,
    trazas: [],
    contenedores: [0, 0],
    lecturas: 0,
    cajas: [cajaVacia('al'), cajaVacia('pl')],
    tarima: [],
    caida: 0,
    alimentaba: false,
    enVivo: false,
    ultimaSacada: null,
    azar,
  }
}

const enAlmacen = (planta: Planta) =>
  planta.piezas.filter((p) => p.estado === 'almacen')

// la pieza vuelve al final de la fila del almacen, con un material al azar
function reciclar(planta: Planta, pieza: Pieza) {
  pieza.serie = null
  pieza.estado = 'almacen'
  pieza.fila = Math.max(0, enAlmacen(planta).length - 1)
  pieza.giro = 0
  pieza.caja = -1
  pieza.marcada = false
  pieza.sello = null
  pieza.tipo = planta.azar() < 0.5 ? 'al' : 'pl'
  pieza.conocida = !planta.enVivo
}

// En vivo: las piezas de abajo del almacén toman, en orden, los materiales que el S7-1516
// ya contó; las demás quedan grises porque todavía no se sabe qué son.
// Las piezas que ya cayeron al depósito, la de hasta abajo primero. Si la garra no las
// toma, se van apilando: cada una queda sobre la anterior.
export const MAXIMO_EN_DEPOSITO = 4
const ALTO_PIEZA = 0.0485
const enDeposito = (planta: Planta) =>
  planta.piezas
    .filter((p) => p.estado === 'linea' && p.x >= GUIA_X1 + 0.02)
    .sort((a, b) => a.y - b.y)

// En vivo, la garra real puede tomar piezas que el gemelo no vio llegar (las ponen a mano
// o los pistones van desfasados). Antes de que la garra del gemelo baje, en el depósito
// queda una pieza: la que ya estaba o una de lo alto del almacén (la parte de la pila que
// no se ve). Es la misma pieza de la estación de marcado, así que su material es el que
// dijo el S7-1516; el que vio la garra solo se usa si no se sabe. Regresa el material.
export function prepararDeposito(planta: Planta, visto: Tipo): Tipo {
  const [ya] = enDeposito(planta)
  const referencia = ya?.conocida ? ya : planta.ultimaSacada
  const tipo = referencia?.conocida ? referencia.tipo : visto
  if (ya) {
    Object.assign(ya, { tipo, conocida: true })
    return tipo
  }
  const pila = enAlmacen(planta)
  if (pila.length === 0) return tipo
  const pieza = pila.reduce((a, b) => (b.fila > a.fila ? b : a))
  Object.assign(pieza, {
    estado: 'linea',
    tipo,
    conocida: true,
    marcada: false,
    sello: null,
    x: X_TOMA,
    y: Y_PIEZA_TOMA,
    z: Z_LINEA,
    v: 0,
    vy: 0,
    giro: 0,
  })
  return tipo
}

// En vivo, si la garra no trabaja, las piezas se apilan en el depósito; de más de
// MAXIMO_EN_DEPOSITO, las de arriba las retira el operador.
export function limpiarDeposito(planta: Planta) {
  const piezas = enDeposito(planta)
  for (const p of piezas.slice(MAXIMO_EN_DEPOSITO)) reciclar(planta, p)
}

export function pintarAlmacen(planta: Planta, tipos: readonly Tipo[]) {
  const fila = enAlmacen(planta).sort((a, b) => a.fila - b.fila)
  fila.forEach((pieza, i) => {
    if (i < tipos.length) {
      pieza.tipo = tipos[i]
      pieza.conocida = true
    } else pieza.conocida = !planta.enVivo
  })
}

// En vivo: llegó el material de la pieza que ya está en proceso.
export function identificarEnLinea(planta: Planta, tipo: Tipo): boolean {
  const pieza = planta.ultimaSacada
  if (!pieza || pieza.conocida || pieza.estado === 'almacen') return false
  pieza.tipo = tipo
  pieza.conocida = true
  anotar(planta, pieza, { tipo, conocida: true })
  return true
}

function sacarDelAlmacen(planta: Planta) {
  const fila = enAlmacen(planta)
  if (fila.length === 0) return
  const pieza = fila.reduce((a, b) => (a.fila < b.fila ? a : b))
  for (const otra of fila) otra.fila--
  Object.assign(pieza, {
    estado: 'linea',
    x: X_ALMACEN,
    y: Y_PIEZA,
    z: Z_LINEA,
    v: 0,
    vy: 0,
    giro: 0,
  })
  planta.ultimaSacada = pieza
  planta.caida = 1
}

export const alturaPinza = (planta: Planta) =>
  Y_PINZA_ARRIBA - planta.extension.Z * CARRERA.Z

function moverPinza(planta: Planta) {
  const { carro } = planta
  const altura = alturaPinza(planta)
  if (carro.lleva) {
    const pieza = carro.lleva
    pieza.x = carro.x
    pieza.y = altura
    pieza.z = Z_LINEA
    if (carro.pinza < 0.5) {
      // la pinza suelta
      carro.lleva = null
      if (Math.abs(pieza.x - X_TOMA) < 0.04) {
        pieza.estado = 'linea'
        pieza.v = 0
        pieza.vy = 0
      } else {
        let cercano = 0
        CARRILES.forEach((x, i) => {
          if (Math.abs(x - pieza.x) < Math.abs(CARRILES[cercano] - pieza.x))
            cercano = i
        })
        pieza.estado = 'carril'
        pieza.carril = cercano
        pieza.lugar = planta.carriles[cercano].piezas++
        anotar(planta, pieza, { carril: cercano + 1 })
        pieza.x = CARRILES[cercano]
        pieza.v = 0.12
      }
    }
  } else if (carro.pinza > 0.9) {
    const pieza = planta.piezas.find(
      (p) =>
        p.estado === 'linea' &&
        Math.abs(p.x - carro.x) < 0.02 &&
        Math.abs(p.y - altura) < 0.02,
    )
    if (pieza) {
      pieza.estado = 'pinza'
      carro.lleva = pieza
    }
  }
}

// Un carril lleno espera un momento formado y suelta sus piezas a la banda de una en una,
// cuando abajo no viene otra pieza.
function moverCarriles(planta: Planta, dt: number) {
  planta.carriles.forEach((carril, indice) => {
    const suyas = planta.piezas
      .filter((p) => p.estado === 'carril' && p.carril === indice)
      .sort((a, b) => a.lugar - b.lugar)
    if (!carril.soltando) {
      const formado =
        carril.piezas >= PIEZAS_POR_CARRIL &&
        suyas.length >= PIEZAS_POR_CARRIL &&
        suyas.every((p) => p.v === 0)
      carril.lleno = formado ? carril.lleno + dt : 0
      if (carril.lleno >= 1) {
        carril.soltando = true
        carril.t = SOLTAR_CADA
      }
      return
    }
    carril.t += dt
    const abajo = suyas[0]
    if (!abajo) {
      if (carril.compuerta === 0)
        Object.assign(carril, { soltando: false, lleno: 0 })
      return
    }
    const libre = !planta.piezas.some(
      (p) => p.estado === 'banda' && Math.abs(p.x - CARRILES[indice]) < 0.065,
    )
    if (carril.t >= SOLTAR_CADA && abajo.v === 0 && libre) carril.abre = true
    if (!carril.abre || carril.compuerta < 1) return
    // el tope ya bajó: pasa la de adelante y las demás se recorren hasta el tope
    abajo.estado = 'banda'
    abajo.vy = 0
    for (const p of suyas.slice(1)) p.lugar--
    carril.piezas--
    carril.t = 0
    carril.abre = false
  })
}

// El tope de escape de cada carril: baja para soltar y sube en cuanto pasa la pieza.
function moverTopes(planta: Planta, dt: number) {
  for (const carril of planta.carriles) {
    const abierto = carril.abre || (carril.soltando && carril.t < 0.12)
    carril.compuerta = hacia(carril.compuerta, abierto ? 1 : 0, dt / 0.06)
  }
}

// La banda lleva las piezas hasta el tope del final; ahí las toma el pick & place. Si el
// contenedor no está listo, la pieza espera y las de atrás se juntan.
function moverEnBanda(planta: Planta, dt: number) {
  const enBanda = planta.piezas
    .filter((p) => p.estado === 'banda')
    .sort((a, b) => b.x - a.x)
  let delante = Infinity
  for (const p of enBanda) {
    if (p.z < RAMPA.z1) {
      // termina de salir del carril
      p.z = Math.min(RAMPA.z1, p.z + 0.45 * dt)
      p.y = alturaCarril(p.z) + SOBRE_RAMPA
    } else {
      p.z = hacia(p.z, BANDA.z, dt * 0.4)
      p.vy -= 5 * dt
      p.y = Math.max(Y_PIEZA_BANDA, p.y + p.vy * dt)
    }
    p.giro = hacia(p.giro, 0, dt * 4)
    const sobre = p.y <= Y_PIEZA_BANDA + 0.001 && Math.abs(p.z - BANDA.z) < 0.01
    if (sobre) {
      p.vy = 0
      p.x = Math.min(p.x + BANDA.velocidad * dt, delante - 0.058, BANDA.x1)
    }
    delante = Math.min(delante, p.x)
  }
}

// La pieza que espera al final de la banda (si su contenedor la puede recibir).
function porEmpacar(planta: Planta) {
  return planta.piezas.find((p) => {
    if (p.estado !== 'banda' || p.x < BANDA.x1 - 0.0005) return false
    if (p.y > Y_PIEZA_BANDA + 0.001) return false
    const caja = planta.cajas[p.tipo === 'al' ? 0 : 1]
    return caja.estado === 'llenando' && caja.piezas < PIEZAS_POR_CAJA
  })
}

function moverManipulador(planta: Planta, dt: number) {
  const m = planta.manipulador
  const { velocidad, vertical, arriba, casa } = MANIPULADOR
  const p = m.pieza
  const pinza = dt / MANIPULADOR.pinza
  switch (m.estado) {
    case 'espera': {
      m.pinza = hacia(m.pinza, 0, pinza)
      const lista = porEmpacar(planta)
      if (lista) {
        m.pieza = lista
        m.estado = 'baja'
      }
      break
    }
    case 'baja':
      if (!p || p.estado !== 'banda') {
        m.estado = 'regresa'
        m.pieza = null
        break
      }
      m.y = hacia(m.y, Y_PIEZA_BANDA, vertical * dt)
      if (m.y === Y_PIEZA_BANDA) m.estado = 'toma'
      break
    case 'toma': {
      if (!p || p.estado !== 'banda') {
        m.estado = 'regresa'
        m.pieza = null
        break
      }
      m.pinza = hacia(m.pinza, 1, pinza)
      if (m.pinza < 1) break
      // ya la tiene: le aparta su lugar en el contenedor
      const indice = p.tipo === 'al' ? 0 : 1
      const lugar = planta.cajas[indice].piezas++
      p.caja = indice
      p.destino = lugarEnCaja(lugar)
      p.estado = 'empaque'
      anotar(planta, p, { contenedor: planta.contenedores[indice] + 1 })
      m.estado = 'sube'
      break
    }
    case 'sube':
      m.y = hacia(m.y, arriba, vertical * dt)
      if (m.y === arriba) m.estado = 'lleva'
      break
    case 'lleva': {
      if (!p) break
      const x = CAJAS[p.caja].x + p.destino[0]
      const z = CAJAS[p.caja].z + p.destino[2]
      m.x = hacia(m.x, x, velocidad * dt)
      m.z = hacia(m.z, z, velocidad * dt)
      if (m.x === x && m.z === z) m.estado = 'deja'
      break
    }
    case 'deja': {
      if (!p) break
      const y = CAJA_Y + p.destino[1]
      m.y = hacia(m.y, y, vertical * dt)
      if (m.y === y) m.estado = 'suelta'
      break
    }
    case 'suelta':
      m.pinza = hacia(m.pinza, 0, pinza)
      if (m.pinza > 0) break
      if (p) p.estado = 'caja'
      m.pieza = null
      m.estado = 'regresa'
      break
    case 'regresa':
      m.pinza = hacia(m.pinza, 0, pinza)
      if (m.y < arriba) {
        m.y = hacia(m.y, arriba, vertical * dt)
        break
      }
      m.x = hacia(m.x, casa.x, velocidad * dt)
      m.z = hacia(m.z, casa.z, velocidad * dt)
      if (m.x === casa.x && m.z === casa.z) m.estado = 'espera'
      break
  }
  // la pieza va en la pinza
  if (m.pieza?.estado === 'empaque') {
    m.pieza.x = m.x
    m.pieza.y = m.y
    m.pieza.z = m.z
    m.pieza.giro = 0
  }
}

// Trazabilidad: la marcadora le graba a la pieza el siguiente número de serie.
function grabarSerie(planta: Planta, p: Pieza) {
  p.serie = ++planta.consecutivo
  planta.lecturas++
  planta.trazas.unshift({
    serie: p.serie,
    tipo: p.tipo,
    conocida: p.conocida,
    sello: p.sello ?? p.tipo,
    carril: null,
    contenedor: null,
  })
  planta.trazas.length = Math.min(planta.trazas.length, TRAZAS_GUARDADAS)
}

// Lo que va pasando con una pieza ya marcada (su canaleta, su contenedor, su material).
function anotar(planta: Planta, p: Pieza, cambios: Partial<Traza>) {
  if (p.serie === null) return
  const traza = planta.trazas.find((t) => t.serie === p.serie)
  if (traza) Object.assign(traza, cambios)
}

// Contenedores: se llenan, se tapan y esperan al surtidor. El que se lleva lo mueve él.
function moverCajas(planta: Planta, dt: number) {
  for (const caja of planta.cajas) {
    caja.t += dt
    if (caja.estado === 'llenando') {
      const indice = planta.cajas.indexOf(caja)
      const suyas = planta.piezas.filter((p) => p.caja === indice)
      if (
        caja.piezas >= PIEZAS_POR_CAJA &&
        suyas.every((p) => p.estado === 'caja')
      ) {
        caja.estado = 'cerrando'
        caja.t = 0
      }
    } else if (caja.estado === 'cerrando') {
      caja.cierre = Math.min(1, caja.t / 0.6)
      if (caja.t > 0.75) {
        caja.estado = 'lista'
        caja.t = 0
      }
    } else if (caja.estado === 'entra') {
      caja.escala = Math.min(1, caja.t / 0.3)
      if (caja.t > 0.35) {
        caja.escala = 1
        caja.estado = 'llenando'
      }
    }
  }
}

const vuelta = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

function girar(e: Empacador, hacia: number, dt: number) {
  const diferencia = vuelta(hacia - e.giro)
  e.giro += Math.sign(diferencia) * Math.min(Math.abs(diferencia), dt * 5)
}

// Camina en línea recta hacia el punto; dice si ya llegó.
function caminar(e: Empacador, x: number, z: number, dt: number) {
  const dx = x - e.x
  const dz = z - e.z
  const distancia = Math.hypot(dx, dz)
  if (distancia < 0.004) {
    e.x = x
    e.z = z
    e.anda = false
    return true
  }
  const paso = Math.min(distancia, SURTIDOR.velocidad * dt)
  e.x += (dx / distancia) * paso
  e.z += (dz / distancia) * paso
  e.pasos += paso
  e.anda = true
  girar(e, Math.atan2(dx, dz), dt)
  return false
}

// El contenedor que el surtidor dejó en la tarima: cuenta, y en la mesa aparece uno vacío.
function entregar(planta: Planta, s: Senales, indice: number) {
  const caja = planta.cajas[indice]
  planta.tarima.push(caja.tipo)
  planta.contenedores[indice]++
  if (caja.tipo === 'al') s.cajasAl++
  else s.cajasPl++
  for (const p of planta.piezas) if (p.caja === indice) reciclar(planta, p)
  Object.assign(caja, cajaVacia(caja.tipo), { estado: 'entra', escala: 0 })
}

function moverEmpacador(planta: Planta, s: Senales, dt: number) {
  const e = planta.empacador
  const ir = (estado: Empacador['estado']) => {
    e.estado = estado
    e.t = 0
  }
  e.t += dt
  const caja = planta.cajas[e.caja]
  switch (e.estado) {
    case 'espera': {
      e.anda = false
      girar(e, -Math.PI / 2, dt)
      const lista = planta.cajas.findIndex((c) => c.estado === 'lista')
      if (lista >= 0) {
        e.caja = lista
        ir('va')
      }
      break
    }
    case 'va':
      // la máquina se dibuja a ESCALA: el contenedor queda en z * ESCALA del mundo
      if (caminar(e, SURTIDOR.tomarX, CAJAS[e.caja].z * ESCALA, dt)) ir('toma')
      break
    case 'toma': // se agacha, toma el contenedor y lo levanta
      girar(e, -Math.PI / 2, dt)
      if (e.t > 0.55 && caja.estado === 'lista') caja.estado = 'cargada'
      if (e.t > 1) {
        // si la tarima ya se llenó, el montacargas la cambió por una vacía
        if (planta.tarima.length >= CAJAS_POR_TARIMA) planta.tarima = []
        ir('lleva')
      }
      break
    case 'lleva': {
      // frente a la columna donde va este contenedor
      const lugar = lugarEnTarima(planta.tarima.length)
      if (caminar(e, TARIMA.x + lugar.x, SURTIDOR.dejarZ, dt)) ir('deja')
      break
    }
    case 'deja': // lo acomoda en la tarima
      girar(e, 0, dt)
      if (e.t > 0.7 && caja.estado === 'cargada') entregar(planta, s, e.caja)
      if (e.t > 1) ir('regresa')
      break
    case 'regresa':
      if (caminar(e, SURTIDOR.casa.x, SURTIDOR.casa.z, dt)) ir('espera')
      break
  }
}

// Una pieza suelta en la linea: en la parte plana solo se mueve si la empuja el alimentador;
// en la pendiente baja sola hasta el tope o, si el tope esta abajo, hasta caer al deposito.
// piso: dónde queda el centro de la pieza al caer al depósito (sobre las que ya están)
function moverEnLinea(
  p: Pieza,
  caraAlimentador: number,
  topeArriba: boolean,
  sujeta: boolean,
  dt: number,
  piso = Y_PIEZA_TOMA,
) {
  if (p.x - 0.025 < caraAlimentador) p.x = caraAlimentador + 0.025

  if (p.x < GUIA_X1 + 0.02) {
    // sobre la guia
    const enMarcado = Math.abs(p.x - X_MARCADO) < 0.03
    if (p.x <= GUIA_X0 + 0.005 || (sujeta && enMarcado)) p.v = 0
    else p.v = Math.min(VELOCIDAD_MAXIMA_GUIA, p.v + ACELERACION_GUIA * dt)
    p.x += p.v * dt
    const frente = X_TOPE - 0.029 // donde queda la pieza recargada en el tope
    // solo detiene a la pieza que llega; la que ya paso por encima sigue su camino
    if (topeArriba && p.x > frente && p.x < frente + 0.012) {
      p.x = frente
      p.v = 0
    }
    p.y = yPiezaEn(p.x)
    p.vy = 0
    return
  }

  // cae al deposito; el fondo tiene una ligera pendiente y la pieza resbala
  // hasta recargarse en la pared, justo debajo de la garra (o sobre la que ya está ahí)
  p.vy -= 5 * dt
  p.y = Math.max(piso, p.y + p.vy * dt)
  if (p.y <= piso) {
    p.vy = 0
    p.v = Math.max(p.v * 0.98, 0.08)
  }
  p.x = Math.min(X_TOMA, p.x + p.v * dt)
  if (p.x >= X_TOMA) p.v = 0
}

export function avanzarPlanta(planta: Planta, s: Senales, dt: number) {
  const { extension, carro } = planta
  extension.A = hacia(extension.A, s.yA ? 1 : 0, dt / 0.45)
  extension.B = hacia(extension.B, s.yB ? 1 : 0, dt / 0.22)
  extension.C = hacia(extension.C, s.yC ? 1 : 0, dt / (s.yC ? 0.2 : 0.3))
  extension.Z = hacia(extension.Z, s.yZ ? 1 : 0, dt / 0.38)
  extension.T = hacia(extension.T, s.yT ? 0 : 1, dt / 0.12)
  carro.pinza = hacia(carro.pinza, s.yG ? 1 : 0, dt / 0.15)
  const objetivoX = PARADAS_CARRO[s.posX] ?? X_TOMA
  carro.x = hacia(carro.x, objetivoX, 0.6 * dt)

  if (s.yA && !planta.alimentaba) sacarDelAlmacen(planta)
  planta.alimentaba = s.yA
  if (extension.A < 0.15) planta.caida = hacia(planta.caida, 0, dt * 7)

  moverPinza(planta)

  const caraAlimentador = -0.7 + extension.A * CARRERA.A
  const topeArriba = extension.T > 0.5
  const sujeta = extension.B > 0.5
  let sc1 = false
  let si1 = false
  let sc2 = false
  let ls4 = false
  let si3 = false
  // en el depósito cada pieza cae sobre la de abajo
  const pisos = new Map(
    enDeposito(planta).map((p, i) => [p, Y_PIEZA_TOMA + i * ALTO_PIEZA]),
  )
  for (const p of planta.piezas) {
    if (p.estado === 'linea') {
      moverEnLinea(p, caraAlimentador, topeArriba, sujeta, dt, pisos.get(p))
      if (Math.abs(p.x - X_IDENTIFICACION) < 0.03) {
        sc1 = true
        if (p.tipo === 'al') si1 = true
      }
      if (p.x > X_MARCADO - 0.004 && p.x < X_MARCADO + 0.03) sc2 = true
      if (
        !p.marcada &&
        extension.C > 0.97 &&
        Math.abs(p.x - X_MARCADO) < 0.03
      ) {
        p.marcada = true
        p.sello = s.material || p.tipo
        grabarSerie(planta, p)
      }
      // LS-4 y SI-3 son de la garra: miran el deposito
      if (p.x >= X_TOMA - 0.004 && p.y <= Y_PIEZA_TOMA + 0.002) {
        ls4 = true
        if (p.tipo === 'al') si3 = true
      }
    } else if (p.estado === 'carril') {
      p.v += 2.4 * dt
      p.z += p.v * dt
      p.y = hacia(p.y, alturaCarril(p.z) + SOBRE_RAMPA, dt * 0.6)
      p.giro = hacia(p.giro, Math.atan(RAMPA.pendiente), dt * 5)
      // se detiene recargada en la de adelante (o en el tope de escape)
      const alto = enFila(p.lugar)
      if (p.z >= alto) {
        p.z = alto
        p.v = 0
      }
    }
  }

  moverCarriles(planta, dt)
  moverTopes(planta, dt)
  moverEnBanda(planta, dt)
  moverManipulador(planta, dt)
  moverCajas(planta, dt)
  moverEmpacador(planta, s, dt)

  // lo que ven los sensores
  s.sc1 = sc1
  s.si1 = si1
  s.sc2 = sc2
  s.ls4 = ls4
  s.si3 = si3
  s.ls1 = extension.A < 0.02
  s.ls2 = extension.A > 0.98
  s.b0 = extension.B < 0.02
  s.ls3 = extension.B > 0.98
  s.c1 = extension.C > 0.98
  s.z0 = extension.Z < 0.02
  s.z1 = extension.Z > 0.98
  s.si2 = Math.abs(carro.x - X_TOMA) < 0.002
  s.xOk = Math.abs(carro.x - objetivoX) < 0.0005
  s.posMm = (carro.x - X_TOMA) * 1000
  const enMovimiento =
    Object.values(extension).some((e) => e > 0.02 && e < 0.98) || !s.xOk
  s.presion += ((enMovimiento ? 5.72 : 6) - s.presion) * Math.min(1, dt * 6)
}

// el operador retira lo que quedo en la linea y en el deposito
export function despejarLinea(planta: Planta) {
  planta.carro.lleva = null
  planta.ultimaSacada = null
  for (const p of planta.piezas) {
    if (['linea', 'pinza', 'carril', 'banda'].includes(p.estado))
      reciclar(planta, p)
  }
  for (const carril of planta.carriles) Object.assign(carril, carrilVacio())
  // la que ya lleva en la pinza la termina de empacar; si iba por una, se regresa
  const m = planta.manipulador
  if (m.pieza && m.pieza.estado !== 'empaque') {
    m.pieza = null
    m.estado = 'regresa'
  }
  planta.caida = 0
  planta.extension.T = 1
}

export const estaEmpacando = (planta: Planta) =>
  planta.cajas.some((c) => c.estado !== 'llenando')
