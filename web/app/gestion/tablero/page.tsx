import Link from 'next/link';
import { cicloActual, ESTADOS_CURSO } from '@/lib/catalogos';
import { db, dependencias, sesion, sigla } from '@/lib/datos';

export const dynamic = 'force-dynamic';

const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const ESTILOS = `
.tb-barras{display:grid;gap:7px}
.tb-fila{display:grid;grid-template-columns:minmax(90px,170px) 1fr 44px;gap:10px;align-items:center;font-size:.9rem}
.tb-fila>span:first-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tb-pista{height:18px;border-radius:9px;background:color-mix(in srgb,var(--c,var(--acento)) 12%,transparent);overflow:hidden}
.tb-pista i{display:block;height:100%;border-radius:9px;background:linear-gradient(90deg,color-mix(in srgb,var(--c,var(--acento)) 70%,transparent),var(--c,var(--acento)));min-width:3px}
.tb-fila b{text-align:right}
.tb-meses{display:grid;grid-template-columns:repeat(12,1fr);gap:6px;align-items:end;height:170px}
.tb-mes{display:flex;flex-direction:column;justify-content:flex-end;align-items:center;gap:4px;height:100%;font-size:.8rem}
.tb-mes i{display:block;width:100%;border-radius:6px 6px 0 0;background:linear-gradient(0deg,color-mix(in srgb,var(--acento) 60%,transparent),var(--acento));min-height:2px}
`;

type Fila = { k: string; n: number; tono?: string };
function Barras({ filas }: { filas: Fila[] }) {
  const max = Math.max(1, ...filas.map((f) => f.n));
  if (!filas.length) return <p className="tenue">Sin datos todavía.</p>;
  return (
    <div className="tb-barras">
      {filas.map((f) => (
        <div key={f.k} className={`tb-fila ${f.tono ? `tono-${f.tono}` : ''}`}>
          <span title={f.k}>{f.k}</span>
          <div className="tb-pista"><i style={{ width: `${(f.n / max) * 100}%` }} /></div>
          <b>{f.n}</b>
        </div>
      ))}
    </div>
  );
}

