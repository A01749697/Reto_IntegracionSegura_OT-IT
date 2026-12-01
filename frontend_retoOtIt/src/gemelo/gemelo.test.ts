import { describe, expect, it } from 'vitest'
import {
  avanzarGemelo,
  crearGemelo,
  garraEnVivo,
  meterPiezas,
  ponerModo,
  ponerPasoInicial,
  ponerTorreta,
  ponerVelocidad,
  recibirNodoReal,
  recibirPasosReales,
  type Gemelo,
} from './gemelo'
import { GARRA_INACTIVA } from './garraReal'
import {
  CAJA_Y,
  CAJAS,
  enFila,
  lugarEnTarima,
  MANIPULADOR,
  PASO_EN_CARRIL,
  SURTIDOR,
  TARIMA,
  X_TOMA,
} from './medidas'
import type { Pieza } from './planta'
import { ESTADOS_TORRETA } from './nodos'

// Avanza en cuadros de 50 ms, como lo haría la pantalla.
function correr(gemelo: Gemelo, segundos: number) {
  for (let t = 0; t < segundos; t += 0.05) avanzarGemelo(gemelo, 0.05)
}

// Avanza hasta que se cumpla la condición (o se acabe el tiempo).
function correrHasta(gemelo: Gemelo, condicion: () => boolean, maximo = 30) {
  for (let t = 0; t < maximo && !condicion(); t += 0.05)
    avanzarGemelo(gemelo, 0.05)
}

const piezas = (gemelo: Gemelo) =>
  gemelo.senales.piezasAl + gemelo.senales.piezasPl

const enDeposito = (gemelo: Gemelo) =>
  gemelo.planta.piezas.filter(
    (p) => p.estado === 'linea' && Math.abs(p.x - X_TOMA) < 0.005,
  )

