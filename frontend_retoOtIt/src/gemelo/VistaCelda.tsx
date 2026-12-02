import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { crearEscena, type Escena } from './escena'
import type { Gemelo } from './gemelo'
import type { ModoNavegacion } from './navegacion'
import type { Vista } from './vistas'

type Props = {
  gemelo: Gemelo
  vista: Vista
  vuelos: number // sube cada vez que se pide una vista: la cámara vuela otra vez
  navegacion: ModoNavegacion
  conEtiquetas: boolean
  obstaculos: () => DOMRect[]
  alRefrescar: () => void
}

// Se prueba en un lienzo aparte y se suelta el contexto para no gastar uno de mas.
function hayWebGL(): boolean {
  try {
    const contexto = document.createElement('canvas').getContext('webgl2')
    contexto?.getExtension('WEBGL_lose_context')?.loseContext()
    return contexto !== null && contexto !== undefined
  } catch {
    return false
  }
}

// El lienzo 3D de la celda. Se carga aparte porque three.js pesa bastante.
// Los textos dentro de la escena se escriben al crearla: al cambiar de idioma, PaginaGemelo la vuelve a crear con key.
export default function VistaCelda({
  gemelo,
  vista,
  vuelos,
  navegacion,
  conEtiquetas,
  obstaculos,
  alRefrescar,
}: Props) {
  const { t } = useTranslation()
  const lienzo = useRef<HTMLCanvasElement>(null)
  const capa = useRef<HTMLDivElement>(null)
  const escena = useRef<Escena | null>(null)
  const [sinWebGL] = useState(() => !hayWebGL())

  useEffect(() => {
    if (sinWebGL || !lienzo.current || !capa.current) return
    try {
      escena.current = crearEscena({
        lienzo: lienzo.current,
        capaEtiquetas: capa.current,
        gemelo,
        obstaculos,
        alRefrescar,
      })
    } catch {
      // la tarjeta grafica no respondio: la vista queda vacia y lo demas sigue
      return
    }
    return () => {
      escena.current?.destruir()
      escena.current = null
    }
  }, [sinWebGL, gemelo, obstaculos, alRefrescar])

  useEffect(() => {
    escena.current?.irAVista(vista)
  }, [vista, vuelos])

  useEffect(() => {
    escena.current?.mostrarEtiquetas(conEtiquetas)
  }, [conEtiquetas])

  useEffect(() => {
    escena.current?.ponerNavegacion(navegacion)
  }, [navegacion])

  if (sinWebGL) {
    return (
      <p
        role="alert"
        className="flex h-full items-center justify-center px-6 text-center text-[14px] text-white"
      >
        {t('gemelo.sinWebGL')}
      </p>
    )
  }

  return (
    <>
      <canvas
        ref={lienzo}
        aria-label={t('gemelo.vista3d')}
        className="absolute inset-0 block h-full w-full touch-none"
      />
      <div
        ref={capa}
        className="pointer-events-none absolute inset-0 overflow-hidden"
      />
    </>
  )
}
