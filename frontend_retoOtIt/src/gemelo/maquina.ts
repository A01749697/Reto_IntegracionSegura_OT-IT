// La máquina que lleva el mecanismo, en metros del mundo:
//   - base soldada con patas niveladoras, paneles de servicio y la placa de herramental;
//   - resguardo de perfil de aluminio con paneles de policarbonato, puertas al frente con
//     interruptor de seguridad (interlock), paro de emergencia y placa de la línea;
//   - zona de carga de contenedores en la cabecera derecha, abierta y protegida con una
//     cortina de luz;
//   - el soporte de la torreta, arriba del resguardo.
// El resguardo se oculta cuando la cámara se acerca (como en los gemelos de planta: se ve
// el mecanismo sin la guarda enfrente).
import * as THREE from 'three'
import {
  basico,
  caja,
  cajaR,
  cil,
  estandar,
  letrero,
  type Materiales,
} from './materiales'
import { ALTURA_MESA, CAJAS, ESCALA, KLT_MUNDO, PLACA } from './medidas'

const PERFIL = 0.045 // perfil de aluminio de 45 × 45
const ALTO_RESGUARDO = 1.36 // sobre la placa
const X = PLACA.x + 0.025 // cara exterior del resguardo
const Z = PLACA.z + 0.025

// Zona de carga: la abertura de la cabecera derecha, a la altura de los contenedores.
export const ZONA_CARGA = {
  z0: Math.min(...CAJAS.map((c) => c.z)) * ESCALA - KLT_MUNDO.largo / 2 - 0.1,
  z1: Z,
  alto: 0.5, // sobre la placa
}

function base(B: THREE.Group, m: Materiales) {
  const bastidor = estandar(0x383e44, { roughness: 0.55, metalness: 0.45 })
  const panel = estandar(0xaeb4b8, { roughness: 0.5, metalness: 0.2 })
  const oscuro = estandar(0x15191d, { roughness: 0.8 })
  const ancho = PLACA.x * 2
  const fondo = PLACA.z * 2
  const yPlaca = ALTURA_MESA - 0.015
  // placa de herramental (acero rectificado) y marco bajo ella
  caja(
    ancho,
    0.03,
    fondo,
    estandar(0x939ba2, { roughness: 0.36, metalness: 0.85 }),
    0,
    yPlaca,
    0,
    B,
  )
  caja(ancho - 0.04, 0.08, fondo - 0.04, bastidor, 0, ALTURA_MESA - 0.07, 0, B)
  // travesaño de abajo, con huecos para montacargas
  caja(ancho - 0.04, 0.09, fondo - 0.04, bastidor, 0, 0.145, 0, B)
  for (const x of [-0.9, 0.9])
    caja(0.26, 0.06, fondo - 0.02, oscuro, x, 0.145, 0, B)
  // postes del bastidor
  const xs = [-1, -0.33, 0.33, 1].map((k) => k * (PLACA.x - 0.06))
  for (const x of xs)
    for (const z of [-1, 1])
      caja(
        0.08,
        ALTURA_MESA - 0.27,
        0.08,
        bastidor,
        x,
        0.52,
        z * (PLACA.z - 0.06),
        B,
      )
  // paneles de servicio entre postes, al frente y atrás; uno con rejilla y uno con chapa
  for (const lado of [-1, 1]) {
    const z = lado * (PLACA.z - 0.045)
    for (let i = 0; i < 3; i++) {
      const x = (xs[i] + xs[i + 1]) / 2
      const w = xs[i + 1] - xs[i] - 0.1
      caja(w, 0.5, 0.012, panel, x, 0.47, z, B)
      // cerradura de cuarto de vuelta
      cil(
        0.012,
        0.012,
        oscuro,
        x + w / 2 - 0.06,
        0.6,
        z + lado * 0.01,
        'z',
        B,
        14,
      )
      if (i === 0 && lado === 1)
        for (let k = 0; k < 9; k++)
          caja(
            0.3,
            0.01,
            0.004,
            oscuro,
            x - 0.1,
            0.34 + k * 0.022,
            z + 0.007,
            B,
          )
    }
  }
  // cabeceras
  for (const lado of [-1, 1])
    caja(0.012, 0.5, fondo - 0.2, panel, lado * (PLACA.x - 0.045), 0.47, 0, B)
  // patas niveladoras
  for (const x of xs)
    for (const z of [-1, 1]) {
      cil(0.011, 0.09, m.acero, x, 0.07, z * (PLACA.z - 0.06), 'y', B, 10)
      cil(0.045, 0.025, m.goma, x, 0.0125, z * (PLACA.z - 0.06), 'y', B, 20)
    }
  // canto amarillo de la placa
  for (const lado of [-1, 1])
    caja(
      ancho + 0.004,
      0.032,
      0.006,
      m.amarillo,
      0,
      yPlaca,
      lado * (PLACA.z + 0.003),
      B,
    )
}