describe('gemelo en simulación', () => {
  it('arranca con la torreta en verde y sin banda: la pieza baja sola hasta el depósito', () => {
    const gemelo = crearGemelo('simulacion')
    expect(gemelo.senales.torreVerde).toBe(false)
    correr(gemelo, 0.1)
    expect(gemelo.senales.torreVerde).toBe(true)
    expect(gemelo.senales.torreRoja).toBe(false)
    correrHasta(gemelo, () => gemelo.senales.ls4)
    expect(enDeposito(gemelo)).toHaveLength(1)
    expect(gemelo.planta.piezas.filter((p) => p.marcada)).toHaveLength(1)
  })

  it('la garra toma la pieza del depósito y la clasifica con su propio sensor de metal', () => {
    const gemelo = crearGemelo('simulacion')
    correrHasta(gemelo, () => gemelo.senales.tCiclo > 0)
    // la primera pieza del almacén es de aluminio
    expect(gemelo.senales.piezasAl).toBe(1)
    expect(gemelo.senales.piezasPl).toBe(0)
    expect(gemelo.senales.tCiclo).toBeGreaterThan(2)
    expect(gemelo.senales.tCiclo).toBeLessThan(6)
  })

  it('los pistones y la garra trabajan al mismo tiempo', () => {
    const gemelo = crearGemelo('simulacion')
    let juntos = false
    for (let t = 0; t < 12; t += 0.05) {
      avanzarGemelo(gemelo, 0.05)
      if (gemelo.senales.paso > 0 && gemelo.senales.pasoGarra > 0) juntos = true
    }
    expect(juntos).toBe(true)
  })

  it('con la torreta en rojo los pistones terminan su pieza y se detienen; la garra vacía el depósito', () => {
    const gemelo = crearGemelo('simulacion')
    correr(gemelo, 1)
    ponerTorreta(gemelo, ESTADOS_TORRETA.roja)
    correr(gemelo, 0.1)
    expect(gemelo.senales.torreRoja).toBe(true)
    expect(gemelo.senales.torreVerde).toBe(false)
    correr(gemelo, 20)
    expect(gemelo.plc.pistones.estado).toBe('REPOSO')
    expect(gemelo.plc.garra.estado).toBe('REPOSO')
    expect(gemelo.plc.ciclos).toBe(1)
    expect(piezas(gemelo)).toBe(1)
    expect(gemelo.senales.ls4).toBe(false)
  })

  it('al volver a verde los pistones siguen', () => {
    const gemelo = crearGemelo('simulacion')
    ponerTorreta(gemelo, ESTADOS_TORRETA.roja)
    correr(gemelo, 5)
    expect(gemelo.plc.ciclos).toBe(0)
    ponerTorreta(gemelo, ESTADOS_TORRETA.verde)
    correrHasta(gemelo, () => piezas(gemelo) === 1)
    expect(piezas(gemelo)).toBe(1)
  })

  it('la garra no depende de la torreta: si hay pieza en el depósito, la toma aunque esté en rojo', () => {
    const gemelo = crearGemelo('simulacion')
    correrHasta(gemelo, () => gemelo.senales.ls4)
    ponerTorreta(gemelo, ESTADOS_TORRETA.roja)
    correr(gemelo, 15)
    // todo lo que empezaron los pistones terminó clasificado por la garra
    expect(piezas(gemelo)).toBeGreaterThanOrEqual(1)
    expect(piezas(gemelo)).toBe(gemelo.plc.ciclos)
    expect(gemelo.senales.ls4).toBe(false)
  })

  it('los pistones no sueltan otra pieza mientras el depósito esté ocupado', () => {
    const gemelo = crearGemelo('simulacion')
    for (let t = 0; t < 40; t += 0.05) {
      avanzarGemelo(gemelo, 0.05)
      expect(enDeposito(gemelo).length).toBeLessThanOrEqual(1)
    }
  })

  it('a las cuatro piezas cierra la caja y la pasa a la tarima', () => {
    // el azar alterna para que las piezas recicladas no cambien la cuenta
    let turno = 0
    const gemelo = crearGemelo('simulacion', () => (turno++ % 2 ? 0.9 : 0.1))
    correr(gemelo, 60)
    expect(gemelo.senales.cajasAl).toBeGreaterThanOrEqual(1)
    expect(gemelo.planta.tarima[0]).toBe('al')
  })

  it('la velocidad adelanta la secuencia', () => {
    const lento = crearGemelo('simulacion')
    const rapido = crearGemelo('simulacion')
    ponerVelocidad(rapido, 3)
    correr(lento, 12)
    correr(rapido, 12)
    expect(piezas(rapido)).toBeGreaterThan(piezas(lento))
  })
})

describe('carriles de la garra', () => {
  // Corre la simulación y anota a qué carril (1 a 4) llevó la garra cada pieza.
  function destinos(gemelo: Gemelo, segundos: number) {
    const lista: { carril: number; tipo: string }[] = []
    let anterior = 0
    for (let t = 0; t < segundos; t += 0.05) {
      avanzarGemelo(gemelo, 0.05)
      const { posX, materialGarra } = gemelo.senales
      if (posX !== anterior && posX > 0)
        lista.push({ carril: posX, tipo: materialGarra })
      anterior = posX
    }
    return lista
  }

  it('aluminio va a los carriles 1-2 y plástico a los 3-4, cuatro en cada uno', () => {
    const gemelo = crearGemelo('simulacion')
    ponerVelocidad(gemelo, 4)
    const lista = destinos(gemelo, 200)
    const al = lista.filter((d) => d.tipo === 'al').map((d) => d.carril)
    const pl = lista.filter((d) => d.tipo === 'pl').map((d) => d.carril)
    expect(al.length).toBeGreaterThanOrEqual(9)
    expect(pl.length).toBeGreaterThanOrEqual(9)
    expect(al.slice(0, 9)).toEqual([1, 1, 1, 1, 2, 2, 2, 2, 1])
    expect(pl.slice(0, 9)).toEqual([3, 3, 3, 3, 4, 4, 4, 4, 3])
  })

  it('las piezas se forman en el carril y bajan juntas a la caja cuando son cuatro', () => {
    const gemelo = crearGemelo('simulacion')
    ponerVelocidad(gemelo, 4)
    const enCarril = (i: number) =>
      gemelo.planta.piezas.filter(
        (p) => p.estado === 'carril' && p.carril === i,
      )
    let maximo = 0
    let vacioTrasLleno = false
    for (let t = 0; t < 120; t += 0.05) {
      avanzarGemelo(gemelo, 0.05)
      const n = enCarril(0).length
      if (maximo === 4 && n === 0) vacioTrasLleno = true
      maximo = Math.max(maximo, n)
    }
    expect(maximo).toBe(4)
    expect(vacioTrasLleno).toBe(true)
    expect(gemelo.senales.cajasAl).toBeGreaterThan(0)
  })

  it('no se atora: sigue empacando de los dos materiales mucho rato', () => {
    const gemelo = crearGemelo('simulacion')
    ponerVelocidad(gemelo, 8)
    correr(gemelo, 600)
    expect(gemelo.senales.cajasAl).toBeGreaterThanOrEqual(4)
    expect(gemelo.senales.cajasPl).toBeGreaterThanOrEqual(4)
  }, 30_000)
})

