import Link from 'next/link';
import { redirect } from 'next/navigation';
import { EstadoCurso } from '@/components/Etiqueta';
import { Mensajes } from '@/components/Mensajes';
import { TarjetaCurso } from '@/components/TarjetaCurso';
import { type Curso, ESTADOS_CURSO } from '@/lib/catalogos';
import { db, ocupacion, sesion } from '@/lib/datos';

export const dynamic = 'force-dynamic';

export default async function Inicio({ searchParams }: { searchParams: Promise<{ estado?: string; ok?: string; error?: string }> }) {
  const s = await sesion();
  if (s.rol === 'dependencia') redirect('/gestion/personal');
  const q = await searchParams;
  const estado = q.estado && ESTADOS_CURSO[q.estado] ? q.estado : s.esGestion ? 'ENVIADO' : 'PUBLICADO';
  const { data } = await db().from('cursos').select('*').order('fecha_inicio');
  const todos = ((data ?? []) as (Curso & { id: string; estado: string })[])
    .filter((c) => (s.esGestion && (c.estado !== 'BORRADOR' || c.propone === s.mia)) || [c.escuela, c.propone, c.organiza].includes(s.mia));
  const conteo = Object.fromEntries(Object.keys(ESTADOS_CURSO).map((e) => [e, todos.filter((c) => c.estado === e).length]));
  const lista = todos.filter((c) => c.estado === estado);
  const ocup = await ocupacion(lista.map((c) => c.id));

  return (
    <>
      <div className="cabecera">
        <div>
          <h1>{s.esGestion ? 'Bandeja D.G.I.I.' : `Hola, ${s.grado} ${s.apellido}`}</h1>
          <p>{s.esGestion ? 'Revisión, aprobación y publicación de las propuestas de todas las escuelas.' : `Cursos de ${s.mia}.`}</p>
        </div>
        {!s.esGestion && <Link href="/gestion/nueva" className="btn primario">🆕 Nueva propuesta</Link>}
      </div>
      <Mensajes ok={q.ok} error={q.error} />
      <div className="grilla g4" style={{ marginBottom: 14 }}>
        <div className="kpi"><span>Para revisar</span><b>{conteo.ENVIADO + conteo.RECIBIDO}</b></div>
        <div className="kpi"><span>Observados</span><b>{conteo.OBSERVADO}</b></div>
        <div className="kpi"><span>Aprobados sin publicar</span><b>{conteo.APROBADO}</b></div>
        <div className="kpi"><span>Cursos disponibles</span><b>{conteo.PUBLICADO + conteo.EN_CURSO}</b></div>
      </div>
      <div className="pestanas">
        {Object.entries(ESTADOS_CURSO).filter(([e]) => e !== 'BORRADOR' || !s.esGestion).map(([e, v]) => (
          <Link key={e} href={`/gestion?estado=${e}`} className={e === estado ? 'activa' : ''}>{v.texto} ({conteo[e]})</Link>
        ))}
      </div>
      {!lista.length && <div className="panel vacio">No hay cursos en este estado.</div>}
      {lista.map((c) => (
        <TarjetaCurso key={c.id} c={c} etiqueta={<EstadoCurso estado={c.estado} />}
          extra={<>Propone: {c.propone}{['PUBLICADO', 'EN_CURSO'].includes(c.estado) ? ` · ${ocup[c.id]?.ocupados ?? 0}/${c.cupo} confirmados · ${ocup[c.id]?.pendientes ?? 0} pendientes` : ''}</>}>
          <Link href={`/gestion/curso/${c.id}`} className="btn chico primario" style={{ flex: 'none' }}>Abrir</Link>
        </TarjetaCurso>
      ))}
    </>
  );
}
