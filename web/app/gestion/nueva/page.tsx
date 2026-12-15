import { redirect } from 'next/navigation';
import { FormCurso } from '@/components/FormCurso';
import { cicloActual } from '@/lib/catalogos';
import { db, dependencias, sesion } from '@/lib/datos';
import { tiposCurso } from '@/lib/tipos';
import { guardarCurso } from '../acciones';

export const dynamic = 'force-dynamic';

export default async function Nueva({ searchParams }: { searchParams: Promise<{ escuela?: string }> }) {
  const s = await sesion();
  if (s.rol === 'dependencia') redirect('/gestion/personal');
  const { escuela } = await searchParams;
  const deps = await dependencias();
  const escuelas = deps.filter((d) => d.tipo === 'escuela');
  const destino = s.rol === 'escuela' ? s.mia : escuela;
  if (!destino && !s.esGestion) {
    return (
      <>
        <div className="cabecera"><div><h1>Nueva propuesta</h1><p>¿En qué escuela se dicta o certifica el curso?</p></div></div>
        <div className="segmentos">
          {escuelas.map((e) => <a key={e.id} href={`/gestion/nueva?escuela=${encodeURIComponent(e.nombre)}`} className="btn">{e.sigla || e.nombre}</a>)}
        </div>
      </>
    );
  }
  const ciclo = cicloActual();
  const { data: otros } = await db().from('cursos').select('id, nombre, escuela, propone, organiza, fecha_inicio, fecha_fin, estado').eq('ciclo', ciclo);
  return (
    <>
      <div className="cabecera"><div><h1>Nueva propuesta de curso</h1><p>Ficha única · {destino || s.mia}</p></div></div>
      <FormCurso
        inicial={{ ciclo, escuela: destino || s.mia, organiza: s.mia }}
        organizadores={deps.filter((d) => d.tipo !== 'dependencia').map((d) => d.nombre)}
        tipos={await tiposCurso()}
        otros={(otros ?? []) as any[]}
        accion={guardarCurso.bind(null, null)}
        alTerminar="/gestion/curso/{id}?ok=Propuesta%20guardada"
      />
    </>
  );
}
