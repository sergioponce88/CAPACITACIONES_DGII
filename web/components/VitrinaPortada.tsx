'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BannerCurso } from './BannerCurso';
import type { ItemCartelera } from './CarteleraPublica';

/** Vitrina destacada de la portada: flyers de los próximos cursos publicados, con clic directo a la ficha / inscripción */
export function VitrinaPortada({ items }: { items: ItemCartelera[] }) {
  const pista = useRef<HTMLDivElement>(null);
  const [i, setI] = useState(0);
  const [pausa, setPausa] = useState(false);

  const ir = useCallback((n: number) => {
    const el = pista.current;
    if (!el || !items.length) return;
    const k = (n + items.length) % items.length;
    el.scrollTo({ left: k * el.clientWidth, behavior: 'smooth' });
    setI(k);
  }, [items.length]);

  // El deslizamiento con el dedo también actualiza el punto activo
  useEffect(() => {
    const el = pista.current;
    if (!el) return;
    const alMover = () => setI(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)));
    el.addEventListener('scroll', alMover, { passive: true });
    return () => el.removeEventListener('scroll', alMover);
  }, []);

  // Avance automático cada 6 s (se detiene al pasar el mouse / tocar, y si hay un solo curso)
  useEffect(() => {
    if (pausa || items.length < 2) return;
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const t = setInterval(() => ir(i + 1), 6000);
    return () => clearInterval(t);
  }, [i, pausa, items.length, ir]);

  if (!items.length) return null;
  return (
    <section className="vt" aria-roledescription="carrusel" aria-label="Cursos destacados"
      onMouseEnter={() => setPausa(true)} onMouseLeave={() => setPausa(false)} onTouchStart={() => setPausa(true)}>
      {items.length > 1 && (
        <div className="vt-puntos">
          {items.map((c, k) => <button key={c.id} type="button" className={`vt-punto ${k === i ? 'activo' : ''}`} aria-label={`Ir al curso ${k + 1}`} onClick={() => ir(k)} />)}
        </div>
      )}
      <div className="vt-pista" ref={pista}>
        {items.map((c) => {
          const abierta = c.caracter === 'Voluntario' && c.etiqueta.abierta;
          return (
            <Link key={c.id} href={`/curso/${c.id}`} className="vt-slide" aria-label={`${c.nombre}: ver ficha`}>
              <BannerCurso banner={c.banner} nombre={c.nombre} escuela={c.escuela} area={c.area} tipo={c.tipo} caracter={c.caracter} rango={c.rango} lugar={c.lugar} horas={c.horas} variante="vitrina" />
              {/* Con flyer el texto va en el pie (sobre un degradado inferior); sin flyer la placa ya lo trae y el pie lleva solo el botón */}
              <div className={`vt-pie ${c.banner ? '' : 'solo'}`}>
                {c.banner && (
                  <div>
                    <b>{c.nombre}{c.edicion ? ` · ${c.edicion}` : ''}</b>
                    <small>📅 {c.rango} · 🏫 {c.escuela}</small>
                  </div>
                )}
                <span className={`vt-cta ${abierta ? 'abierta' : ''}`}>{abierta ? '✍️ Inscribirme' : 'Ver ficha →'}</span>
              </div>
            </Link>
          );
        })}
      </div>
      {items.length > 1 && (
        <>
          <button type="button" className="vt-flecha izq" aria-label="Anterior" onClick={() => ir(i - 1)}>‹</button>
          <button type="button" className="vt-flecha der" aria-label="Siguiente" onClick={() => ir(i + 1)}>›</button>
        </>
      )}
    </section>
  );
}
