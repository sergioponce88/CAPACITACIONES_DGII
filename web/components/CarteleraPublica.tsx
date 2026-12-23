'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { BannerCurso } from './BannerCurso';
import { Caracter } from './Etiqueta';

/** Datos ya listos para mostrar: el servidor calcula etiquetas, lugares y fechas; acá solo se filtra y se dibuja */
export type ItemCartelera = {
  id: string;
  nombre: string;
  edicion: string | null;
  escuela: string;
  caracter: string;
  modalidad: string | null;
  area: string | null;
  tipo: string | null;
  lugar: string;
  dia: string;
  mes: string;
  rango: string;
  horario: string;
  horas: number;
  etiqueta: { texto: string; clase: string; abierta: boolean };
  /** Lugares libres (solo cursos voluntarios) */
  libres: number | null;
  cupo: number;
  hasta: string;
  /** Todavía no empezó */
  proximo: boolean;
  cierra: boolean;
  /** Flyer / banner promocional (URL pública); si no hay, se genera la cabecera institucional */
  banner?: string | null;
  /** Cartel «PROMOCIÓN 2020» (null si el curso no es para una promoción) */
  promocion?: string | null;
};

type Filtro = 'todos' | 'abiertos' | 'obligatorios' | 'proximos';
export const FILTROS: { k: Filtro; t: string; ico: string }[] = [
  { k: 'todos', t: 'Todos', ico: '📋' },
  { k: 'abiertos', t: 'Voluntarios abiertos', ico: '✍️' },
  { k: 'obligatorios', t: 'Obligatorios', ico: '📌' },
  { k: 'proximos', t: 'Próximos', ico: '⏳' },
];

const limpiar = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const cumple = (c: ItemCartelera, f: Filtro) =>
  f === 'abiertos' ? c.caracter === 'Voluntario' && c.etiqueta.abierta
    : f === 'obligatorios' ? c.caracter === 'Obligatorio'
      : f === 'proximos' ? c.proximo : true;

function Lugares({ c }: { c: ItemCartelera }) {
  if (c.caracter !== 'Voluntario' || c.libres == null) return <><span className="ico">📌</span><span className="cz-lugares">Por designación · cupo {c.cupo}</span></>;
  const clase = c.libres === 0 ? 'cero' : c.libres <= Math.max(3, Math.round(c.cupo * 0.15)) ? 'poco' : 'ok';
  return (
    <>
      <span className="ico">🪑</span>
      <span>
        <span className={`cz-lugares ${clase}`}>{c.libres === 0 ? 'Cupo completo' : `${c.libres} ${c.libres === 1 ? 'lugar disponible' : 'lugares disponibles'}`}</span>
        <span className="tenue"> de {c.cupo}</span>
        {c.hasta && <span className="tenue"> · inscripción hasta el {c.hasta}</span>}
      </span>
    </>
  );
}

function Tarjeta({ c }: { c: ItemCartelera }) {
  const abierta = c.caracter === 'Voluntario' && c.etiqueta.abierta;
  const clase = abierta ? (c.cierra ? 'cierra' : 'abierta') : c.caracter === 'Obligatorio' ? 'obligatorio' : '';
  const boton = abierta ? (c.libres === 0 ? '📝 Anotarme en lista de espera' : '✍️ Quiero inscribirme') : 'Ver detalle';
  return (
    <article className={`cz-card ${clase}`}>
      <div className="cz-fecha">{c.dia ? <><b>{c.dia}</b><span>{c.mes}</span></> : <span>s/f</span>}</div>
      <div>
        <Link href={`/curso/${c.id}`} aria-label={`Ver ${c.nombre}`} tabIndex={-1}>
          <BannerCurso banner={c.banner} nombre={c.nombre} escuela={c.escuela} area={c.area} tipo={c.tipo} caracter={c.caracter} modalidad={c.modalidad}
            cta={abierta ? (c.cierra ? 'Inscripción abierta · cierra pronto' : 'Inscripción abierta') : undefined} ctaAbierta promocion={c.promocion} variante="tarjeta" />
        </Link>
        {c.promocion && <div className="cz-promo" role="note"><small>DIRIGIDO A</small> {c.promocion}</div>}
        <div className="cz-badges">
          <Caracter valor={c.caracter} />
          <span className={`etiqueta ${c.etiqueta.clase}`}>{c.etiqueta.texto}</span>
          {c.modalidad && <span className="etiqueta gris">{c.modalidad}</span>}
        </div>
        <h3><Link href={`/curso/${c.id}`}>{c.nombre}{c.edicion ? ` · ${c.edicion}` : ''}</Link></h3>
        <p className="cz-escuela">🏫 Dicta: {c.escuela}</p>
        <ul className="cz-datos">
          <li><span className="ico">📅</span><span>{c.rango}</span></li>
          <li><span className="ico">🕒</span><span>{c.horario || 'Horario a confirmar'} · {c.horas} hs</span></li>
          {c.lugar && <li><span className="ico">📍</span><span>{c.lugar}</span></li>}
          <li><Lugares c={c} /></li>
        </ul>
        <Link href={`/curso/${c.id}`} className={`cz-btn ${abierta ? 'primario' : ''}`}>{boton}</Link>
      </div>
    </article>
  );
}

