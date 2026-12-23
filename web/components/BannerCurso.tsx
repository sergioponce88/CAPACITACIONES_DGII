import type { ReactNode } from 'react';
import './banner-curso.css';

/** Escudo oficial de la Policía de Tucumán (web/public/logo.png): es el único archivo de imagen de public/ */
export const ESCUDO = '/logo.png';

/** Íconos lineales (SVG en línea, sin dependencias): pesan unos pocos bytes y heredan el color del texto */
const TRAZOS = {
  fecha: <><rect x="3" y="4.5" width="18" height="16" rx="2.5" /><path d="M3 9.5h18M8 2.5v4M16 2.5v4" /></>,
  hora: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  lugar: <><path d="M12 21s7-6.2 7-11.5a7 7 0 0 0-14 0C5 14.8 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" /></>,
  escuela: <><path d="M3 9.5 12 5l9 4.5-9 4.5-9-4.5z" /><path d="M7 12v4.2c0 1 2.2 2.3 5 2.3s5-1.3 5-2.3V12" /></>,
  flecha: <path d="M5 12h14M13 6l6 6-6 6" />,
} as const;

function Ico({ k }: { k: keyof typeof TRAZOS }) {
  return (
    <svg className="bn-ico" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {TRAZOS[k]}
    </svg>
  );
}

export type BannerProps = {
  /** Foto representativa del temario (URL pública). Se integra de fondo en tono azul; si no hay, se usa la textura institucional */
  banner?: string | null;
  nombre: string;
  escuela: string;
  area?: string | null;
  tipo?: string | null;
  caracter?: string;
  modalidad?: string | null;
  rango?: string;
  horario?: string | null;
  lugar?: string | null;
  horas?: number | null;
  /** Texto de la franja inferior (ej. «Inscripción abierta»). Sin texto no hay franja */
  cta?: string;
  /** true: franja turquesa de «inscripción abierta»; false: franja azul neutra */
  ctaAbierta?: boolean;
  /** Promoción de egreso a la que va dirigido (ej. «PROMOCIÓN 2020»): se muestra como cartel dorado destacado */
  promocion?: string | null;
  /** tarjeta: placa baja · cabecera: ficha del curso · vitrina: carrusel de portada */
  variante?: 'tarjeta' | 'cabecera' | 'vitrina';
};

/**
 * Placa promocional del curso (100 % CSS): azul marino con textura geométrica, encabezado «POLICÍA DE TUCUMÁN · D.G.I.I.» con el escudo,
 * insignias, datos con íconos y franja de llamado a la acción. Con foto, esta se integra de fondo teñida de azul con un degradado
 * lateral oscuro; sin foto, el escudo aparece como marca de agua a la derecha.
 * El título grande solo se dibuja en la vitrina: en la tarjeta y en la ficha ya lo muestra el h3/h1 de la propia página.
 */
export function BannerCurso({
  banner, nombre, escuela, area, tipo, caracter, modalidad, rango, horario, lugar, horas, cta, ctaAbierta, promocion, variante = 'tarjeta',
}: BannerProps) {
  const conDatos = variante !== 'tarjeta';
  const datos: [keyof typeof TRAZOS, ReactNode][] = [];
  if (rango) datos.push(['fecha', rango]);
  if (horario || horas) datos.push(['hora', [horario, horas ? `${horas} hs` : ''].filter(Boolean).join(' · ')]);
  if (lugar) datos.push(['lugar', lugar]);
  return (
    <div className={`bn bn-${variante} ${banner ? 'bn-con-foto' : 'bn-sin-foto'} ${cta ? 'bn-con-cta' : ''}`} role="img" aria-label={`Curso ${nombre} · ${escuela}${promocion ? ` · Dirigido a ${promocion}` : ''}`}>
      {banner
        // eslint-disable-next-line @next/next/no-img-element
        ? <img className="bn-foto" src={banner} alt="" aria-hidden decoding="async" loading={variante === 'vitrina' ? 'eager' : 'lazy'} />
        // eslint-disable-next-line @next/next/no-img-element
        : <img className="bn-marca" src={ESCUDO} alt="" aria-hidden decoding="async" loading="lazy" />}
      <span className="bn-trama" aria-hidden />
      <span className="bn-velo" aria-hidden />
      {promocion && <div className="bn-promo" aria-hidden><small>DIRIGIDO A</small><b>{promocion}</b></div>}

      <div className="bn-cuerpo">
        <div className="bn-cab">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="bn-escudo" src={ESCUDO} alt="Escudo de la Policía de Tucumán" decoding="async" />
          <span className="bn-inst"><b>POLICÍA DE TUCUMÁN</b><small>D.G.I.I. · Capacitaciones</small></span>
        </div>

        <div className="bn-centro">
          <div className="bn-chips">
            {modalidad && <span className="bn-chip celeste">{modalidad}</span>}
            {caracter && <span className="bn-chip dorado">{caracter}</span>}
            {variante !== 'tarjeta' && (tipo || area) && <span className="bn-chip">{tipo || area}</span>}
          </div>
          {variante === 'vitrina' && <strong className="bn-titulo">{nombre}</strong>}
          {conDatos && (
            <>
              <span className="bn-escuela"><Ico k="escuela" />{escuela}</span>
              <ul className="bn-datos">
                {datos.map(([k, v]) => <li key={k}><Ico k={k} /><span>{v}</span></li>)}
              </ul>
            </>
          )}
        </div>
      </div>

      {cta && (
        <div className={`bn-cta ${ctaAbierta ? 'abierta' : 'neutra'}`}>
          <b>{cta}</b>
          <span className="bn-ver">Ver ficha <Ico k="flecha" /></span>
        </div>
      )}
    </div>
  );
}
