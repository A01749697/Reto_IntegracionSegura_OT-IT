// Personal de la línea, en figuras sencillas con su equipo de seguridad: casco, chaleco
// reflejante, lentes y zapato de seguridad.
//   - Surtidor: lleva cada contenedor lleno de la máquina a la tarima de embarque.
//     Dónde está y qué hace lo decide la planta (planta.empacador); aquí solo se dibuja.
//   - Operador: frente a la pantalla del pedestal; si la línea se detiene, voltea a verla.
import * as THREE from 'three'
import type { Empacador } from './planta'
import { KLT_MUNDO, OPERADOR } from './medidas'
import { cajaR, cil, estandar, textura } from './materiales'

type Brazo = { pivote: THREE.Group; codo: THREE.Group }

export type Trabajador = {
  grupo: THREE.Group
  cadera: THREE.Group
  torso: THREE.Group
  cabeza: THREE.Group
  piernas: [THREE.Group, THREE.Group]
  brazos: [Brazo, Brazo]
}

function chaleco(color: string) {
  return textura(64, 64, (g, w, h) => {
    g.fillStyle = color
    g.fillRect(0, 0, w, h)
    // franjas reflejantes
    g.fillStyle = '#d9dde0'
    g.fillRect(0, h * 0.38, w, h * 0.09)
    g.fillRect(0, h * 0.62, w, h * 0.09)
  })
}

function trabajador(
  escena: THREE.Scene,
  opciones: { chaleco: string; casco: number; pantalon: number; piel: number },
): Trabajador {
  const grupo = new THREE.Group()
  escena.add(grupo)
  const piel = estandar(opciones.piel, { roughness: 0.7 })
  const pantalon = estandar(opciones.pantalon, { roughness: 0.85 })
  const camisa = estandar(0x5b6b7a, { roughness: 0.85 })
  const zapato = estandar(0x1d1f22, { roughness: 0.6 })
  const vest = estandar(0xffffff, {
    map: chaleco(opciones.chaleco),
    roughness: 0.75,
  })

  // cadera: de ahí cuelgan las piernas y sale el torso (todo se inclina junto al agacharse)
  const cadera = new THREE.Group()
  cadera.position.y = 0.86
  grupo.add(cadera)
  const piernas = [-1, 1].map((lado) => {
    const pierna = new THREE.Group()
    pierna.position.set(lado * 0.085, 0, 0)
    cadera.add(pierna)
    cil(0.062, 0.8, pantalon, 0, -0.42, 0, 'y', pierna, 14)
    cajaR(0.1, 0.07, 0.2, zapato, 0, -0.825, 0.035, pierna, 0.02)
    return pierna
  }) as [THREE.Group, THREE.Group]

  const torso = new THREE.Group()
  cadera.add(torso)
  cajaR(0.34, 0.56, 0.2, camisa, 0, 0.28, 0, torso, 0.06)
  cajaR(0.355, 0.42, 0.215, vest, 0, 0.31, 0, torso, 0.06)

  const cabeza = new THREE.Group()
  cabeza.position.y = 0.62
  torso.add(cabeza)
  cil(0.045, 0.08, piel, 0, -0.02, 0, 'y', cabeza, 12)
  const cara = new THREE.Mesh(new THREE.SphereGeometry(0.1, 20, 16), piel)
  cara.position.y = 0.1
  cara.castShadow = true
  cabeza.add(cara)
  cajaR(
    0.16,
    0.035,
    0.03,
    estandar(0x22282e, { roughness: 0.2 }),
    0,
    0.115,
    0.088,
    cabeza,
    0.01,
  )
  const casco = estandar(opciones.casco, { roughness: 0.35 })
  const copa = new THREE.Mesh(
    new THREE.SphereGeometry(0.115, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2),
    casco,
  )
  copa.position.y = 0.15
  copa.castShadow = true
  cabeza.add(copa)
  cil(0.135, 0.012, casco, 0, 0.152, 0.015, 'y', cabeza, 24)

  const brazos = [-1, 1].map((lado) => {
    const pivote = new THREE.Group()
    pivote.position.set(lado * 0.215, 0.5, 0)
    torso.add(pivote)
    cil(0.05, 0.3, vest, 0, -0.15, 0, 'y', pivote, 12)
    const codo = new THREE.Group()
    codo.position.y = -0.3
    pivote.add(codo)
    cil(0.043, 0.27, camisa, 0, -0.135, 0, 'y', codo, 12)
    const mano = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 10), piel)
    mano.position.y = -0.29
    codo.add(mano)
    return { pivote, codo }
  }) as [Brazo, Brazo]

  return { grupo, cadera, torso, cabeza, piernas, brazos }
}

