'use client';

import { useMemo, useState } from 'react';

export type CandidatoDesignar = {
  legajo: string; jerarquia: string; apellido: string; nombre: string; dependencia: string; promocion: string; dni: string;
  /** true si su escala no figura entre los destinatarios del curso */
  fuera: boolean;
};

const sinTildes = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const MAX_FILAS = 400;

/**
 * Lista de candidatos para designar, dentro del <form action={designar}> del servidor.
 * Por defecto muestra solo a los aptos (escala dentro de los destinatarios del curso); incluye selección masiva y buscador instantáneo.
 * La selección vive en el estado: los tildados se envían como campos ocultos «legajo», estén o no visibles con el filtro actual.
 */
export function ListaDesignar({ candidatos, preseleccionar, destinatarios, libres }: { candidatos: CandidatoDesignar[]; preseleccionar: boolean; destinatarios: string[]; libres: number }) {
  const aptos = useMemo(() => candidatos.filter((c) => !c.fuera), [candidatos]);
  const nFuera = candidatos.length - aptos.length;
  const [conFuera, setConFuera] = useState(false);
  const [filtro, setFiltro] = useState('');
  const [sel, setSel] = useState<Set<string>>(() => new Set(preseleccionar ? aptos.map((c) => c.legajo) : []));

  const visibles = useMemo(() => {
    const base = conFuera ? candidatos : aptos;
    const t = sinTildes(filtro.trim());
    if (!t) return base;
    return base.filter((c) => sinTildes(`${c.apellido} ${c.nombre} ${c.dni} ${c.legajo} ${c.dependencia} ${c.jerarquia}`).includes(t));
  }, [candidatos, aptos, conFuera, filtro]);

  const alternar = (l: string) => setSel((a) => { const n = new Set(a); if (n.has(l)) n.delete(l); else n.add(l); return n; });
  const todosAptos = () => setSel((a) => { const n = new Set(a); aptos.forEach((c) => n.add(c.legajo)); return n; });
  const ninguno = () => setSel(new Set());
  const visiblesAptos = visibles.filter((c) => !c.fuera);
  const marcarVisibles = () => setSel((a) => { const n = new Set(a); visiblesAptos.forEach((c) => n.add(c.legajo)); return n; });

  const mostradas = visibles.slice(0, MAX_FILAS);
  const filtrando = filtro.trim().length > 0;
  return (
    <div>
      {[...sel].map((l) => <input key={l} type="hidden" name="legajo" value={l} />)}

      <div className="fila" style={{ alignItems: 'center', gap: 8, margin: '8px 0' }}>
        <button type="button" className="btn primario" style={{ flex: 'none' }} onClick={todosAptos} disabled={!aptos.length}>
          ✅ Seleccionar todos los aptos ({aptos.length} efectivo{aptos.length === 1 ? '' : 's'})
        </button>
        <button type="button" className="btn" style={{ flex: 'none' }} onClick={ninguno} disabled={!sel.size}>Deseleccionar todos</button>
        {filtrando && visiblesAptos.length > 0 && (
          <button type="button" className="btn chico" style={{ flex: 'none' }} onClick={marcarVisibles}>Marcar los {visiblesAptos.length} de la búsqueda</button>
        )}
        <b style={{ marginLeft: 'auto' }}>{sel.size} seleccionado{sel.size === 1 ? '' : 's'}</b>
      </div>

      <div className="fila" style={{ alignItems: 'center', gap: 12, margin: '6px 0' }}>
        <input type="search" value={filtro} onChange={(e) => setFiltro(e.target.value)} placeholder="🔎 Filtrar por apellido, DNI o dependencia…" aria-label="Filtrar la lista" style={{ flex: 1, minWidth: 220 }} />
        {nFuera > 0 && (
          <label className="tenue" style={{ flex: 'none' }}>
            <input type="checkbox" checked={conFuera} onChange={(e) => setConFuera(e.target.checked)} /> Mostrar también personal fuera de destinatarios ({nFuera})
          </label>
        )}
      </div>
      <p className="tenue" style={{ margin: '4px 0' }}>
        Mostrando {mostradas.length} de {visibles.length}{!conFuera && nFuera > 0 ? ` · ${nFuera} oculto${nFuera === 1 ? '' : 's'} por no ser ${destinatarios.length ? destinatarios.join(' / ') : 'destinatarios'}` : ''}.
        {' '}Lugares libres: {Math.max(0, libres)}{sel.size > libres ? ` · ${sel.size - Math.max(0, libres)} pasarían a lista de espera` : ''}.
      </p>

      {!aptos.length && !conFuera && nFuera > 0 && (
        <p className="aviso">No hay personal de los destinatarios del curso en esta búsqueda. Tildá «Mostrar también personal fuera de destinatarios» para verlo.</p>
      )}

      {mostradas.length > 0 && (
        <div style={{ maxHeight: 460, overflowY: 'auto' }}>
          <table className="tabla"><tbody>
            {mostradas.map((p) => (
              <tr key={p.legajo} onClick={() => alternar(p.legajo)} style={{ cursor: 'pointer' }}>
                <td style={{ width: 30 }}><input type="checkbox" checked={sel.has(p.legajo)} onChange={() => alternar(p.legajo)} onClick={(e) => e.stopPropagation()} aria-label={`Designar a ${p.apellido}`} /></td>
                <td>
                  {p.jerarquia} <b>{p.apellido}</b>, {p.nombre}
                  <span className="tenue"> · DNI {p.dni || '—'} · leg. {p.legajo} · {p.dependencia || 'sin dependencia'} · prom. {p.promocion || '—'}</span>
                  {p.fuera && <span className="etiqueta ambar" style={{ marginLeft: 6 }}>fuera de destinatarios</span>}
                </td>
              </tr>
            ))}
          </tbody></table>
        </div>
      )}
      {visibles.length > MAX_FILAS && <p className="tenue">Hay más filas: usá el filtro para acotar. «Seleccionar todos los aptos» marca a todos, se vean o no.</p>}

      <button className="btn primario" style={{ marginTop: 10 }} disabled={!sel.size}>
        👥 Designar seleccionados ({sel.size})
      </button>
    </div>
  );
}
