import Link from 'next/link';
import { TarjetaCurso } from '@/components/TarjetaCurso';
import { cicloActual, type Curso, EN_CARTELERA } from '@/lib/catalogos';
import { db } from '@/lib/datos';
import { MESES } from '@/lib/formato';
import { ESTADOS_APROBADOS, lineaResolucion, resolucionDe } from '@/lib/resolucion';

export const dynamic = 'force-dynamic';

type Filtros = { ciclo?: string; escuela?: string };
type Fila = Curso & { id: string; estado: string };

/**
 * Plan Anual de Capacitación (público).
 * Solo se muestran los cursos aprobados CON su Resolución registrada: lo que todavía está en trámite no se publica.
 */
export default async function PlanAnualPublico({ searchParams }: { searchParams: Promise<Filtros> }) {
  const p = await searchParams;
  const ciclo = /^\d{4}$/.test(p.ciclo ?? '') ? Number(p.ciclo) : cicloActual();

  const { data, error } = await db().from('cursos').select('*')
    .eq('ciclo', ciclo).in('estado', ESTADOS_APROBADOS)
    .not('resolucion_registrada_at', 'is', null).order('fecha_inicio');

  const todos = ((data ?? []) as Fila[]).filter((c) => !!resolucionDe(c));
  const escuelas = [...new Set(todos.map((c) => c.escuela).filter(Boolean))].sort();
  const lista = p.escuela ? todos.filter((c) => c.escuela === p.escuela) : todos;

  // Agrupa por mes de inicio; los cursos sin fecha van al final
  const porMes = new Map<string, Fila[]>();
  for (const c of lista) {
    const k = c.fecha_inicio ? c.fecha_inicio.slice(0, 7) : 'sin-fecha';
    porMes.set(k, [...(porMes.get(k) ?? []), c]);
  }
  const meses = [...porMes.keys()].sort((a, b) => (a === 'sin-fecha' ? 1 : b === 'sin-fecha' ? -1 : a.localeCompare(b)));
  const href = (extra: Partial<Filtros>) => {
    const q = new URLSearchParams();
    const v = { ciclo: String(ciclo), escuela: p.escuela, ...extra };
    for (const [k, val] of Object.entries(v)) if (val) q.set(k, val);
    return `/plan?${q.toString()}`;
  };

  return (
    <>
      <section className="cz-heroe">
        <h1>Plan Anual de Capacitación {ciclo}</h1>
        <p>Capacitaciones aprobadas por Resolución de Jefatura / Subjefatura de Policía para el ciclo lectivo {ciclo}.</p>
        <div className="cz-stats">
          <span><b>{lista.length}</b> {lista.length === 1 ? 'curso aprobado' : 'cursos aprobados'}</span>
          <span><b>{escuelas.length}</b> {escuelas.length === 1 ? 'escuela' : 'escuelas'}</span>
        </div>
        <div className="fila" style={{ marginTop: 10 }}>
          <Link className="btn chico" href={href({ ciclo: String(ciclo - 1) })}>← {ciclo - 1}</Link>
          <Link className="btn chico" href={href({ ciclo: String(ciclo + 1) })}>{ciclo + 1} →</Link>
        </div>
      </section>

      {escuelas.length > 1 && (
        <div className="fila" style={{ flexWrap: 'wrap', gap: 6, margin: '10px 0' }}>
          <Link className={`btn chico ${!p.escuela ? 'primario' : ''}`} href={href({ escuela: undefined })}>Todas las escuelas</Link>
          {escuelas.map((e) => (
            <Link key={e} className={`btn chico ${p.escuela === e ? 'primario' : ''}`} href={href({ escuela: e })}>{e}</Link>
          ))}
        </div>
      )}

      {error && (
        <div className="panel"><b>El Plan Anual todavía no está disponible.</b>
          <p className="tenue">Falta ejecutar la migración 0014 (resoluciones) en la base de datos.</p></div>
      )}

      {!error && !lista.length && (
        <div className="panel"><b>Todavía no hay cursos aprobados con Resolución para {ciclo}.</b>
          <p className="tenue">Los cursos aparecen acá cuando D.G.I.I. registra su Resolución. Mientras tanto podés ver los cursos con inscripción abierta.</p>
          <Link href="/" className="cz-btn">📢 Cursos disponibles</Link></div>
      )}

      {meses.map((k) => (
        <section key={k} style={{ marginTop: 16 }}>
          <h2 style={{ margin: '0 0 8px' }}>{k === 'sin-fecha' ? 'Fecha a confirmar' : `${MESES[Number(k.slice(5, 7)) - 1]} ${k.slice(0, 4)}`}</h2>
          <div style={{ display: 'grid', gap: 10 }}>
            {porMes.get(k)!.map((c) => {
              const r = resolucionDe(c)!;
              // El detalle público solo existe para cursos publicados o terminados
              const publico = [...EN_CARTELERA, 'FINALIZADO'].includes(c.estado);
              return (
                <TarjetaCurso key={c.id} c={c} extra={<>📄 {lineaResolucion(r)}</>}>
                  {publico
                    ? <Link href={`/curso/${c.id}`} className="btn chico">[+] info</Link>
                    : <span className="tenue">🗓️ Programado · inscripción aún no abierta</span>}
                </TarjetaCurso>
              );
            })}
          </div>
        </section>
      ))}
    </>
  );
}
