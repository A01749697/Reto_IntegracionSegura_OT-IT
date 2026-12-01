// Medidas de la celda en metros. El origen es la superficie de la mesa.
// Las usan la planta (para mover las piezas) y la escena (para dibujarlas).

export type P3 = [number, number, number]

// El mecanismo (todo lo que está en coordenadas de la mesa) va sobre la placa de una
// máquina industrial, a ALTURA_MESA del piso, y se dibuja ESCALA veces más grande que las
// medidas de la celda: así las piezas y los contenedores quedan de tamaño real (un KLT de
// 300 × 200 mm). Lo que está fuera de la máquina (personas, tarima, nave) va en metros
// del mundo.
export const ESCALA = 1.7
export const ALTURA_MESA = 0.86
export const mesaAMundo = ([x, y, z]: P3): P3 => [
  x * ESCALA,
  ALTURA_MESA + y * ESCALA,
  z * ESCALA,
]
export const mundoAMesa = ([x, y, z]: P3): P3 => [
  x / ESCALA,
  (y - ALTURA_MESA) / ESCALA,
  z / ESCALA,
]
// la placa de la máquina, en el mundo (la mesa mide 2 × 0.95 en sus coordenadas)
export const PLACA = { x: ESCALA, z: 0.475 * ESCALA }

// Ya no hay banda: la pieza baja sola por una guía inclinada y cae a un depósito,
// de donde la toma la garra. La guía es plana bajo el almacén y luego tiene pendiente.
export const Z_LINEA = -0.08 // linea central de la guia y del deposito
export const Y_GUIA = 0.2725 // superficie de la guia bajo el almacen
export const GUIA_X0 = -0.58 // aqui empieza la pendiente
export const GUIA_X1 = 0.27 // aqui termina la guia: la pieza cae al deposito
export const PENDIENTE_GUIA = 0.05
export const ACELERACION_GUIA = 1.1 // m/s² de la pieza al bajar
export const VELOCIDAD_MAXIMA_GUIA = 0.32

export function yGuia(x: number): number {
  const recorrido = Math.min(Math.max(x, GUIA_X0), GUIA_X1) - GUIA_X0
  return Y_GUIA - recorrido * PENDIENTE_GUIA
}
// centro de una pieza apoyada en la guia
export const yPiezaEn = (x: number) => yGuia(x) + 0.025
export const Y_PIEZA = Y_GUIA + 0.025 // pieza bajo el almacen y frente al alimentador

// estaciones a lo largo de la guia
export const X_ALMACEN = -0.66
export const X_IDENTIFICACION = -0.3
export const X_MARCADO = 0.02
export const X_TOPE = X_MARCADO + 0.034 // tope que detiene la pieza en el marcado

// deposito: hueco al final de la guia donde la garra toma la pieza
export const X_TOMA = 0.36
export const Y_DEPOSITO = 0.2 // fondo del deposito
export const Y_PIEZA_TOMA = Y_DEPOSITO + 0.025

// portico (la garra)
export const CARRILES = [0.56, 0.645, 0.73, 0.815] // 1-2 aluminio, 3-4 plastico
// Qué carriles (índice en CARRILES) son de cada material. Se llena uno hasta tener
// PIEZAS_POR_CARRIL y luego el otro: 4, 4, 4, 4.
export const CARRILES_DE = { al: [0, 1], pl: [2, 3] } as const
export const PIEZAS_POR_CARRIL = 4
// distancia entre piezas formadas en un carril: bajan por la rampa hasta recargarse una
// en otra (miden 48 mm)
export const PASO_EN_CARRIL = 0.0485
export const PARADAS_CARRO = [X_TOMA, ...CARRILES] // 0 = toma
export const Y_PINZA_ARRIBA = 0.37
export const Z_PORTICO = -0.25

// carreras de los cilindros (T es el tope del marcado)
export const CARRERA = { A: 0.165, B: 0.05, C: 0.08, Z: 0.145, T: 0.035 }

// Rampa de las canaletas. Al final de cada una hay un tope de escape (una cuchilla
// neumática que sale del piso de la canaleta, en z = tope): ahí se recarga la fila. Para
// soltar una pieza la cuchilla baja, pasa la de adelante y vuelve a subir.
export const RAMPA = {
  z0: -0.125,
  y0: 0.21,
  z1: 0.15,
  pendiente: 0.09 / 0.275,
  tope: 0.136,
}
export const alturaCarril = (z: number) =>
  RAMPA.y0 - (z - RAMPA.z0) * RAMPA.pendiente
// del piso de la rampa al centro de una pieza apoyada en ella (va inclinada)
export const SOBRE_RAMPA = 0.024 / Math.cos(Math.atan(RAMPA.pendiente)) + 0.0004
// dónde queda el centro de la pieza n de la fila (0 = la que toca el tope)
export const enFila = (lugar: number) =>
  RAMPA.tope - 0.0265 - lugar * PASO_EN_CARRIL

