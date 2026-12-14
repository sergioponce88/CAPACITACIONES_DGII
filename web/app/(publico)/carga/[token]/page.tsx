import { FormCurso } from '@/components/FormCurso';
import { cicloActual, DGII } from '@/lib/catalogos';
import { db, dependencias } from '@/lib/datos';
import { hoyISO } from '@/lib/formato';
import { enviarPorLink } from '../../acciones';

export const dynamic = 'force-dynamic';

/** Link de carga para Unidades Especiales y organismos externos: sin usuario, un formulario por curso */
export default async function CargaPorLink({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { data: inv } = await db().from('invitaciones').select('*').eq('token', token).eq('activo', true).maybeSingle();
  if (!inv || inv.vence < hoyISO()) {
    return <div className="panel vacio">El link no es válido o venció. Pedí uno nuevo a la escuela que te lo envió.</div>;
  }
  const { data: cargados } = await db().from('cursos').select('id, nombre, estado').eq('propone', inv.destino).order('creado_at', { ascending: false });
  const deps = await dependencias(['dgii', 'escuela', 'unidad', 'externo']);
  return (
    <>
      <div className="cabecera">
        <div><h1>Carga de propuestas de cursos</h1><p>{inv.destino} → {inv.escuela}</p></div>
      </div>
      <div className="aviso ok">
        Completá un formulario por cada curso. Al terminar, la propuesta llega {inv.escuela === DGII ? 'a la D.G.I.I.' : `a ${inv.escuela} para su revisión y luego a la D.G.I.I.`}
        {' '}Podés cargar todos los cursos que necesites con este mismo link (vence el {inv.vence.split('-').reverse().join('/')}).
      </div>
      {!!cargados?.length && (
        <details className="panel" style={{ marginBottom: 14 }}>
          <summary>Cursos ya cargados desde {inv.destino} ({cargados.length})</summary>
          <ul>{cargados.map((c: any) => <li key={c.id}>{c.nombre}</li>)}</ul>
        </details>
      )}
      <FormCurso
        inicial={{ ciclo: cicloActual(), organiza: inv.destino, propone: inv.destino, escuela: inv.escuela }}
        organizadores={deps.map((d) => d.nombre)}
        accion={enviarPorLink.bind(null, token)}
        textoEnvio={inv.escuela === DGII ? 'Enviar a D.G.I.I.' : 'Enviar a la escuela'}
        permitirBorrador={false}
      />
    </>
  );
}
