import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { TARJETA } from '../comun/estilos'
import Segmentos from '../comun/Segmentos'
import MarcoPanel from '../panel/MarcoPanel'
import { duracion, fechaHora } from '../panel/tiempo'
import type {
  PuntoHistorial,
  ResultadoCambios,
  ResultadoHistorial,
  ResultadoLecturas,
} from './apiLecturas'
import {
  colorTorreta,
  compararTorreta,
  estadoEnlace,
  piezasNuevas,
  resumirLecturas,
  type Contadores,
  type Enlace,
  type LecturasCelda,
  latidoDetenido,
  vigilarLatido,
  type VigiaLatido,
} from './enVivo'
import {
  crearGemelo,
  meterPiezas,
  ponerPasoInicial,
  recibirNodoReal,
  recibirPasosReales,
  ponerModo,
  ponerTorreta,
  ponerVelocidad,
  serieGrabada,
  tomarInstantanea,
  type Instantanea,
  type Modo,
} from './gemelo'
import { ESTADOS_TORRETA, NODOS, NODOS_EMPUJADOR } from './nodos'
import {
  CLAVES_PASOS,
  ENTRADAS,
  SALIDAS,
  type FilaSenal,
  type Tono,
} from './senales'
import { NODOS_GARRA } from './garraReal'
import { NUMERO_PARTE } from './medidas'
import { NOMBRES_VISTAS, type Vista } from './vistas'
import type { ModoNavegacion } from './navegacion'

// three.js solo se descarga al abrir esta pantalla
const VistaCelda = lazy(() => import('./VistaCelda'))

type Props = {
  obtenerLecturas: () => Promise<ResultadoLecturas>
  obtenerHistorial: (
    plc: string,
    variable: string,
    desde: Date,
    hasta: Date,
  ) => Promise<ResultadoHistorial>
  obtenerCambios: (
    plc: string,
    nodos: readonly string[],
    desde: Date,
  ) => Promise<ResultadoCambios>
  sesionCaducada: () => void
}

// Los cambios de TAB_PASO se piden desde el último que llegó (la primera vez, los más
// recientes que haya, sean de cuando sean). Así no importa si el reloj del colector y el
// del navegador no coinciden. hasta queda lejos en el futuro por la misma razón.
const INICIO_HISTORIAL = new Date(0)
const DIAS_ADELANTO = 365
// Si en este tiempo no llegó ningún cambio de paso, se avisa que la celda está quieta.
export const SEGUNDOS_PASO_QUIETO = 60

type Consulta = {
  enlace: Enlace
  lecturas: LecturasCelda | null
}

// La celda no cambió de paso en un rato: ts del último cambio que hay en el historian
// (null si no hay ninguno). undefined = sí se está moviendo, o aún no se sabe.
type PasoQuieto = { ultimo: string | null } | undefined

// Cada cuántos segundos se piden las lecturas más recientes y, si no hay /lecturas/cambios,
// el historial de cada nodo.
const SEGUNDOS_LECTURAS = 5
const SEGUNDOS_HISTORIAL = 2

// Los nodos que se repiten en el gemelo, agrupados por estación: una consulta por estación.
type Grupo = { plc: string; nodos: string[] }
const GRUPOS: Grupo[] = [
  {
    plc: NODOS.paso.plc,
    nodos: [
      NODOS.paso.nodo,
      ...Object.values(NODOS_EMPUJADOR).map((n) => n.nodo),
    ],
  },
  { plc: 'S7-300', nodos: Object.values(NODOS_GARRA).map((n) => n.nodo) },
]

const MODOS: Modo[] = ['vivo', 'simulacion']
const NAVEGACIONES: ModoNavegacion[] = ['orbita', 'recorrido']

const ENLACES: Record<Enlace, string> = {
  conectando: 'border-linea text-suave',
  en_vivo: 'border-ok/50 bg-ok/10 text-ok',
  atrasado: 'border-alerta/50 bg-alerta/10 text-alerta',
  sin_lecturas: 'border-linea text-suave',
  sin_conexion: 'border-alerta/50 bg-alerta/10 text-alerta',
}

const FOCO: Record<Tono, string> = {
  ok: 'bg-ok',
  acento: 'bg-acento',
  aviso: 'bg-[#f2b233]',
  alerta: 'bg-alerta',
}

