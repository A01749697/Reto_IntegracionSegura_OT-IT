// Cómo está la celda en este momento, en una línea: el estado según la torreta (y la falla
// con su código), el paso de la secuencia y si las lecturas ya no llegan.
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import { SEGUNDOS_ATRASO } from '../gemelo/enVivo'
import { hace } from '../panel/tiempo'
import type { Lecturas, Valores } from './lecturas'

// Nodos del S7-1516 que se leen aquí.
const NODO = {
  torreta: 'TAB_TORRETA', // 1 marcha · 2 mantenimiento · 3 paro o falla · 4 reset
  falla: 'TAB_FALLA',
  codFalla: 'TAB_COD_FALLA',
  paso: 'TAB_PASO',
} as const

type EstadoTablero =
  'marcha' | 'mantenimiento' | 'reset' | 'paro' | 'falla' | 'sinDato'

// El estado de la celda según TAB_TORRETA (y TAB_FALLA cuando está en paro).
function estadoActual(v: Valores): EstadoTablero {
  switch (v[NODO.torreta]) {
    case 1:
      return 'marcha'
    case 2:
      return 'mantenimiento'
    case 4:
      return 'reset'
    case 3:
      return v[NODO.falla] === 1 ? 'falla' : 'paro'
    default:
      return 'sinDato'
  }
}

const LETRERO: Record<EstadoTablero, string> = {
  marcha: 'border-ok bg-ok/10 text-ok',
  mantenimiento: 'border-aviso bg-aviso/10 text-aviso',
  reset: 'border-aviso bg-aviso/10 text-aviso',
  paro: 'border-alerta bg-alerta/10 text-alerta',
  falla: 'border-alerta bg-alerta/15 text-alerta',
  sinDato: 'border-linea text-suave',
}

const nombrePaso = (paso: number, t: TFunction) =>
  `${paso} · ${t(`gemelo.pasosReales.${paso}`, { defaultValue: '—' })}`

export function Ahora({ lecturas }: { lecturas: Lecturas }) {
  const { t } = useTranslation()
  const { ahora, atraso } = lecturas
  const quieta = atraso !== null && atraso > SEGUNDOS_ATRASO
  const estado = estadoActual(ahora)
  const paso = ahora[NODO.paso]
  return (
    <section
      aria-label={t('tablero.ahora')}
      className="flex flex-wrap items-center gap-x-4 gap-y-1.5"
    >
      <span
        className={`inline-flex items-center gap-2 rounded-md border px-2.5 py-1 text-[12px] font-bold tracking-wide ${LETRERO[estado]}`}
      >
        <span
          aria-hidden="true"
          className="h-2 w-2 rounded-full bg-current motion-safe:animate-pulse"
        />
        <span>
          {t(`tablero.estadoCelda.${estado}`)}
          {estado === 'falla' &&
            ` · ${t('tablero.codigoFalla', { codigo: ahora[NODO.codFalla] ?? 0 })}`}
        </span>
      </span>
      <span className="text-[13px] text-suave">
        {t('tablero.paso')}{' '}
        <span className="font-bold text-texto">
          {paso === undefined ? t('tablero.kpi.sinDato') : nombrePaso(paso, t)}
        </span>
      </span>
      {lecturas.ultimaCelda === null ? (
        <span className="text-[13px] text-alerta">
          {t('tablero.sinLecturas')}
        </span>
      ) : (
        quieta && (
          <span className="text-[13px] text-alerta">
            {t('tablero.celdaQuieta', { hace: hace(atraso) })}
          </span>
        )
      )}
    </section>
  )
}
