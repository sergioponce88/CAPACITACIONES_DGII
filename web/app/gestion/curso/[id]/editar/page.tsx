import { notFound } from 'next/navigation';
import { FormCurso } from '@/components/FormCurso';
import { EDITABLES } from '@/lib/catalogos';
import { curso, db, dependencias, sesion } from '@/lib/datos';
import { tiposCurso } from '@/lib/tipos';
import { guardarCurso } from '../../../acciones';

export const dynamic = 'force-dynamic';

export default async function Editar({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await sesion();
  const c = await curso(id);
  if (!c) notFound();
  const puede = s.esGestion || ([c.propone, c.escuela].includes(s.mia) && EDITABLES.includes(c.estado));
  if (!puede) return <div className="aviso error">Este curso no se puede editar en su estado actual.</div>;
  const deps = await dependencias();
  const { data: otros } = await db().from('cursos').select('id, nombre, escuela, propone, organiza, fecha_inicio, fecha_fin, estado').eq('ciclo', c.ciclo);
  const reenvia = !(s.esGestion && !EDITABLES.includes(c.estado));
  return (
    <>
      <div className="cabecera"><div><h1>Editar: {c.nombre}</h1><p>{c.escuela}</p></div></div>
      {c.estado === 'OBSERVADO' && c.observaciones && <div className="aviso error"><b>Observación de D.G.I.I.:</b> {c.observaciones}</div>}
      <FormCurso
        inicial={c}
        organizadores={deps.filter((d) => d.tipo !== 'dependencia').map((d) => d.nombre)}
        tipos={await tiposCurso(c.tipo)}
        otros={(otros ?? []) as any[]}
        accion={guardarCurso.bind(null, id)}
        textoEnvio={reenvia ? 'Enviar a D.G.I.I.' : 'Guardar cambios'}
        permitirBorrador={reenvia}
        alTerminar="/gestion/curso/{id}?ok=Guardado"
      />
    </>
  );
}