// Un perfil de aluminio entre dos puntos alineados con un eje.
function perfil(
  R: THREE.Group,
  m: Materiales,
  [x0, y0, z0]: [number, number, number],
  [x1, y1, z1]: [number, number, number],
) {
  const vertical = Math.abs(y1 - y0) > 1e-6
  const w = Math.abs(x1 - x0) || PERFIL
  const h = Math.abs(y1 - y0) || PERFIL
  const d = Math.abs(z1 - z0) || PERFIL
  return caja(
    w,
    h,
    d,
    vertical ? m.perfilV : m.perfil,
    (x0 + x1) / 2,
    (y0 + y1) / 2,
    (z0 + z1) / 2,
    R,
  )
}

// Panel de policarbonato: casi transparente, con algo de reflejo.
function policarbonato() {
  return new THREE.MeshStandardMaterial({
    color: 0xd7eaf2,
    transparent: true,
    opacity: 0.1,
    roughness: 0.04,
    metalness: 0,
    depthWrite: false,
    side: THREE.DoubleSide,
  })
}

function panel(
  R: THREE.Group,
  material: THREE.Material,
  ancho: number,
  alto: number,
  x: number,
  y: number,
  z: number,
  giro: number,
) {
  const p = new THREE.Mesh(new THREE.PlaneGeometry(ancho, alto), material)
  p.position.set(x, y, z)
  p.rotation.y = giro
  p.renderOrder = 2
  R.add(p)
  return p
}

// Triángulo amarillo de advertencia.
const advertencia = () =>
  letrero(0.11, 0.1, [96, 88], (g) => {
    g.clearRect(0, 0, 96, 88)
    g.fillStyle = '#f2c21a'
    g.strokeStyle = '#15181b'
    g.lineWidth = 6
    g.beginPath()
    g.moveTo(48, 6)
    g.lineTo(90, 82)
    g.lineTo(6, 82)
    g.closePath()
    g.fill()
    g.stroke()
    g.fillStyle = '#15181b'
    g.font = '700 46px Arial'
    g.textAlign = 'center'
    g.fillText('!', 48, 74)
  })

function resguardo(R: THREE.Group, m: Materiales) {
  const pc = policarbonato()
  const y0 = ALTURA_MESA + PERFIL / 2
  const y1 = ALTURA_MESA + ALTO_RESGUARDO
  const yMedio = (y0 + y1) / 2
  const alto = y1 - y0 - PERFIL
  const negro = estandar(0x16191c, { roughness: 0.5 })

  // frente y fondo: postes, largueros y paneles; las puertas van en el tramo de en medio
  const xs = [-X, -0.58, 0.58, X]
  for (const lado of [-1, 1]) {
    const z = lado * Z
    for (const x of xs) perfil(R, m, [x, y0, z], [x, y1, z])
    perfil(R, m, [-X, y1, z], [X, y1, z])
    perfil(R, m, [-X, y0, z], [X, y0, z])
    for (let i = 0; i < 3; i++) {
      const a = xs[i] + PERFIL / 2
      const b = xs[i + 1] - PERFIL / 2
      const puerta = lado === 1 && i === 1
      if (!puerta) {
        panel(R, pc, b - a, alto, (a + b) / 2, yMedio, z, 0)
        continue
      }
      // puerta de dos hojas con marco, jaladeras e interruptor de seguridad
      const medio = (a + b) / 2
      for (const hoja of [-1, 1]) {
        const c = medio + (hoja * (b - a)) / 4
        const w = (b - a) / 2 - 0.012
        const xa = c - w / 2
        const xb = c + w / 2
        const zf = z + 0.03
        perfil(R, m, [xa, y0 + 0.03, zf], [xa, y1 - 0.03, zf])
        perfil(R, m, [xb, y0 + 0.03, zf], [xb, y1 - 0.03, zf])
        perfil(R, m, [xa, y1 - 0.05, zf], [xb, y1 - 0.05, zf])
        perfil(R, m, [xa, y0 + 0.05, zf], [xb, y0 + 0.05, zf])
        panel(R, pc, w - PERFIL, alto - 0.1, c, yMedio, zf, 0)
        // jaladera en U
        const xj = medio - hoja * 0.07
        caja(0.024, 0.22, 0.02, negro, xj, yMedio, zf + 0.055, R)
        for (const dy of [-0.1, 0.1])
          caja(0.024, 0.024, 0.04, negro, xj, yMedio + dy, zf + 0.035, R)
        const aviso = advertencia()
        aviso.position.set(c, y1 - 0.25, zf + 0.025)
        R.add(aviso)
      }
      // interlock arriba de la puerta
      cajaR(
        0.07,
        0.04,
        0.035,
        m.amarillo,
        medio - 0.06,
        y1 - 0.1,
        z + 0.075,
        R,
        0.004,
      )
      caja(0.03, 0.02, 0.02, negro, medio + 0.01, y1 - 0.1, z + 0.075, R)
    }
  }

  // cabeceras
  const zs = [-Z, ZONA_CARGA.z0, Z]
  const yCarga = ALTURA_MESA + ZONA_CARGA.alto
  for (const lado of [-1, 1]) {
    const x = lado * X
    for (const z of zs) perfil(R, m, [x, y0, z], [x, y1, z])
    perfil(R, m, [x, y1, -Z], [x, y1, Z])
    perfil(R, m, [x, y0, -Z], [x, y0, ZONA_CARGA.z0])
    const giro = Math.PI / 2
    // tramo de atrás: panel completo
    const za = -Z + PERFIL / 2
    const zb = ZONA_CARGA.z0 - PERFIL / 2
    panel(R, pc, zb - za, alto, x, yMedio, (za + zb) / 2, giro)
    // tramo de adelante: en la derecha queda abierto abajo (zona de carga)
    const zc = ZONA_CARGA.z0 + PERFIL / 2
    const zd = Z - PERFIL / 2
    if (lado === -1) {
      perfil(R, m, [x, y0, ZONA_CARGA.z0], [x, y0, Z])
      panel(R, pc, zd - zc, alto, x, yMedio, (zc + zd) / 2, giro)
    } else {
      perfil(R, m, [x, yCarga, ZONA_CARGA.z0], [x, yCarga, Z])
      const altoArriba = y1 - yCarga - PERFIL
      panel(
        R,
        pc,
        zd - zc,
        altoArriba,
        x,
        (yCarga + y1) / 2,
        (zc + zd) / 2,
        giro,
      )
    }
  }

  // placa de la línea al frente, arriba
  const placa = letrero(1.1, 0.16, [704, 102], (g) => {
    g.fillStyle = '#1d2329'
    g.fillRect(0, 0, 704, 102)
    g.fillStyle = '#f2c21a'
    g.fillRect(0, 0, 12, 102)
    g.fillStyle = '#f4f6f7'
    g.font = '700 40px Arial'
    g.fillText('LÍNEA 3 · MARCADO DMC', 32, 46)
    g.fillStyle = '#9fb0bd'
    g.font = '500 24px Arial'
    g.fillText('ESTACIÓN MT-03  ·  TRAZABILIDAD POR PIEZA', 32, 82)
  })
  placa.position.set(-1.1, y1 + 0.11, Z + 0.004)
  R.add(placa)
  caja(1.14, 0.2, 0.012, negro, -1.1, y1 + 0.11, Z - 0.004, R)

  // paro de emergencia y botón de restablecer, en el poste del frente izquierdo
  cajaR(
    0.08,
    0.16,
    0.06,
    m.amarillo,
    xs[1],
    ALTURA_MESA + 0.42,
    Z + 0.05,
    R,
    0.006,
  )
  cil(0.024, 0.022, m.rojo, xs[1], ALTURA_MESA + 0.45, Z + 0.09, 'z', R, 24)
  cil(0.03, 0.008, m.rojo, xs[1], ALTURA_MESA + 0.45, Z + 0.1, 'z', R, 24)
  cil(0.012, 0.01, m.azul, xs[1], ALTURA_MESA + 0.375, Z + 0.083, 'z', R, 16)
}

