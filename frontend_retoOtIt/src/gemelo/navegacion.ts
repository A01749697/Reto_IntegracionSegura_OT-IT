// Cómo se mueve la cámara por la nave, en dos modos:
//   - órbita: arrastrar gira alrededor de un punto, clic derecho desplaza y la rueda acerca
//     hacia donde está el cursor. Además, como en un juego, W A S D (o las flechas) mueven
//     la vista por la nave, Q / E la bajan o suben y Shift va más rápido.
//   - recorrido: en primera persona, a la altura de los ojos. W A S D para caminar,
//     arrastrar para voltear, la rueda para avanzar, Q / E para bajar o subir, Shift para
//     correr. No se atraviesa la máquina.
// El teclado funciona cuando la escena tiene el foco (basta con hacerle clic).
import * as THREE from 'three'
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js'

export type ModoNavegacion = 'orbita' | 'recorrido'

// Una caja del piso que la cámara no atraviesa (si va más bajo que 'alto').
export type Obstaculo = {
  x0: number
  x1: number
  z0: number
  z1: number
  alto: number
}

const NAVE = { x0: -8.4, x1: 9, z0: -4.2, z1: 9, y0: 0.3, y1: 6.4 }
const OJOS = 1.65
const VELOCIDAD = 1.6 // m/s caminando
const CORRER = 2.6 // con Shift
const GIRO = 0.0042 // radianes por pixel al arrastrar
const RADIO = 0.28 // lo que ocupa la cámara al caminar
const DISTANCIA_FOCO = 2 // en recorrido, el punto que se está viendo

const TECLAS = {
  adelante: ['KeyW', 'ArrowUp'],
  atras: ['KeyS', 'ArrowDown'],
  izquierda: ['KeyA', 'ArrowLeft'],
  derecha: ['KeyD', 'ArrowRight'],
  subir: ['KeyE', 'PageUp'],
  bajar: ['KeyQ', 'PageDown'],
}
const USADAS = new Set(Object.values(TECLAS).flat())

const limitar = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))

