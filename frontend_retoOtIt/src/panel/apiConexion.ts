import { leerCampo, llamar } from '../login/apiPanel'

export type VentanaConexion = '24h' | '7d'
export type Corte = { desde: string; hasta: string; enCurso: boolean }
export type Conexion = {
  conectada: boolean | null // null: nunca ha llegado un latido
  segundos: number | null
  porcentaje: number | null
  total: number
  cortes: Corte[]
}
export type ResultadoConexion =
  { ok: true; conexion: Conexion } | { ok: false; motivo: 'sesion' | 'fallo' }

const numeroONulo = (v: unknown): v is number | null =>
  v === null || (typeof v === 'number' && Number.isFinite(v))

function esCorte(v: unknown): v is Corte {
  if (typeof v !== 'object' || v === null) return false
  const c = v as Record<string, unknown>
  return (
    typeof c.desde === 'string' &&
    typeof c.hasta === 'string' &&
    typeof c.enCurso === 'boolean'
  )
}

// La comunicación con la línea en las últimas 24 h o 7 días.
export async function obtenerConexion(
  ventana: VentanaConexion,
): Promise<ResultadoConexion> {
  try {
    const { estado, datos } = await llamar(
      'GET',
      `/lecturas/conexion?ventana=${ventana}`,
    )
    if (estado === 401) return { ok: false, motivo: 'sesion' }
    const conectada = leerCampo(datos, 'conectada')
    const segundos = leerCampo(datos, 'segundos')
    const porcentaje = leerCampo(datos, 'porcentaje')
    const total = leerCampo(datos, 'total')
    const cortes = leerCampo(datos, 'cortes')
    if (
      estado !== 200 ||
      (conectada !== null && typeof conectada !== 'boolean') ||
      !numeroONulo(segundos) ||
      !numeroONulo(porcentaje) ||
      typeof total !== 'number' ||
      !Array.isArray(cortes) ||
      !cortes.every(esCorte)
    )
      return { ok: false, motivo: 'fallo' }
    return {
      ok: true,
      conexion: { conectada, segundos, porcentaje, total, cortes },
    }
  } catch {
    return { ok: false, motivo: 'fallo' }
  }
}
