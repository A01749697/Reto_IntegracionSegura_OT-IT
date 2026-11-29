// Contenedor KLT (caja de plástico retornable de la industria automotriz) en dos versiones:
//   - completo: el que se llena en la mesa de empaque (paredes, costillas, asas, porta
//     etiqueta y tapa).
//   - sencillo: el que va en la tarima o apilado vacío (pocas mallas, para no cargar la escena).
import * as THREE from 'three'
import type { Tipo } from './planta'
import { caja, estandar, textura } from './materiales'
import { NUMERO_PARTE } from './medidas'

export const KLT = { ancho: 0.16, alto: 0.085 }

// Un color por número de parte, como en planta: azul para aluminio, gris para polímero.
export const COLOR_KLT: Record<Tipo, number> = { al: 0x2f6fb3, pl: 0x6b737b }
const DESCRIPCION: Record<Tipo, string> = {
  al: 'SOPORTE AL MAQUINADO',
  pl: 'CARCASA PA66-GF30',
}

// Tarjeta del porta etiqueta: número de parte, descripción, código de barras y cantidad.
function etiqueta(tipo: Tipo) {
  return textura(256, 128, (g) => {
    g.fillStyle = '#f4f4f0'
    g.fillRect(0, 0, 256, 128)
    g.fillStyle = '#111'
    g.font = '700 40px Arial'
    g.fillText(NUMERO_PARTE[tipo], 12, 44)
    g.font = '600 15px Arial'
    g.fillText(DESCRIPCION[tipo], 12, 66)
    // código de barras
    let x = 12
    for (let i = 0; i < 46; i++) {
      const ancho = 1 + ((i * 7) % 3)
      if (i % 2 === 0) g.fillRect(x, 78, ancho, 34)
      x += ancho + 1
    }
    g.font = '700 18px Arial'
    g.fillText('QTY 4', 180, 104)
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
  material('klt-oscuro', () => estandar(0x1d2227, { roughness: 0.8 }))
const tarjeta = (tipo: Tipo) =>
  material(`klt-etiqueta-${tipo}`, () =>
    estandar(0xffffff, { map: etiqueta(tipo), roughness: 0.85 }),
  )

// El que se llena en la mesa. El origen queda en el centro del piso del contenedor.
export function kltCompleto(tipo: Tipo) {
  const g = new THREE.Group()
  const m = plastico(tipo)
  const { ancho, alto } = KLT
  const t = 0.006
  caja(ancho - 0.008, t, ancho - 0.008, m, 0, t / 2, 0, g)
  for (const lado of [-1, 1]) {
    caja(t, alto - 0.01, ancho, m, lado * (ancho / 2 - t / 2), alto / 2, 0, g)
    caja(ancho, alto - 0.01, t, m, 0, alto / 2, lado * (ancho / 2 - t / 2), g)
    // borde de arriba, más grueso, como el de un KLT
    caja(
      0.012,
      0.01,
      ancho + 0.006,
      m,
      lado * (ancho / 2 - 0.003),
      alto - 0.005,
      0,
      g,
    )
    caja(
      ancho + 0.006,
      0.01,
      0.012,
      m,
      0,
      alto - 0.005,
      lado * (ancho / 2 - 0.003),
      g,
    )
    // costillas por fuera y asa
    for (const k of [-1, 1]) {
      caja(
        0.004,
        alto - 0.02,
        0.006,
        m,
        lado * (ancho / 2 + 0.001),
        alto / 2,
        k * 0.045,
        g,
      )
      caja(
        0.006,
        alto - 0.02,
        0.004,
        m,
        k * 0.045,
        alto / 2,
        lado * (ancho / 2 + 0.001),
        g,
      )
    }
    caja(
      0.002,
      0.012,
      0.05,
      oscuro(),
      lado * (ancho / 2 + 0.002),
      alto - 0.022,
      0,
      g,
    )
  }
  // porta etiqueta al frente (+z)
  caja(0.074, 0.038, 0.002, tarjeta(tipo), -0.02, 0.04, ancho / 2 + 0.004, g)
  // tapa: baja al cerrar
  const tapa = caja(ancho + 0.01, 0.008, ancho + 0.01, m, 0, alto + 0.004, 0, g)
  tapa.visible = false
  return { grupo: g, tapa }
}

// El de la tarima o el de la pila de vacíos.
export function kltSencillo(tipo: Tipo, conTapa = true) {
  const g = new THREE.Group()
  const m = plastico(tipo)
  const { ancho, alto } = KLT
  caja(ancho - 0.004, alto - 0.01, ancho - 0.004, m, 0, (alto - 0.01) / 2, 0, g)
  caja(ancho + 0.006, 0.012, ancho + 0.006, m, 0, alto - 0.006, 0, g)
  if (conTapa) caja(ancho + 0.01, 0.008, ancho + 0.01, m, 0, alto + 0.004, 0, g)
  caja(0.074, 0.038, 0.002, tarjeta(tipo), -0.02, 0.04, ancho / 2, g)
  return g
}
