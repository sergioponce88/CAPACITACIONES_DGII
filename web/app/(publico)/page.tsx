import Link from 'next/link';
import { TarjetaCurso } from '@/components/TarjetaCurso';
import { AREAS, type Curso, EN_CARTELERA } from '@/lib/catalogos';
import { db, ocupacion } from '@/lib/datos';
import { fecha, hoyISO } from '@/lib/formato';
import { etiquetaCartelera } from '@/lib/validar';

export const dynamic = 'force-dynamic';

type Filtros = { escuela?: string; caracter?: string; area?: string; q?: string };

export default async function Cartelera({ searchParams }: { searchParams: Promise<Filtros> }) {
  const f = await searchParams;
  const hoy = hoyISO();
  const { data } = await db().from('cursos').select('*').in('estado', EN_CARTELERA).gte('fecha_fin', hoy).order('fecha_inicio');
  const todos = (data ?? []) as (Curso & { id: string; estado: string })[];
  const escuelas = [...new Set(todos.map((c) => c.escuela))].sort();
  const cursos = todos.filter((c) =>
    (!f.escuela || c.escuela === f.escuela) && (!f.caracter || c.caracter === f.caracter) &&
    (!f.area || c.area === f.area) && (!f.q || c.nombre.toLowerCase().includes(f.q.toLowerCase())));
  const ocup = await ocupacion(cursos.map((c) => c.id));
  const abiertos = todos.filter((c) => etiquetaCartelera(c, hoy).abierta).length;
  const mes = hoy.slice(0, 7);
  const esteMes = todos.filter((c) => (c.fecha_inicio ?? '').startsWith(mes)).length;

  return (
    <>
      <div className="heroe">
        <h1>Cartelera de capacitaciones</h1>
        <p>Próximos cursos de las escuelas de la D.G.I.I. Los voluntarios se inscriben acá con legajo y DNI; los obligatorios se cubren por designación.</p>
      </div>
      <div className="grilla g3" style={{ marginBottom: 14 }}>
        <div className="kpi"><span>Cursos publicados</span><b>{todos.length}</b></div>
        <div className="kpi"><span>Con inscripción abierta</span><b>{abiertos}</b></div>
        <div className="kpi"><span>Empiezan este mes</span><b>{esteMes}</b></div>
      </div>

      <form className="panel" style={{ marginBottom: 14 }}>
        <div className="fila">
          <input name="q" placeholder="Buscar por nombre…" defaultValue={f.q ?? ''} />
          <select name="escuela" defaultValue={f.escuela ?? ''}>
            <option value="">Todas las escuelas</option>
            {escuelas.map((e) => <option key={e}>{e}</option>)}
          </select>
          <select name="caracter" defaultValue={f.caracter ?? ''}>
            <option value="">Obligatorios y voluntarios</option>
            <option>Voluntario</option>
            <option>Obligatorio</option>
          </select>
          <select name="area" defaultValue={f.area ?? ''}>
            <option value="">Todas las áreas</option>
            {AREAS.map((a) => <option key={a}>{a}</option>)}
          </select>
          <button className="btn primario" style={{ flex: 'none' }}>Filtrar</button>
        </div>
      </form>

      {!cursos.length && <div className="panel vacio">No hay cursos publicados con esos filtros.</div>}
      {cursos.map((c) => {
        const e = etiquetaCartelera(c, hoy);
        const libres = Math.max(0, c.cupo - (ocup[c.id]?.ocupados ?? 0));
        return (
          <TarjetaCurso key={c.id} c={c} etiqueta={<span className={`etiqueta ${e.clase}`}>{e.texto}</span>}
            extra={c.caracter === 'Voluntario' ? <>🪑 {libres} lugares · inscripción hasta el {fecha(c.inscripcion_hasta)}</> : null}>
            <Link href={`/curso/${c.id}`} className={`btn chico ${e.abierta ? 'primario' : ''}`} style={{ flex: 'none' }}>
              {e.abierta ? 'Ver e inscribirme' : 'Ver detalle'}
            </Link>
          </TarjetaCurso>
        );
      })}
    </>
  );
}
