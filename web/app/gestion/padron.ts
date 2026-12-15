'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { auditar, curso, db, ocupacion, puedeGestionar, sesion } from '@/lib/datos';
import { limpiarDoc } from '@/lib/formato';

/**
 * Verificación de altas provisorias: efectivos que se anotaron sin figurar en el padrón (personal.verificado = false).
 *  - Verificar: pasa verificado = true (y activo = true si era un alta provisoria), confirma o deja en aval sus inscripciones y audita.
 *  - Rechazar: rechaza sus inscripciones abiertas y deja el alta como rechazada (no entra al padrón).
 * Pueden hacerlo D.G.I.I. / administración, la escuela que organiza el curso (desde el curso) y el jefe de la dependencia declarada (desde Mi personal).
 */

const ABIERTAS = ['PENDIENTE_PADRON', 'SOLICITADA', 'AVALADA', 'ESPERA'];

function volverA(ruta: string, mensaje: string, ok: boolean): never {
  const base = ruta.startsWith('/gestion') ? ruta : '/gestion/personal';
  redirect(`${base}${base.includes('?') ? '&' : '?'}${ok ? 'ok' : 'error'}=${encodeURIComponent(mensaje)}`);
}

const quien = (s: Awaited<ReturnType<typeof sesion>>) => `${(s as any).grado ?? ''} ${(s as any).apellido ?? ''} (${(s as any).legajo ?? ''})`.replace(/\s+/g, ' ').trim();
const esAltaPropia = (p: any) => String(p?.origen ?? '').toLowerCase().startsWith('autoinscripcion') && !String(p?.origen ?? '').toLowerCase().endsWith('rechazada');

/** Carga la ficha sin verificar y comprueba el permiso; devuelve el curso si la acción viene de la ficha de un curso */
async function preparar(form: FormData) {
  const s = await sesion();
  const legajo = limpiarDoc(String(form.get('legajo') ?? ''));
  const cursoId = String(form.get('curso') ?? '').trim();
  const ruta = String(form.get('volver') ?? '/gestion/personal');
  const { data } = await db().from('personal').select('*').eq('legajo', legajo).maybeSingle();
  const p = data as any;
  if (!p) volverA(ruta, 'No se encontró al efectivo.', false);
  if (p.verificado !== false) volverA(ruta, 'Esa identidad ya estaba verificada.', false);
  let c: any = null;
  if (cursoId) {
    c = await curso(cursoId);
    if (!c || !puedeGestionar(s, c)) volverA(ruta, 'No tenés permiso para resolver esta solicitud.', false);
  } else if (!((s as any).esGestion || String(p.dependencia ?? '') === String((s as any).mia ?? ''))) {
    volverA(ruta, 'Solo D.G.I.I. o el jefe de la dependencia declarada puede resolver esta solicitud.', false);
  }
  return { s, p, legajo, c, cursoId, ruta, ahora: new Date().toISOString() };
}

export async function verificarIdentidad(form: FormData) {
  const { s, p, legajo, c, cursoId, ruta, ahora } = await preparar(form);

  const cambios: Record<string, any> = { verificado: true, actualizado: ahora };
  if (esAltaPropia(p)) { cambios.activo = true; cambios.origen = 'autoinscripcion_verificada'; }
  const { error } = await db().from('personal').update(cambios).eq('legajo', legajo);
  if (error) volverA(ruta, `No se pudo verificar: ${error.message}`, false);

  // Sus inscripciones provisorias: en el curso desde el que se verifica se confirma (si hay cupo; si no, lista de espera);
  // las de otros cursos pasan a «Espera aval del jefe» y siguen el circuito normal.
  const { data: pend } = await db().from('inscripciones').select('id, curso_id, estado').eq('legajo', legajo).eq('estado', 'PENDIENTE_PADRON');
  const detalle: string[] = [];
  for (const i of (pend ?? []) as any[]) {
    let estado = 'SOLICITADA';
    if (cursoId && String(i.curso_id) === cursoId) {
      const ocupados = (await ocupacion([cursoId]))[cursoId]?.ocupados ?? 0;
      estado = ocupados < Number(c?.cupo ?? 0) ? 'CONFIRMADA' : 'ESPERA';
    }
    await db().from('inscripciones').update({ estado, motivo: null, actualizado_at: ahora }).eq('id', i.id);
    detalle.push(`${i.curso_id} → ${estado}`);
  }
  // Inscripción de este curso que no estaba en «pendiente de padrón» (alta anterior) y espera confirmación
  if (cursoId && !(pend ?? []).some((i: any) => String(i.curso_id) === cursoId)) {
    const { data: ins } = await db().from('inscripciones').select('id, estado').eq('curso_id', cursoId).eq('legajo', legajo).maybeSingle();
    if (ins && ['SOLICITADA', 'AVALADA', 'ESPERA'].includes((ins as any).estado)) {
      const ocupados = (await ocupacion([cursoId]))[cursoId]?.ocupados ?? 0;
      const estado = ocupados < Number(c?.cupo ?? 0) ? 'CONFIRMADA' : 'ESPERA';
      await db().from('inscripciones').update({ estado, actualizado_at: ahora }).eq('id', (ins as any).id);
      detalle.push(`${cursoId} → ${estado}`);
    }
  }

  await auditar(quien(s), 'padrón · identidad verificada', `legajo ${legajo} · DNI ${p.dni} · ${p.apellido ?? ''}, ${p.nombre ?? ''} · ${p.dependencia ?? ''}`, {
    entidad: 'personal', entidad_id: legajo, datos: { dni: p.dni, curso: cursoId || null, inscripciones: detalle, origen_previo: p.origen },
  });
  revalidatePath('/gestion/personal');
  if (cursoId) revalidatePath(`/gestion/curso/${cursoId}`);
  volverA(ruta, `Identidad verificada: ${p.apellido ?? ''}, ${p.nombre ?? ''}.${detalle.length ? ' Sus inscripciones quedaron actualizadas.' : ''}`, true);
}

export async function rechazarAltaProvisoria(form: FormData) {
  const motivo = String(form.get('motivo') ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!motivo) volverA(String(form.get('volver') ?? '/gestion/personal'), 'Indicá el motivo del rechazo.', false);
  const { s, p, legajo, cursoId, ruta, ahora } = await preparar(form);

  const { data: abiertas } = await db().from('inscripciones').select('id, curso_id').eq('legajo', legajo).in('estado', ABIERTAS);
  for (const i of (abiertas ?? []) as any[]) {
    await db().from('inscripciones').update({ estado: 'RECHAZADA', motivo: `Identidad no verificada: ${motivo}`, actualizado_at: ahora }).eq('id', i.id);
  }
  if (esAltaPropia(p)) {
    const { error } = await db().from('personal').update({ activo: false, origen: 'autoinscripcion_rechazada', actualizado: ahora }).eq('legajo', legajo);
    if (error) volverA(ruta, `No se pudo rechazar: ${error.message}`, false);
  }

  await auditar(quien(s), 'padrón · alta rechazada', `legajo ${legajo} · DNI ${p.dni} · ${motivo}`, {
    entidad: 'personal', entidad_id: legajo, datos: { dni: p.dni, curso: cursoId || null, motivo, inscripciones_rechazadas: (abiertas ?? []).length },
  });
  revalidatePath('/gestion/personal');
  if (cursoId) revalidatePath(`/gestion/curso/${cursoId}`);
  volverA(ruta, `Solicitud rechazada: ${p.apellido ?? ''}, ${p.nombre ?? ''}.`, true);
}
