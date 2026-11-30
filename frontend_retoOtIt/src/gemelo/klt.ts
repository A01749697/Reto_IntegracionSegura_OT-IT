// Contenedor KLT 3215 (caja de plástico retornable de la industria automotriz, 300 × 200 ×
// 147 mm) en dos versiones:
//   - completo: el que se llena en la máquina (paredes con costillas, borde reforzado,
//     asas, porta etiqueta, pies de estiba y tapa).
//   - sencillo: el que va en la tarima o en la pila de vacíos (pocas mallas, para no
//     cargar la escena).
// Las medidas están en coordenadas de la mesa (la máquina se dibuja a ESCALA); el lado
// largo va a lo largo de z y el porta etiqueta en la cara +x.
import * as THREE from 'three'
import type { Tipo } from './planta'
import { caja, estandar, textura } from './materiales'
import { ESCALA, KLT_MUNDO, NUMERO_PARTE } from './medidas'

export const KLT = {
  largo: KLT_MUNDO.largo / ESCALA,
  ancho: KLT_MUNDO.ancho / ESCALA,
  alto: KLT_MUNDO.alto / ESCALA,
}

// Un color por número de parte, como en planta: azul para aluminio, gris para polímero.
export const COLOR_KLT: Record<Tipo, number> = { al: 0x2f6fb3, pl: 0x6b737b }
const DESCRIPCION: Record<Tipo, string> = {
  al: 'SOPORTE AL MAQUINADO',
  pl: 'CARCASA PA66-GF30',
}

// Tarjeta del porta etiqueta (etiqueta VDA 4902): número de parte, descripción, código de
// barras y cantidad.
function etiqueta(tipo: Tipo) {
  return textura(256, 128, (g) => {
    g.fillStyle = '#f4f4f0'
    g.fillRect(0, 0, 256, 128)
    g.strokeStyle = '#111'
    g.lineWidth = 2
    g.strokeRect(3, 3, 250, 122)
    g.fillStyle = '#111'
    g.font = '700 38px Arial'
    g.fillText(NUMERO_PARTE[tipo], 12, 42)
    g.font = '600 14px Arial'
    g.fillText(DESCRIPCION[tipo], 12, 62)
    // código de barras
    let x = 12
    for (let i = 0; i < 46; i++) {
      const ancho = 1 + ((i * 7) % 3)
      if (i % 2 === 0) g.fillRect(x, 74, ancho, 36)
      x += ancho + 1
    }
    g.font = '700 16px Arial'
    g.fillText('QTY 4', 184, 96)
    g.font = '12px Arial'
    g.fillText('L3', 184, 114)
  })
}

const materiales = new Map<string, THREE.Material>()
function material(clave: string, crear: () => THREE.Material) {
  let m = materiales.get(clave)
  if (!m) {
    m = crear()
    materiales.set(clave, m)
  }
  return m
}

const plastico = (tipo: Tipo) =>
  material(`klt-${tipo}`, () =>
    estandar(COLOR_KLT[tipo], { roughness: 0.62, metalness: 0.02 }),
  )
const oscuro = () =>
  material('klt-oscuro', () => estandar(0x14181c, { roughness: 0.85 }))
const tarjeta = (tipo: Tipo) =>
  material(`klt-etiqueta-${tipo}`, () =>
    estandar(0xffffff, { map: etiqueta(tipo), roughness: 0.85 }),
  )

// El que se llena en la máquina. El origen queda en el centro del piso del contenedor.
export function kltCompleto(tipo: Tipo) {
  const g = new THREE.Group()
  const m = plastico(tipo)
  const { largo: L, ancho: W, alto: H } = KLT
  const t = 0.0035 // pared
  const pie = 0.006 // pies de estiba: el fondo queda más angosto que la caja

  // fondo con sus pies
  caja(W - 0.01, pie, L - 0.01, m, 0, pie / 2, 0, g)
  caja(W - 0.002, t, L - 0.002, m, 0, pie + t / 2, 0, g)
  // paredes
  const alto = H - pie - 0.006
  const yPared = pie + alto / 2
  for (const lado of [-1, 1]) {
    caja(t, alto, L, m, lado * (W / 2 - t / 2), yPared, 0, g)
    caja(W, alto, t, m, 0, yPared, lado * (L / 2 - t / 2), g)
    // borde de arriba, reforzado y con ceja hacia afuera
    caja(0.009, 0.007, L + 0.004, m, lado * (W / 2 - 0.0025), H - 0.0035, 0, g)
    caja(W + 0.004, 0.007, 0.009, m, 0, H - 0.0035, lado * (L / 2 - 0.0025), g)
    // costillas verticales por fuera: 4 en los lados largos, 2 en las cabeceras
    for (const k of [-1.5, -0.5, 0.5, 1.5])
      caja(
        0.003,
        alto - 0.008,
        0.004,
        m,
        lado * (W / 2 + 0.0012),
        yPared,
        (k * L) / 4.4,
        g,
      )
    for (const k of [-1, 1])
      caja(
        0.004,
        alto - 0.008,
        0.003,
        m,
        (k * W) / 3.2,
        yPared,
        lado * (L / 2 + 0.0012),
        g,
      )
    // asa: hueco para la mano en cada cabecera
    caja(
      0.052,
      0.013,
      0.002,
      oscuro(),
      0,
      H - 0.022,
      lado * (L / 2 + 0.0008),
      g,
    )
    // esquinas reforzadas
    for (const k of [-1, 1])
      caja(
        0.008,
        alto,
        0.008,
        m,
        k * (W / 2 - 0.003),
        yPared,
        lado * (L / 2 - 0.003),
        g,
      )
  }
  // porta etiqueta en el lado largo (+x): marco y tarjeta
  caja(0.003, 0.045, 0.084, m, W / 2 + 0.002, 0.043, 0, g)
  caja(0.0015, 0.038, 0.074, tarjeta(tipo), W / 2 + 0.0036, 0.043, 0, g)
  // tapa: baja al cerrar
  const tapa = caja(W + 0.006, 0.006, L + 0.006, m, 0, H + 0.003, 0, g)
  tapa.visible = false
  return { grupo: g, tapa }
}

// El de la tarima o el de la pila de vacíos. Mismas medidas que el completo.
export function kltSencillo(tipo: Tipo, conTapa = true) {
  const g = new THREE.Group()
  const m = plastico(tipo)
  const { largo: L, ancho: W, alto: H } = KLT
  caja(W - 0.01, 0.006, L - 0.01, m, 0, 0.003, 0, g)
  caja(W - 0.002, H - 0.013, L - 0.002, m, 0, 0.006 + (H - 0.013) / 2, 0, g)
  caja(W + 0.004, 0.007, L + 0.004, m, 0, H - 0.0035, 0, g)
  if (conTapa) caja(W + 0.006, 0.006, L + 0.006, m, 0, H + 0.003, 0, g)
  for (const lado of [-1, 1])
    caja(
      0.052,
      0.013,
      0.002,
      oscuro(),
      0,
      H - 0.022,
      lado * (L / 2 + 0.0002),
      g,
    )
  caja(0.0015, 0.038, 0.074, tarjeta(tipo), W / 2 + 0.0004, 0.043, 0, g)
  return g
}