// Lo que pasa en cada paso, dicho sin tecnicismos: del 1 al 4 los pistones, 5 y 6 la garra.
const FRASES_PASO = [
  'alimentar',
  'identificar',
  'marcar',
  'soltar',
  'tomar',
  'clasificar',
] as const

type Torreta = 'verde' | 'amarilla' | 'roja'
const TORRETAS: Torreta[] = ['verde', 'amarilla', 'roja']

const AVISO =
  'rounded-md border border-alerta/50 bg-alerta/10 px-2.5 py-1.5 text-[12px] leading-snug text-alerta'

function textoTorreta(valor: number | null, t: TFunction): string {
  const color = colorTorreta(valor)
  if (color === null) return t('gemelo.lecturas.sinDato')
  if (color === 'otro') return t('gemelo.lecturas.torretaOtro', { valor })
  return t(`gemelo.lecturas.torreta_${color}`)
}

const CHIP =
  'rounded-md border px-2.5 py-1 text-[12px] font-semibold whitespace-nowrap'
const PANEL = `${TARJETA} mt-3 flex flex-col gap-4 p-4 lg:absolute lg:mt-0 lg:bg-panel/90 lg:backdrop-blur`
const SUBTITULO =
  'mb-2 text-[12px] font-bold tracking-wide text-suave uppercase'

// Lo que hacen ahora los dos procesos. Pueden ir al mismo tiempo: los pistones preparan
// la siguiente pieza mientras la garra clasifica la anterior.
function frase(
  i: Instantanea,
  modo: Modo,
  enlace: Enlace,
  t: TFunction,
): string {
  const partes: string[] = []
  const pistones = FRASES_PASO[i.paso - 1]
  const garra = FRASES_PASO[i.pasoGarra - 1]
  if (pistones) partes.push(t(`gemelo.frases.${pistones}`))
  if (garra) partes.push(t(`gemelo.frases.${garra}`))
  if (partes.length === 0 && i.empacando)
    partes.push(t('gemelo.frases.empacando'))
  if (partes.length > 0) return partes.join(' ')
  if (i.marcha) return t('gemelo.frases.esperandoPieza')
  if (i.torreta === ESTADOS_TORRETA.amarilla)
    return t('gemelo.frases.mantenimiento')
  if (i.torreta === ESTADOS_TORRETA.reset) return t('gemelo.frases.reset')
  if (modo === 'simulacion') return t('gemelo.frases.paroSimulacion')
  if (enlace === 'en_vivo' || enlace === 'atrasado')
    return t('gemelo.frases.paroTorreta')
  return t('gemelo.frases.sinLecturas')
}

function chipTorreta(i: Instantanea, t: TFunction) {
  const aviso = 'border-aviso/50 bg-aviso/10 text-aviso'
  switch (i.torreta) {
    case ESTADOS_TORRETA.verde:
      return {
        texto: t('gemelo.estadoCelda.marcha'),
        clases: 'border-ok/50 bg-ok/10 text-ok',
      }
    case ESTADOS_TORRETA.amarilla:
      return { texto: t('gemelo.estadoCelda.mantenimiento'), clases: aviso }
    case ESTADOS_TORRETA.reset:
      return { texto: t('gemelo.estadoCelda.reset'), clases: aviso }
    case ESTADOS_TORRETA.roja:
      return {
        texto: t('gemelo.estadoCelda.paro'),
        clases: 'border-alerta/50 bg-alerta/10 text-alerta',
      }
    default:
      return {
        texto: t('gemelo.estadoCelda.sinDato'),
        clases: 'border-linea text-suave',
      }
  }
}

function chipGarra(i: Instantanea, t: TFunction) {
  return i.pasoGarra > 0
    ? {
        texto: t('gemelo.estadoCelda.garraTrabajando'),
        clases: 'border-acento/50 bg-acento/10 text-acento',
      }
    : {
        texto: t('gemelo.estadoCelda.garraEspera'),
        clases: 'border-linea text-suave',
      }
}