/** Tablero general del ciclo (solo D.G.I.I. y administradores): cursos por estado, escuela, mes y tipo; cursantes y cobertura de links. */
export default async function Tablero({ searchParams }: { searchParams: Promise<{ ciclo?: string }> }) {
  const s = await sesion();
  if (!s.esGestion) return <div className="aviso error">Solo D.G.I.I. y administradores.</div>;
  const q = await searchParams;
  const ciclo = Number(q.ciclo) || cicloActual();
  const deps = await dependencias();

  const { data } = await db().from('cursos').select('id, estado, propone, tipo, fecha_inicio, horas, cupo').eq('ciclo', ciclo);
  const cursos = (data ?? []) as any[];

  const cuenta = (clave: (c: any) => string) => {
    const m = new Map<string, number>();
    cursos.forEach((c) => { const k = clave(c) || 'Sin dato'; m.set(k, (m.get(k) ?? 0) + 1); });
    return [...m.entries()];
  };
  const porEstado: Fila[] = Object.entries(ESTADOS_CURSO)
    .map(([k, v]: [string, any]) => ({ k: v.texto ?? k, n: cursos.filter((c) => c.estado === k).length, tono: v.clase }))
    .filter((f) => f.n > 0);
  const porEscuela: Fila[] = cuenta((c) => sigla(deps, c.propone)).map(([k, n]) => ({ k, n })).sort((a, b) => b.n - a.n).slice(0, 15);
  const porTipo: Fila[] = cuenta((c) => c.tipo).map(([k, n]) => ({ k, n })).sort((a, b) => b.n - a.n).slice(0, 10);
  const porMes = MESES.map((m, i) => ({ m, n: cursos.filter((c) => c.fecha_inicio && Number(String(c.fecha_inicio).slice(5, 7)) === i + 1).length }));
  const maxMes = Math.max(1, ...porMes.map((x) => x.n));

  // Cursantes del ciclo (paginado: la base devuelve hasta 1000 filas por consulta)
  const insc: Record<string, number> = {};
  for (let desde = 0; desde < 30000; desde += 1000) {
    const { data: lote } = await db().from('inscripciones').select('estado, curso:cursos!inner(ciclo)').eq('curso.ciclo', ciclo).range(desde, desde + 999);
    (lote ?? []).forEach((i: any) => { insc[i.estado] = (insc[i.estado] ?? 0) + 1; });
    if ((lote?.length ?? 0) < 1000) break;
  }
  const confirmados = (insc.CONFIRMADA ?? 0) + (insc.APROBADO ?? 0) + (insc.DESAPROBADO ?? 0) + (insc.AUSENTE ?? 0);
  const calificados = (insc.APROBADO ?? 0) + (insc.DESAPROBADO ?? 0) + (insc.AUSENTE ?? 0);
  const tasa = calificados ? Math.round(((insc.APROBADO ?? 0) / calificados) * 100) : null;

  const { data: ls } = await db().from('v_links_carga').select('estado, vence, cursos_cargados').eq('ciclo', ciclo);
  const links = (ls ?? []) as any[];
  const hoy = new Date().toISOString().slice(0, 10);
  const activos = links.filter((l) => l.estado === 'ACTIVO' && String(l.vence) >= hoy);
  const conCarga = links.filter((l) => Number(l.cursos_cargados ?? 0) > 0).length;

  const horas = cursos.filter((c) => ['APROBADO', 'PUBLICADO', 'EN_CURSO', 'FINALIZADO'].includes(c.estado)).reduce((n, c) => n + Number(c.horas ?? 0), 0);
  const href = (c: number) => `?ciclo=${c}`;

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: ESTILOS }} />
      <div className="cabecera"><div><h1>📊 Tablero general</h1><p>Plan Anual de Capacitación {ciclo}</p></div></div>
      <div className="pestanas">
        {[ciclo - 1, ciclo, ciclo + 1].map((c) => <Link key={c} href={href(c)} className={c === ciclo ? 'activa' : ''}>Ciclo {c}</Link>)}
      </div>

      <div className="grilla g4" style={{ marginBottom: 14 }}>
        <div className="kpi kpi-color tono-azul"><span>📚 Cursos del ciclo</span><b>{cursos.length}</b></div>
        <div className="kpi kpi-color tono-ok"><span>✅ Aprobados o en marcha</span><b>{cursos.filter((c) => ['APROBADO', 'PUBLICADO', 'EN_CURSO', 'FINALIZADO'].includes(c.estado)).length}</b><small>{horas} hs de capacitación</small></div>
        <div className="kpi kpi-color tono-violeta"><span>👮 Cursantes confirmados</span><b>{confirmados}</b><small>{tasa === null ? 'Sin calificaciones aún' : `${tasa}% de aprobados`}</small></div>
        <div className={`kpi kpi-color tono-${activos.length && conCarga < links.length ? 'ambar' : 'ok'}`}><span>🔗 Links con carga</span><b>{conCarga}/{links.length}</b><small>{activos.length} activo(s)</small></div>
      </div>

      <div className="grilla g2">
        <div className="panel"><div className="sub-titulo">Cursos por estado</div><Barras filas={porEstado} /></div>
        <div className="panel"><div className="sub-titulo">Cursos por escuela / unidad</div><Barras filas={porEscuela} /></div>
      </div>

      <div className="panel">
        <div className="sub-titulo">Inicio de cursos por mes</div>
        <div className="tb-meses" role="img" aria-label="Cantidad de cursos que inician cada mes">
          {porMes.map((x) => (
            <div key={x.m} className="tb-mes"><b>{x.n || ''}</b><i style={{ height: `${(x.n / maxMes) * 100}%` }} /><span className="tenue">{x.m}</span></div>
          ))}
        </div>
      </div>

      <div className="panel"><div className="sub-titulo">Cursos por tipo de capacitación</div><Barras filas={porTipo} /></div>
    </>
  );
}