describe('gemelo en vivo', () => {
  const T0 = Date.parse('2026-11-24T20:00:00.000Z')

  // Los cambios de TAB_PASO como los da /historial: un paso cada `cada` segundos.
  const pasos = (lista: number[], desde = T0, cada = 1.2) =>
    lista.map((valor, i) => ({
      ts: new Date(desde + i * cada * 1000).toISOString(),
      valor,
    }))

  // Prepara el gemelo como queda tras la primera consulta (la celda en reposo).
  function enReposo() {
    const gemelo = crearGemelo('vivo')
    recibirPasosReales(gemelo, pasos([0], T0 - 60_000))
    return gemelo
  }

  // Corre y anota cada paso real que el gemelo mostró.
  function recorrido(gemelo: Gemelo, segundos: number) {
    const vistos: number[] = []
    for (let t = 0; t < segundos; t += 0.05) {
      avanzarGemelo(gemelo, 0.05)
      const paso = gemelo.senales.pasoReal
      if (paso !== null && paso !== vistos[vistos.length - 1]) vistos.push(paso)
    }
    return vistos
  }

  const enAlmacen = (gemelo: Gemelo) =>
    gemelo.planta.piezas.filter((p) => p.estado === 'almacen').length

  describe('el empujador (PD-1) sigue los cambios, no un valor viejo', () => {
    // un ciclo completo del S7-1516; llega uno cada 12 s, como lo va dando el historian
    const ciclo = (c: number) =>
      pasos([1, 2, 3, 4, 5, 7, 8, 9, 0], T0 + c * 12_000)

    for (const [nodo, nombre] of [
      ['TAB_EMPUJA_EXT', 'EXT'],
      ['TAB_EMPUJA_RET', 'RET'],
    ] as const) {
      it(`con ${nombre} en 1 desde antes, empuja una pieza en cada ciclo`, () => {
        const gemelo = enReposo()
        // lo que quedó en el historian: el 0 nunca se alcanzó a guardar
        recibirNodoReal(gemelo, nodo, pasos([1], T0 - 60_000))
        const antes = enAlmacen(gemelo)
        let empujes = 0
        let afuera = false
        for (let t = 0; t < 45; t += 0.05) {
          const c = Math.round(t / 0.05)
          if (c % 240 === 0 && c / 240 < 3)
            recibirPasosReales(gemelo, ciclo(c / 240))
          avanzarGemelo(gemelo, 0.05)
          if (gemelo.senales.yA && !afuera) empujes++
          afuera = gemelo.senales.yA
        }
        expect(empujes).toBe(3)
        expect(enAlmacen(gemelo)).toBeLessThan(antes)
      })
    }

    it('un pulso de EXT y RET mueve el pistón aunque el paso no se haya guardado', () => {
      const gemelo = enReposo()
      recibirNodoReal(gemelo, 'TAB_EMPUJA_EXT', pasos([0], T0 - 60_000))
      recibirNodoReal(gemelo, 'TAB_EMPUJA_RET', pasos([0], T0 - 60_000))
      recibirNodoReal(gemelo, 'TAB_EMPUJA_EXT', pasos([1, 0], T0, 1))
      recibirNodoReal(gemelo, 'TAB_EMPUJA_RET', pasos([1, 0], T0 + 2000, 1))
      const vistos: boolean[] = []
      for (let t = 0; t < 8; t += 0.05) {
        avanzarGemelo(gemelo, 0.05)
        if (vistos.at(-1) !== gemelo.senales.yA) vistos.push(gemelo.senales.yA)
      }
      expect(vistos).toEqual([false, true, false])
    })
  })

  describe('la garra (S7-300) va aparte de los pistones (S7-1516)', () => {
    const HORA = 3_600_000

    it('con el S7-300 apagado la garra no se mueve y las piezas se apilan en el depósito', () => {
      const gemelo = enReposo()
      // la estación de la garra está apagada: solo hay lo que quedó en el historian
      recibirNodoReal(gemelo, 'GRIP', pasos([1], T0 - HORA))
      recibirNodoReal(gemelo, 'ALUMINIO_DETECTADO', pasos([1], T0 - HORA))
      meterPiezas(gemelo, ['pl', 'al'])
      // dos ciclos de los pistones
      recibirPasosReales(gemelo, pasos([1, 2, 3, 4, 5, 7, 8, 9, 0]))
      expect(recorrido(gemelo, 14)).toEqual([0, 1, 2, 3, 4, 5, 7, 8, 9, 0])
      recibirPasosReales(
        gemelo,
        pasos([1, 2, 3, 4, 5, 6, 8, 9, 0], T0 + 12_000),
      )
      let garraQuieta = true
      for (let t = 0; t < 20; t += 0.05) {
        avanzarGemelo(gemelo, 0.05)
        if (gemelo.senales.pasoGarra !== 0 || gemelo.senales.yZ)
          garraQuieta = false
      }
      expect(garraQuieta).toBe(true)
      expect(piezas(gemelo)).toBe(0)
      expect(garraEnVivo(gemelo)).toBe(false)
      // las dos quedaron en el depósito, una sobre otra
      const enHueco = gemelo.planta.piezas
        .filter((p) => p.estado === 'linea' && p.x > X_TOMA - 0.01)
        .sort((a, b) => a.y - b.y)
      expect(enHueco).toHaveLength(2)
      expect(enHueco[1].y - enHueco[0].y).toBeCloseTo(0.0485, 3)
    })

    it('los datos del S7-300 con otra hora no mueven los pasos del S7-1516', () => {
      const gemelo = enReposo()
      recibirNodoReal(gemelo, 'GRIP', pasos([0], T0 - HORA))
      meterPiezas(gemelo, ['pl'])
      recibirPasosReales(gemelo, pasos([1, 2, 3, 4, 5, 7, 8, 9, 0]))
      // el reloj del S7-300 va dos horas adelante
      recibirNodoReal(gemelo, 'GRIP', pasos([1, 0], T0 + 2 * HORA, 1))
      expect(recorrido(gemelo, 20)).toEqual([0, 1, 2, 3, 4, 5, 7, 8, 9, 0])
    })

    it('el S7-300 cuenta como activo mientras manda cambios; si se calla, se olvidan sus trabajos', () => {
      const gemelo = enReposo()
      recibirNodoReal(gemelo, 'GRIP', pasos([0], T0 - HORA))
      correr(gemelo, 1)
      expect(garraEnVivo(gemelo)).toBe(false)
      recibirNodoReal(gemelo, 'GRIP', pasos([1, 0], T0, 1))
      correr(gemelo, 5)
      expect(garraEnVivo(gemelo)).toBe(true)
      expect(gemelo.plc.garra.porTrabajos).toBe(true)
      correr(gemelo, GARRA_INACTIVA + 5)
      expect(garraEnVivo(gemelo)).toBe(false)
      // en vivo la garra nunca trabaja sola
      expect(gemelo.plc.garra.porTrabajos).toBe(true)
      expect(gemelo.plc.garra.trabajos).toEqual([])
    })
  })

  it('sin pasos reales los pistones no se mueven, aunque la torreta esté en verde', () => {
    const gemelo = crearGemelo('vivo')
    ponerTorreta(gemelo, ESTADOS_TORRETA.verde)
    const antes = enAlmacen(gemelo)
    correr(gemelo, 10)
    expect(enAlmacen(gemelo)).toBe(antes)
    expect(gemelo.senales.torreVerde).toBe(true)
    expect(gemelo.senales.pasoReal).toBeNull()
  })

  it('la primera consulta solo dice en qué paso quedó la celda, sin repetir historia', () => {
    const gemelo = crearGemelo('vivo')
    const antes = enAlmacen(gemelo)
    recibirPasosReales(gemelo, pasos([2, 3, 4, 5, 6, 8, 9], T0 - 60_000))
    expect(recorrido(gemelo, 3)).toEqual([9])
    expect(enAlmacen(gemelo)).toBe(antes)
  })

  it('repite un ciclo real: empuja, sella según el material y la garra real la clasifica', () => {
    const gemelo = enReposo()
    recibirNodoReal(gemelo, 'GRIP', pasos([0], T0 - 60_000))
    recibirNodoReal(gemelo, 'ALUMINIO_DETECTADO', pasos([0], T0 - 60_000))
    meterPiezas(gemelo, ['pl'])
    recibirPasosReales(gemelo, pasos([1, 2, 3, 4, 5, 7, 8, 9, 0]))
    const vistos = recorrido(gemelo, 20)
    expect(vistos).toEqual([0, 1, 2, 3, 4, 5, 7, 8, 9, 0])
    // la pinza real cierra: la garra del gemelo toma la pieza del depósito
    recibirNodoReal(gemelo, 'GRIP', pasos([1, 0], T0 + 20_000, 1))
    correrHasta(gemelo, () => piezas(gemelo) === 1)
    expect(gemelo.senales.piezasPl).toBe(1)
    const pieza = gemelo.planta.ultimaSacada
    expect(pieza?.tipo).toBe('pl')
    expect(pieza?.marcada).toBe(true)
    expect(pieza?.sello).toBe('pl')
  })

  it('pasa por los pasos que no quedaron en el historian, con el sello del material', () => {
    const gemelo = enReposo()
    meterPiezas(gemelo, ['al'])
    // al colector se le fueron el 0, el 1, el 4 y el sello
    recibirPasosReales(gemelo, pasos([2, 3, 5, 8, 9], T0, 1.5))
    expect(recorrido(gemelo, 20)).toEqual([0, 1, 2, 3, 4, 5, 6, 8, 9])
    expect(gemelo.planta.ultimaSacada?.sello).toBe('al')
  })

  it('el paso de sello real manda, aunque el contador diga otro material', () => {
    const gemelo = enReposo()
    meterPiezas(gemelo, ['al'])
    recibirPasosReales(gemelo, pasos([2, 3, 4, 5, 7, 8, 9]))
    recorrido(gemelo, 20)
    // así se ve en la escena cuando el sello y el sensor no coinciden
    expect(gemelo.planta.ultimaSacada?.tipo).toBe('al')
    expect(gemelo.planta.ultimaSacada?.sello).toBe('pl')
  })

  it('si el contador llega después de que la pieza salió, la pieza gris toma su material', () => {
    const gemelo = enReposo()
    recibirPasosReales(gemelo, pasos([2, 3, 4, 5]))
    recorrido(gemelo, 11)
    const pieza = gemelo.planta.ultimaSacada
    expect(pieza?.conocida).toBe(false)
    meterPiezas(gemelo, ['al'])
    expect(pieza?.conocida).toBe(true)
    expect(pieza?.tipo).toBe('al')
    expect(gemelo.porEntrar).toEqual([])
  })

  it('en el almacén solo tienen color las piezas ya contadas; las demás son grises', () => {
    const gemelo = enReposo()
    const almacen = () =>
      gemelo.planta.piezas
        .filter((p) => p.estado === 'almacen')
        .sort((a, b) => a.fila - b.fila)
    expect(almacen().every((p) => !p.conocida)).toBe(true)
    meterPiezas(gemelo, ['pl', 'al'])
    const [primera, segunda, tercera] = almacen()
    expect([primera.tipo, primera.conocida]).toEqual(['pl', true])
    expect([segunda.tipo, segunda.conocida]).toEqual(['al', true])
    expect(tercera.conocida).toBe(false)
  })

  it('sin historial, muestra el paso de la última lectura; el historial manda después', () => {
    const gemelo = crearGemelo('vivo')
    ponerPasoInicial(gemelo, 8)
    expect(recorrido(gemelo, 1)).toEqual([8])
    recibirPasosReales(gemelo, pasos([5], T0 - 60_000))
    ponerPasoInicial(gemelo, 8)
    expect(recorrido(gemelo, 3)).toEqual([9, 0, 1, 2, 3, 4, 5])
  })

  it('no acumula más de las últimas seis piezas contadas', () => {
    const gemelo = enReposo()
    meterPiezas(gemelo, Array(10).fill('pl'))
    expect(gemelo.porEntrar).toHaveLength(6)
  })

  it('en simulación no se usan los pasos ni los contadores reales', () => {
    const gemelo = crearGemelo('simulacion')
    meterPiezas(gemelo, ['al'])
    recibirPasosReales(gemelo, pasos([2, 3]))
    expect(gemelo.porEntrar).toEqual([])
    expect(gemelo.repeticion.paso).toBeNull()
    expect(gemelo.planta.piezas.every((p) => p.conocida)).toBe(true)
  })

  it('al cambiar de modo empieza limpio', () => {
    const gemelo = crearGemelo('simulacion')
    correr(gemelo, 6)
    ponerModo(gemelo, 'vivo')
    expect(gemelo.senales.marcha).toBe(false)
    expect(gemelo.plc.pistones.estado).toBe('REPOSO')
    expect(gemelo.plc.garra.estado).toBe('REPOSO')
    expect(
      gemelo.planta.piezas.every(
        (p) =>
          p.estado === 'almacen' ||
          p.estado === 'caja' ||
          p.estado === 'empaque',
      ),
    ).toBe(true)
    correr(gemelo, 5)
    expect(gemelo.senales.paso).toBe(0)
  })
})

