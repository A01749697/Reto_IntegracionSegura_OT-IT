// Conexión con la línea: si está mandando datos ahora mismo y cuándo se cortó.
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { TARJETA } from '../comun/estilos'
import Segmentos from '../comun/Segmentos'
import type {
  Conexion,
  ResultadoConexion,
  VentanaConexion,
} from './apiConexion'
import { duracion, fechaHoraCorta } from './tiempo'

const VENTANAS: VentanaConexion[] = ['24h', '7d']
const SEGUNDOS_ENTRE_CONSULTAS = 15

type Props = {
  obtener: (ventana: VentanaConexion) => Promise<ResultadoConexion>
  sesionCaducada: () => void
}

// Los cortes duran segundos: menos de un minuto se dice en segundos.
const tiempo = (segundos: number) =>
  segundos < 60 ? `${Math.round(segundos)} s` : duracion(segundos)

export default function SeccionConexion({ obtener, sesionCaducada }: Props) {
  const { t } = useTranslation()
  const [ventana, setVentana] = useState<VentanaConexion>('24h')
  const [conexion, setConexion] = useState<Conexion | null>(null)
  const [fallo, setFallo] = useState(false)

  useEffect(() => {
    let vigente = true
    const consultar = () =>
      obtener(ventana).then((r) => {
        if (!vigente) return
        if (r.ok) {
          setConexion(r.conexion)
          setFallo(false)
        } else if (r.motivo === 'sesion') sesionCaducada()
        else setFallo(true)
      })
    consultar()
    const reloj = setInterval(consultar, SEGUNDOS_ENTRE_CONSULTAS * 1000)
    return () => {
      vigente = false
      clearInterval(reloj)
    }
  }, [obtener, ventana, sesionCaducada])

  return (
    <section
      aria-labelledby="titulo-conexion"
      className={`${TARJETA} flex flex-col gap-4 px-5 py-4`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="titulo-conexion" className="text-[15px] font-bold">
            {t('estado.conexion.titulo')}
          </h2>
          <p className="text-[12.5px] text-suave">
            {t('estado.conexion.subtitulo')}
          </p>
        </div>
        <Segmentos
          etiqueta={t('estado.conexion.periodo')}
          opciones={VENTANAS.map((valor) => ({
            valor,
            texto: t(`estado.historial.ventanas.${valor}`),
          }))}
          valor={ventana}
          alCambiar={setVentana}
        />
      </div>
      {fallo && (
        <p className="text-[13.5px] text-alerta">
          {t('estado.conexion.error')}
        </p>
      )}
      {conexion && <Contenido conexion={conexion} />}
    </section>
  )
}

function Contenido({ conexion }: { conexion: Conexion }) {
  const { t } = useTranslation()
  const { conectada, segundos, porcentaje, total, cortes } = conexion
  if (conectada === null)
    return (
      <p className="text-[13.5px] text-suave">{t('estado.conexion.nunca')}</p>
    )
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-8 gap-y-3">
        <p
          className={`flex items-center gap-2.5 text-[20px] font-bold ${conectada ? 'text-ok' : 'text-alerta'}`}
        >
          <span
            aria-hidden="true"
            className="h-2.5 w-2.5 rounded-full bg-current motion-safe:animate-pulse"
          />
          {t(conectada ? 'estado.conexion.si' : 'estado.conexion.no')}
        </p>
        <p className="text-[13px] text-suave">
          {t('estado.conexion.ultima', { tiempo: tiempo(segundos ?? 0) })}
        </p>
        <p className="text-[13px] text-suave">
          {t('estado.conexion.tiempo')}{' '}
          <span className="font-bold text-texto">
            {porcentaje === null ? '—' : `${porcentaje.toFixed(1)} %`}
          </span>
        </p>
        <p className="text-[13px] text-suave">
          {t('estado.conexion.cortes')}{' '}
          <span className="font-bold text-texto">{total}</span>
        </p>
      </div>
      {cortes.length > 0 && (
        <ul className="flex flex-col gap-2 border-t border-linea pt-3 text-[13.5px]">
          {cortes.map((c) => (
            <li key={c.desde} className="flex flex-wrap items-center gap-x-3">
              <span>
                {t('estado.historial.cortes.desdeHasta', {
                  desde: fechaHoraCorta(c.desde),
                  hasta: c.enCurso
                    ? t('estado.historial.ahora')
                    : fechaHoraCorta(c.hasta),
                })}
              </span>
              <span className={c.enCurso ? 'text-alerta' : 'text-suave'}>
                {t('estado.historial.cortes.duro', {
                  tiempo: tiempo(
                    (Date.parse(c.hasta) - Date.parse(c.desde)) / 1000,
                  ),
                })}
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
