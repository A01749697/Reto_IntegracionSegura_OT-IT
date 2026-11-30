// Las piezas de la línea, dos números de parte de un proveedor automotriz:
//   AL-4417  soporte maquinado de aluminio: escalonado, con dos barrenos avellanados en el
//            escalón, un puerto al frente y roscas. Lo detecta el inductivo.
//   PA-2208  carcasa de polímero PA66-GF30: brida con insertos de latón, costillas a los
//            lados, conector a un costado y un clip del otro.
// Mientras en vivo no se sabe su material, la pieza se ve en bruto (gris).
// Las dos caben en el mismo cubo de 48 mm (en coordenadas de la mesa) con el que se mueven
// por el mecanismo: base plana, caras lisas a los lados de la garra y una cara de arriba
// donde va la marca. La marca es un código DataMatrix: oscuro si es por micropercusión
// (programa de aluminio) y claro si es el programa de polímero (láser), así se nota si el
// programa no coincide.
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { TOTAL_PIEZAS } from './medidas'
import { alta, basico, estandar, textura } from './materiales'

const LADO = 0.048
const ARRIBA = LADO / 2 + 0.0004
const MARCA = { x: 0.008, lado: 0.014 }

// Un DataMatrix de 12 x 12 módulos: L sólida a la izquierda y abajo, borde alternado arriba
// y a la derecha, y el resto al azar (con semilla, para que cada textura sea distinta).
function dataMatrix(semilla: number, color: string) {
  let x = semilla
  const azar = () => {
    x = (x * 16807) % 2147483647
    return x / 2147483647
  }
  return textura(96, 96, (g, w) => {
    g.clearRect(0, 0, w, w)
    const n = 12
    const c = w / n
    g.fillStyle = color
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const prendido =
          i === 0 || j === n - 1
            ? true
            : j === 0
              ? i % 2 === 0
              : i === n - 1
                ? j % 2 === 1
                : azar() < 0.48
        if (!prendido) continue
        g.beginPath()
        g.arc((i + 0.5) * c, (j + 0.5) * c, c * 0.42, 0, Math.PI * 2)
        g.fill()
      }
    }
  })
}

const calcomania = (mapa: THREE.Texture) =>
  new THREE.MeshBasicMaterial({
    map: mapa,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  })

// Una parte de la pieza: su forma, dónde va y cómo va girada.
type Parte = [
  geometria: THREE.BufferGeometry,
  x: number,
  y: number,
  z: number,
  rx?: number,
  ry?: number,
]
// Junta las partes de un mismo material en una sola malla (rinde más: son 28 piezas).
function unir(partes: Parte[]) {
  const matriz = new THREE.Matrix4()
  return mergeGeometries(
    partes.map(([geometria, x, y, z, rx = 0, ry = 0]) => {
      const g = geometria.index ? geometria.toNonIndexed() : geometria.clone()
      matriz.makeRotationFromEuler(new THREE.Euler(rx, ry, 0))
      matriz.setPosition(x, y, z)
      return g.applyMatrix4(matriz)
    }),
  )
}

const ARRIBA_X = -Math.PI / 2 // un plano viendo hacia arriba
const HACIA_X = Math.PI / 2 // un plano viendo hacia +x (girado en y)

function soporteAluminio() {
  const yEscalon = 0.006
  const barrenos = [-0.0125, 0.0125]
  const cuerpo = unir([
    [new RoundedBoxGeometry(LADO, 0.03, LADO, 2, 0.0025), 0, -0.009, 0],
    [new RoundedBoxGeometry(0.03, 0.0195, LADO, 2, 0.0025), 0.009, 0.0142, 0],
  ])
  const chaflanes = unir([
    ...barrenos.map((z): Parte => [
      new THREE.RingGeometry(0.0042, 0.0062, 24),
      -0.0155,
      yEscalon + 0.0002,
      z,
      ARRIBA_X,
    ]),
    [
      new THREE.RingGeometry(0.0054, 0.0074, 24),
      0.009,
      0.0125,
      LADO / 2 + 0.0002,
    ],
  ])
  const hueco = (r: number) => new THREE.CircleGeometry(r, 18)
  const huecos = unir([
    ...barrenos.map((z): Parte => [
      hueco(0.0042),
      -0.0155,
      yEscalon + 0.0004,
      z,
      ARRIBA_X,
    ]),
    [hueco(0.0054), 0.009, 0.0125, LADO / 2 + 0.0004],
    // roscas al frente, atrás y en el costado
    [hueco(0.0021), -0.014, -0.011, LADO / 2 + 0.0004],
    [hueco(0.0021), 0.014, -0.013, LADO / 2 + 0.0004],
    [hueco(0.0021), -0.012, -0.011, -LADO / 2 - 0.0004, 0, Math.PI],
    [hueco(0.0021), 0.012, -0.011, -LADO / 2 - 0.0004, 0, Math.PI],
    [hueco(0.0021), LADO / 2 + 0.0004, -0.01, -0.012, 0, HACIA_X],
    [hueco(0.0021), LADO / 2 + 0.0004, -0.01, 0.012, 0, HACIA_X],
  ])
  return { cuerpo, chaflanes, huecos }
}

