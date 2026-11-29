// Las piezas de la línea, dos números de parte de un proveedor automotriz:
//   AL-4417  soporte maquinado de aluminio (barreno y puerto), lo detecta el inductivo
//   PA-2208  carcasa de polímero PA66 con costillas
// Mientras en vivo no se sabe su material, la pieza se ve en bruto (gris).
// La marca es un código DataMatrix arriba: oscuro si es por micropercusión (programa de
// aluminio) y claro si es el programa de polímero. Así se nota si el programa no coincide.
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { TOTAL_PIEZAS } from './medidas'
import { alta, basico, estandar, textura } from './materiales'

const LADO = 0.048
const ARRIBA = LADO / 2 + 0.0004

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

export type Pieza3D = {
  grupo: THREE.Group
  al: THREE.Group
  pl: THREE.Group
  bruto: THREE.Mesh
  marca: THREE.Mesh // DataMatrix oscuro (programa de aluminio)
  marcaPl: THREE.Mesh // DataMatrix claro (programa de polímero)
}

export function crearPiezas(E: THREE.Group): Pieza3D[] {
  const aluminio = estandar(0xc2c8ce, { metalness: 1, roughness: 0.26 })
  const pa66 = estandar(0x1f2226, { roughness: 0.55 })
  const enBruto = estandar(0x8a9199, { roughness: 0.7 })
  const negro = basico(0x0b0d10)
  const chaflan = estandar(0x8e969e, { metalness: 1, roughness: 0.35 })

  const cuerpoAl = new RoundedBoxGeometry(LADO, LADO, LADO, 2, 0.0035)
  const cuerpoPl = new RoundedBoxGeometry(LADO, LADO, LADO, 3, 0.006)
  const barreno = new THREE.CircleGeometry(0.0072, 24)
  const avellanado = new THREE.RingGeometry(0.0072, 0.0098, 24)
  const puerto = new THREE.CircleGeometry(0.0058, 20)
  const roscado = new THREE.CircleGeometry(0.0024, 12)
  const costilla = new THREE.BoxGeometry(0.003, 0.036, 0.004)
  const ranura = new THREE.PlaneGeometry(0.018, 0.008)
  const cuadro = new THREE.PlaneGeometry(0.016, 0.016)

  const oscuros = [11, 29, 47, 83].map((s) =>
    calcomania(dataMatrix(s, '#14181c')),
  )
  const claros = [13, 31, 59, 97].map((s) =>
    calcomania(dataMatrix(s, '#eef2f4')),
  )

  const plano = (
    geometria: THREE.BufferGeometry,
    m: THREE.Material,
    padre: THREE.Object3D,
    x: number,
    y: number,
    z: number,
    rx: number,
    ry = 0,
  ) => {
    const malla = new THREE.Mesh(geometria, m)
    malla.position.set(x, y, z)
    malla.rotation.set(rx, ry, 0)
    padre.add(malla)
    return malla
  }

  const lista: Pieza3D[] = []
  for (let i = 0; i < TOTAL_PIEZAS; i++) {
    const grupo = new THREE.Group()
    E.add(grupo)

    // AL-4417: bloque maquinado con barreno avellanado arriba, puerto al frente y roscas
    const al = new THREE.Group()
    grupo.add(al)
    alta(new THREE.Mesh(cuerpoAl, aluminio), al, 0, 0, 0)
    plano(barreno, negro, al, -0.011, ARRIBA + 0.0001, 0, -Math.PI / 2)
    plano(avellanado, chaflan, al, -0.011, ARRIBA, 0, -Math.PI / 2)
    plano(puerto, negro, al, -0.008, 0.002, LADO / 2 + 0.0004, 0)
    for (const z of [-0.013, 0.013])
      plano(roscado, negro, al, LADO / 2 + 0.0004, 0.006, z, 0, Math.PI / 2)

    // PA-2208: carcasa de polímero con costillas a los lados y la ranura del conector
    const pl = new THREE.Group()
    grupo.add(pl)
    alta(new THREE.Mesh(cuerpoPl, pa66), pl, 0, 0, 0)
    for (const lado of [-1, 1])
      for (const z of [-0.013, 0, 0.013])
        alta(
          new THREE.Mesh(costilla, pa66),
          pl,
          lado * (LADO / 2 + 0.001),
          0,
          z,
        )
    plano(ranura, negro, pl, 0, 0.004, LADO / 2 + 0.0004, 0)

    const bruto = alta(new THREE.Mesh(cuerpoAl, enBruto), grupo, 0, 0, 0)

    // las dos marcas posibles, en el mismo lugar de la cara de arriba
    const marca = plano(
      cuadro,
      oscuros[i % 4],
      grupo,
      0.01,
      ARRIBA + 0.0003,
      0,
      -Math.PI / 2,
    )
    const marcaPl = plano(
      cuadro,
      claros[i % 4],
      grupo,
      0.01,
      ARRIBA + 0.0003,
      0,
      -Math.PI / 2,
    )
    marca.visible = marcaPl.visible = false
    lista.push({ grupo, al, pl, bruto, marca, marcaPl })
  }
  return lista
}
