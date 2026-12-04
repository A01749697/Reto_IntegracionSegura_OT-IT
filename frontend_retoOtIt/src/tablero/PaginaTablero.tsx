// Tablero de la celda, en dos vistas:
//   - Resumen: ¿se cumplió el día o la semana? El veredicto, los cinco indicadores contra su meta, la
//     producción por día, las piezas perdidas y las prioridades.
//   - Detalle: lo mismo para hoy, 7 o 30 días, con la disponibilidad por tramo y las cuentas.
// Las metas están en metas.ts y las cuentas en kpis.ts.
import { useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { boton, TARJETA } from '../comun/estilos'
import Segmentos from '../comun/Segmentos'
import MarcoPanel from '../panel/MarcoPanel'
import { duracion, region } from '../panel/tiempo'
import type { ResultadoLecturas } from '../gemelo/apiLecturas'
import { SEGUNDOS_ATRASO } from '../gemelo/enVivo'
import type {
  Cubeta,
  EstacionIndicadores,
  ResultadoIndicadores,
  Tramo,
} from '../indicadores/apiIndicadores'
import { BarrasApiladas, Leyenda, Linea } from '../indicadores/Graficas'
import {
  csvDeTramos,
  disponibilidad,
  piezasDe,
  sumar,
  ventanas,
  type Periodo,
  type Totales,
} from '../indicadores/resumen'
import { Ahora } from './Ahora'
import {
  calcularKpis,
  perdidas,
  type Estado,
  type Kpi,
  type Perdidas,
} from './kpis'
import { leerLecturas, type Lecturas } from './lecturas'
import { COSTO_POR_PIEZA, metaDePiezas, METAS } from './metas'

type Props = {
  obtener: (
    desde: Date,
    hasta: Date,
    cubeta: Cubeta,
    estacion?: EstacionIndicadores,
  ) => Promise<ResultadoIndicadores>
  obtenerLecturas: () => Promise<ResultadoLecturas>
  descargar: (nombre: string, contenido: Blob) => void
  sesionCaducada: () => void
  ahora?: () => Date
}

type VistaTablero = 'resumen' | 'detalle'
const VISTAS: VistaTablero[] = ['resumen', 'detalle']
const ESTACIONES: EstacionIndicadores[] = ['S7-1500', 'S7-300']
const PERIODOS: Periodo[] = ['hoy', '7d', '30d']
const PERIODOS_RESUMEN: Periodo[] = ['hoy', '7d']
const SEGUNDOS_ENTRE_CONSULTAS = 60
const ALTO_GRAFICA = 150

type Datos = {
  periodo: Periodo
  tramos: Tramo[]
  truncado: boolean
  consultado: number // ms: los tramos que aún no empiezan no son "sin datos"
}

type Carga =
  | { estado: 'cargando' }
  | { estado: 'error' }
  | { estado: 'listo'; datos: Datos }

const numero = (valor: number, decimales = 0) =>
  valor.toLocaleString(region(), {
    minimumFractionDigits: decimales,
    maximumFractionDigits: decimales,
  })

const horas = (segundos: number) =>
  `${numero(segundos / 3600, segundos < 36000 ? 1 : 0)} h`

function etiquetaTramo(inicio: string, cubeta: Cubeta): string {
  const fecha = new Date(inicio)
  return cubeta === 'hora'
    ? fecha.toLocaleTimeString(region(), { hour: '2-digit', minute: '2-digit' })
    : fecha.toLocaleDateString(region(), { day: 'numeric', month: 'short' })
}

export default function PaginaTablero({
  obtener,
  obtenerLecturas,
  descargar,
  sesionCaducada,
  ahora = () => new Date(),
}: Props) {
  const { t } = useTranslation()
  const [vista, setVista] = useState<VistaTablero>('resumen')
  const [estacion, setEstacion] = useState<EstacionIndicadores>('S7-1500')
  const [periodoDetalle, setPeriodoDetalle] = useState<Periodo>('hoy')
  const [periodoResumen, setPeriodoResumen] = useState<Periodo>('hoy')
  const [lecturas, setLecturas] = useState<Record<
    EstacionIndicadores,
    Lecturas
  > | null>(null)
  const [carga, setCarga] = useState<Carga>({ estado: 'cargando' })
  const [recarga, setRecarga] = useState(0)
  const periodo = vista === 'resumen' ? periodoResumen : periodoDetalle

  useEffect(() => {
    let vigente = true
    const consultar = async () => {
      obtenerLecturas().then((r) => {
        if (!vigente) return
        if (r.ok)
          setLecturas({
            'S7-1500': leerLecturas(r.lecturas),
            'S7-300': leerLecturas(r.lecturas, Date.now(), 'S7-300'),
          })
        else if (r.motivo === 'sesion') sesionCaducada()
      })
      const momento = ahora()
      const { desde, hasta, cubeta } = ventanas(periodo, momento).actual
      const r = await obtener(desde, hasta, cubeta, estacion)
      if (!vigente) return
      if (r.ok)
        setCarga({
          estado: 'listo',
          datos: {
            periodo,
            tramos: r.tramos,
            truncado: r.truncado,
            consultado: momento.getTime(),
          },
        })
      else if (r.motivo === 'sesion') sesionCaducada()
      else setCarga({ estado: 'error' })
    }
    consultar()
    const reloj = setInterval(consultar, SEGUNDOS_ENTRE_CONSULTAS * 1000)
    return () => {
      vigente = false
      clearInterval(reloj)
    }
    // ahora solo se usa al consultar; cambiarlo no pide otra consulta
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [obtener, obtenerLecturas, periodo, estacion, recarga, sesionCaducada])

  const datos = carga.estado === 'listo' ? carga.datos : null
  const actual = lecturas?.[estacion] ?? null

  // cambia lo que se consulta: lo que había en pantalla ya no vale
  function cambiar<T>(anterior: T, poner: (valor: T) => void) {
    return (valor: T) => {
      if (valor === anterior) return
      setCarga({ estado: 'cargando' })
      poner(valor)
    }
  }

  function cambiarVista(nueva: VistaTablero) {
    if ((nueva === 'resumen' ? periodoResumen : periodoDetalle) !== periodo)
      setCarga({ estado: 'cargando' })
    setVista(nueva)
  }

  function exportar() {
    if (!datos) return
    const contenido = csvDeTramos(datos.tramos, [
      t('indicadores.csv.inicio'),
      t('indicadores.csv.aluminio'),
      t('indicadores.csv.plastico'),
      t('indicadores.csv.piezas'),
      t('indicadores.csv.horasMarcha'),
      t('indicadores.csv.horasMantenimiento'),
      t('indicadores.csv.horasParo'),
      t('indicadores.csv.horasSinRegistro'),
      t('indicadores.csv.disponibilidad'),
      t('indicadores.csv.paros'),
      t('indicadores.csv.fallas'),
      t('indicadores.csv.ciclos'),
      t('indicadores.csv.ciclo'),
    ])
    descargar(
      `indicadores-${estacion}-${datos.periodo}-${ahora().toISOString().slice(0, 10)}.csv`,
      new Blob([contenido], { type: 'text/csv;charset=utf-8' }),
    )
  }

  return (
    <MarcoPanel titulo={t('tablero.titulo')}>
      <div className="flex flex-wrap items-center gap-3">
        <Segmentos
          etiqueta={t('tablero.vista')}
          opciones={VISTAS.map((valor) => ({
            valor,
            texto: t(`tablero.vistas.${valor}`),
          }))}
          valor={vista}
          alCambiar={cambiarVista}
        />
        <Segmentos
          etiqueta={t('tablero.estacion')}
          opciones={ESTACIONES.map((valor) => ({
            valor,
            texto: t(`tablero.estaciones.${valor}`),
          }))}
          valor={estacion}
          alCambiar={cambiar(estacion, setEstacion)}
        />
        <Segmentos
          etiqueta={t('indicadores.periodo')}
          opciones={(vista === 'resumen' ? PERIODOS_RESUMEN : PERIODOS).map(
            (valor) => ({
              valor,
              texto: t(`indicadores.periodos.${valor}`),
            }),
          )}
          valor={periodo}
          alCambiar={cambiar(
            periodo,
            vista === 'resumen' ? setPeriodoResumen : setPeriodoDetalle,
          )}
        />
        <button
          type="button"
          className={boton('neutro')}
          onClick={() => setRecarga((n) => n + 1)}
        >
          {t('indicadores.actualizar')}
        </button>
        {vista === 'detalle' && (
          <button
            type="button"
            className={boton('contorno')}
            onClick={exportar}
            disabled={!datos}
          >
            {t('indicadores.descargar')}
          </button>
        )}
        {actual && estacion === 'S7-1500' && (
          <div className="lg:ml-auto">
            <Ahora lecturas={actual} />
          </div>
        )}
      </div>
      {carga.estado === 'cargando' && (
        <p role="status" className="text-suave">
          {t('general.cargando')}
        </p>
      )}
      {carga.estado === 'error' && (
        <p role="alert" className="text-alerta">
          {t('indicadores.error')}
        </p>
      )}
      {datos && (
        <Contenido
          key={`${vista}-${estacion}-${datos.periodo}`}
          vista={vista}
          datos={datos}
          atraso={actual?.atraso ?? null}
          estacion={estacion}
        />
      )}
    </MarcoPanel>
  )
}

// Los números cuentan desde cero al aparecer (salvo que se pida menos movimiento).
const sinMovimiento = () =>
  typeof window.matchMedia !== 'function' ||
  window.matchMedia('(prefers-reduced-motion: reduce)').matches

function Conteo({
  valor,
  formato,
}: {
  valor: number
  formato: (valor: number) => string
}) {
  const [avance, setAvance] = useState(() => (sinMovimiento() ? 1 : 0))
  useEffect(() => {
    if (sinMovimiento()) return
    const inicio = performance.now()
    let cuadro = 0
    const paso = (ahora: number) => {
      const x = Math.min(1, Math.max(0, (ahora - inicio) / 800))
      setAvance(1 - (1 - x) ** 3)
      if (x < 1) cuadro = requestAnimationFrame(paso)
    }
    cuadro = requestAnimationFrame(paso)
    return () => cancelAnimationFrame(cuadro)
  }, [])
  return <>{formato(valor * avance)}</>
}

const COLOR: Record<Estado, { texto: string; fondo: string; icono: string }> = {
  cumple: { texto: 'text-ok', fondo: 'bg-ok', icono: '✓' },
  riesgo: { texto: 'text-aviso', fondo: 'bg-aviso', icono: '!' },
  noCumple: { texto: 'text-alerta', fondo: 'bg-alerta', icono: '✕' },
  sinDato: { texto: 'text-suave', fondo: 'bg-linea', icono: '–' },
}

function Nivel({ estado }: { estado: Estado }) {
  const { t } = useTranslation()
  return (
    <span
      className={`text-[12px] font-bold whitespace-nowrap ${COLOR[estado].texto}`}
    >
      <span aria-hidden="true">{COLOR[estado].icono} </span>
      {t(`tablero.nivel.${estado}`)}
    </span>
  )
}

function TarjetaKpi({ kpi, orden }: { kpi: Kpi; orden: number }) {
  const { t } = useTranslation()
  const formato = (v: number): string => {
    switch (kpi.clave) {
      case 'produccion':
        return numero(v)
      case 'mttr':
        return `${numero(v, 1)} min`
      case 'informacion':
        return kpi.estado === 'cumple'
          ? t('tablero.enVivo')
          : t('tablero.haceRato', { tiempo: duracion(v) })
      default:
        return `${numero(v, 1)} %`
    }
  }
  const meta = {
    produccion: t('tablero.piezasUnidad', { n: numero(kpi.meta) }),
    oee: `${numero(kpi.meta)} %`,
    disponibilidad: `${numero(kpi.meta)} %`,
    mttr: t('tablero.orMenos', { valor: `${numero(kpi.meta)} min` }),
    informacion: t('tablero.enVivo'),
  }[kpi.clave]
  return (
    <section
      className={`${TARJETA} flex flex-col gap-2 p-4 motion-safe:animate-aparecer`}
      style={{ animationDelay: `${orden * 70}ms` }}
    >
      <h2 className="text-[12.5px] font-bold text-suave">
        {t(`tablero.indicador.${kpi.clave}`)}
      </h2>
      <p className="text-[25px] leading-tight font-bold tabular-nums">
        {kpi.valor === null ? (
          '—'
        ) : kpi.clave === 'informacion' ? (
          formato(kpi.valor)
        ) : (
          <Conteo valor={kpi.valor} formato={formato} />
        )}
      </p>
      <div
        aria-hidden="true"
        className="h-1.5 overflow-hidden rounded-full bg-linea/60"
      >
        <div
          className={`h-full origin-left rounded-full motion-safe:animate-crecer-x ${COLOR[kpi.estado].fondo}`}
          style={{ width: `${kpi.avance * 100}%` }}
        />
      </div>
      <div className="flex flex-wrap justify-between gap-x-2 text-[12px] text-suave">
        <span>{t('tablero.meta', { meta })}</span>
        <Nivel estado={kpi.estado} />
      </div>
    </section>
  )
}

function Contenido({
  vista,
  datos,
  atraso,
  estacion,
}: {
  vista: VistaTablero
  datos: Datos
  atraso: number | null
  estacion: EstacionIndicadores
}) {
  const { t } = useTranslation()
  const cubeta: Cubeta = datos.periodo === 'hoy' ? 'hora' : 'dia'
  // solo la de marcado dice cuándo produce y cuándo está detenida
  const conTiempo = estacion === 'S7-1500'
  const total = sumar(datos.tramos)
  const kpis = calcularKpis(
    total,
    metaDePiezas(estacion, datos.periodo),
    atraso,
  )
  const perdida = perdidas(total)
  const etiquetas = datos.tramos.map((x) => etiquetaTramo(x.inicio, cubeta))
  const metaDia = METAS.piezasDia[estacion]
  const diasCumplidos = datos.tramos.filter(
    (x) => piezasDe(x) >= metaDia,
  ).length
  const sinDatos = datos.tramos.map(
    (x) =>
      Date.parse(x.inicio) <= datos.consultado &&
      piezasDe(x) + x.marcha + x.mantenimiento + x.paro === 0,
  )

  const produccion = (
    <Tarjeta
      titulo={t(`indicadores.produccion.titulo_${cubeta}`)}
      className="lg:col-span-2"
      extra={
        <div className="flex flex-wrap items-center gap-x-4 text-[12.5px] text-suave">
          <Leyenda
            series={[
              ['bg-serie-al', t('indicadores.tabla.aluminio')],
              ['bg-serie-pl', t('indicadores.tabla.plastico')],
              ...(total.sinMaterial > 0
                ? [
                    ['bg-suave', t('indicadores.tabla.sinMaterial')] as [
                      string,
                      string,
                    ],
                  ]
                : []),
            ]}
          />
          {sinDatos.some(Boolean) && (
            <Leyenda
              series={[
                [
                  'bg-[repeating-linear-gradient(135deg,var(--color-linea)_0_2px,transparent_2px_4px)]',
                  t('tablero.rayado'),
                ],
              ]}
            />
          )}
          {cubeta === 'dia' && (
            <span className="text-aviso">
              {t('tablero.metaDiaria', { n: numero(metaDia) })}
            </span>
          )}
        </div>
      }
    >
      <BarrasApiladas
        alto={ALTO_GRAFICA}
        etiquetas={etiquetas}
        meta={cubeta === 'dia' ? metaDia : undefined}
        sinDatos={sinDatos}
        descripciones={datos.tramos.map((x, i) =>
          sinDatos[i]
            ? t('tablero.sinDatosTramo', { tramo: etiquetas[i] })
            : x.sinMaterial === 0
              ? t('indicadores.produccion.detalle', {
                  tramo: etiquetas[i],
                  al: x.aluminio,
                  pl: x.plastico,
                  total: piezasDe(x),
                })
              : t('indicadores.produccion.detalleTotal', {
                  tramo: etiquetas[i],
                  total: piezasDe(x),
                }),
        )}
        series={[
          {
            clase: 'bg-serie-al',
            valores: datos.tramos.map((x) => x.aluminio),
          },
          {
            clase: 'bg-serie-pl',
            valores: datos.tramos.map((x) => x.plastico),
          },
          {
            clase: 'bg-suave',
            valores: datos.tramos.map((x) => x.sinMaterial),
          },
        ]}
      />
    </Tarjeta>
  )

  return (
    <>
      {datos.truncado && (
        <p role="status" className="text-[13px] text-alerta">
          {t('indicadores.truncado')}
        </p>
      )}
      {!conTiempo && (
        <p className="text-[13px] text-suave">{t('tablero.sinTiempo')}</p>
      )}
      {vista === 'resumen' && (
        <Veredicto
          kpis={kpis}
          periodo={datos.periodo}
          diasCumplidos={cubeta === 'dia' ? diasCumplidos : null}
        />
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {kpis.map((k, i) => (
          <TarjetaKpi key={k.clave} kpi={k} orden={i} />
        ))}
      </div>
      <div className="grid gap-3 lg:grid-cols-3">
        {produccion}
        {vista === 'resumen' ? (
          <Tarjeta titulo={t('tablero.prioridades.titulo')}>
            <Prioridades perdida={perdida} atraso={atraso} />
          </Tarjeta>
        ) : (
          <Tarjeta titulo={t('indicadores.resumen')}>
            <Resumen total={total} conTiempo={conTiempo} />
          </Tarjeta>
        )}
        {conTiempo && (
          <>
            {vista === 'detalle' && (
              <Tarjeta
                titulo={t(`indicadores.disponibilidad.titulo_${cubeta}`)}
                className="lg:col-span-3"
              >
                <Linea
                  alto={ALTO_GRAFICA}
                  etiquetas={etiquetas}
                  valores={datos.tramos.map((x) => disponibilidad(x))}
                  maximo={100}
                  arriba="100 %"
                  descripciones={datos.tramos.map((x, i) => {
                    const d = disponibilidad(x)
                    return d === null
                      ? t('tablero.sinDatosTramo', { tramo: etiquetas[i] })
                      : t('indicadores.disponibilidad.detalle', {
                          tramo: etiquetas[i],
                          valor: numero(d, 1),
                          marcha: horas(x.marcha),
                          paro: horas(x.paro),
                        })
                  })}
                />
              </Tarjeta>
            )}
            <Tarjeta
              titulo={t('tablero.perdidasTitulo')}
              extra={
                perdida && (
                  <span className="text-[12.5px] text-suave">
                    {t('tablero.perdidasDe', { n: numero(perdida.posibles) })}
                  </span>
                )
              }
            >
              {perdida ? (
                <Reparto
                  partes={[
                    [t('tablero.producidas'), 'bg-ok', total.piezas],
                    [t('tablero.porParos'), 'bg-alerta', perdida.paros],
                    [t('tablero.porVelocidad'), 'bg-aviso', perdida.velocidad],
                  ]}
                  formato={(v) => numero(v)}
                />
              ) : (
                <SinActividad />
              )}
            </Tarjeta>
            <Tarjeta titulo={t('indicadores.tiempo.titulo')}>
              <UsoDelTiempo total={total} />
            </Tarjeta>
            <Tarjeta titulo={t('tablero.parosTitulo')}>
              <p className="text-[30px] leading-tight font-bold tabular-nums">
                <Conteo valor={total.paros} formato={(v) => numero(v)} />
              </p>
              <p className="text-[13px] text-suave">
                {total.paros > 0
                  ? t('tablero.cadaCuanto', {
                      tiempo: `${numero(total.marcha / total.paros / 60, 1)} min`,
                    })
                  : t('tablero.sinParos')}
              </p>
            </Tarjeta>
          </>
        )}
      </div>
    </>
  )
}

// La respuesta en un vistazo: si se cumplió el día o la semana y cuántos indicadores están en meta.
function Veredicto({
  kpis,
  periodo,
  diasCumplidos,
}: {
  kpis: Kpi[]
  periodo: Periodo
  diasCumplidos: number | null
}) {
  const { t } = useTranslation()
  const produccion = kpis[0]
  const faltan = Math.max(0, produccion.meta - (produccion.valor ?? 0))
  const cual = periodo === 'hoy' ? 'dia' : 'semana'
  const medidos = kpis.filter((k) => k.estado !== 'sinDato')
  const enMeta = medidos.filter((k) => k.estado === 'cumple').length
  return (
    <section
      className={`${TARJETA} flex flex-wrap items-center justify-between gap-x-8 gap-y-3 p-5 motion-safe:animate-aparecer`}
    >
      <div>
        <h2 className="text-[13px] text-suave">
          {t(`tablero.${cual}.titulo`)}
        </h2>
        <p
          className={`text-[24px] font-bold ${COLOR[produccion.estado].texto}`}
        >
          {t(`tablero.${cual}.${produccion.estado}`)}
        </p>
        <p className="text-[13px]">
          {t(`tablero.${cual}.piezas`, {
            piezas: numero(produccion.valor ?? 0),
            meta: numero(produccion.meta),
          })}
          {faltan > 0 && ` · ${t('tablero.faltan', { n: numero(faltan) })}`}
        </p>
        {diasCumplidos !== null && (
          <p className="text-[13px] text-suave">
            {t('tablero.semana.diasCumplidos', { n: diasCumplidos })}
          </p>
        )}
      </div>
      <div className="flex flex-col gap-2">
        <p className="text-[15px] font-bold">
          {t('tablero.semana.enMeta', { n: enMeta, total: medidos.length })}
        </p>
        <div aria-hidden="true" className="flex gap-1.5">
          {kpis.map((k) => (
            <span
              key={k.clave}
              className={`h-2 w-9 rounded-full ${COLOR[k.estado].fondo}`}
            />
          ))}
        </div>
      </div>
    </section>
  )
}

// Qué atacar primero: lo que más piezas cuesta; al final, que la información llegue.
function Prioridades({
  perdida,
  atraso,
}: {
  perdida: Perdidas | null
  atraso: number | null
}) {
  const { t } = useTranslation()
  const impacto = (n: number) =>
    COSTO_POR_PIEZA === null
      ? t('tablero.prioridades.impacto', { n: numero(n) })
      : t('tablero.prioridades.impactoPesos', {
          n: numero(n),
          pesos: (n * COSTO_POR_PIEZA).toLocaleString(region(), {
            style: 'currency',
            currency: 'MXN',
            maximumFractionDigits: 0,
          }),
        })
  const lista = [
    ...(perdida
      ? (['paros', 'velocidad'] as const)
          .filter((clave) => perdida[clave] > 0)
          .sort((a, b) => perdida[b] - perdida[a])
          .map((clave) => ({ clave, texto: impacto(perdida[clave]) }))
      : []),
    {
      clave: 'informacion' as const,
      texto:
        atraso === null
          ? t('tablero.prioridades.sinLecturas')
          : atraso <= SEGUNDOS_ATRASO
            ? t('tablero.prioridades.alDia')
            : t('tablero.prioridades.ultima', { tiempo: duracion(atraso) }),
    },
  ]
  return (
    <ol className="flex flex-col gap-3">
      {lista.map(({ clave, texto }, i) => (
        <li key={clave} className="flex gap-3">
          <span
            aria-hidden="true"
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-acento/15 text-[12px] font-bold text-acento"
          >
            {i + 1}
          </span>
          <div>
            <p className="text-[13.5px] font-bold">
              {t(`tablero.prioridades.${clave}`)}
            </p>
            <p className="text-[12.5px] text-suave">{texto}</p>
          </div>
        </li>
      ))}
    </ol>
  )
}

function SinActividad() {
  const { t } = useTranslation()
  return (
    <p className="text-[13px] text-suave">{t('indicadores.sinActividad')}</p>
  )
}

function Tarjeta({
  titulo,
  extra,
  className = '',
  children,
}: {
  titulo: string
  extra?: ReactNode
  className?: string
  children: ReactNode
}) {
  return (
    <section
      className={`${TARJETA} flex min-w-0 motion-safe:animate-aparecer flex-col gap-3 p-4 ${className}`}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[14px] font-bold">{titulo}</h2>
        {extra}
      </div>
      {children}
    </section>
  )
}

// El periodo en números, como un estado de cuenta: cada grupo con su total.
function Resumen({ total, conTiempo }: { total: Totales; conTiempo: boolean }) {
  const { t } = useTranslation()
  const tiempoTotal = total.marcha + total.mantenimiento + total.paro
  const grupos: {
    titulo: string
    filas: [string, string][]
    total?: [string, string]
  }[] = [
    {
      titulo: t('indicadores.cuenta.produccion'),
      filas: [
        [t('indicadores.tabla.aluminio'), numero(total.aluminio)],
        [t('indicadores.tabla.plastico'), numero(total.plastico)],
        ...(total.sinMaterial > 0
          ? [
              [
                t('indicadores.tabla.sinMaterial'),
                numero(total.sinMaterial),
              ] as [string, string],
            ]
          : []),
      ],
      total: [t('indicadores.cuenta.totalPiezas'), numero(total.piezas)],
    },
    {
      titulo: t('indicadores.cuenta.tiempo'),
      filas: [
        [t('indicadores.tiempo.marcha'), horas(total.marcha)],
        [t('indicadores.tiempo.mantenimiento'), horas(total.mantenimiento)],
        [t('indicadores.tiempo.paro'), horas(total.paro)],
      ],
      total: [t('indicadores.cuenta.tiempoTotal'), horas(tiempoTotal)],
    },
    {
      titulo: t('indicadores.cuenta.eventos'),
      filas: [
        [t('indicadores.kpi.paros'), numero(total.paros)],
        [t('indicadores.kpi.fallas'), numero(total.fallas)],
        [t('indicadores.cuenta.ciclos'), numero(total.ciclos)],
      ],
    },
  ]
  return (
    <div className="flex flex-col gap-4">
      {(conTiempo ? grupos : grupos.slice(0, 1)).map((grupo) => (
        <dl key={grupo.titulo} className="flex flex-col gap-1.5 text-[13px]">
          <dt className="text-[11.5px] font-bold tracking-wide text-suave uppercase">
            {grupo.titulo}
          </dt>
          {grupo.filas.map(([nombre, valor]) => (
            <dd key={nombre} className="flex justify-between gap-3">
              <span className="text-suave">{nombre}</span>
              <span className="tabular-nums">{valor}</span>
            </dd>
          ))}
          {grupo.total && (
            <dd className="flex justify-between gap-3 border-t border-linea pt-1.5 text-[14px] font-bold">
              <span>{grupo.total[0]}</span>
              <span className="tabular-nums">{grupo.total[1]}</span>
            </dd>
          )}
        </dl>
      ))}
    </div>
  )
}

// Una barra al 100 % repartida en partes, con su lista.
function Reparto({
  partes,
  formato,
}: {
  partes: [nombre: string, clase: string, valor: number][]
  formato: (valor: number) => string
}) {
  const total = partes.reduce((suma, [, , valor]) => suma + valor, 0)
  return (
    <>
      <div className="flex h-7 origin-left gap-[2px] overflow-hidden rounded-[4px] motion-safe:animate-crecer-x">
        {partes.map(([nombre, clase, valor]) =>
          valor > 0 ? (
            <span
              key={nombre}
              title={`${nombre}: ${formato(valor)}`}
              className={clase}
              style={{ width: `${(valor / total) * 100}%` }}
            />
          ) : null,
        )}
      </div>
      <ul className="grid gap-1.5 text-[12.5px]">
        {partes.map(([nombre, clase, valor]) => (
          <li key={nombre} className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className={`h-2.5 w-2.5 shrink-0 rounded-[2px] ${clase}`}
            />
            <span className="text-suave">{nombre}</span>
            <span className="ml-auto font-bold tabular-nums">
              {formato(valor)}
            </span>
          </li>
        ))}
      </ul>
    </>
  )
}

// El tiempo se reparte solo entre las horas con datos.
function UsoDelTiempo({ total }: { total: Totales }) {
  const { t } = useTranslation()
  const conDatos = total.marcha + total.mantenimiento + total.paro
  if (conDatos <= 0) return <SinActividad />
  return (
    <Reparto
      partes={[
        [t('tablero.produciendo'), 'bg-ok', total.marcha],
        [
          t('indicadores.tiempo.mantenimiento'),
          'bg-aviso',
          total.mantenimiento,
        ],
        [t('tablero.detenida'), 'bg-alerta', total.paro],
      ]}
      formato={(v) => `${numero((v / conDatos) * 100)} %`}
    />
  )
}
