import type { Curso } from '@/lib/catalogos';
import { fecha, MESES_CORTOS } from '@/lib/formato';
import { Caracter } from './Etiqueta';

/** Tarjeta de curso de la cartelera y de las listas de gestión */
export function TarjetaCurso({ c, etiqueta, extra, children, tono }: {
  c: Curso; etiqueta?: React.ReactNode; extra?: React.ReactNode; children?: React.ReactNode; tono?: string;
}) {
  const d = c.fecha_inicio ? new Date(c.fecha_inicio + 'T12:00:00') : null;
  return (
    <div className={tono ? `curso-card con-tono tono-${tono}` : 'curso-card'}>
      <div className="fecha-bloque">
        {d ? <><b>{d.getDate()}</b><span>{MESES_CORTOS[d.getMonth()]}</span></> : <span>s/f</span>}
      </div>
      <div>
        <div className="fila" style={{ gap: 6 }}>
          <span style={{ flex: 'none', minWidth: 0 }}><Caracter valor={c.caracter} /></span>
          {etiqueta && <span style={{ flex: 'none', minWidth: 0 }}>{etiqueta}</span>}
        </div>
        <h3>{c.nombre}{c.edicion ? ` · ${c.edicion}` : ''}</h3>
        <div className="meta">
          🏫 {c.escuela} · {c.modalidad}<br />
          📅 {fecha(c.fecha_inicio)} al {fecha(c.fecha_fin)} · {c.horario} · {Number(c.horas)} hs<br />
          👥 {c.destinatarios.join(', ')} · Cupo {c.cupo}
          {extra && <><br />{extra}</>}
        </div>
        {children && <div className="acciones">{children}</div>}
      </div>
    </div>
  );
}