describe('torreta de tres luces', () => {
  // anota qué luces se vieron prendidas durante un rato
  function luces(gemelo: Gemelo, segundos: number) {
    const vistas = {
      verde: false,
      amarilla: false,
      apagada: false,
      roja: false,
    }
    for (let t = 0; t < segundos; t += 0.05) {
      avanzarGemelo(gemelo, 0.05)
      const s = gemelo.senales
      if (s.torreVerde) vistas.verde = true
      if (s.torreRoja) vistas.roja = true
      if (s.torreAmarilla) vistas.amarilla = true
      else vistas.apagada = true
    }
    return vistas
  }

  it('2 es amarillo fijo y detiene los pistones como el rojo', () => {
    const gemelo = crearGemelo('simulacion')
    ponerTorreta(gemelo, ESTADOS_TORRETA.amarilla)
    expect(luces(gemelo, 2)).toEqual({
      verde: false,
      amarilla: true,
      apagada: false,
      roja: false,
    })
    expect(gemelo.senales.marcha).toBe(false)
  })

  it('4 es amarillo parpadeando', () => {
    const gemelo = crearGemelo('vivo')
    ponerTorreta(gemelo, ESTADOS_TORRETA.reset)
    expect(luces(gemelo, 2)).toEqual({
      verde: false,
      amarilla: true,
      apagada: true,
      roja: false,
    })
  })

  it('una sola luz a la vez; cualquier otro valor, todas apagadas', () => {
    const gemelo = crearGemelo('vivo')
    ponerTorreta(gemelo, ESTADOS_TORRETA.verde)
    correr(gemelo, 0.1)
    const { torreVerde, torreAmarilla, torreRoja } = gemelo.senales
    expect([torreVerde, torreAmarilla, torreRoja]).toEqual([true, false, false])
    ponerTorreta(gemelo, 9)
    correr(gemelo, 0.1)
    expect(
      gemelo.senales.torreVerde ||
        gemelo.senales.torreAmarilla ||
        gemelo.senales.torreRoja,
    ).toBe(false)
  })
})