// Una postura: el ángulo de cada articulación (radianes).
type Postura = {
  inclina: number // la cadera hacia adelante
  hombro: number // los brazos (negativo: hacia adelante)
  codo: number // los antebrazos (negativo: se doblan hacia adelante)
  junta: number // los antebrazos hacia el centro, para tomar el contenedor de los lados
}

const PARADO: Postura = { inclina: 0, hombro: -0.08, codo: -0.15, junta: 0 }

// Medidas del cuerpo (las de trabajador()).
const CADERA = 0.86
const HOMBRO = { x: 0.215, y: 0.5 } // respecto a la cadera
const BRAZO = 0.3
const ANTEBRAZO = 0.29 // del codo al centro de la mano
const MANO = 0.045
// cada mano va pegada a un costado del contenedor
const MANO_X = KLT_MUNDO.largo / 2 + 0.006 + MANO // lo toma de las asas

const limitar = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))

// La postura para tener las manos a los lados de un contenedor cuyo centro queda
// 'adelante' del trabajador y a 'alto' del piso: se inclina lo justo para alcanzarlo
// cómodo y dobla los codos hacia atrás, como cualquiera.
function alcanzar(adelante: number, alto: number): Postura {
  const junta = Math.asin(limitar((HOMBRO.x - MANO_X) / ANTEBRAZO, 0, 0.9))
  const antebrazo = ANTEBRAZO * Math.cos(junta) // visto de lado
  const alcance = BRAZO + antebrazo
  const desdeHombro = (inclina: number): [number, number] => [
    adelante - HOMBRO.y * Math.sin(inclina),
    alto - CADERA - HOMBRO.y * Math.cos(inclina),
  ]
  const lejos = (inclina: number) => Math.hypot(...desdeHombro(inclina))
  const comodo = alcance * 0.86
  let inclina = 0.04
  if (lejos(inclina) > comodo) {
    let a = inclina
    let b = 1.15
    for (let i = 0; i < 18; i++) {
      const medio = (a + b) / 2
      if (lejos(medio) > comodo) a = medio
      else b = medio
    }
    inclina = b
  }
  // dos eslabones, en el plano de lado: el brazo y el antebrazo
  const [dz, dy] = desdeHombro(inclina)
  const d = Math.min(Math.hypot(dz, dy), alcance - 1e-4)
  const hacia = Math.atan2(dz, -dy) // desde la vertical, hacia adelante
  const abre = Math.acos(
    limitar((BRAZO ** 2 + d ** 2 - antebrazo ** 2) / (2 * BRAZO * d), -1, 1),
  )
  const brazo = hacia - abre // el codo queda atrás de la línea hombro-mano
  const codoZ = BRAZO * Math.sin(brazo)
  const codoY = -BRAZO * Math.cos(brazo)
  const antebrazoHacia = Math.atan2(dz - codoZ, -(dy - codoY))
  return {
    inclina,
    hombro: -brazo - inclina,
    codo: brazo - antebrazoHacia,
    junta,
  }
}

const mezclar = (a: Postura, b: Postura, k: number): Postura => ({
  inclina: a.inclina + (b.inclina - a.inclina) * k,
  hombro: a.hombro + (b.hombro - a.hombro) * k,
  codo: a.codo + (b.codo - a.codo) * k,
  junta: a.junta + (b.junta - a.junta) * k,
})

function aplicar(p: Trabajador, postura: Postura, zancada = 0, braceo = 0) {
  p.cadera.rotation.x = postura.inclina
  // las piernas no se inclinan con la cadera
  p.piernas[0].rotation.x = -postura.inclina + zancada
  p.piernas[1].rotation.x = -postura.inclina - zancada
  p.brazos.forEach((brazo, i) => {
    const lado = i === 0 ? -1 : 1
    brazo.pivote.rotation.x = postura.hombro - lado * braceo
    brazo.codo.rotation.x = postura.codo
    brazo.codo.rotation.z = -lado * postura.junta
  })
}