// Banda de salida: cuando un carril junta sus 4 piezas las suelta aquí, una por una, y la
// banda las lleva a la estación de empaque al final de la mesa.
export const BANDA = {
  x0: 0.47,
  x1: 0.84,
  z: 0.235,
  y: 0.045, // superficie
  ancho: 0.085,
  velocidad: 0.16, // m/s
}
export const Y_PIEZA_BANDA = BANDA.y + 0.0245
// cada cuánto suelta un carril la siguiente pieza (s)
export const SOLTAR_CADA = 0.5

// Contenedores a los lados del final de la banda: el 0 de aluminio, el 1 de polímero.
export const CAJAS = [
  { x: 0.92, z: 0.1 },
  { x: 0.92, z: 0.37 },
] as const
export const CAJA_Y = 0.005
export const PIEZAS_POR_CAJA = 4
// Lugar de cada pieza dentro del contenedor (respecto a su centro): 2 × 2, el lado largo
// del KLT va a lo largo de z.
export const lugarEnCaja = (lugar: number): P3 => [
  lugar % 2 ? 0.027 : -0.027,
  0.0335,
  lugar < 2 ? -0.04 : 0.04,
]

// Pick & place del empaque: un eje en z (viga sobre los contenedores), una corredera en x
// y un cilindro vertical con pinza. Toma cada pieza al final de la banda (su casa) y la
// baja a su lugar en el contenedor. 'arriba' es la altura a la que la lleva (libra las
// paredes del KLT y las canaletas); la viga va en x = xViga, a la altura 'viga'.
export const MANIPULADOR = {
  casa: { x: BANDA.x1, z: BANDA.z },
  arriba: 0.17,
  viga: 0.38,
  xViga: 0.988,
  zViga: [-0.03, 0.47] as const,
  velocidad: 0.55, // m/s en x y z
  vertical: 0.45, // m/s
  pinza: 0.12, // s para abrir o cerrar
}

// Contenedor KLT 3215: 300 × 200 × 147 mm (en el mundo). En la mesa va con su lado
// largo a lo largo de z.
export const KLT_MUNDO = { largo: 0.3, ancho: 0.2, alto: 0.147 }

// Tarima de embarque y el recorrido del surtidor que le lleva cada contenedor lleno, en
// metros del mundo. Es una media tarima (800 × 600) sobre una mesa elevadora de tijera:
// 'alto' es su plataforma con la tarima vacía; al completar cada capa baja lo de una
// capa, así siempre se carga a la misma altura, sin agacharse.
export const TARIMA = { x: 2.85, z: 1.05, alto: 0.71, largo: 0.8, fondo: 0.6 }
export const CAJAS_POR_TARIMA = 12
const POR_CAPA = 4
const ALTO_CAPA = KLT_MUNDO.alto + 0.004
const ALTO_TARIMA_MADERA = 0.144

// Dónde va el contenedor n en la tarima, respecto a la plataforma (y = 0 es su cubierta):
// 2 filas de 2 por capa, con el lado largo de frente; primero la fila del fondo para no
// estirarse sobre las ya puestas.
export function lugarEnTarima(n: number) {
  const k = n % POR_CAPA
  return {
    x: k % 2 ? 0.165 : -0.165,
    y: ALTO_TARIMA_MADERA + Math.floor(n / POR_CAPA) * ALTO_CAPA,
    z: k < 2 ? 0.105 : -0.105,
  }
}

// Altura de la plataforma con n contenedores encima.
export const alturaPlataforma = (n: number) =>
  TARIMA.alto -
  Math.min(CAJAS_POR_TARIMA / POR_CAPA - 1, Math.floor(n / POR_CAPA)) *
    ALTO_CAPA

export const SURTIDOR = {
  casa: { x: 2.35, z: -0.4 }, // donde espera, junto a los contenedores vacíos
  tomarX: PLACA.x + 0.17, // afuera de la máquina, frente a cada contenedor
  dejarZ: TARIMA.z - TARIMA.fondo / 2 - 0.2, // frente a la mesa elevadora
  velocidad: 0.75, // m/s
}

// Pantalla del operador (en su pedestal, al frente y a la izquierda de la máquina) y dónde
// se para él, en metros del mundo.
export const PEDESTAL = { x: -2.3, z: 1.45 }
export const OPERADOR = { x: PEDESTAL.x + 0.23, z: PEDESTAL.z + 0.4 }

// los carriles llegan a guardar 16 piezas: con menos, el almacén se quedaría vacío
export const TOTAL_PIEZAS = 28
export const PIEZAS_VISIBLES_ALMACEN = 6

// Los dos números de parte de la línea: el soporte maquinado de aluminio y la carcasa de
// polímero. 'al' y 'pl' son los nombres de siempre en el código (los da el inductivo).
export const NUMERO_PARTE = { al: 'AL-4417', pl: 'PA-2208' } as const
