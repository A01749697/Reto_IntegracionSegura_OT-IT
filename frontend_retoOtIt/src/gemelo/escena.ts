// Arma la escena 3D, la mantiene al día con el gemelo y atiende la cámara.
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { construirCelda } from './celda'
import { construirMaquina } from './maquina'
import { KLT } from './klt'
import { crearEtiquetas, type Rect } from './etiquetas'
import { avanzarGemelo, type Gemelo } from './gemelo'
import { crearMateriales, prender } from './materiales'
import {
  ALTURA_MESA,
  alturaPlataforma,
  BANDA,
  CAJA_Y,
  CAJAS,
  ESCALA,
  lugarEnTarima,
  mesaAMundo,
  mundoAMesa,
  PLACA,
  TARIMA,
  PARADAS_CARRO,
  PIEZAS_VISIBLES_ALMACEN,
  X_ALMACEN,
  Y_PIEZA,
  Z_LINEA,
} from './medidas'
import { construirNave, GABINETE } from './nave'
import { crearNavegacion, type ModoNavegacion } from './navegacion'
import type { SenalDigital } from './senales'
import { construirTablero } from './tablero'
import { crearTrabajadores, type Agarre } from './trabajadores'
import { VISTAS, type Vista } from './vistas'

type Opciones = {
  lienzo: HTMLCanvasElement
  capaEtiquetas: HTMLElement
  gemelo: Gemelo
  // Rectangulos de la pagina que tapan la vista, para no poner etiquetas debajo.
  obstaculos: () => DOMRect[]
  alRefrescar: () => void
}

// en el mismo orden que los focos de las tarjetas del PLC
const ENTRADAS: SenalDigital[] = [
  'ls1',
  'ls2',
  'ls3',
  'ls4',
  'sc1',
  'sc2',
  'si1',
  'si2',
  'si3',
  'b0',
  'c1',
  'z0',
  'z1',
  'xOk',
]
const SALIDAS: SenalDigital[] = [
  'yA',
  'yB',
  'yC',
  'yT',
  'yZ',
  'yG',
  'torreVerde',
  'torreAmarilla',
  'torreRoja',
]

const FONDO = 0x1c252d
const SEGUNDOS_REFRESCO = 0.1
const SEGUNDOS_VUELO = 0.9

function luces(escena: THREE.Scene) {
  escena.add(new THREE.HemisphereLight(0xe6edf3, 0x3a4148, 0.75))
  const sol = new THREE.DirectionalLight(0xffffff, 2.2)
  sol.position.set(3.2, 6.5, 4)
  sol.castShadow = true
  sol.shadow.mapSize.set(3072, 3072)
  Object.assign(sol.shadow.camera, {
    left: -5,
    right: 5,
    top: 5,
    bottom: -5,
    near: 1,
    far: 18,
  })
  sol.shadow.bias = -0.0004
  sol.shadow.normalBias = 0.01
  escena.add(sol)
  const relleno = new THREE.DirectionalLight(0x9fc4e0, 0.5)
  relleno.position.set(-3, 2, -1.5)
  escena.add(relleno)
}

// Libera la memoria de la tarjeta grafica al salir de la pantalla.
function liberar(escena: THREE.Scene) {
  escena.traverse((objeto) => {
    const { geometry, material } = objeto as THREE.Mesh
    geometry?.dispose()
    for (const m of [material ?? []].flat()) {
      for (const valor of Object.values(m)) {
        if (valor instanceof THREE.Texture) valor.dispose()
      }
      m.dispose()
    }
  })
}

