import './banner-curso.css';

/** Paleta institucional: un color distintivo y estable por área (o, si no tiene, por escuela) */
const PALETA: [string, string][] = [
  ['#0b4f8a', '#0e7fc4'], ['#0f766e', '#14b8a6'], ['#6d28d9', '#8b5cf6'], ['#b45309', '#f59e0b'],
  ['#9f1239', '#e11d48'], ['#166534', '#22c55e'], ['#1e3a8a', '#3b82f6'], ['#7c2d12', '#ea580c'],
];
export const colorDe = (clave: string) => {
  let h = 0;
  for (const ch of String(clave || 'x').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETA[h % PALETA.length];
};

export type BannerProps = {
  banner?: string | null;
  nombre: string;
  escuela: string;
  area?: string | null;
  tipo?: string | null;
  caracter?: string;
  rango?: string;
  horas?: number | null;
  /** tarjeta: compacto · cabecera: ficha del curso · vitrina: carrusel de portada (lleva el título) */
  variante?: 'tarjeta' | 'cabecera' | 'vitrina';
};

/**
 * Imagen promocional del curso. Con flyer: se muestra completo (sin recortarlo) sobre un fondo difuminado de la misma imagen,
 * así sirve tanto la placa 16:9 como el flyer cuadrado. Sin flyer: cabecera institucional con escudo, color por área y datos clave.
 */
export function BannerCurso({ banner, nombre, escuela, area, tipo, caracter, rango, horas, variante = 'tarjeta' }: BannerProps) {
  const [c1, c2] = colorDe(area || escuela);
  const titulo = variante === 'vitrina';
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
  return (
    <div className={`bn bn-${variante} bn-inst`} style={{ background: `linear-gradient(135deg, ${c1} 0%, ${c2} 100%)` }} role="img" aria-label={`Curso ${nombre} · ${escuela}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="bn-escudo" src="/logo.png" alt="" aria-hidden loading="lazy" />
      <div className="bn-cont">
        <div className="bn-chips">
          {(area || tipo) && <span className="bn-chip">{area || tipo}</span>}
          {caracter && <span className="bn-chip suave">{caracter}</span>}
        </div>
        {titulo && <strong className="bn-titulo">{nombre}</strong>}
        <span className="bn-escuela">🏫 {escuela}</span>
        <span className="bn-datos">
          {rango && <span>📅 {rango}</span>}
          {horas ? <span>⏱️ {horas} hs</span> : null}
        </span>
      </div>
    </div>
  );
}
