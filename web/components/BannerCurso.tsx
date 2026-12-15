import type { CSSProperties } from 'react';
import './banner-curso.css';

/** Acento por área (o escuela): solo tiñe el filo de la tarjeta de vidrio; la placa es siempre azul marino institucional */
const ACENTOS = ['#38bdf8', '#2dd4bf', '#a78bfa', '#fbbf24', '#fb7185', '#4ade80', '#60a5fa', '#fb923c'];
export const acentoDe = (clave: string) => {
  let h = 0;
  for (const ch of String(clave || 'x').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return ACENTOS[h % ACENTOS.length];
};

export type BannerProps = {
  banner?: string | null;
  nombre: string;
  escuela: string;
  area?: string | null;
  tipo?: string | null;
  caracter?: string;
  rango?: string;
  lugar?: string | null;
  horas?: number | null;
  /** tarjeta: compacto · cabecera: ficha del curso · vitrina: carrusel de portada */
  variante?: 'tarjeta' | 'cabecera' | 'vitrina';
};

/**
 * Imagen promocional del curso.
 *  - Con flyer: se muestra nítido y completo (sin recortar) sobre un fondo difuminado de la propia imagen; no lleva texto encima
 *    (en la vitrina, el pie con degradado inferior lo agrega el carrusel).
 *  - Sin flyer: placa institucional (azul marino con trama geométrica, acentos celestes y dorados), escudo entero a un costado y
 *    una tarjeta de vidrio con tipo, escuela, fechas y lugar. El título solo se dibuja en la vitrina; en la tarjeta y en la
 *    cabecera ya lo muestra el h3/h1 de la propia página, así nunca se repite ni se superpone.
 */
export function BannerCurso({ banner, nombre, escuela, area, tipo, caracter, rango, lugar, horas, variante = 'tarjeta' }: BannerProps) {
  if (banner) {
    return (
      <div className={`bn bn-${variante}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="bn-fondo" src={banner} alt="" aria-hidden loading="lazy" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="bn-img" src={banner} alt={`Flyer del curso ${nombre}`} loading={variante === 'vitrina' ? 'eager' : 'lazy'} />
      </div>
    );
  }
  const conTitulo = variante === 'vitrina';
  return (
    <div className={`bn bn-${variante} bn-inst`} style={{ '--bn-acento': acentoDe(area || escuela) } as CSSProperties}
      role="img" aria-label={`Curso ${nombre} · ${escuela}`}>
      <span className="bn-trama" aria-hidden />
      <div className="bn-fila">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="bn-escudo" src="/logo.png" alt="" aria-hidden loading="lazy" />
        <div className="bn-vidrio">
          <div className="bn-chips">
            {tipo && <span className="bn-chip dorado">{tipo}</span>}
            {area && <span className="bn-chip">{area}</span>}
            {caracter && <span className="bn-chip suave">{caracter}</span>}
          </div>
          {conTitulo && <strong className="bn-titulo">{nombre}</strong>}
          <span className="bn-escuela">🏫 {escuela}</span>
          <ul className="bn-datos">
            {rango && <li>📅 {rango}</li>}
            {lugar && <li>📍 {lugar}</li>}
            {horas ? <li>⏱️ {horas} hs</li> : null}
          </ul>
        </div>
      </div>
    </div>
  );
}