function carcasaPolimero() {
  const cuerpo = unir([
    [new RoundedBoxGeometry(0.036, 0.042, 0.042, 3, 0.003), 0, 0.003, 0],
    // brida de montaje
    [new RoundedBoxGeometry(LADO, 0.006, 0.044, 2, 0.002), 0, -0.021, 0],
    // costillas a los lados (ahí la toma la garra)
    ...[-0.011, 0, 0.011].flatMap((x) =>
      [-1, 1].map((lado): Parte => [
        new THREE.BoxGeometry(0.003, 0.034, 0.003),
        x,
        0.002,
        lado * 0.0225,
      ]),
    ),
    // cuerpo del conector a un costado y clip del otro
    [new RoundedBoxGeometry(0.006, 0.02, 0.028, 2, 0.0015), 0.021, 0.006, 0],
    [new THREE.BoxGeometry(0.004, 0.012, 0.014), -0.02, 0.008, 0],
  ])
  const insertos = unir(
    [-1, 1].map((lado): Parte => [
      new THREE.CylinderGeometry(0.0026, 0.0026, 0.0064, 16),
      lado * 0.0205,
      -0.0208,
      0,
    ]),
  )
  const huecos = unir([
    // boca del conector
    [
      new THREE.PlaneGeometry(0.022, 0.014),
      LADO / 2 + 0.0002,
      0.006,
      0,
      0,
      HACIA_X,
    ],
    // barreno de cada inserto
    ...[-1, 1].map((lado): Parte => [
      new THREE.CircleGeometry(0.0014, 12),
      lado * 0.0205,
      -0.0174,
      0,
      ARRIBA_X,
    ]),
  ])
  return { cuerpo, insertos, huecos }
}

export type Pieza3D = {
  grupo: THREE.Group
  al: THREE.Group
  pl: THREE.Group
  bruto: THREE.Mesh
  marca: THREE.Mesh // DataMatrix oscuro (programa de aluminio)
  marcaPl: THREE.Mesh // DataMatrix claro (programa de polímero)
}

export function crearPiezas(E: THREE.Group): Pieza3D[] {
  const aluminio = estandar(0xc2c8ce, { metalness: 1, roughness: 0.24 })
  const chaflan = estandar(0x9aa3ab, { metalness: 1, roughness: 0.32 })
  const pa66 = estandar(0x1f2226, { roughness: 0.55 })
  const laton = estandar(0xc9a44a, { metalness: 1, roughness: 0.3 })
  const enBruto = estandar(0x8a9199, { roughness: 0.7 })
  const negro = basico(0x0b0d10)

  const sop = soporteAluminio()
  const car = carcasaPolimero()
  const bloque = new RoundedBoxGeometry(LADO, LADO, LADO, 2, 0.004)
  const cuadro = new THREE.PlaneGeometry(MARCA.lado, MARCA.lado)

  const oscuros = [11, 29, 47, 83].map((s) =>
    calcomania(dataMatrix(s, '#14181c')),
  )
  const claros = [13, 31, 59, 97].map((s) =>
    calcomania(dataMatrix(s, '#eef2f4')),
  )
  const malla = (
    geometria: THREE.BufferGeometry,
    m: THREE.Material,
    padre: THREE.Object3D,
    sombra = true,
  ) => {
    const o = new THREE.Mesh(geometria, m)
    o.castShadow = sombra
    o.receiveShadow = sombra
    padre.add(o)
    return o
  }
  const marcaEn = (m: THREE.Material, padre: THREE.Object3D) => {
    const o = new THREE.Mesh(cuadro, m)
    o.position.set(MARCA.x, ARRIBA + 0.0003, 0)
    o.rotation.x = ARRIBA_X
    o.visible = false
    padre.add(o)
    return o
  }

  const lista: Pieza3D[] = []
  for (let i = 0; i < TOTAL_PIEZAS; i++) {
    const grupo = new THREE.Group()
    E.add(grupo)

    const al = new THREE.Group()
    grupo.add(al)
    malla(sop.cuerpo, aluminio, al)
    malla(sop.chaflanes, chaflan, al, false)
    malla(sop.huecos, negro, al, false)

    const pl = new THREE.Group()
    grupo.add(pl)
    malla(car.cuerpo, pa66, pl)
    malla(car.insertos, laton, pl, false)
    malla(car.huecos, negro, pl, false)

    const bruto = alta(new THREE.Mesh(bloque, enBruto), grupo, 0, 0, 0)

    // las dos marcas posibles, en el mismo lugar de la cara de arriba
    const marca = marcaEn(oscuros[i % 4], grupo)
    const marcaPl = marcaEn(claros[i % 4], grupo)
    lista.push({ grupo, al, pl, bruto, marca, marcaPl })
  }
  return lista
}
