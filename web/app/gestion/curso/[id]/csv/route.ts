import { ESTADOS_INSC, VIAS } from '@/lib/catalogos';
import { csv } from '@/lib/csv';
import { curso, db, puedeGestionar, sesion } from '@/lib/datos';

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await sesion();
  const c = await curso(id);
  if (!c || !puedeGestionar(s, c)) return new Response('No encontrado', { status: 404 });
  const { data } = await db().from('inscripciones').select('*, personal(*)').eq('curso_id', id).order('creado_at');
  return csv([
    ['Legajo', (i) => i.legajo], ['Jerarquía', (i) => i.personal?.jerarquia], ['Apellido', (i) => i.personal?.apellido], ['Nombre', (i) => i.personal?.nombre],
    ['DNI', (i) => i.personal?.dni], ['Dependencia', (i) => i.personal?.dependencia], ['Vía', (i) => VIAS[i.via]],
    ['Estado', (i) => ESTADOS_INSC[i.estado]?.texto], ['Asistencia %', (i) => i.asistencia], ['Nota', (i) => i.nota], ['Motivo', (i) => i.motivo],
    ['Celular', (i) => i.personal?.celular], ['Email', (i) => i.personal?.email],
  ], data ?? [], `inscriptos_${c.nombre.slice(0, 40).replace(/[^\w]+/g, '_')}.csv`);
}
