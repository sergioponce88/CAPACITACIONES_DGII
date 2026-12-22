import Link from 'next/link';
import { EstadoCurso } from '@/components/Etiqueta';
import { ESTADOS_CURSO } from '@/lib/catalogos';
import { db, dependencias, sesion, sigla } from '@/lib/datos';
import { fecha } from '@/lib/formato';

export const dynamic = 'force-dynamic';

/** Deja el texto apto para un filtro de PostgREST (sin comodines ni separadores) */
const limpiar = (v: string) => v.replace(/[%_*,()\\"']/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
const entre = (v: string) => `"${v}"`;

/**
 * Buscador general: cursos (por nombre, escuela, organizador), efectivos (apellido, DNI, legajo) y dependencias.
 * D.G.I.I. busca en todo; el resto, solo entre los cursos de su dependencia y el personal de su dependencia.
 */
export default async function Buscar({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const s = await sesion();
  const { q: bruto } = await searchParams;
  const q = limpiar(bruto ?? '');
  const deps = await dependencias();

  let cursos: any[] = [];
  let personal: any[] = [];
  let dependenciasHalladas: typeof deps = [];

  if (q.length >= 2) {
    const patron = `%${q}%`;
    const propios = [s.mia, s.dependencia?.sigla].filter((v): v is string => !!v);

    let cq = db().from('cursos').select('id, nombre, estado, ciclo, escuela, propone, fecha_inicio')
      .or(`nombre.ilike.${entre(patron)},escuela.ilike.${entre(patron)},propone.ilike.${entre(patron)},organiza.ilike.${entre(patron)}`)
      .order('fecha_inicio', { ascending: false }).limit(25);
    if (!s.esGestion) cq = cq.or(`propone.eq.${entre(s.mia)},escuela.eq.${entre(s.mia)},organiza.eq.${entre(s.mia)}`);
    cursos = (await cq).data ?? [];

    const soloNumeros = /^\d+$/.test(q);
    const campos = soloNumeros
      ? `dni.ilike.${entre(`${q}%`)},legajo.ilike.${entre(`${q}%`)}`
      : `apellido.ilike.${entre(patron)},nombre.ilike.${entre(patron)}`;
    let pq = db().from('personal').select('legajo, dni, apellido, nombre, jerarquia, dependencia, verificado')
      .eq('activo', true).or(campos).order('apellido').limit(25);
    if (!s.esGestion) pq = pq.or(propios.map((v) => `dependencia.ilike.${entre(v)}`).join(','));
    personal = (await pq).data ?? [];

    const n = q.toLowerCase();
    dependenciasHalladas = deps.filter((d) => `${d.nombre} ${d.sigla ?? ''}`.toLowerCase().includes(n)).slice(0, 10);
  }

  const total = cursos.length + personal.length + dependenciasHalladas.length;

  return (
    <>
      <div className="cabecera"><div><h1>🔎 Buscar</h1><p>Cursos, efectivos y dependencias</p></div></div>
      <form method="get" className="panel tono-celeste" role="search" style={{ marginBottom: 14 }}>
        <div className="fila" style={{ alignItems: 'end' }}>
          <div className="campo" style={{ marginBottom: 0, flex: 1 }}>
            <label htmlFor="q">¿Qué buscás?</label>
            <input id="q" name="q" defaultValue={q} autoFocus autoComplete="off"
              placeholder={s.esGestion ? 'Nombre de un curso, apellido, DNI, legajo o escuela…' : 'Nombre de un curso, o apellido / DNI de tu personal…'} />
          </div>
          <button className="btn primario" style={{ flex: 'none' }}>Buscar</button>
        </div>
      </form>

      {q.length > 0 && q.length < 2 && <div className="panel vacio">Escribí al menos 2 letras.</div>}
      {q.length >= 2 && !total && <div className="panel vacio">No encontramos nada para «{q}».</div>}

      {!!cursos.length && (
        <div className="panel tono-azul">
          <div className="sub-titulo">📚 Cursos ({cursos.length}{cursos.length === 25 ? '+' : ''})</div>
          {cursos.map((c) => (
            <Link key={c.id} href={`/gestion/curso/${c.id}`} className={`insc-fila tono-${ESTADOS_CURSO[c.estado]?.clase ?? 'gris'}`} style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', textDecoration: 'none', color: 'inherit' }}>
              <b style={{ flex: 1, minWidth: 200 }}>{c.nombre}</b>
              <EstadoCurso estado={c.estado} />
              <span className="tenue">{sigla(deps, c.propone)} · ciclo {c.ciclo}{c.fecha_inicio ? ` · ${fecha(c.fecha_inicio)}` : ''}</span>
            </Link>
          ))}
        </div>
      )}

      {!!personal.length && (
        <div className="panel tono-violeta">
          <div className="sub-titulo">👮 Efectivos ({personal.length}{personal.length === 25 ? '+' : ''})</div>
          <div style={{ overflowX: 'auto' }}>
            <table className="tabla">
              <thead><tr><th>Efectivo</th><th>Legajo</th><th>DNI</th><th>Dependencia</th></tr></thead>
              <tbody>
                {personal.map((p) => (
                  <tr key={p.legajo}>
                    <td><b>{p.jerarquia} {p.apellido}</b>, {p.nombre}{p.verificado === false && <> <span className="etiqueta ambar">sin verificar</span></>}</td>
                    <td>{p.legajo}</td><td>{p.dni}</td><td>{p.dependencia}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {!!dependenciasHalladas.length && (
        <div className="panel tono-ok">
          <div className="sub-titulo">🏢 Dependencias ({dependenciasHalladas.length})</div>
          {dependenciasHalladas.map((d) => (
            <div key={d.id} className="insc-fila tono-ok">
              <b>{d.sigla && d.sigla !== d.nombre ? `${d.sigla} · ${d.nombre}` : d.nombre}</b>
              <span className="tenue"> · {d.tipo}{d.jefe ? ` · ${d.jefe}` : ''}{d.whatsapp ? ` · 📱 ${d.whatsapp}` : ''}</span>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