// Lanza un error si el navegador no puede abrir WebGL.
export function crearEscena({
  lienzo,
  capaEtiquetas,
  gemelo,
  obstaculos,
  alRefrescar,
}: Opciones) {
  const { senales, planta } = gemelo

  const pintor = new THREE.WebGLRenderer({ canvas: lienzo, antialias: true })
  pintor.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  pintor.shadowMap.enabled = true
  pintor.shadowMap.type = THREE.PCFSoftShadowMap
  pintor.toneMapping = THREE.ACESFilmicToneMapping
  pintor.toneMappingExposure = 1.05

  const escena = new THREE.Scene()
  escena.background = new THREE.Color(FONDO)
  escena.fog = new THREE.Fog(FONDO, 14, 34)
  const ambiente = new THREE.PMREMGenerator(pintor)
  const reflejos = ambiente.fromScene(new RoomEnvironment(), 0.04)
  escena.environment = reflejos.texture
  luces(escena)

  const camara = new THREE.PerspectiveCamera(38, 1, 0.05, 50)
  camara.position.set(...VISTAS.General.desde)
  const orbita = new OrbitControls(camara, lienzo)
  orbita.target.set(...VISTAS.General.hacia)
  orbita.enableDamping = true
  orbita.minDistance = 0.2
  orbita.maxDistance = 18
  orbita.maxPolarAngle = Math.PI * 0.495
  orbita.zoomToCursor = true
  // lo que no se atraviesa al caminar: la máquina, la mesa elevadora y el gabinete
  const navegacion = crearNavegacion(camara, lienzo, orbita, [
    {
      x0: -PLACA.x - 0.03,
      x1: PLACA.x + 0.03,
      z0: -PLACA.z - 0.03,
      z1: PLACA.z + 0.03,
      alto: 2.35,
    },
    {
      x0: TARIMA.x - TARIMA.largo / 2 - 0.05,
      x1: TARIMA.x + TARIMA.largo / 2 + 0.25,
      z0: TARIMA.z - TARIMA.fondo / 2 - 0.05,
      z1: TARIMA.z + TARIMA.fondo / 2 + 0.05,
      alto: 1.5,
    },
    {
      x0: GABINETE.x - 0.42,
      x1: GABINETE.x + 0.42,
      z0: GABINETE.z - 0.22,
      z1: GABINETE.z + 0.22,
      alto: 2.1,
    },
  ])

  const m = crearMateriales()
  // en vivo, la pieza cuyo material todavía no se sabe
  const nave = construirNave(escena, m)
  const trabajadores = crearTrabajadores(escena)
  let reloj = 0
  const maquina = construirMaquina(escena, m)
  // el mecanismo, sobre la placa de la máquina y a su escala
  const mesa = new THREE.Group()
  mesa.position.y = ALTURA_MESA
  mesa.scale.setScalar(ESCALA)
  escena.add(mesa)
  const celda = construirCelda(escena, mesa, m)
  const tablero = construirTablero(
    mesa,
    m,
    celda.pistones,
    maquina.soporteTorreta,
  )
  const etiquetas = crearEtiquetas(capaEtiquetas, planta)

  let lecturasVistas = planta.lecturas
  let destello = 0

  // Dónde va un contenedor (coordenadas de la mesa, porque el contenedor cuelga de ella;
  // y es su fondo): en la máquina, en manos del surtidor, o bajando a su lugar en la tarima.
  type Lugar = { x: number; y: number; z: number; giro: number }
  const suave = (v: number) => {
    const k = Math.min(1, Math.max(0, v))
    return k * k * (3 - 2 * k)
  }
  const mezcla = (a: Lugar, b: Lugar, k: number): Lugar => ({
    x: a.x + (b.x - a.x) * k,
    y: a.y + (b.y - a.y) * k,
    z: a.z + (b.z - a.z) * k,
    giro: a.giro + (b.giro - a.giro) * k,
  })
  const desdeMundo = (x: number, y: number, z: number, giro: number) => {
    const [mx, my, mz] = mundoAMesa([x, y, z])
    return { x: mx, y: my, z: mz, giro }
  }
  // el lugar n de la tarima (con la plataforma a la altura que tendrá al ponerlo); va con
  // el lado largo de frente
  function enTarima(n: number): Lugar {
    const lugar = lugarEnTarima(n)
    return desdeMundo(
      TARIMA.x + lugar.x,
      alturaPlataforma(n) + lugar.y,
      TARIMA.z + lugar.z,
      Math.PI / 2,
    )
  }
  function posicionCaja(i: number): Lugar {
    const enMesa: Lugar = { x: CAJAS[i].x, y: CAJA_Y, z: CAJAS[i].z, giro: 0 }
    const caja = planta.cajas[i]
    const e = planta.empacador
    if (caja.estado !== 'cargada' || e.caja !== i) return enMesa
    // a la altura de la cintura, tomado de las asas, con el lado largo de través
    const adelante = 0.3
    const enManos = desdeMundo(
      e.x + Math.sin(e.giro) * adelante,
      0.87,
      e.z + Math.cos(e.giro) * adelante,
      e.giro + Math.PI / 2,
    )
    if (e.estado === 'toma')
      return mezcla(enMesa, enManos, suave((e.t - 0.55) / 0.4))
    if (e.estado === 'deja')
      return mezcla(enManos, enTarima(planta.tarima.length), suave(e.t / 0.7))
    return enManos
  }

  // Las manos del surtidor: van al contenedor al tomarlo, lo llevan y lo sueltan en la tarima.
  function agarreDelSurtidor(): Agarre | null {
    const e = planta.empacador
    let peso = 0
    let lugar: Lugar | null = null
    if (e.estado === 'toma') {
      peso = suave(e.t / 0.5)
      lugar = posicionCaja(e.caja)
    } else if (e.estado === 'lleva') {
      peso = 1
      lugar = posicionCaja(e.caja)
    } else if (e.estado === 'deja') {
      peso = 1 - suave((e.t - 0.72) / 0.26)
      // ya entregado, el contenedor se queda en la tarima (el último que se puso)
      lugar =
        planta.cajas[e.caja].estado === 'cargada'
          ? posicionCaja(e.caja)
          : enTarima(planta.tarima.length - 1)
    }
    if (!lugar || peso <= 0) return null
    const [x, y, z] = mesaAMundo([lugar.x, lugar.y + KLT.alto / 2, lugar.z])
    return { x, y, z, peso }
  }

  let plataforma = alturaPlataforma(planta.tarima.length)

  // Pone cada pieza de la escena donde dice el gemelo.
  function pintar() {
    const { pistones } = celda
    for (const clave of ['A', 'B', 'C', 'Z', 'T'] as const) {
      pistones[clave].vastago.position.x =
        planta.extension[clave] * pistones[clave].carrera
    }
    prender(pistones.B.leds[0], senales.b0)
    prender(pistones.B.leds[1], senales.ls3)
    prender(pistones.C.leds[1], senales.c1)
    prender(pistones.Z.leds[0], senales.z0)
    prender(pistones.Z.leds[1], senales.z1)
    for (const { dedo, lado } of pistones.Z.dedos)
      dedo.position.z = lado * (0.0375 - planta.carro.pinza * 0.009)

    celda.carro.position.x = planta.carro.x
    celda.acomodarCadena(planta.carro.x)
    celda.banderas.forEach((foco, i) =>
      prender(foco, Math.abs(planta.carro.x - PARADAS_CARRO[i]) < 0.004),
    )

    planta.cajas.forEach((caja, i) => {
      const { grupo, tapa } = celda.cajas[i]
      const lugar = posicionCaja(i)
      grupo.position.set(lugar.x, lugar.y, lugar.z)
      grupo.rotation.y = lugar.giro
      grupo.scale.setScalar(Math.max(0.001, caja.escala))
      tapa.visible = caja.cierre > 0
      tapa.position.y = KLT.alto + 0.003 + (1 - caja.cierre) * 0.06
    })
    celda.tarima.subir(plataforma)
    celda.tarima.lugares.forEach((porTipo, i) => {
      const tipo = planta.tarima[i]
      porTipo.al.visible = tipo === 'al'
      porTipo.pl.visible = tipo === 'pl'
    })

    planta.piezas.forEach((pieza, i) => {
      const { grupo, al, pl, bruto, marca, marcaPl } = celda.piezas[i]
      const variante = !pieza.conocida ? 'bruto' : pieza.tipo
      al.visible = variante === 'al'
      pl.visible = variante === 'pl'
      bruto.visible = variante === 'bruto'
      // la marca la decide el programa de marcado (oscura por micropercusión, clara en polímero)
      marca.visible = pieza.marcada && pieza.sello !== 'pl'
      marcaPl.visible = pieza.marcada && pieza.sello === 'pl'
      grupo.visible = true
      grupo.scale.setScalar(1)
      grupo.rotation.set(0, 0, 0)
      if (pieza.estado === 'almacen') {
        grupo.visible = pieza.fila < PIEZAS_VISIBLES_ALMACEN
        grupo.position.set(
          X_ALMACEN,
          Y_PIEZA + (pieza.fila + planta.caida) * 0.05,
          Z_LINEA,
        )
      } else if (pieza.estado === 'caja') {
        // dentro de su contenedor, donde quiera que esté (en la mesa o cargado)
        const lugar = posicionCaja(pieza.caja)
        const escala = planta.cajas[pieza.caja].escala
        const [dx, dy, dz] = pieza.destino
        const cos = Math.cos(lugar.giro)
        const sen = Math.sin(lugar.giro)
        grupo.scale.setScalar(Math.max(0.001, escala))
        grupo.position.set(
          lugar.x + (dx * cos + dz * sen) * escala,
          lugar.y + dy * escala,
          lugar.z + (-dx * sen + dz * cos) * escala,
        )
        grupo.rotation.y = lugar.giro
      } else {
        grupo.position.set(pieza.x, pieza.y, pieza.z)
        grupo.rotation.x = pieza.giro
      }
    })

    // el lector DMC se prende un momento con cada marca que verifica
    if (planta.lecturas !== lecturasVistas) {
      lecturasVistas = planta.lecturas
      destello = 0.45
    }
    celda.lector.emissiveIntensity = destello > 0 ? 3 : 0

    for (const [clave, foco] of Object.entries(celda.focos))
      prender(foco, senales[clave as keyof typeof celda.focos])
    const { torreta, cpu } = tablero
    for (const [luz, encendida] of [
      [torreta.verde, senales.torreVerde],
      [torreta.amarilla, senales.torreAmarilla],
      [torreta.roja, senales.torreRoja],
    ] as const) {
      luz.lente.emissiveIntensity = encendida ? 2.6 : 0.05
      luz.halo.opacity = encendida ? 0.75 : 0
    }
    ;[
      senales.yA,
      senales.yB,
      senales.yC,
      senales.yZ,
      senales.yG,
      !senales.xOk,
    ].forEach((encendida, i) => prender(tablero.valvulas[i], encendida))
    ENTRADAS.forEach((clave, i) =>
      prender(tablero.entradas[i], senales[clave], 3),
    )
    SALIDAS.forEach((clave, i) =>
      prender(tablero.salidas[i], senales[clave], 3),
    )
    prender(cpu.alimentada, true)
    prender(cpu.corriendo, true)
    prender(cpu.detenida, false)
    prender(cpu.falla, false)
    tablero.aguja.rotation.z =
      Math.PI * 0.75 - (senales.presion / 10) * Math.PI * 1.5
  }

  // --- camara: vuelo suave hacia la vista elegida
  let vuelo: {
    t: number
    desde: THREE.Vector3
    hacia: THREE.Vector3
    desdeFinal: THREE.Vector3
    haciaFinal: THREE.Vector3
  } | null = null
  const cancelarVuelo = () => {
    vuelo = null
  }
  orbita.addEventListener('start', cancelarVuelo)
  // en recorrido la cámara la mueve la navegación: tocar la escena también detiene el vuelo
  const cancelarEnRecorrido = () => {
    if (navegacion.modo() === 'recorrido') vuelo = null
  }
  lienzo.addEventListener('pointerdown', cancelarEnRecorrido)
  lienzo.addEventListener('wheel', cancelarEnRecorrido)

  // --- bucle de dibujo
  let ancho = 0
  let alto = 0
  function ajustarTamano() {
    const w = lienzo.clientWidth
    const h = lienzo.clientHeight
    if ((w === ancho && h === alto) || w === 0 || h === 0) return
    ancho = w
    alto = h
    pintor.setSize(w, h, false)
    camara.aspect = w / h
    camara.updateProjectionMatrix()
  }

  let tapados: Rect[] = []
  let ultimoTapados = 0
  function medirObstaculos(ahora: number) {
    if (ahora - ultimoTapados < 400) return
    ultimoTapados = ahora
    const origen = lienzo.getBoundingClientRect()
    tapados = obstaculos()
      .filter((r) => r.width > 0)
      .map((r) => [
        r.left - origen.left,
        r.top - origen.top,
        r.right - origen.left,
        r.bottom - origen.top,
      ])
  }

  let anterior = performance.now()
  let sinRefrescar = 0
  let cuadroPendiente = 0
  function cuadro(ahora: number) {
    // el primer cuadro puede traer una marca de tiempo anterior a la de arranque
    const segundos = Math.min(Math.max(0, (ahora - anterior) / 1000), 0.1)
    anterior = ahora
    ajustarTamano()
    avanzarGemelo(gemelo, segundos)
    pintar()
    reloj += segundos
    // la banda avanza siempre; el desviador apunta a la caja de la última pieza
    const { banda } = celda
    banda.costillas.offset.x -=
      (BANDA.velocidad * segundos * banda.costillas.repeat.x) / banda.largo
    const giro = { al: 0.55, pl: -0.55 }[gemelo.planta.desvio ?? 'al'] ?? 0
    banda.desviador.rotation.y += (giro - banda.desviador.rotation.y) * 0.12
    destello = Math.max(0, destello - segundos)
    // la mesa elevadora baja (o sube, con tarima nueva) despacio
    plataforma +=
      (alturaPlataforma(planta.tarima.length) - plataforma) *
      Math.min(1, segundos * 2.5)
    trabajadores.animar(
      reloj,
      planta.empacador,
      agarreDelSurtidor(),
      senales.torreta === 3 || senales.torreta === 4,
    )

    if (navegacion.mover(segundos)) vuelo = null
    if (vuelo) {
      vuelo.t = Math.min(1, vuelo.t + segundos / SEGUNDOS_VUELO)
      const k = vuelo.t * vuelo.t * (3 - 2 * vuelo.t)
      camara.position.lerpVectors(vuelo.desde, vuelo.desdeFinal, k)
      orbita.target.lerpVectors(vuelo.hacia, vuelo.haciaFinal, k)
      navegacion.seguirVuelo(orbita.target)
      if (vuelo.t >= 1) vuelo = null
    }
    if (navegacion.modo() === 'orbita') orbita.update()
    // de cerca no se dibuja el resguardo, para ver el mecanismo
    maquina.guarda.visible = !maquina.ocultarResguardo(camara.position)
    pintor.render(escena, camara)

    medirObstaculos(ahora)
    const foco = navegacion.foco()
    etiquetas.pintar(
      camara,
      camara.position.distanceTo(foco) > 3.6,
      foco,
      maquina.guarda.visible,
      ancho,
      alto,
      senales,
      tapados,
    )

    sinRefrescar += segundos
    if (sinRefrescar > SEGUNDOS_REFRESCO) {
      sinRefrescar = 0
      nave.pintarPantalla(senales)
      alRefrescar()
    }
    cuadroPendiente = requestAnimationFrame(cuadro)
  }
  nave.pintarPantalla(senales)
  cuadroPendiente = requestAnimationFrame(cuadro)

  return {
    irAVista(vista: Vista) {
      vuelo = {
        t: 0,
        desde: camara.position.clone(),
        hacia: orbita.target.clone(),
        desdeFinal: new THREE.Vector3(...VISTAS[vista].desde),
        haciaFinal: new THREE.Vector3(...VISTAS[vista].hacia),
      }
    },
    mostrarEtiquetas: etiquetas.mostrar,
    ponerNavegacion(modo: ModoNavegacion) {
      vuelo = null
      navegacion.ponerModo(modo)
    },
    destruir() {
      cancelAnimationFrame(cuadroPendiente)
      orbita.removeEventListener('start', cancelarVuelo)
      lienzo.removeEventListener('pointerdown', cancelarEnRecorrido)
      lienzo.removeEventListener('wheel', cancelarEnRecorrido)
      navegacion.destruir()
      orbita.dispose()
      etiquetas.destruir()
      liberar(escena)
      reflejos.dispose()
      ambiente.dispose()
      pintor.dispose()
    },
  }
}

export type Escena = ReturnType<typeof crearEscena>
