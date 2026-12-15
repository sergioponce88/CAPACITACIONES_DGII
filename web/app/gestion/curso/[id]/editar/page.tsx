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
  const propio = [c.propone, c.escuela].includes(s.mia);
  // Propuesta observada que corrige quien la cargó: se puede editar y se reenvía a D.G.I.I. (o a la escuela) al guardar
  const corrige = String(c.estado ?? '').trim().toUpperCase() === 'OBSERVADO' && propio;
  const puede = s.esGestion || (propio && (EDITABLES.includes(c.estado) || corrige));
  if (!puede) return <div className="aviso error">Este curso no se puede editar en su estado actual.</div>;
  const deps = await dependencias();
  const { data: otros } = await db().from('cursos').select('id, nombre, escuela, propone, organiza, fecha_inicio, fecha_fin, estado').eq('ciclo', c.ciclo);
  // Proyecto adjunto: consulta aparte para no depender de las columnas que trae curso()
  const { data: adj } = await db().from('cursos').select('proyecto_archivo_url, proyecto_archivo_nombre').eq('id', id).maybeSingle();
  const reenvia = corrige || !(s.esGestion && !EDITABLES.includes(c.estado));
  return (
    <>
      <div className="cabecera"><div><h1>Editar: {c.nombre}</h1><p>{c.escuela}</p></div></div>
      {/* La observación (banner rojo + salto al paso observado) la muestra el propio formulario */}
      <FormCurso
        inicial={{
          ...c,
          proyecto_archivo_url: (adj as any)?.proyecto_archivo_url ?? null,
          proyecto_archivo_nombre: (adj as any)?.proyecto_archivo_nombre ?? null,
        }}
        organizadores={deps.filter((d) => d.tipo !== 'dependencia').map((d) => d.nombre)}
        tipos={await tiposCurso(c.tipo)}
        otros={(otros ?? []) as any[]}
        accion={guardarCurso.bind(null, id)}
        textoEnvio={corrige ? 'Guardar y reenviar' : reenvia ? 'Enviar a D.G.I.I.' : 'Guardar cambios'}
        permitirBorrador={reenvia && !corrige}
        alTerminar="/gestion/curso/{id}?ok=Guardado"
      />
    </>
  );
}