export function CarteleraPublica({ items, inicial }: { items: ItemCartelera[]; inicial?: { q?: string; f?: string; escuela?: string; area?: string } }) {
  const [q, setQ] = useState(inicial?.q ?? '');
  const [f, setF] = useState<Filtro>(FILTROS.some((x) => x.k === inicial?.f) ? (inicial!.f as Filtro) : 'todos');
  const [escuela, setEscuela] = useState(inicial?.escuela ?? '');
  const [area, setArea] = useState(inicial?.area ?? '');

  const escuelas = useMemo(() => [...new Set(items.map((c) => c.escuela))].sort(), [items]);
  const areas = useMemo(() => [...new Set(items.map((c) => c.area).filter(Boolean) as string[])].sort(), [items]);

  // Los números de los botones respetan la búsqueda y los demás filtros, para que nunca prometan cursos que no aparecen
  const base = useMemo(() => {
    const palabras = limpiar(q).split(/\s+/).filter(Boolean);
    return items.filter((c) => {
      if (escuela && c.escuela !== escuela) return false;
      if (area && c.area !== area) return false;
      if (!palabras.length) return true;
      const texto = limpiar([c.nombre, c.edicion, c.escuela, c.area, c.tipo, c.lugar, c.modalidad, c.promocion].filter(Boolean).join(' '));
      return palabras.every((p) => texto.includes(p));
    });
  }, [items, q, escuela, area]);
  const lista = useMemo(() => base.filter((c) => cumple(c, f)), [base, f]);
  const hayFiltros = !!(q || escuela || area || f !== 'todos');
  const limpiarTodo = () => { setQ(''); setEscuela(''); setArea(''); setF('todos'); };

  return (
    <>
      <div className="cz-buscador">
        <div className="cz-buscar" role="search">
          <span aria-hidden>🔍</span>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar curso, escuela o tema…" aria-label="Buscar curso" enterKeyHint="search" />
          {q && <button type="button" onClick={() => setQ('')} aria-label="Borrar búsqueda">✕</button>}
        </div>
        <div className="cz-chips" role="group" aria-label="Filtrar cursos">
          {FILTROS.map((x) => (
            <button type="button" key={x.k} className={`cz-chip ${f === x.k ? 'activo' : ''}`} aria-pressed={f === x.k} onClick={() => setF(x.k)}>
              <span aria-hidden>{x.ico}</span> {x.t} <small>{base.filter((c) => cumple(c, x.k)).length}</small>
            </button>
          ))}
        </div>
        {(escuelas.length > 1 || areas.length > 1) && (
          <details className="cz-mas" open={!!(escuela || area)}>
            <summary>⚙️ Más filtros{escuela || area ? ' (activos)' : ''}</summary>
            <div className="cz-mas-campos">
              <select value={escuela} onChange={(e) => setEscuela(e.target.value)} aria-label="Escuela que dicta">
                <option value="">Todas las escuelas</option>
                {escuelas.map((e) => <option key={e}>{e}</option>)}
              </select>
              <select value={area} onChange={(e) => setArea(e.target.value)} aria-label="Área temática">
                <option value="">Todas las áreas</option>
                {areas.map((a) => <option key={a}>{a}</option>)}
              </select>
            </div>
          </details>
        )}
      </div>

      <p className="cz-resultados" aria-live="polite">
        {lista.length === 1 ? '1 curso' : `${lista.length} cursos`}
        {hayFiltros && <> · <button type="button" className="g-link" style={{ minHeight: 0, padding: 0 }} onClick={limpiarTodo}>Ver todos</button></>}
      </p>

      {!lista.length ? (
        <div className="cz-vacio">
          <b>No encontramos cursos con esa búsqueda</b>
          {items.length ? 'Probá con otra palabra o mirá todos los cursos publicados.' : 'Todavía no hay cursos publicados en cursos disponibles.'}
          {hayFiltros && <div><button type="button" className="cz-btn primario" style={{ maxWidth: 280, margin: '12px auto 0' }} onClick={limpiarTodo}>Ver todos los cursos</button></div>}
        </div>
      ) : (
        <div className="cz-lista">{lista.map((c) => <Tarjeta key={c.id} c={c} />)}</div>
      )}
    </>
  );
}
