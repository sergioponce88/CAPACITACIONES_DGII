'use server';

import { codigoAsistenciaValido } from '@/lib/asistencia';
import { auditar, db } from '@/lib/datos';
import { hoyISO, limpiarDoc } from '@/lib/formato';

/** Marca la asistencia del día de quien escanea el QR del curso. Se identifica solo con el DNI y debe estar confirmado en el curso. */
export async function marcarAsistencia(cursoId: string, fecha: string, codigo: string, dniIn: string): Promise<{ ok: boolean; mensaje: string }> {
  if (!codigoAsistenciaValido(cursoId, fecha, codigo)) return { ok: false, mensaje: 'El código QR no es válido. Pedí al docente que lo muestre de nuevo.' };
  const hoy = hoyISO();
  if (fecha !== hoy) return { ok: false, mensaje: 'Este QR es de otro día de cursada. Escaneá el QR de hoy.' };
  const dni = limpiarDoc(dniIn);
  if (dni.length < 6) return { ok: false, mensaje: 'Ingresá tu DNI (sin puntos).' };

  const { data: c } = await db().from('cursos').select('id, nombre, estado, fecha_inicio, fecha_fin').eq('id', cursoId).maybeSingle();
  if (!c) return { ok: false, mensaje: 'El curso no existe.' };
  if (!['PUBLICADO', 'EN_CURSO'].includes(String(c.estado)) || (c.fecha_inicio && hoy < c.fecha_inicio) || (c.fecha_fin && hoy > c.fecha_fin)) {
    return { ok: false, mensaje: 'Hoy no es un día de cursada de este curso.' };
  }

  const { data: filas } = await db().from('personal').select('legajo, jerarquia, apellido').eq('dni', dni);
  const personas = (filas ?? []) as any[];
  if (!personas.length) return { ok: false, mensaje: 'Ese DNI no figura en el padrón.' };
  const { data: insc } = await db().from('inscripciones').select('legajo').eq('curso_id', cursoId).eq('estado', 'CONFIRMADA').in('legajo', personas.map((p) => String(p.legajo)));
  const legajo = (insc ?? [])[0]?.legajo as string | undefined;
  if (!legajo) return { ok: false, mensaje: 'No figurás como inscripto confirmado en este curso. Consultá con el docente o con la escuela.' };

  const { error } = await db().from('asistencias').insert({ curso_id: cursoId, legajo, fecha, via: 'QR' });
  const p = personas.find((x) => String(x.legajo) === legajo) ?? personas[0];
  const quien = `${p.jerarquia ?? ''} ${p.apellido ?? ''}`.trim();
  if (error) {
    if (/duplicate|unique/i.test(error.message)) return { ok: true, mensaje: `${quien}: tu asistencia de hoy ya estaba registrada.` };
    if (/asistencias/i.test(error.message)) return { ok: false, mensaje: 'La asistencia por QR todavía no está habilitada en el sistema. Avisá a la D.G.I.I.' };
    return { ok: false, mensaje: 'No se pudo registrar tu asistencia. Probá de nuevo.' };
  }
  await auditar(`legajo ${legajo}`, 'asistencia QR', `${c.nombre} · ${fecha}`, { entidad: 'curso', entidad_id: cursoId, datos: { legajo, fecha } });
  return { ok: true, mensaje: `Asistencia registrada: ${quien}. ¡Buen día de capacitación!` };
}