describe('canaletas y pick & place', () => {
  it('en la canaleta las piezas se recargan una en otra y la primera en el tope', () => {
    const gemelo = crearGemelo('simulacion')
    ponerVelocidad(gemelo, 4)
    let revisadas = 0
    for (let t = 0; t < 120; t += 0.05) {
      avanzarGemelo(gemelo, 0.05)
      gemelo.planta.carriles.forEach((carril, i) => {
        const fila = gemelo.planta.piezas
          .filter((p) => p.estado === 'carril' && p.carril === i)
          .sort((a, b) => a.lugar - b.lugar)
        if (fila.length < 4 || fila.some((p) => p.v !== 0)) return
        // formadas (antes de empezar a soltar): el tope arriba, la de adelante recargada
        // en él y las demás pegadas
        if (!carril.soltando) expect(carril.compuerta).toBe(0)
        expect(fila[0].z).toBeCloseTo(enFila(0), 6)
        for (let k = 1; k < fila.length; k++)
          expect(fila[k - 1].z - fila[k].z).toBeCloseTo(PASO_EN_CARRIL, 6)
        revisadas++
      })
    }
    expect(revisadas).toBeGreaterThan(0)
    // miden 48 mm: pegadas, sin encimarse
    expect(PASO_EN_CARRIL).toBeGreaterThanOrEqual(0.048)
    expect(PASO_EN_CARRIL).toBeLessThan(0.05)
  })

  it('solo sale una pieza de la canaleta cuando el tope de escape está abajo', () => {
    // a velocidad normal: cada cuadro es corto y se alcanza a ver el tope abajo
    const gemelo = crearGemelo('simulacion')
    const antes = new Map<Pieza, string>()
    let salidas = 0
    for (let t = 0; t < 240; t += 0.05) {
      avanzarGemelo(gemelo, 0.05)
      for (const p of gemelo.planta.piezas) {
        if (antes.get(p) === 'carril' && p.estado === 'banda') {
          expect(gemelo.planta.carriles[p.carril].compuerta).toBeGreaterThan(
            0.9,
          )
          salidas++
        }
        antes.set(p, p.estado)
      }
    }
    expect(salidas).toBeGreaterThanOrEqual(4)
  })

  it('el pick & place lleva cada pieza a su lugar del contenedor, sin repetir lugar', () => {
    const gemelo = crearGemelo('simulacion')
    ponerVelocidad(gemelo, 4)
    const { manipulador, piezas } = gemelo.planta
    const enPinza = new Set<Pieza>()
    const antes = new Map<Pieza, string>()
    let empacadas = 0
    for (let t = 0; t < 150; t += 0.05) {
      avanzarGemelo(gemelo, 0.05)
      for (const p of piezas) {
        if (p.estado === 'empaque') {
          // va en la pinza
          enPinza.add(p)
          expect(manipulador.pieza).toBe(p)
          expect([p.x, p.y, p.z]).toEqual([
            manipulador.x,
            manipulador.y,
            manipulador.z,
          ])
        }
        if (p.estado === 'caja' && antes.get(p) !== 'caja') {
          // llegó por la pinza y quedó en su lugar
          expect(enPinza.has(p)).toBe(true)
          expect(p.x).toBeCloseTo(CAJAS[p.caja].x + p.destino[0], 6)
          expect(p.y).toBeCloseTo(CAJA_Y + p.destino[1], 6)
          expect(p.z).toBeCloseTo(CAJAS[p.caja].z + p.destino[2], 6)
          empacadas++
        }
        antes.set(p, p.estado)
      }
      // en cada contenedor, un lugar por pieza
      for (const indice of [0, 1]) {
        const lugares = piezas
          .filter(
            (p) =>
              p.caja === indice &&
              (p.estado === 'caja' || p.estado === 'empaque'),
          )
          .map((p) => p.destino.join())
        expect(new Set(lugares).size).toBe(lugares.length)
      }
    }
    expect(empacadas).toBeGreaterThanOrEqual(8)
  })

  it('sin piezas que empacar, el pick & place espera arriba de la banda', () => {
    const gemelo = crearGemelo('simulacion')
    const { manipulador } = gemelo.planta
    expect(manipulador.estado).toBe('espera')
    expect(manipulador.x).toBe(MANIPULADOR.casa.x)
    expect(manipulador.z).toBe(MANIPULADOR.casa.z)
    expect(manipulador.y).toBe(MANIPULADOR.arriba)
    correr(gemelo, 2)
    expect(manipulador.estado).toBe('espera')
  })
})

