'use server';

import { revalidatePath } from 'next/cache';
import { type Curso, DGII } from '@/lib/catalogos';
import { auditar, db } from '@/lib/datos';
import { hoyISO, limpiarDoc } from '@/lib/formato';
import { enviarEmail, linkWhatsapp, mensajes } from '@/lib/notif';
import { fichaCompleta, puedeInscribirse } from '@/lib/validar';

/** Legajo y DNI deben coincidir con un efectivo en actividad */
async function efectivo(legajo: string, dni: string) {
  const { data } = await db().from('personal').select('*').eq('legajo', limpiarDoc(legajo)).eq('activo', true).maybeSingle();
  return data && limpiarDoc(data.dni) === limpiarDoc(dni) ? data : null;
}

export async function inscribirse(cursoId: string, legajo: string, dni: string) {
  const p = await efectivo(legajo, dni);
  if (!p) return { ok: false, mensaje: 'Legajo y DNI no coinciden con un efectivo en actividad. Si tus datos son correctos, consultá en tu dependencia.' };
  const { data: c } = await db().from('cursos').select('*').eq('id', cursoId).maybeSingle();
  if (!c) return { ok: false, mensaje: 'El curso no existe.' };
  const motivo = puedeInscribirse(c as Curso, p, hoyISO());
  if (motivo) return { ok: false, mensaje: motivo };
  const { error } = await db().from('inscripciones').insert({ curso_id: cursoId, legajo: p.legajo, via: 'AUTO', estado: 'SOLICITADA', usuario: `autoinscripción ${p.legajo}` });
  if (error) return { ok: false, mensaje: error.message.includes('duplicate') ? 'Ya figurás inscripto en este curso.' : error.message };
  await auditar(`legajo ${p.legajo}`, 'autoinscripción', `${c.nombre}`);

  // Aviso al jefe: link de WhatsApp para que lo mande el propio efectivo, y email si está configurado
  const { data: dep } = await db().from('dependencias').select('*').eq('nombre', p.dependencia ?? '').maybeSingle();
  const texto = mensajes.avalJefe(c as Curso, p);
  let wa = '';
  if (dep?.whatsapp) {
    wa = linkWhatsapp(dep.whatsapp, texto);
    await db().from('notificaciones').insert({ curso_id: cursoId, legajo: p.legajo, canal: 'WhatsApp', destino: dep.whatsapp, asunto: 'Pedido de aval', mensaje: texto, estado: 'link generado', usuario: 'cartelera' });
  }
  if (dep?.email) {
    const r = await enviarEmail(dep.email, `Pedido de aval: ${c.nombre}`, texto);
    await db().from('notificaciones').insert({ curso_id: cursoId, legajo: p.legajo, canal: 'Email', destino: dep.email, asunto: 'Pedido de aval', mensaje: texto, estado: r.ok ? 'enviado' : r.detalle, usuario: 'cartelera' });
  }
  revalidatePath('/');
  return { ok: true, mensaje: `Listo, ${p.jerarquia ?? ''} ${p.apellido}. Tu solicitud quedó registrada: falta el aval de tu jefe y la confirmación de la escuela.`, wa };
}

export async function misCursos(legajo: string, dni: string) {
  const p = await efectivo(legajo, dni);
  if (!p) return { error: 'Legajo y DNI no coinciden con un efectivo en actividad.' };
  const { data } = await db().from('inscripciones')
    .select('id, estado, nota, motivo, curso:cursos(id, nombre, fecha_inicio, fecha_fin, horario, lugar, escuela, modalidad)')
    .eq('legajo', p.legajo).order('creado_at', { ascending: false });
  return { persona: `${p.jerarquia ?? ''} ${p.apellido}, ${p.nombre ?? ''}`.trim(), dependencia: p.dependencia ?? '', lista: (data ?? []) as any[] };
}

/** Propuesta cargada desde un link de carga (Unidad Especial u organismo externo) */
export async function enviarPorLink(token: string, datos: Curso) {
  const { data: inv } = await db().from('invitaciones').select('*').eq('token', token).eq('activo', true).maybeSingle();
  if (!inv || inv.vence < hoyISO()) return { ok: false, error: 'El link no es válido o venció.' };
  const c: Curso = { ...datos, propone: inv.destino, escuela: inv.escuela };
  const { errores } = fichaCompleta(c);
  if (errores.length) return { ok: false, error: errores.join(' ') };
  const estado = inv.escuela === DGII ? 'ENVIADO' : 'RECIBIDO';
  const { id: _, historial: __, estado: ___, ...limpio } = c as any;
  const { data, error } = await db().from('cursos').insert({
    ...limpio, estado, canal: `link ${token.slice(0, 6)}`, creado_por: `link: ${inv.destino}`,
    historial: [{ fecha: new Date().toISOString(), usuario: inv.destino, accion: `Cargado por link (${estado === 'RECIBIDO' ? 'a revisión de la escuela' : 'a D.G.I.I.'})` }],
  }).select('id').single();
  if (error) return { ok: false, error: error.message };
  await db().from('invitaciones').update({ usos: (inv.usos ?? 0) + 1 }).eq('token', token);
  await auditar(`link: ${inv.destino}`, 'propuesta por link', c.nombre);
  return { ok: true, id: data.id };
}