// El contenedor que el surtidor tiene en las manos (o va a tomar, o acaba de soltar): su
// centro en coordenadas de la escena y qué tanto lo agarra (0 suelto, 1 bien tomado).
export type Agarre = { x: number; y: number; z: number; peso: number }

const acercar = (valor: number, meta: number, k: number) =>
  valor + (meta - valor) * k

export function crearTrabajadores(escena: THREE.Scene) {
  const surtidor = trabajador(escena, {
    chaleco: '#ff7a1a',
    casco: 0xf2c21a,
    pantalon: 0x2c3e5a,
    piel: 0xc68b59,
  })
  // frente a la pantalla del pedestal (que mira hacia +z, girada 0.5 rad)
  const operador = trabajador(escena, {
    chaleco: '#c6e82a',
    casco: 0xf4f6f7,
    pantalon: 0x3a3f46,
    piel: 0x8d5524,
  })
  operador.grupo.position.set(OPERADOR.x, 0, OPERADOR.z)
  operador.grupo.rotation.y = 0.5 + Math.PI
  // hacia dónde queda la celda desde el operador, respecto a su frente
  const haciaLaCelda =
    Math.atan2(-OPERADOR.x, -OPERADOR.z) -
    operador.grupo.rotation.y +
    Math.PI * 2

  // t: segundos; e: el surtidor según la planta; agarre: su contenedor, si lo toca;
  // detenida: la línea está en paro o reset
  function animar(
    t: number,
    e: Empacador,
    agarre: Agarre | null,
    detenida: boolean,
  ) {
    // surtidor: donde la planta dice, con pasos al caminar
    const fase = (e.pasos / 0.72) * Math.PI * 2
    const zancada = e.anda ? Math.sin(fase) * 0.42 : 0
    const sube = e.anda ? Math.abs(Math.cos(fase)) * 0.015 : 0
    surtidor.grupo.position.set(e.x, sube, e.z)
    surtidor.grupo.rotation.y = e.giro
    let postura = PARADO
    let peso = 0
    if (agarre) {
      // las manos van al contenedor (en coordenadas del trabajador)
      const dx = agarre.x - e.x
      const dz = agarre.z - e.z
      const adelante = dx * Math.sin(e.giro) + dz * Math.cos(e.giro)
      peso = agarre.peso
      postura = mezclar(PARADO, alcanzar(adelante, agarre.y - sube), peso)
    }
    // al caminar con las manos libres mueve los brazos
    aplicar(surtidor, postura, zancada, zancada * 0.6 * (1 - peso))
    // ve hacia donde camina o, si está tomando o dejando el contenedor, hacia él
    surtidor.cabeza.rotation.x = e.anda ? 0 : peso * 0.3
    surtidor.cabeza.rotation.y =
      e.estado === 'espera' ? Math.sin(t * 0.4) * 0.35 : 0
    surtidor.torso.scale.y = 1 + Math.sin(t * 1.6) * 0.005

    // operador: teclea de vez en cuando; si la línea se detiene, voltea a verla
    const voltea = detenida ? vuelta(haciaLaCelda) : 0
    operador.torso.rotation.y = acercar(
      operador.torso.rotation.y,
      voltea * 0.45,
      0.06,
    )
    operador.cabeza.rotation.y = acercar(
      operador.cabeza.rotation.y,
      detenida ? voltea * 0.55 : Math.sin(t * 0.35) * 0.2,
      0.06,
    )
    const tecleando = !detenida && Math.sin(t * 0.25) > 0.2
    operador.brazos.forEach((brazo, lado) => {
      const hombro = tecleando ? -0.9 + Math.sin(t * 9 + lado * 2) * 0.06 : -0.1
      brazo.pivote.rotation.x = acercar(brazo.pivote.rotation.x, hombro, 0.08)
      brazo.codo.rotation.x = acercar(
        brazo.codo.rotation.x,
        tecleando ? -0.7 : -0.15,
        0.08,
      )
    })
    operador.torso.scale.y = 1 + Math.sin(t * 1.6 + 1) * 0.005
  }

  return { animar }
}

const vuelta = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
