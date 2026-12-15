import { type NextRequest } from 'next/server';
import { cicloActual, ESTADOS_CURSO } from '@/lib/catalogos';
import { csv } from '@/lib/csv';
import { db, sesion } from '@/lib/datos';
import { hoyISO } from '@/lib/formato';
import { continuaciones, cursadaDe } from '@/lib/plurianual';

export async function GET(req: NextRequest) {
  const s = await sesion();
  const ciclo = Number(req.nextUrl.searchParams.get('ciclo')) || cicloActual();
  const hoy = hoyISO();
  const { data } = await db().from('cursos').select('*').eq('ciclo', ciclo).neq('estado', 'BORRADOR').order('escuela').order('fecha_inicio');
  // Carreras plurianuales de ciclos anteriores que siguen cursándose este año
  const heredadas = (await continuaciones(ciclo, hoy)).map(({ c }) => c);
  const filas = [...(data ?? []), ...heredadas].filter((c: any) => s.esGestion || [c.escuela, c.propone].includes(s.mia));
  const cursada = (c: any) => cursadaDe(c, ciclo, 0, hoy).etiqueta;
  return csv([
    ['Escuela', (c) => c.escuela], ['Propone', (c) => c.propone], ['Organiza', (c) => c.organiza], ['Curso', (c) => c.nombre], ['Edición', (c) => c.edicion],
    ['Carácter', (c) => c.caracter], ['Tipo', (c) => c.tipo], ['Área', (c) => c.area], ['Modalidad', (c) => c.modalidad],
    ['Cursada plurianual', (c) => cursada(c)],
    ['Destinatarios', (c) => c.destinatarios], ['Promociones', (c) => c.promociones], ['Cupo', (c) => c.cupo], ['Horas reloj', (c) => c.horas],
    ['Inicio', (c) => c.fecha_inicio], ['Fin', (c) => c.fecha_fin], ['Horario', (c) => c.horario], ['Lugar', (c) => c.lugar],
    ['Inscripción desde', (c) => c.inscripcion_desde], ['Inscripción hasta', (c) => c.inscripcion_hasta],
    ['Docentes', (c) => (c.docentes ?? []).map((d: any) => `${d.nombre} (${d.titulo || d.organismo || ''})`).join('; ')],
    ['Objetivos', (c) => c.objetivos], ['Contenidos', (c) => c.contenidos], ['Normativa', (c) => c.normativa], ['Evaluación', (c) => c.evaluacion],
    ['Estado', (c) => ESTADOS_CURSO[c.estado]?.texto], ['Observaciones', (c) => c.observaciones],
  ], filas, `plan_anual_capacitacion_${ciclo}.csv`);
}
