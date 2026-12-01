// Tablero gerencial de la celda, en una pantalla:
//   - arriba, el periodo (hoy, 7 o 30 días) y cómo está la celda ahora;
//   - cuatro indicadores contra el periodo anterior: disponibilidad, producción, ritmo y
//     tiempo de ciclo;
//   - el resumen del periodo (producción, tiempo y eventos, con sus totales);
//   - producción y disponibilidad por tramo, uso del tiempo y fallas por código.
// Lo calcula el panel con todo el historian (/lecturas/indicadores). El detalle por tramo se
// descarga en CSV.
import type { TFunction } from 'i18next'
import { useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { boton, TARJETA } from '../comun/estilos'
import Segmentos from '../comun/Segmentos'
import MarcoPanel from '../panel/MarcoPanel'
import { region } from '../panel/tiempo'
import type { ResultadoLecturas } from '../gemelo/apiLecturas'
import type {
  Cubeta,
  EventoFalla,
  ResultadoIndicadores,
  Tramo,
} from '../indicadores/apiIndicadores'
import { BarrasApiladas, Leyenda, Linea } from '../indicadores/Graficas'
import {
  cambioEnPuntos,
  cambioRelativo,
  cicloPromedio,
  csvDeTramos,
  disponibilidad,
  fallasPorCodigo,
  piezasPorHora,
  sumar,
  ventanas,
  type Periodo,
  type Totales,
} from '../indicadores/resumen'
import { Ahora } from './Ahora'
import { leerLecturas, type Lecturas } from './lecturas'

type Props = {
  obtener: (
    desde: Date,
    hasta: Date,
    cubeta: Cubeta,
  ) => Promise<ResultadoIndicadores>
  obtenerLecturas: () => Promise<ResultadoLecturas>
  descargar: (nombre: string, contenido: Blob) => void
  sesionCaducada: () => void
  ahora?: () => Date
}

const PERIODOS: Periodo[] = ['hoy', '7d', '30d']
const SEGUNDOS_ENTRE_CONSULTAS = 60
// alto de las gráficas: caben dos filas en una pantalla
const ALTO_GRAFICA = 128

type Datos = {
  periodo: Periodo
  actual: Tramo[]
  anterior: Tramo[]
  fallas: EventoFalla[]
  truncado: boolean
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

const segundosCiclo = (segundos: number) =>
  segundos < 60
    ? `${numero(segundos, 1)} s`
    : `${Math.floor(segundos / 60)} min ${Math.round(segundos % 60)} s`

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
  const [periodo, setPeriodo] = useState<Periodo>('hoy')
  const [lecturas, setLecturas] = useState<Lecturas | null>(null)
  const [carga, setCarga] = useState<Carga>({ estado: 'cargando' })
  const [recarga, setRecarga] = useState(0)

  useEffect(() => {
    let vigente = true
    const consultar = async () => {
      obtenerLecturas().then((resultado) => {
        if (!vigente) return
        if (resultado.ok) setLecturas(leerLecturas(resultado.lecturas))
        else if (resultado.motivo === 'sesion') sesionCaducada()
      })
      const { actual, anterior } = ventanas(periodo, ahora())
      const [a, b] = await Promise.all([
        obtener(actual.desde, actual.hasta, actual.cubeta),
        obtener(anterior.desde, anterior.hasta, anterior.cubeta),
      ])
      if (!vigente) return
      if (
        (!a.ok && a.motivo === 'sesion') ||
        (!b.ok && b.motivo === 'sesion')
      ) {
        sesionCaducada()
        return
      }
      if (!a.ok) {
        setCarga({ estado: 'error' })
        return
      }
      setCarga({
        estado: 'listo',
        datos: {
          periodo,
          actual: a.tramos,
          anterior: b.ok ? b.tramos : [],
          fallas: a.fallas,
          truncado: a.truncado,
        },
      })
    }
    consultar()
    const reloj = setInterval(consultar, SEGUNDOS_ENTRE_CONSULTAS * 1000)
    return () => {
      vigente = false
      clearInterval(reloj)
    }
    // ahora solo se usa al consultar; cambiarlo no pide otra consulta
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [obtener, obtenerLecturas, periodo, recarga, sesionCaducada])

  const datos = carga.estado === 'listo' ? carga.datos : null

  function exportar() {
    if (!datos) return
    const contenido = csvDeTramos(datos.actual, [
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
      `indicadores-${datos.periodo}-${ahora().toISOString().slice(0, 10)}.csv`,
      new Blob([contenido], { type: 'text/csv;charset=utf-8' }),
    )
  }

  return (
    <MarcoPanel titulo={t('tablero.titulo')}>
      <div className="flex flex-wrap items-center gap-3">
        <Segmentos
          etiqueta={t('indicadores.periodo')}
          opciones={PERIODOS.map((valor) => ({
            valor,
            texto: t(`indicadores.periodos.${valor}`),
          }))}
          valor={periodo}
          alCambiar={(valor) => {
            setCarga({ estado: 'cargando' })
            setPeriodo(valor)
          }}
        />
        <button
          type="button"
          className={boton('neutro')}
          onClick={() => setRecarga((n) => n + 1)}
        >
          {t('indicadores.actualizar')}
        </button>
        <button
          type="button"
          className={boton('contorno')}
          onClick={exportar}
          disabled={!datos}
        >
          {t('indicadores.descargar')}
        </button>
        {lecturas && (
          <div className="lg:ml-auto">
            <Ahora lecturas={lecturas} />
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
      {datos && <Contenido datos={datos} />}
    </MarcoPanel>
  )
}

type Cambio = { texto: string; valor: number }

// sin signo si al redondear queda en cero (nada de "−0 %")
const conSigno = (valor: number, decimales = 0) => {
  const redondo = Number(valor.toFixed(decimales))
  return `${redondo > 0 ? '+' : redondo < 0 ? '−' : ''}${numero(Math.abs(redondo), decimales)}`
}

function porcentajeCambio(
  actual: number | null,
  anterior: number | null,
): Cambio | null {
  const c = cambioRelativo(actual, anterior)
  return c === null ? null : { texto: `${conSigno(c)} %`, valor: c }
}

function puntosCambio(
  actual: number | null,
  anterior: number | null,
  t: TFunction,
): Cambio | null {
  const c = cambioEnPuntos(actual, anterior)
  return c === null
    ? null
    : {
        texto: t('indicadores.puntos', { valor: conSigno(c, 1) }),
        valor: c,
      }
}

// Arco de 240° con el porcentaje en medio (solo para lo que va de 0 a 100 %).
function Medidor({ valor }: { valor: number | null }) {
  const radio = 40
  const circunferencia = 2 * Math.PI * radio
  const arco = (circunferencia * 240) / 360
  const lleno = arco * Math.min(1, Math.max(0, (valor ?? 0) / 100))
  return (
    <svg viewBox="0 0 100 92" className="h-[92px] w-[100px]" aria-hidden="true">
      <g transform="rotate(150 50 50)">
        <circle
          cx="50"
          cy="50"
          r={radio}
          fill="none"
          stroke="var(--color-linea)"
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={`${arco} ${circunferencia}`}
        />
        {valor !== null && valor > 0 && (
          <circle
            cx="50"
            cy="50"
            r={radio}
            fill="none"
            stroke="var(--color-acento)"
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray={`${lleno} ${circunferencia}`}
          />
        )}
      </g>
      <text
        x="50"
        y="56"
        textAnchor="middle"
        className="fill-texto text-[17px] font-bold tabular-nums"
      >
        {valor === null ? '—' : `${numero(valor, 1)} %`}
      </text>
    </svg>
  )
}

// Un indicador: su valor (o medidor) y cómo va contra el periodo anterior.
function Kpi({
  titulo,
  valor,
  medidor,
  cambio,
  mejorSiSube = true,
  detalle,
}: {
  titulo: string
  valor?: string
  medidor?: ReactNode
  cambio: Cambio | null
  mejorSiSube?: boolean
  detalle?: string
}) {
  const { t } = useTranslation()
  const igual = cambio !== null && Math.abs(cambio.valor) < 0.05
  const bueno =
    cambio === null || igual ? null : cambio.valor > 0 === mejorSiSube
  const flecha = igual ? '■' : cambio && cambio.valor > 0 ? '▲' : '▼'
  return (
    <section
      className={`${TARJETA} flex min-h-[148px] flex-col items-center justify-between gap-1 px-3 py-3 text-center`}
    >
      <h2 className="text-[12px] font-bold tracking-wide text-suave uppercase">
        {titulo}
      </h2>
      {medidor ?? (
        <p className="text-[30px] leading-tight font-bold tabular-nums">
          {valor}
        </p>
      )}
      <div className="flex flex-col gap-0.5">
        {cambio && (
          <p
            className={`text-[12px] font-semibold tabular-nums ${
              bueno === null ? 'text-suave' : bueno ? 'text-ok' : 'text-alerta'
            }`}
          >
            <span aria-hidden="true">{flecha} </span>
            {cambio.texto}{' '}
            <span className="font-normal text-suave">
              {t('indicadores.contraAnterior')}
            </span>
          </p>
        )}
        {detalle && <p className="text-[11.5px] text-suave">{detalle}</p>}
      </div>
    </section>
  )
}

function Contenido({ datos }: { datos: Datos }) {
  const { t } = useTranslation()
  const cubeta: Cubeta = datos.periodo === 'hoy' ? 'hora' : 'dia'
  const total = sumar(datos.actual)
  const antes = sumar(datos.anterior)
  const hayAntes = datos.anterior.length > 0
  const comparar = <T,>(f: (x: Totales) => T | null) =>
    hayAntes ? f(antes) : null

  const disp = disponibilidad(total)
  const ritmo = piezasPorHora(total)
  const ciclo = cicloPromedio(total)
  const etiquetas = datos.actual.map((tramo) =>
    etiquetaTramo(tramo.inicio, cubeta),
  )

  return (
    <>
      {datos.truncado && (
        <p role="status" className="text-[13px] text-alerta">
          {t('indicadores.truncado')}
        </p>
      )}
      {total.marcha + total.paro + total.mantenimiento === 0 && (
        <p
          role="status"
          className="rounded-lg border border-linea bg-panel px-3.5 py-2.5 text-[13px] text-suave"
        >
          {t('indicadores.sinActividad')}
        </p>
      )}

      <div
        aria-label={t('indicadores.resumen')}
        className="grid grid-cols-2 gap-3 xl:grid-cols-4"
      >
        <Kpi
          titulo={t('indicadores.kpi.disponibilidad')}
          medidor={<Medidor valor={disp} />}
          cambio={puntosCambio(disp, comparar(disponibilidad), t)}
          detalle={t('indicadores.kpi.disponibilidadDetalle', {
            marcha: horas(total.marcha),
          })}
        />
        <Kpi
          titulo={t('indicadores.kpi.produccion')}
          valor={numero(total.piezas)}
          cambio={porcentajeCambio(
            total.piezas,
            comparar((x) => x.piezas),
          )}
          detalle={t('indicadores.kpi.produccionDetalle', {
            al: numero(total.aluminio),
            pl: numero(total.plastico),
          })}
        />
        <Kpi
          titulo={t('indicadores.kpi.ritmo')}
          valor={ritmo === null ? '—' : numero(ritmo, 1)}
          cambio={porcentajeCambio(ritmo, comparar(piezasPorHora))}
          detalle={t('indicadores.kpi.ritmoDetalle')}
        />
        <Kpi
          titulo={t('indicadores.kpi.ciclo')}
          valor={ciclo === null ? '—' : segundosCiclo(ciclo)}
          cambio={porcentajeCambio(ciclo, comparar(cicloPromedio))}
          mejorSiSube={false}
          detalle={t('indicadores.kpi.cicloDetalle', {
            ciclos: numero(total.ciclos),
          })}
        />
      </div>

      <div className="grid gap-3 lg:grid-cols-[minmax(15rem,0.8fr)_1.3fr_1.3fr]">
        <Tarjeta titulo={t('indicadores.resumen')} className="lg:row-span-2">
          <Resumen total={total} />
        </Tarjeta>

        <Tarjeta
          titulo={t(`indicadores.produccion.titulo_${cubeta}`)}
          extra={
            <Leyenda
              series={[
                ['bg-serie-al', t('indicadores.tabla.aluminio')],
                ['bg-serie-pl', t('indicadores.tabla.plastico')],
              ]}
            />
          }
        >
          <BarrasApiladas
            alto={ALTO_GRAFICA}
            etiquetas={etiquetas}
            descripciones={datos.actual.map((tramo, i) =>
              t('indicadores.produccion.detalle', {
                tramo: etiquetas[i],
                al: tramo.aluminio,
                pl: tramo.plastico,
                total: tramo.aluminio + tramo.plastico,
              }),
            )}
            series={[
              {
                clase: 'bg-serie-al',
                valores: datos.actual.map((x) => x.aluminio),
              },
              {
                clase: 'bg-serie-pl',
                valores: datos.actual.map((x) => x.plastico),
              },
            ]}
          />
        </Tarjeta>

        <Tarjeta titulo={t('indicadores.tiempo.titulo')}>
          <UsoDelTiempo total={total} />
        </Tarjeta>

        <Tarjeta titulo={t(`indicadores.disponibilidad.titulo_${cubeta}`)}>
          <Linea
            alto={ALTO_GRAFICA}
            etiquetas={etiquetas}
            valores={datos.actual.map((tramo) => disponibilidad(tramo))}
            maximo={100}
            arriba="100 %"
            descripciones={datos.actual.map((tramo, i) => {
              const d = disponibilidad(tramo)
              return d === null
                ? t('indicadores.disponibilidad.sinDatos', {
                    tramo: etiquetas[i],
                  })
                : t('indicadores.disponibilidad.detalle', {
                    tramo: etiquetas[i],
                    valor: numero(d, 1),
                    marcha: horas(tramo.marcha),
                    paro: horas(tramo.paro),
                  })
            })}
          />
        </Tarjeta>

        <Tarjeta titulo={t('indicadores.fallas.titulo')}>
          <FallasPorCodigo fallas={datos.fallas} />
        </Tarjeta>
      </div>
    </>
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
      className={`${TARJETA} flex min-w-0 flex-col gap-3 p-4 ${className}`}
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
function Resumen({ total }: { total: Totales }) {
  const { t } = useTranslation()
  const tiempoTotal =
    total.marcha + total.mantenimiento + total.paro + total.sinRegistro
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
      ],
      total: [t('indicadores.cuenta.totalPiezas'), numero(total.piezas)],
    },
    {
      titulo: t('indicadores.cuenta.tiempo'),
      filas: [
        [t('indicadores.tiempo.marcha'), horas(total.marcha)],
        [t('indicadores.tiempo.mantenimiento'), horas(total.mantenimiento)],
        [t('indicadores.tiempo.paro'), horas(total.paro)],
        [t('indicadores.tiempo.sinRegistro'), horas(total.sinRegistro)],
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
      {grupos.map((grupo) => (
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

// Las fallas del periodo agrupadas por código, de la más frecuente a la menos (Pareto).
function FallasPorCodigo({ fallas }: { fallas: EventoFalla[] }) {
  const { t } = useTranslation()
  const lista = fallasPorCodigo(fallas).slice(0, 6)
  if (lista.length === 0)
    return (
      <p className="text-[13px] text-suave">
        {t('indicadores.fallas.ninguna')}
      </p>
    )
  const maximo = lista[0]?.veces ?? 1
  return (
    <ul className="flex flex-col gap-1.5">
      {lista.map(({ codigo, veces }) => (
        <li
          key={codigo ?? 'sin'}
          className="grid grid-cols-[5.5rem_1fr_4rem] items-center gap-2 text-[12.5px]"
        >
          <span className="text-suave">
            {codigo === null
              ? t('indicadores.fallas.sinCodigo')
              : t('indicadores.fallas.codigo', { codigo })}
          </span>
          <span className="h-2.5 rounded-r-[4px] bg-linea/40">
            <span
              className="block h-full rounded-r-[4px] bg-alerta"
              style={{ width: `${(veces / maximo) * 100}%` }}
            />
          </span>
          <span className="text-right font-bold tabular-nums">
            {t('indicadores.fallas.veces', { count: veces })}
          </span>
        </li>
      ))}
    </ul>
  )
}

// Una sola barra al 100 %: marcha, mantenimiento, paro y sin registro.
function UsoDelTiempo({ total }: { total: Totales }) {
  const { t } = useTranslation()
  const tiempoTotal =
    total.marcha + total.mantenimiento + total.paro + total.sinRegistro
  if (tiempoTotal <= 0)
    return (
      <p className="text-[13px] text-suave">{t('indicadores.sinActividad')}</p>
    )
  const partes = [
    { clave: 'marcha', clase: 'bg-ok', segundos: total.marcha },
    {
      clave: 'mantenimiento',
      clase: 'bg-aviso',
      segundos: total.mantenimiento,
    },
    { clave: 'paro', clase: 'bg-alerta', segundos: total.paro },
    { clave: 'sinRegistro', clase: 'bg-linea', segundos: total.sinRegistro },
  ] as const
  return (
    <>
      <div className="flex h-7 gap-[2px] overflow-hidden rounded-[4px]">
        {partes.map(({ clave, clase, segundos }) =>
          segundos > 0 ? (
            <span
              key={clave}
              title={`${t(`indicadores.tiempo.${clave}`)}: ${horas(segundos)}`}
              className={clase}
              style={{ width: `${(segundos / tiempoTotal) * 100}%` }}
            />
          ) : null,
        )}
      </div>
      <ul className="grid gap-1.5 text-[12.5px]">
        {partes.map(({ clave, clase, segundos }) => (
          <li key={clave} className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className={`h-2.5 w-2.5 shrink-0 rounded-[2px] ${clase}`}
            />
            <span className="text-suave">
              {t(`indicadores.tiempo.${clave}`)}
            </span>
            <span className="ml-auto font-bold tabular-nums">
              {numero((segundos / tiempoTotal) * 100)} %
            </span>
          </li>
        ))}
      </ul>
    </>
  )
}
