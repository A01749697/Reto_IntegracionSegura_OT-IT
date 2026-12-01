import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { crearNavegacion } from './navegacion'

// Una cámara a 3 m de una máquina de 2 × 1 m, viéndola de frente.
function preparar() {
  const lienzo = document.createElement('canvas')
  document.body.appendChild(lienzo)
  const camara = new THREE.PerspectiveCamera()
  camara.position.set(0, 1.65, 3)
  const orbita = new OrbitControls(camara, lienzo)
  orbita.target.set(0, 1.2, 0)
  camara.lookAt(orbita.target)
  const navegacion = crearNavegacion(camara, lienzo, orbita, [
    { x0: -1, x1: 1, z0: -0.5, z1: 0.5, alto: 2 },
  ])
  const tecla = (tipo: 'keydown' | 'keyup', code: string) => {
    const evento = new KeyboardEvent(tipo, {
      code,
      bubbles: true,
      cancelable: true,
    })
    lienzo.dispatchEvent(evento)
    return evento
  }
  return { lienzo, camara, orbita, navegacion, tecla }
}

describe('navegación de la cámara', () => {
  it('en órbita, W mueve la cámara y el punto de giro hacia donde se ve', () => {
    const { camara, orbita, navegacion, tecla } = preparar()
    tecla('keydown', 'KeyW')
    expect(navegacion.mover(0.5)).toBe(true)
    expect(camara.position.z).toBeCloseTo(3 - 0.8)
    expect(orbita.target.z).toBeCloseTo(-0.8)
    // D va a la derecha de lo que se ve (mirando hacia -z, la derecha es +x)
    tecla('keyup', 'KeyW')
    tecla('keydown', 'KeyD')
    navegacion.mover(0.5)
    expect(camara.position.x).toBeCloseTo(0.8)
  })

  it('las flechas no mueven la página y E sube', () => {
    const { camara, navegacion, tecla } = preparar()
    expect(tecla('keydown', 'ArrowUp').defaultPrevented).toBe(true)
    tecla('keyup', 'ArrowUp')
    tecla('keydown', 'KeyE')
    navegacion.mover(1)
    expect(camara.position.y).toBeGreaterThan(1.65)
  })

  it('en recorrido camina a la altura de los ojos y no atraviesa la máquina', () => {
    const { camara, orbita, navegacion, tecla } = preparar()
    camara.position.y = 3
    navegacion.ponerModo('recorrido')
    expect(orbita.enabled).toBe(false)
    expect(camara.position.y).toBeCloseTo(1.65)
    tecla('keydown', 'KeyW')
    for (let i = 0; i < 40; i++) navegacion.mover(0.1)
    // se queda en la orilla, con su radio de separación
    expect(camara.position.z).toBeGreaterThanOrEqual(0.5)
    expect(camara.position.z).toBeLessThan(0.9)
  })

  it('al volver a órbita, gira alrededor de lo que se estaba viendo', () => {
    const { camara, orbita, navegacion } = preparar()
    navegacion.ponerModo('recorrido')
    navegacion.ponerModo('orbita')
    expect(orbita.enabled).toBe(true)
    expect(orbita.target.distanceTo(camara.position)).toBeCloseTo(2.5)
    expect(orbita.target.z).toBeLessThan(camara.position.z)
  })

  it('las teclas no se quedan presionadas si la escena pierde el foco', () => {
    const { lienzo, navegacion, tecla } = preparar()
    tecla('keydown', 'KeyW')
    lienzo.dispatchEvent(new FocusEvent('blur'))
    expect(navegacion.mover(0.5)).toBe(false)
  })
})
