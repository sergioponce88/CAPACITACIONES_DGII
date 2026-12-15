'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { auditar, curso, db, ocupacion, puedeGestionar, sesion } from '@/lib/datos';
import { ESTADOS_EXT } from '@/lib/externos';

/** Acciones de la Escuela / D.G.I.I. sobre inscripciones de otras fuerzas (tabla inscripciones_externas) */

const volver = (cursoId: string, k: 'ok' | 'error', msg: string): never =>
  redirect(`/gestion/curso/${encodeURIComponent(cursoId)}?ver=externos&${k}=${encodeURIComponent(msg)}`);

async function autorizar(cursoId: string) {
  const s = await sesion();
  const c = await curso(cursoId);
  if (!c || !puedeGestionar(s, c)) return volver(cursoId, 'error', 'No tenés permiso para gestionar este curso.');
  const quien = `${(s as any).grado ?? ''} ${(s as any).apellido ?? ''} ${(s as any).legajo ? `(${(s as any).legajo})` : ''}`.trim() || String((s as any).mia ?? 'gestión');
  return { c, quien };
}

/** Aprueba la solicitud: recién ahí ocupa cupo. Se controla contra inscripciones confirmadas + externas ya confirmadas. */
export async function confirmarExterno(fd: FormData) {
  const cursoId = String(fd.get('curso') ?? ''), id = String(fd.get('id') ?? '');
  const { c, quien } = await autorizar(cursoId);
  const { data: fila } = await db().from('inscripciones_externas').select('*').eq('id', id).eq('curso_id', cursoId).maybeSingle();
  if (!fila) return volver(cursoId, 'error', 'La solicitud no existe.');
  if (fila.estado !== 'PENDIENTE_VALIDACION') return volver(cursoId, 'error', 'La solicitud ya no está pendiente.');

  const ocupados = (await ocupacion([cursoId]))[cursoId]?.ocupados ?? 0;
  const { count: externos } = await db().from('inscripciones_externas').select('id', { count: 'exact', head: true }).eq('curso_id', cursoId).eq('estado', 'CONFIRMADA');
  if (ocupados + (externos ?? 0) >= Number(c.cupo)) return volver(cursoId, 'error', 'No hay cupo disponible para confirmar esta solicitud.');

  const { error } = await db().from('inscripciones_externas')
    .update({ estado: 'CONFIRMADA', motivo: null, validado_por: quien, validado_at: new Date().toISOString() }).eq('id', id).eq('estado', 'PENDIENTE_VALIDACION');
  if (error) return volver(cursoId, 'error', error.message);
  await auditar(quien, 'inscripción externa · confirmada', `${c.nombre} · ${fila.apellido}, ${fila.nombre} · ${fila.fuerza_origen}`,
    { entidad: 'inscripcion_externa', entidad_id: id, datos: { curso: cursoId, dni: fila.dni, fuerza: fila.fuerza_origen } });
  revalidatePath(`/gestion/curso/${cursoId}`);
  return volver(cursoId, 'ok', `Confirmada: ${fila.apellido}, ${fila.nombre}.`);
}

/** Rechazo (con motivo obligatorio) o baja de una solicitud externa */
export async function cambiarExterno(fd: FormData) {
  const cursoId = String(fd.get('curso') ?? ''), id = String(fd.get('id') ?? '');
  const estado = String(fd.get('estado') ?? ''), motivo = String(fd.get('motivo') ?? '').trim().slice(0, 200);
  if (!['RECHAZADA', 'BAJA'].includes(estado)) return volver(cursoId, 'error', 'Acción no válida.');
  if (!motivo) return volver(cursoId, 'error', `Indicá el motivo ${estado === 'RECHAZADA' ? 'del rechazo' : 'de la baja'}.`);
  const { c, quien } = await autorizar(cursoId);
  const { data: fila } = await db().from('inscripciones_externas').select('*').eq('id', id).eq('curso_id', cursoId).maybeSingle();
  if (!fila) return volver(cursoId, 'error', 'La solicitud no existe.');
  const { error } = await db().from('inscripciones_externas')
    .update({ estado, motivo, validado_por: quien, validado_at: new Date().toISOString() }).eq('id', id);
  if (error) return volver(cursoId, 'error', error.message);
  await auditar(quien, `inscripción externa · ${ESTADOS_EXT[estado].texto.toLowerCase()}`, `${c.nombre} · ${fila.apellido}, ${fila.nombre} · ${motivo}`,
    { entidad: 'inscripcion_externa', entidad_id: id, datos: { curso: cursoId, dni: fila.dni, fuerza: fila.fuerza_origen } });
  revalidatePath(`/gestion/curso/${cursoId}`);
  return volver(cursoId, 'ok', `${ESTADOS_EXT[estado].texto}: ${fila.apellido}, ${fila.nombre}.`);
}
