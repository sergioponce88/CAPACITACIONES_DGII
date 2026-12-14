import { type NextRequest } from 'next/server';
import { cicloActual, ESTADOS_CURSO } from '@/lib/catalogos';
import { csv } from '@/lib/csv';
import { db, sesion } from '@/lib/datos';

export async function GET(req: NextRequest) {
  const s = await sesion();
  const ciclo = Number(req.nextUrl.searchParams.get('ciclo')) || cicloActual();
  const { data } = await db().from('cursos').select('*').eq('ciclo', ciclo).neq('estado', 'BORRADOR').order('escuela').order('fecha_inicio');
  const filas = (data ?? []).filter((c: any) => s.esGestion || [c.escuela, c.propone].includes(s.mia));
  return csv([
    ['Escuela', (c) => c.escuela], ['Propone', (c) => c.propone], ['Organiza', (c) => c.organiza], ['Curso', (c) => c.nombre], ['Edición', (c) => c.edicion],
    ['Carácter', (c) => c.caracter], ['Tipo', (c) => c.tipo], ['Área', (c) => c.area], ['Modalidad', (c) => c.modalidad],
    ['Destinatarios', (c) => c.destinatarios], ['Promociones', (c) => c.promociones], ['Cupo', (c) => c.cupo], ['Horas reloj', (c) => c.horas],
    ['Inicio', (c) => c.fecha_inicio], ['Fin', (c) => c.fecha_fin], ['Horario', (c) => c.horario], ['Lugar', (c) => c.lugar],
    ['Inscripción desde', (c) => c.inscripcion_desde], ['Inscripción hasta', (c) => c.inscripcion_hasta],
    ['Docentes', (c) => (c.docentes ?? []).map((d: any) => `${d.nombre} (${d.titulo || d.organismo || ''})`).join('; ')],
    ['Objetivos', (c) => c.objetivos], ['Contenidos', (c) => c.contenidos], ['Normativa', (c) => c.normativa], ['Evaluación', (c) => c.evaluacion],
    ['Estado', (c) => ESTADOS_CURSO[c.estado]?.texto], ['Observaciones', (c) => c.observaciones],
  ], filas, `plan_anual_capacitacion_${ciclo}.csv`);
}