// Una sección del panel que se abre y se cierra (para no llenar la vista).
function Plegable({
  titulo,
  abierto = false,
  children,
}: {
  titulo: string
  abierto?: boolean
  children: React.ReactNode
}) {
  return (
    <details open={abierto} className="group">
      <summary
        className={`${SUBTITULO} mb-0 flex cursor-pointer list-none items-center justify-between gap-2 hover:text-texto [&::-webkit-details-marker]:hidden`}
      >
        {titulo}
        <span
          aria-hidden="true"
          className="text-[14px] leading-none transition-transform group-open:rotate-90"
        >
          ›
        </span>
      </summary>
      <div className="mt-2 flex flex-col gap-3">{children}</div>
    </details>
  )
}

function ListaSenales({
  titulo,
  filas,
  i,
}: {
  titulo: string
  filas: FilaSenal[]
  i: Instantanea
}) {
  const { t } = useTranslation()
  return (
    <div>
      <h2 className={SUBTITULO}>{titulo}</h2>
      <ul className="flex flex-col gap-1">
        {filas.map(({ clave, tono }) => (
          <li key={clave} className="flex items-center gap-2 text-[12.5px]">
            <span
              aria-hidden="true"
              className={`h-2 w-2 shrink-0 rounded-full ${i[clave] ? FOCO[tono] : 'bg-suave/35'}`}
            />
            <span className="flex-1">{t(`gemelo.senales.${clave}`)}</span>
            <span className="sr-only">
              {i[clave] ? t('gemelo.encendida') : t('gemelo.apagada')}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

// Trazabilidad: las últimas piezas marcadas, con su serie, número de parte, si el lector
// verificó el código y a dónde fue (canaleta y contenedor KLT).
function Trazabilidad({ i }: { i: Instantanea }) {
  const { t } = useTranslation()
  const recientes = i.trazas.slice(0, 5)
  return (
    <div>
      {recientes.length === 0 ? (
        <p className="text-[12px] text-suave">{t('gemelo.traza.vacia')}</p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {recientes.map((traza) => {
            const estado = !traza.conocida
              ? 'pendiente'
              : traza.sello === traza.tipo
                ? 'verificada'
                : 'noCoincide'
            const destino = [
              traza.carril && t('gemelo.traza.canaleta', { n: traza.carril }),
              traza.contenedor &&
                t('gemelo.traza.contenedor', {
                  id: `${traza.tipo.toUpperCase()}-${String(traza.contenedor).padStart(4, '0')}`,
                }),
            ].filter(Boolean)
            return (
              <li
                key={traza.serie}
                className="rounded-md border border-linea px-2 py-1.5 text-[11.5px] leading-snug"
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-mono font-bold">
                    {serieGrabada(i.lote, traza.serie)}
                  </span>
                  <span
                    className={`font-semibold ${
                      estado === 'verificada'
                        ? 'text-ok'
                        : estado === 'noCoincide'
                          ? 'text-alerta'
                          : 'text-suave'
                    }`}
                  >
                    {t(`gemelo.traza.${estado}`)}
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-2 text-suave">
                  <span>
                    {traza.conocida
                      ? NUMERO_PARTE[traza.tipo]
                      : t('gemelo.traza.sinMaterial')}
                  </span>
                  <span className="text-right">
                    {destino.length
                      ? destino.join(' · ')
                      : t('gemelo.traza.enProceso')}
                  </span>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

function Valores({
  titulo,
  valores,
}: {
  titulo?: string
  valores: [nombre: string, valor: string][]
}) {
  return (
    <div>
      {titulo && <h2 className={SUBTITULO}>{titulo}</h2>}
      <dl className="flex flex-col gap-1">
        {valores.map(([nombre, valor]) => (
          <div
            key={nombre}
            className="flex items-baseline justify-between gap-3 text-[12.5px]"
          >
            <dt className="text-suave">{nombre}</dt>
            <dd className="font-bold tabular-nums">{valor}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

// Lo que manda la celda real. Es de solo lectura: desde aquí no se le ordena nada.
function LecturasReales({
  consulta,
  pasoQuieto,
}: {
  consulta: Consulta
  pasoQuieto: PasoQuieto
}) {
  const { t } = useTranslation()
  const { lecturas } = consulta

  if (!lecturas || lecturas.ultima === null) {
    return (
      <div>
        <h2 className={SUBTITULO}>{t('gemelo.lecturas.titulo')}</h2>
        <p className="text-[12.5px] leading-snug text-suave">
          {consulta.enlace === 'sin_conexion'
            ? t('gemelo.lecturas.sinConexion')
            : t('gemelo.lecturas.sinLectura')}
        </p>
      </div>
    )
  }
  const sinDato = t('gemelo.lecturas.sinDato')
  const comparacion = compararTorreta(lecturas)
  // la torreta ya está en el chip de arriba; la real (S7-1200) solo cuando llegue
  const torretaReal: [string, string][] =
    lecturas.torretaReal === null
      ? []
      : [
          [
            t('gemelo.lecturas.torretaReal'),
            textoTorreta(lecturas.torretaReal, t),
          ],
        ]
  const tabla = (
    <>
      <Valores
        valores={[
          ...torretaReal,
          [
            t('gemelo.lecturas.piezasAluminio'),
            lecturas.piezasAluminio === null
              ? sinDato
              : String(lecturas.piezasAluminio),
          ],
          [
            t('gemelo.lecturas.piezasOtras'),
            lecturas.piezasOtras === null
              ? sinDato
              : String(lecturas.piezasOtras),
          ],
          [
            t('gemelo.lecturas.paso'),
            lecturas.paso === null
              ? sinDato
              : t('gemelo.lecturas.pasoValor', {
                  paso: lecturas.paso,
                  nombre: t(`gemelo.pasosReales.${lecturas.paso}`, {
                    defaultValue: '—',
                  }),
                }),
          ],
        ]}
      />
      <p className="text-[12px] leading-snug text-suave">
        {t('gemelo.lecturas.ultima', { fecha: fechaHora(lecturas.ultima) })}
      </p>
    </>
  )
  return (
    <>
      {pasoQuieto && (
        <p role="status" className={AVISO}>
          {pasoQuieto.ultimo
            ? t('gemelo.lecturas.pasoQuieto', {
                fecha: fechaHora(pasoQuieto.ultimo),
              })
            : t('gemelo.lecturas.pasoSinRegistros')}
        </p>
      )}
      {comparacion === 'luces' && (
        <p role="alert" className={AVISO}>
          {t('gemelo.lecturas.alertaLuces')}
        </p>
      )}
      {comparacion === 'distinta' && (
        <p role="alert" className={AVISO}>
          {t('gemelo.lecturas.alertaDistinta', {
            real: textoTorreta(lecturas.torretaReal, t),
            tablero: textoTorreta(lecturas.torreta, t),
          })}
        </p>
      )}
      <Plegable titulo={t('gemelo.lecturas.titulo')}>{tabla}</Plegable>
    </>
  )
}

export default function PaginaGemelo({
  obtenerLecturas,
  obtenerHistorial,
  obtenerCambios,
  sesionCaducada,
}: Props) {
  const { t, i18n } = useTranslation()
  const [gemelo] = useState(() => crearGemelo('vivo'))
  const [modo, setModo] = useState<Modo>('vivo')
  const [instantanea, setInstantanea] = useState(() => tomarInstantanea(gemelo))
  const [consulta, setConsulta] = useState<Consulta>({
    enlace: 'conectando',
    lecturas: null,
  })
  const [pasoQuieto, setPasoQuieto] = useState<PasoQuieto>(undefined)
  const [vista, setVista] = useState<Vista>('General')
  // cada vez que se pide una vista la cámara vuela a ella (aunque sea la misma)
  const [vuelos, setVuelos] = useState(0)
  const elegirVista = useCallback((nombre: Vista) => {
    setVista(nombre)
    setVuelos((n) => n + 1)
  }, [])

  // las teclas 1 a 8 cambian de vista (salvo escribiendo en un campo)
  useEffect(() => {
    const alPresionar = (evento: KeyboardEvent) => {
      if (evento.ctrlKey || evento.metaKey || evento.altKey) return
      const destino = evento.target as HTMLElement | null
      if (destino?.closest?.('input, textarea, select, [contenteditable]'))
        return
      const nombre = NOMBRES_VISTAS[Number(evento.key) - 1]
      if (/^[1-9]$/.test(evento.key) && nombre) elegirVista(nombre)
    }
    window.addEventListener('keydown', alPresionar)
    return () => window.removeEventListener('keydown', alPresionar)
  }, [elegirVista])
  const [navegacion, setNavegacion] = useState<ModoNavegacion>('orbita')
  const [conEtiquetas, setConEtiquetas] = useState(true)
  const [conPaneles, setConPaneles] = useState(true)
  // en vivo: cuánto lleva la línea sin dar señales de vida (null: está conectada)
  const [segundosSinLatido, setSegundosSinLatido] = useState<number | null>(
    null,
  )
  const [velocidad, setVelocidad] = useState(1)
  const [torretaSimulada, setTorretaSimulada] = useState<Torreta>('verde')
  const marco = useRef<HTMLDivElement>(null)

  // En vivo: las lecturas más recientes (torreta, contadores, nodos de cada estación) cada
  // 5 s, y los cambios del paso, del empujador y de la garra cada segundo, para repetirlos
  // en orden casi al mismo tiempo que la celda.
  useEffect(() => {
    if (modo !== 'vivo') return
    let vigente = true
    let contadores: Contadores | null = null
    let vigia: VigiaLatido | null = null
    let ultimoPaso: string | null = null // ts del último TAB_PASO recibido
    let cambioLocal = Date.now() // hora del navegador del último cambio nuevo
    let quieto: string | null | undefined = undefined
    let vuelta = 0
    // /lecturas/cambios trae los de una estación en una sola consulta; si no responde
    // (un backend sin ese endpoint), se sigue con /historial nodo por nodo
    let usarCambios = true
    let fallos = 0
    const desdeNodo: Record<string, string> = {} // último ts recibido de cada nodo
    const desdeGrupo: Record<string, string> = {} // y de cada estación
    const pidiendo: Record<string, boolean> = {}

    const recibir = (nodo: string, puntos: PuntoHistorial[]) => {
      if (puntos.length) {
        const ts = puntos[puntos.length - 1].ts
        desdeNodo[nodo] = ts
        const plc = GRUPOS.find((g) => g.nodos.includes(nodo))?.plc
        if (plc && (!desdeGrupo[plc] || ts > desdeGrupo[plc]))
          desdeGrupo[plc] = ts
      }
      if (nodo !== NODOS.paso.nodo) {
        recibirNodoReal(gemelo, nodo, puntos)
        return
      }
      const nuevos = puntos.filter(
        (p) => ultimoPaso === null || Date.parse(p.ts) > Date.parse(ultimoPaso),
      )
      if (nuevos.length && ultimoPaso !== null) cambioLocal = Date.now()
      if (nuevos.length) ultimoPaso = nuevos[nuevos.length - 1].ts
      recibirPasosReales(gemelo, puntos)
    }

    const porHistorial = (grupo: Grupo) => {
      const hasta = new Date(Date.now() + DIAS_ADELANTO * 24 * 3600 * 1000)
      for (const nodo of grupo.nodos) {
        const desde = desdeNodo[nodo]
          ? new Date(desdeNodo[nodo])
          : INICIO_HISTORIAL
        obtenerHistorial(grupo.plc, nodo, desde, hasta).then((resultado) => {
          if (vigente && resultado.ok) recibir(nodo, resultado.puntos)
        })
      }
    }

    const porCambios = (grupo: Grupo) => {
      if (pidiendo[grupo.plc]) return
      pidiendo[grupo.plc] = true
      obtenerCambios(
        grupo.plc,
        grupo.nodos,
        new Date(desdeGrupo[grupo.plc]),
      ).then((resultado) => {
        pidiendo[grupo.plc] = false
        if (!vigente) return
        if (!resultado.ok) {
          if (resultado.motivo === 'sesion') sesionCaducada()
          else if (++fallos >= 3) usarCambios = false
          return
        }
        fallos = 0
        const porNodo: Record<string, PuntoHistorial[]> = {}
        for (const { nodo, ts, valor } of resultado.cambios)
          (porNodo[nodo] ??= []).push({ ts, valor })
        for (const [nodo, puntos] of Object.entries(porNodo))
          recibir(nodo, puntos)
        // venía recortado: se pide lo que sigue sin esperar
        if (resultado.truncado) porCambios(grupo)
      })
    }

    const consultar = () =>
      obtenerLecturas().then((resultado) => {
        if (!vigente) return
        if (!resultado.ok) {
          if (resultado.motivo === 'sesion') sesionCaducada()
          else setConsulta({ enlace: 'sin_conexion', lecturas: null })
          return
        }
        const ahora = Date.now()
        const lecturas = resumirLecturas(resultado.lecturas)
        vigia = vigilarLatido(vigia, lecturas.latido, ahora)
        setSegundosSinLatido(latidoDetenido(vigia, ahora))
        // cada pieza que contó el S7-1516 entra al gemelo con su material real
        const conteo = piezasNuevas(contadores, lecturas)
        contadores = conteo.contadores
        meterPiezas(gemelo, conteo.nuevas)
        // mientras el historial no diga nada, al menos se muestra el paso en que está
        ponerPasoInicial(gemelo, lecturas.paso)
        ponerTorreta(gemelo, lecturas.torreta)
        setConsulta({
          enlace: estadoEnlace(lecturas, ahora),
          lecturas,
        })
      })

    const cadaSegundo = () => {
      vuelta++
      if (vuelta % SEGUNDOS_LECTURAS === 0) consultar()
      for (const grupo of GRUPOS) {
        // la primera vez (o sin /lecturas/cambios) se pide por /historial
        if (usarCambios && desdeGrupo[grupo.plc]) porCambios(grupo)
        else if (vuelta % SEGUNDOS_HISTORIAL === 0) porHistorial(grupo)
      }
      const ahoraQuieto =
        Date.now() - cambioLocal >= SEGUNDOS_PASO_QUIETO * 1000
          ? ultimoPaso
          : undefined
      if (ahoraQuieto !== quieto) {
        quieto = ahoraQuieto
        setPasoQuieto(quieto === undefined ? undefined : { ultimo: quieto })
      }
    }
    consultar()
    for (const grupo of GRUPOS) porHistorial(grupo)
    const reloj = setInterval(cadaSegundo, 1000)
    return () => {
      vigente = false
      clearInterval(reloj)
    }
  }, [
    modo,
    gemelo,
    obtenerLecturas,
    obtenerHistorial,
    obtenerCambios,
    sesionCaducada,
  ])

  const refrescar = useCallback(
    () => setInstantanea(tomarInstantanea(gemelo)),
    [gemelo],
  )
  // los paneles que flotan sobre la vista; las etiquetas no se ponen debajo
  const obstaculos = useCallback(
    () =>
      [...(marco.current?.querySelectorAll('[data-obstaculo]') ?? [])].map(
        (panel) => panel.getBoundingClientRect(),
      ),
    [],
  )

  function cambiarModo(nuevo: Modo) {
    ponerModo(gemelo, nuevo)
    setTorretaSimulada('verde')
    setConsulta({ enlace: 'conectando', lecturas: null })
    setSegundosSinLatido(null)
    setPasoQuieto(undefined)
    setModo(nuevo)
  }

  function cambiarTorreta(torreta: Torreta) {
    ponerTorreta(gemelo, ESTADOS_TORRETA[torreta])
    setTorretaSimulada(torreta)
  }

  const i = instantanea
  const enVivo = modo === 'vivo'
  const torreta = chipTorreta(i, t)
  const garra = chipGarra(i, t)
  const enlace = ENLACES[consulta.enlace]
  // si el que no responde es el panel, eso es lo que se dice
  const sinComunicacion =
    enVivo &&
    segundosSinLatido !== null &&
    (consulta.enlace === 'en_vivo' || consulta.enlace === 'atrasado')

  return (
    <MarcoPanel titulo={t('gemelo.titulo')}>
      <div className="flex flex-wrap items-center gap-3">
        <Segmentos
          etiqueta={t('gemelo.fuente')}
          opciones={MODOS.map((valor) => ({
            valor,
            texto: t(`gemelo.modos.${valor}`),
          }))}
          valor={modo}
          alCambiar={cambiarModo}
        />
        {enVivo ? (
          <span className={`${CHIP} ${torreta.clases}`}>{torreta.texto}</span>
        ) : (
          <Segmentos
            etiqueta={t('gemelo.torreta.titulo')}
            opciones={TORRETAS.map((valor) => ({
              valor,
              texto: t(`gemelo.torreta.${valor}`),
            }))}
            valor={torretaSimulada}
            alCambiar={cambiarTorreta}
          />
        )}
        <span className={`${CHIP} ${garra.clases}`}>
          <span>{garra.texto}</span>
          {enVivo && (
            <span className="font-medium opacity-80">
              {' · '}
              {i.garraReal
                ? t('gemelo.estadoCelda.garraReal')
                : t('gemelo.estadoCelda.garraSimulada')}
            </span>
          )}
        </span>
        {enVivo && (
          <span
            className={`${CHIP} ${sinComunicacion ? ENLACES.atrasado : enlace}`}
          >
            {sinComunicacion
              ? t('gemelo.enlaces.sin_comunicacion')
              : t(`gemelo.enlaces.${consulta.enlace}`)}
          </span>
        )}
        <p className="min-w-0 basis-full text-[14px] text-suave xl:basis-auto">
          {frase(i, modo, consulta.enlace, t)}
        </p>
      </div>

      <ol
        aria-label={t('gemelo.secuencia')}
        className={`${TARJETA} flex overflow-x-auto`}
      >
        {CLAVES_PASOS.map((clave, indice) => {
          const activo =
            indice === 6
              ? i.empacando
              : i.paso === indice + 1 || i.pasoGarra === indice + 1
          return (
            <li
              key={clave}
              aria-current={activo ? 'step' : undefined}
              className={`flex shrink-0 items-baseline gap-2 border-b-[3px] px-3.5 py-2.5 text-[12.5px] whitespace-nowrap transition-colors duration-300 ${
                activo
                  ? 'border-acento bg-acento/10 font-bold text-texto'
                  : 'border-transparent text-suave'
              }`}
            >
              <span className={activo ? 'text-acento' : undefined}>
                {indice + 1}
              </span>
              {t(`gemelo.pasos.${clave}`)}
            </li>
          )
        })}
      </ol>

      <div ref={marco} className="relative">
        <div className="relative h-[62vh] min-h-[380px] overflow-hidden rounded-[10px] border border-linea bg-[#1c252d] lg:h-[calc(100dvh-20rem)] lg:min-h-[640px]">
          <Suspense
            fallback={
              <p className="flex h-full items-center justify-center text-[14px] text-white/70">
                {t('gemelo.cargando3d')}
              </p>
            }
          >
            <VistaCelda
              key={i18n.language}
              gemelo={gemelo}
              vista={vista}
              vuelos={vuelos}
              navegacion={navegacion}
              conEtiquetas={conEtiquetas}
              obstaculos={obstaculos}
              alRefrescar={refrescar}
            />
          </Suspense>
          {sinComunicacion && (
            <p
              role="status"
              data-obstaculo
              className="absolute top-3 left-1/2 w-max max-w-[min(26rem,calc(100%-1.5rem))] -translate-x-1/2 rounded-lg border border-alerta/60 bg-panel/95 px-4 py-2 text-center text-[13px] font-semibold text-alerta backdrop-blur"
            >
              {t('gemelo.sinComunicacion', {
                tiempo:
                  segundosSinLatido < 60
                    ? `${segundosSinLatido} s`
                    : duracion(segundosSinLatido),
              })}
            </p>
          )}
          <div
            data-obstaculo
            role="group"
            aria-label={t('gemelo.vista.titulo')}
            className="absolute bottom-3 left-1/2 flex max-w-[calc(100%-1.5rem)] -translate-x-1/2 items-center gap-0.5 overflow-x-auto rounded-lg border border-linea bg-panel/90 p-1 backdrop-blur"
          >
            {NOMBRES_VISTAS.map((nombre, indice) => {
              const activa = nombre === vista
              return (
                <button
                  key={nombre}
                  type="button"
                  aria-label={t(`gemelo.vista.nombres.${nombre}`)}
                  aria-pressed={activa}
                  aria-keyshortcuts={String(indice + 1)}
                  onClick={() => elegirVista(nombre)}
                  className={`flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-[12px] font-medium whitespace-nowrap focus-visible:ring-[3px] focus-visible:ring-acento/45 focus-visible:outline-none ${
                    activa
                      ? 'bg-acento/15 text-acento'
                      : 'text-suave hover:text-texto'
                  }`}
                >
                  <kbd
                    aria-hidden="true"
                    className="rounded-[4px] border border-current/40 px-1 font-mono text-[10.5px] leading-tight"
                  >
                    {indice + 1}
                  </kbd>
                  <span aria-hidden="true">
                    {t(`gemelo.vista.nombres.${nombre}`)}
                  </span>
                </button>
              )
            })}
            <span
              aria-hidden="true"
              className="mx-1 hidden h-5 w-px shrink-0 bg-linea lg:block"
            />
            <button
              type="button"
              aria-pressed={!conPaneles}
              onClick={() => setConPaneles(!conPaneles)}
              className="hidden shrink-0 cursor-pointer rounded-md px-2 py-1 text-[12px] font-semibold whitespace-nowrap text-suave hover:text-texto focus-visible:ring-[3px] focus-visible:ring-acento/45 focus-visible:outline-none lg:block"
            >
              {conPaneles
                ? t('gemelo.paneles.ocultar')
                : t('gemelo.paneles.mostrar')}
            </button>
          </div>
        </div>

        <section
          data-obstaculo
          aria-label={t('gemelo.paneles.controles')}
          className={`${PANEL} lg:top-3 lg:left-3 lg:w-[228px] ${conPaneles ? '' : 'lg:hidden'}`}
        >
          <div>
            <h2 className={SUBTITULO}>{t('gemelo.navegacion.titulo')}</h2>
            <Segmentos
              etiqueta={t('gemelo.navegacion.titulo')}
              opciones={NAVEGACIONES.map((valor) => ({
                valor,
                texto: t(`gemelo.navegacion.${valor}`),
              }))}
              valor={navegacion}
              alCambiar={setNavegacion}
            />
            <p className="mt-2 text-[11.5px] leading-snug text-suave">
              {navegacion === 'orbita'
                ? t('gemelo.navegacion.ayudaOrbita')
                : t('gemelo.navegacion.ayudaRecorrido')}
            </p>
          </div>

          <div>
            <h2 className={SUBTITULO}>{t('gemelo.ajustes.titulo')}</h2>
            {/* en vivo va al ritmo de la celda: no hay velocidad que cambiar */}
            {!enVivo && (
              <label className="mb-2.5 flex flex-col gap-1 text-[12.5px] text-suave">
                <span className="flex justify-between">
                  {t('gemelo.ajustes.velocidad')} <span>{velocidad}x</span>
                </span>
                <input
                  type="range"
                  min="0.25"
                  max="3"
                  step="0.25"
                  value={velocidad}
                  onChange={(evento) => {
                    const nueva = Number(evento.target.value)
                    ponerVelocidad(gemelo, nueva)
                    setVelocidad(nueva)
                  }}
                  className="w-full accent-acento"
                />
              </label>
            )}
            <label className="flex items-center justify-between gap-2 text-[12.5px] text-suave">
              {t('gemelo.ajustes.etiquetas')}
              <input
                type="checkbox"
                checked={conEtiquetas}
                onChange={(evento) => setConEtiquetas(evento.target.checked)}
                className="accent-acento"
              />
            </label>
          </div>
        </section>

        <section
          data-obstaculo
          aria-label={t('gemelo.paneles.senales')}
          className={`${PANEL} lg:top-3 lg:right-3 lg:max-h-[calc(100%-1.5rem)] lg:w-[272px] lg:overflow-y-auto ${conPaneles ? '' : 'lg:hidden'}`}
        >
          {enVivo && (
            <LecturasReales consulta={consulta} pasoQuieto={pasoQuieto} />
          )}
          <Plegable titulo={t('gemelo.valores.titulo')} abierto>
            <Valores
              valores={[
                [t('gemelo.valores.piezasAl'), String(i.piezasAl)],
                [t('gemelo.valores.piezasPl'), String(i.piezasPl)],
                [t('gemelo.valores.cajasAl'), String(i.cajasAl)],
                [t('gemelo.valores.cajasPl'), String(i.cajasPl)],
                [t('gemelo.valores.ultimoCiclo'), `${i.tCiclo.toFixed(1)} s`],
              ]}
            />
          </Plegable>
          <Plegable titulo={t('gemelo.traza.titulo')} abierto>
            <Trazabilidad i={i} />
          </Plegable>
          <Plegable titulo={t('gemelo.listas.titulo')}>
            <ListaSenales
              titulo={t('gemelo.listas.salidas')}
              filas={SALIDAS}
              i={i}
            />
            <ListaSenales
              titulo={t('gemelo.listas.entradas')}
              filas={ENTRADAS}
              i={i}
            />
          </Plegable>
        </section>
      </div>
    </MarcoPanel>
  )
}