describe('empaque y embarque', () => {
  it('el surtidor lleva cada contenedor tapado a la tarima, sin meterse a la mesa ni a la tarima', () => {
    // el azar alterna para que haya de los dos números de parte
    let turno = 0
    const gemelo = crearGemelo('simulacion', () => (turno++ % 2 ? 0.9 : 0.1))
    ponerVelocidad(gemelo, 3)
    const estados = new Set<string>()
    for (let t = 0; t < 120; t += 0.05) {
      avanzarGemelo(gemelo, 0.05)
      const e = gemelo.planta.empacador
      estados.add(e.estado)
      // la mesa termina en x = 1.01 y la tarima empieza en z = 0.74
      expect(e.x).toBeGreaterThanOrEqual(SURTIDOR.tomarX - 1e-6)
      expect(e.z).toBeLessThanOrEqual(TARIMA.z - 0.2)
      // deja cada contenedor parado frente a la columna de su lugar
      const caja = gemelo.planta.cajas[e.caja]
      if (e.estado === 'deja' && caja.estado === 'cargada') {
        const lugar = lugarEnTarima(gemelo.planta.tarima.length)
        expect(e.x).toBeCloseTo(TARIMA.x + lugar.x, 2)
      }
    }
    expect([...estados]).toEqual(
      expect.arrayContaining([
        'espera',
        'va',
        'toma',
        'lleva',
        'deja',
        'regresa',
      ]),
    )
    const { cajasAl, cajasPl } = gemelo.senales
    expect(cajasAl + cajasPl).toBeGreaterThanOrEqual(1)
    // el montacargas cambia la tarima cada 12 contenedores
    expect(gemelo.planta.tarima.length % 12).toBe((cajasAl + cajasPl) % 12)
  })

  it('cada pieza marcada lleva su serie, y se anota a qué canaleta y contenedor fue', () => {
    let turno = 0
    const gemelo = crearGemelo('simulacion', () => (turno++ % 2 ? 0.9 : 0.1))
    ponerVelocidad(gemelo, 3)
    correr(gemelo, 90)
    const { trazas, consecutivo } = gemelo.planta
    expect(consecutivo).toBeGreaterThan(3)
    expect(trazas[0].serie).toBe(consecutivo)
    // las series van en orden, la más nueva primero
    expect(trazas.map((t) => t.serie)).toEqual(
      [...trazas.map((t) => t.serie)].sort((a, b) => b - a),
    )
    const viejas = trazas.slice(-3)
    expect(viejas.every((t) => t.carril !== null)).toBe(true)
    expect(viejas.some((t) => t.contenedor !== null)).toBe(true)
  })
})
