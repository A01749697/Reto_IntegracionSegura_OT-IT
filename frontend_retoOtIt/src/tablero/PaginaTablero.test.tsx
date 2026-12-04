import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ResultadoLecturas } from '../gemelo/apiLecturas'
import type {
  Cubeta,
  ResultadoIndicadores,
  Tramo,
} from '../indicadores/apiIndicadores'
import PaginaTablero from './PaginaTablero'

const AHORA = new Date(2026, 10, 25, 15, 30)
// la lectura más reciente de la celda
const FIN = Date.parse('2026-11-26T20:00:00.000Z')

const tramo = (inicio: Date, cambios: Partial<Tramo>): Tramo => ({
  inicio: inicio.toISOString(),
  aluminio: 0,
  plastico: 0,
  sinMaterial: 0,
  marcha: 0,
  mantenimiento: 0,
  paro: 0,
  sinRegistro: 0,
  paros: 0,
  fallas: 0,
  ciclos: 0,
  segundosCiclo: 0,
  ...cambios,
})

// Hoy produce 30 piezas; ayer, 20.
async function indicadores(
  desde: Date,
  _hasta: Date,
  cubeta: Cubeta,
): Promise<ResultadoIndicadores> {
  const esHoy = desde.getTime() >= new Date(2026, 10, 25).getTime()
  const n = cubeta === 'hora' ? 24 : 7
  const paso = (cubeta === 'hora' ? 3600 : 86400) * 1000
  const tramos = Array.from({ length: n }, (_, i) =>
    tramo(
      new Date(desde.getTime() + i * paso),
      i > 0
        ? {}
        : esHoy
          ? {
              aluminio: 12,
              plastico: 18,
              marcha: 3 * 3600,
              paro: 3600,
              paros: 2,
              fallas: 3,
              ciclos: 30,
              segundosCiclo: 450,
            }
          : { aluminio: 10, plastico: 10, marcha: 3600, paro: 3600 },
    ),
  )
  const fallas = esHoy
    ? [
        { ts: desde.toISOString(), codigo: 3 },
        { ts: desde.toISOString(), codigo: 3 },
        { ts: desde.toISOString(), codigo: 1 },
      ]
    : []
  return { ok: true, tramos, fallas, truncado: false }
}

const lectura = (variable: string, valor: number, ms = FIN) => ({
  plc: 'S7-1500',
  variable,
  valor,
  ts: new Date(ms).toISOString(),
})

const LECTURAS: ResultadoLecturas = {
  ok: true,
  lecturas: [
    lectura('TAB_TORRETA', 3),
    lectura('TAB_FALLA', 1),
    lectura('TAB_COD_FALLA', 4),
    lectura('TAB_PASO', 8, FIN - 5000),
  ],
}

function preparar(
  lecturas: ResultadoLecturas = LECTURAS,
  obtener = vi.fn(indicadores),
) {
  const props = {
    obtener,
    obtenerLecturas: vi.fn().mockResolvedValue(lecturas),
    descargar: vi.fn(),
    sesionCaducada: vi.fn(),
    ahora: () => AHORA,
  }
  render(<PaginaTablero {...props} />)
  return props
}

const tarjeta = (titulo: string) =>
  screen
    .getByRole('heading', { name: titulo })
    .closest('section') as HTMLElement

beforeEach(() => vi.clearAllMocks())

describe('PaginaTablero', () => {
  it('arriba dice cómo está la celda ahora', async () => {
    preparar()
    const ahora = await screen.findByRole('region', { name: 'Estado actual' })
    expect(ahora).toHaveTextContent('FALLA · Código 4')
    expect(ahora).toHaveTextContent('8 · Suelta')
  })

  it('abre en el resumen del día, con su veredicto y sus metas', async () => {
    const { obtener } = preparar()
    expect(await screen.findByText('Todavía no se cumple')).toBeInTheDocument()
    expect(obtener.mock.calls[0]?.[2]).toBe('hora')
    expect(tarjeta('Producción vs plan')).toHaveTextContent('200 piezas')
    expect(tarjeta('Producción vs plan')).toHaveTextContent('No cumple')
  })

  it('en el detalle el resumen suma la producción y el tiempo, con sus totales', async () => {
    preparar()
    fireEvent.click(screen.getByRole('button', { name: 'Detalle' }))
    await screen.findByText('Producción por hora')
    const resumen = tarjeta('Resumen del periodo')
    expect(resumen).toHaveTextContent('Total de piezas30')
    expect(resumen).toHaveTextContent('En marcha3.0 h')
    expect(resumen).toHaveTextContent('Tiempo total4.0 h')
    expect(tarjeta('Disponibilidad')).toHaveTextContent('75.0 %')
  })

  it('reparte el tiempo con datos y dice cuántas piezas se perdieron', async () => {
    preparar()
    fireEvent.click(screen.getByRole('button', { name: 'Detalle' }))
    await screen.findByText('Producción por hora')
    expect(tarjeta('Uso del tiempo')).toHaveTextContent('Produciendo75 %')
    expect(tarjeta('Uso del tiempo')).toHaveTextContent('Detenida25 %')
    // 3 h en marcha y 1 h detenida, a 8.5 s por pieza
    expect(tarjeta('Piezas perdidas')).toHaveTextContent('De 1,694 posibles')
    expect(tarjeta('Piezas perdidas')).toHaveTextContent('Por paros424')
  })

  it('descarga el detalle como CSV', async () => {
    const { descargar } = preparar()
    fireEvent.click(screen.getByRole('button', { name: 'Detalle' }))
    await screen.findByText('Producción por hora')
    fireEvent.click(screen.getByRole('button', { name: 'Descargar datos' }))
    const [nombre, archivo] = descargar.mock.calls[0] as [string, Blob]
    expect(nombre).toMatch(/^indicadores-S7-1500-hoy-.*\.csv$/)
    expect(await archivo.text()).toContain('inicio,aluminio,plastico')
  })

  it('si la sesión venció, avisa', async () => {
    const props = preparar({ ok: false, motivo: 'sesion' })
    await waitFor(() => expect(props.sesionCaducada).toHaveBeenCalled())
  })

  it('si no se pudieron calcular los indicadores, lo dice', async () => {
    preparar(
      LECTURAS,
      vi.fn().mockResolvedValue({ ok: false, motivo: 'fallo' }),
    )
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No se pudieron calcular',
    )
  })
})