export function crearNavegacion(
  camara: THREE.PerspectiveCamera,
  lienzo: HTMLCanvasElement,
  orbita: OrbitControls,
  obstaculos: Obstaculo[],
) {
  let modo: ModoNavegacion = 'orbita'
  const teclas = new Set<string>()
  let rapido = false
  // hacia dónde ve la cámara en recorrido
  let rumbo = 0
  let inclinacion = 0
  let arrastre: { x: number; y: number } | null = null

  const mirada = () =>
    new THREE.Vector3(
      Math.sin(rumbo) * Math.cos(inclinacion),
      Math.sin(inclinacion),
      Math.cos(rumbo) * Math.cos(inclinacion),
    )
  function tomarMirada() {
    const d = new THREE.Vector3()
    camara.getWorldDirection(d)
    rumbo = Math.atan2(d.x, d.z)
    inclinacion = Math.asin(limitar(d.y, -1, 1))
  }

  // Deja el punto dentro de la nave y, si va bajo, fuera de la máquina.
  function acomodar(p: THREE.Vector3, conObstaculos: boolean) {
    p.x = limitar(p.x, NAVE.x0, NAVE.x1)
    p.y = limitar(p.y, NAVE.y0, NAVE.y1)
    p.z = limitar(p.z, NAVE.z0, NAVE.z1)
    if (!conObstaculos) return
    for (const o of obstaculos) {
      if (p.y > o.alto) continue
      const x0 = o.x0 - RADIO
      const x1 = o.x1 + RADIO
      const z0 = o.z0 - RADIO
      const z1 = o.z1 + RADIO
      if (p.x <= x0 || p.x >= x1 || p.z <= z0 || p.z >= z1) continue
      // sale por el lado más cercano
      const salidas = [
        [p.x - x0, x0, 'x'],
        [x1 - p.x, x1, 'x'],
        [p.z - z0, z0, 'z'],
        [z1 - p.z, z1, 'z'],
      ] as const
      const [, valor, eje] = salidas.reduce((a, b) => (b[0] < a[0] ? b : a))
      p[eje] = valor
    }
  }

  function mirarEnRecorrido() {
    camara.lookAt(camara.position.clone().add(mirada()))
  }

  function ponerModo(nuevo: ModoNavegacion) {
    if (nuevo === modo) return
    modo = nuevo
    if (modo === 'recorrido') {
      tomarMirada()
      inclinacion = limitar(inclinacion, -0.5, 0.35)
      orbita.enabled = false
      camara.position.y = OJOS
      acomodar(camara.position, true)
      mirarEnRecorrido()
    } else {
      orbita.target.copy(camara.position).addScaledVector(mirada(), 2.5)
      orbita.target.y = Math.max(0.4, orbita.target.y)
      orbita.enabled = true
    }
  }

  // --- teclado (solo con la escena enfocada)
  const alPresionar = (e: KeyboardEvent) => {
    rapido = e.shiftKey
    if (!USADAS.has(e.code)) return
    e.preventDefault()
    teclas.add(e.code)
  }
  const alSoltar = (e: KeyboardEvent) => {
    rapido = e.shiftKey
    teclas.delete(e.code)
  }
  const alSalir = () => {
    teclas.clear()
    rapido = false
  }
  // --- ratón o dedo, en recorrido: arrastrar voltea
  const alBajar = (e: PointerEvent) => {
    lienzo.focus({ preventScroll: true })
    if (modo !== 'recorrido' || e.button !== 0) return
    arrastre = { x: e.clientX, y: e.clientY }
    lienzo.setPointerCapture(e.pointerId)
  }
  const alMover = (e: PointerEvent) => {
    if (!arrastre || modo !== 'recorrido') return
    rumbo -= (e.clientX - arrastre.x) * GIRO
    inclinacion = limitar(
      inclinacion - (e.clientY - arrastre.y) * GIRO,
      -1.35,
      1.35,
    )
    arrastre = { x: e.clientX, y: e.clientY }
    mirarEnRecorrido()
  }
  const alLevantar = (e: PointerEvent) => {
    arrastre = null
    if (lienzo.hasPointerCapture(e.pointerId))
      lienzo.releasePointerCapture(e.pointerId)
  }
  const alRodar = (e: WheelEvent) => {
    if (modo !== 'recorrido') return
    e.preventDefault()
    camara.position.addScaledVector(mirada(), -e.deltaY * 0.0025)
    acomodar(camara.position, true)
  }
  lienzo.tabIndex = 0
  lienzo.addEventListener('keydown', alPresionar)
  lienzo.addEventListener('keyup', alSoltar)
  lienzo.addEventListener('blur', alSalir)
  lienzo.addEventListener('pointerdown', alBajar)
  lienzo.addEventListener('pointermove', alMover)
  lienzo.addEventListener('pointerup', alLevantar)
  lienzo.addEventListener('pointercancel', alLevantar)
  lienzo.addEventListener('wheel', alRodar, { passive: false })

  const presionada = (lista: string[]) => lista.some((t) => teclas.has(t))

  // Mueve la cámara con las teclas presionadas; dice si se movió.
  function mover(segundos: number) {
    const avance =
      Number(presionada(TECLAS.adelante)) - Number(presionada(TECLAS.atras))
    const lado =
      Number(presionada(TECLAS.derecha)) - Number(presionada(TECLAS.izquierda))
    const altura =
      Number(presionada(TECLAS.subir)) - Number(presionada(TECLAS.bajar))
    if (!avance && !lado && !altura) return false
    // el rumbo: en órbita, hacia donde ve la cámara; en recorrido, el de la mirada
    let r = rumbo
    if (modo === 'orbita') {
      const d = orbita.target.clone().sub(camara.position)
      r = Math.atan2(d.x, d.z)
    }
    const frente = new THREE.Vector3(Math.sin(r), 0, Math.cos(r))
    const derecha = new THREE.Vector3(-Math.cos(r), 0, Math.sin(r))
    const paso = VELOCIDAD * (rapido ? CORRER : 1) * segundos
    const delta = frente
      .multiplyScalar(avance * paso)
      .addScaledVector(derecha, lado * paso)
    delta.y = altura * paso * 0.8
    if (modo === 'orbita') {
      camara.position.add(delta)
      orbita.target.add(delta)
      acomodar(camara.position, false)
      acomodar(orbita.target, false)
    } else {
      camara.position.add(delta)
      acomodar(camara.position, true)
      mirarEnRecorrido()
    }
    return true
  }

  return {
    modo: () => modo,
    ponerModo,
    mover,
    // Durante el vuelo a una vista: en recorrido, la mirada sigue al punto de la vista.
    seguirVuelo(hacia: THREE.Vector3) {
      if (modo !== 'recorrido') return
      camara.lookAt(hacia)
      tomarMirada()
    },
    // El punto que se está viendo (para escoger qué etiquetas de detalle mostrar).
    foco(): THREE.Vector3 {
      if (modo === 'orbita') return orbita.target
      return camara.position.clone().addScaledVector(mirada(), DISTANCIA_FOCO)
    },
    destruir() {
      lienzo.removeEventListener('keydown', alPresionar)
      lienzo.removeEventListener('keyup', alSoltar)
      lienzo.removeEventListener('blur', alSalir)
      lienzo.removeEventListener('pointerdown', alBajar)
      lienzo.removeEventListener('pointermove', alMover)
      lienzo.removeEventListener('pointerup', alLevantar)
      lienzo.removeEventListener('pointercancel', alLevantar)
      lienzo.removeEventListener('wheel', alRodar)
    },
  }
}

export type Navegacion = ReturnType<typeof crearNavegacion>