// Cortina de luz de la zona de carga: emisor y receptor a los lados de la abertura.
function cortina(R: THREE.Group, m: Materiales) {
  const carcasa = estandar(0x1c2024, { roughness: 0.45, metalness: 0.3 })
  const ventana = basico(0x5a0d0b)
  const alto = ZONA_CARGA.alto - 0.04
  const y = ALTURA_MESA + 0.02 + alto / 2
  for (const [z, hacia] of [
    [ZONA_CARGA.z0 + 0.04, 1],
    [ZONA_CARGA.z1 - 0.04, -1],
  ]) {
    caja(0.035, alto, 0.032, carcasa, X + 0.03, y, z, R)
    caja(0.022, alto - 0.03, 0.002, ventana, X + 0.03, y, z + hacia * 0.017, R)
    for (const dy of [-1, 1])
      caja(0.04, 0.02, 0.04, m.amarillo, X + 0.03, y + (dy * alto) / 2, z, R)
  }
}

export function construirMaquina(escena: THREE.Scene, m: Materiales) {
  const maquina = new THREE.Group()
  escena.add(maquina)
  base(maquina, m)
  cortina(maquina, m)
  // el resguardo va aparte: se oculta cuando la cámara se acerca a ver el mecanismo
  const guarda = new THREE.Group()
  maquina.add(guarda)
  resguardo(guarda, m)
  // la torreta va arriba del resguardo, en la esquina de atrás a la izquierda
  const soporteTorreta = new THREE.Group()
  soporteTorreta.position.set(
    -X + 0.15,
    ALTURA_MESA + ALTO_RESGUARDO,
    -Z + 0.02,
  )
  soporteTorreta.scale.setScalar(ESCALA)
  maquina.add(soporteTorreta)
  // ¿la cámara está tan cerca que el resguardo taparía el mecanismo?
  const ocultarResguardo = (camara: THREE.Vector3) =>
    Math.abs(camara.x) < X + 1 &&
    Math.abs(camara.z) < Z + 1.05 &&
    camara.y < 3.2
  return { soporteTorreta, guarda, ocultarResguardo }
}

export const TORRETA_MUNDO: [number, number, number] = [
  -X + 0.15,
  ALTURA_MESA + ALTO_RESGUARDO + 0.3,
  -Z + 0.02,
]
