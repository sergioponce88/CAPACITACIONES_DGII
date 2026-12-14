import Link from 'next/link';
import { cicloActual, type Curso, ESTADOS_CURSO } from '@/lib/catalogos';
import { db, dependencias, sesion, sigla } from '@/lib/datos';
import { MESES_CORTOS } from '@/lib/formato';
import { similitud } from '@/lib/validar';

export const dynamic = 'force-dynamic';

export default async function Plan({ searchParams }: { searchParams: Promise<{ ciclo?: string }> }) {
  const s = await sesion();
  const ciclo = Number((await searchParams).ciclo) || cicloActual();
  const deps = await dependencias();
  const { data } = await db().from('cursos').select('*').eq('ciclo', ciclo).not('estado', 'in', '(BORRADOR,RECHAZADO)').order('fecha_inicio');
  const cursos = ((data ?? []) as (Curso & { id: string; estado: string })[]).filter((c) => s.esGestion || [c.escuela, c.propone].includes(s.mia));
  const horas = cursos.reduce((a, c) => a + Number(c.horas || 0), 0);
  const cupo = cursos.reduce((a, c) => a + Number(c.cupo || 0), 0);
  const oblig = cursos.filter((c) => c.caracter === 'Obligatorio').length;
  const ini = new Date(ciclo, 0, 1).getTime(), largo = new Date(ciclo + 1, 0, 1).getTime() - ini;
  const pos = (f?: string | null) => (f ? Math.min(100, Math.max(0, ((new Date(f + 'T12:00:00').getTime() - ini) / largo) * 100)) : 0);
  const porEscuela = [...new Set(cursos.map((c) => c.escuela))].sort().map((e) => {
    const l = cursos.filter((c) => c.escuela === e);
    return { e, n: l.length, horas: l.reduce((a, c) => a + Number(c.horas || 0), 0), pub: l.filter((c) => ['PUBLICADO', 'EN_CURSO', 'FINALIZADO'].includes(c.estado)).length };
  });
  const pares: [Curso, Curso, number][] = [];
  cursos.forEach((a, i) => cursos.slice(i + 1).forEach((b) => { const x = similitud(a.nombre, b.nombre); if (x >= 0.45) pares.push([a, b, x]); }));

  return (
    <>
      <div className="cabecera">
        <div><h1>Plan Anual de Capacitación {ciclo}</h1><p>Se arma solo con las propuestas cargadas{s.esGestion ? ' por todas las escuelas' : ''}.</p></div>
        <div className="fila" style={{ flex: 'none' }}>
          <Link className="btn chico" href={`?ciclo=${ciclo - 1}`}>← {ciclo - 1}</Link>
          <Link className="btn chico" href={`?ciclo=${ciclo + 1}`}>{ciclo + 1} →</Link>
          <a className="btn chico primario" href={`/gestion/plan/csv?ciclo=${ciclo}`}>⬇️ Excel (CSV)</a>
        </div>
      </div>
      <div className="grilla g4" style={{ marginBottom: 14 }}>
        <div className="kpi"><span>Cursos</span><b>{cursos.length}</b></div>
        <div className="kpi"><span>Obligatorios / voluntarios</span><b>{oblig} / {cursos.length - oblig}</b></div>
        <div className="kpi"><span>Horas reloj</span><b>{horas.toLocaleString('es-AR')}</b></div>
        <div className="kpi"><span>Plazas ofrecidas</span><b>{cupo.toLocaleString('es-AR')}</b></div>
      </div>

      <div className="panel">
        <div className="sub-titulo">Cronograma</div>
        {!cursos.length ? <p className="tenue">No hay cursos en este ciclo.</p> : (
          <div className="gantt">
            <span />
            <div className="meses">{MESES_CORTOS.map((m) => <span key={m}>{m}</span>)}</div>
            {cursos.map((c) => (
              <div key={c.id} style={{ display: 'contents' }}>
                <Link href={`/gestion/curso/${c.id}`} title={c.nombre} style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  <span className="tenue">{sigla(deps, c.escuela)}</span> · {c.nombre}
                </Link>
                <div className="barra-fondo" title={`${c.fecha_inicio} al ${c.fecha_fin} · ${ESTADOS_CURSO[c.estado].texto}`}>
                  <div className={`barra ${c.caracter === 'Obligatorio' ? 'obligatorio' : ''}`}
                    style={{ left: `${pos(c.fecha_inicio)}%`, width: `${Math.max(0.6, pos(c.fecha_fin) - pos(c.fecha_inicio))}%` }} />
                </div>
              </div>
            ))}
          </div>
        )}
        <p className="tenue">Celeste: voluntario · violeta: obligatorio.</p>
      </div>

      <div className="grilla g2">
        <div className="panel">
          <div className="sub-titulo">Por escuela</div>
          <table className="tabla"><thead><tr><th>Escuela</th><th>Cursos</th><th>Publicados</th><th>Horas</th></tr></thead>
            <tbody>{porEscuela.map((r) => <tr key={r.e}><td>{sigla(deps, r.e)}</td><td>{r.n}</td><td>{r.pub}</td><td>{r.horas}</td></tr>)}</tbody></table>
        </div>
        <div className="panel">
          <div className="sub-titulo">Temas repetidos (candidatos a unificar)</div>
          {!pares.length ? <p className="tenue">No se detectaron temas repetidos.</p> : pares.map(([a, b, x]) => (
            <div key={`${a.id}${b.id}`} style={{ marginBottom: 8 }}>
              <b>{a.nombre}</b> <span className="tenue">({sigla(deps, a.escuela)})</span><br />
              ↔ <b>{b.nombre}</b> <span className="tenue">({sigla(deps, b.escuela)}) · {Math.round(x * 100)}%</span>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
