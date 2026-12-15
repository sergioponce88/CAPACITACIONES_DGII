'use server';

import { revalidatePath } from 'next/cache';
import { usuarioDelLink } from '@/lib/acreditacion';
import { CAMPOS_CURSO, type Curso, GRUPOS_POR_PUBLICO, type Publico } from '@/lib/catalogos';
import { auditar, db } from '@/lib/datos';
import { hoyISO, limpiarDoc } from '@/lib/formato';
import { type LinkCarga, refToken, tokenValido, vaDirectoADGII, vigente } from '@/lib/links';
import { enviarEmail, linkWhatsapp, mensajes } from '@/lib/notif';
import { resolverTipo } from '@/lib/tipos';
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

/**
 * Propuesta cargada desde un Link de Carga (Escuela, Instituto, Unidad Especial u organismo externo).
 * El servidor fija ciclo, quien propone y quien revisa según el link; del formulario solo toma los campos de la ficha.
 */
export async function enviarPorLink(token: string, datos: Curso) {
  if (!tokenValido(token)) return { ok: false, error: 'El link no es válido.' };
  const { data } = await db().from('invitaciones').select('*').eq('token', token).maybeSingle();
  const l = data as LinkCarga | null;
  if (!l || !vigente(l)) {
    await auditar(l ? `link: ${l.destino}` : 'link desconocido', 'link de carga · envío rechazado',
      l ? `${l.destino}: link ${l.estado === 'CERRADO' ? 'cerrado' : 'vencido'}` : 'token inexistente',
      { entidad: 'link_carga', entidad_id: refToken(token) });
    return { ok: false, error: 'El link no es válido, venció o fue cerrado. Pedí uno nuevo a quien te lo envió.' };
  }

  // Carga un usuario activo con sesión: de la dependencia del link o con funciones en más de una dependencia
  const { s, autorizado, esMultidependencia } = await usuarioDelLink(l);
  if (!s) return { ok: false, error: 'Acreditate o ingresá con tu usuario para enviar la propuesta.' };
  if (!autorizado) return { ok: false, error: 'Tu usuario no está habilitado para cargar con este link.' };
  const origen = s.mia || 'sin dependencia';

  const fila: Record<string, any> = {};
  CAMPOS_CURSO.forEach((k) => { const v = (datos as any)?.[k]; fila[k] = v === '' ? null : v; });
  fila.docentes = (datos?.docentes ?? []).filter((d) => d?.nombre?.trim());
  if (fila.caracter !== 'Voluntario') { fila.inscripcion_desde = null; fila.inscripcion_hasta = null; }
  Object.assign(fila, { ciclo: l.ciclo, propone: l.destino, escuela: l.escuela, organiza: fila.organiza || l.destino });
  // Tipo de capacitación: si es nuevo («+ Otro tipo») queda registrado para todos los próximos formularios, sin duplicar
  const persona0 = `${s.grado} ${s.apellido} (${s.legajo})`.trim();
  const rt = await resolverTipo(fila.tipo, `link: ${l.destino} · ${persona0}`);
  if (!rt.ok) return { ok: false, error: rt.error ?? 'El tipo de capacitación no es válido.' };
  fila.tipo = rt.tipo || null;
  if (rt.nuevo) await auditar(`link: ${l.destino} · ${persona0}`, 'tipo de capacitación · alta', rt.tipo, { entidad: 'tipo_capacitacion', datos: { nombre: rt.tipo, origen: 'link', link: refToken(l.token) } });
  const { errores } = fichaCompleta(fila as Curso);
  if (errores.length) return { ok: false, error: errores.join(' ') };

  // El público lo fijó la escuela emisora: la capacitación no puede dirigirse a otros grupos
  const permitidos = GRUPOS_POR_PUBLICO[l.publico as Publico] ?? null;
  if (permitidos && (fila.destinatarios ?? []).some((g: string) => !permitidos.includes(g))) {
    return { ok: false, error: `Este link es para capacitaciones de ${l.publico === 'Oficiales' ? 'Oficiales' : 'Suboficiales y Agentes'}: dejá solo esos destinatarios (${permitidos.join(', ')}).` };
  }

  // Unidad Especial con link de una escuela -> «Recibido por la escuela» (aval previo); Escuela o Instituto -> directo a D.G.I.I.
  const estado = vaDirectoADGII(l) ? 'ENVIADO' : 'RECIBIDO';
  const persona = `${s.grado} ${s.apellido} (${s.legajo})`.trim();
  const quien = `${l.destino} · ${persona}${esMultidependencia ? ` · de ${origen}` : ''}`;
  const { data: nuevo, error } = await db().from('cursos').insert({
    ...fila, estado, invitacion_token: l.token, canal: `link ${token.slice(0, 6)}`, creado_por: `link: ${quien}`,
    historial: [{ fecha: new Date().toISOString(), usuario: quien, accion: `Cargado por link ${l.ciclo} (${estado === 'RECIBIDO' ? `a revisión de ${l.escuela}` : 'a D.G.I.I.'})${esMultidependencia ? ` · referente de ${origen} cargando para ${l.destino}` : ''}` }],
  }).select('id').single();
  if (error) return { ok: false, error: error.message };
  // El contador del link (usos) lo suma la base con un trigger, sin carreras entre envíos simultáneos
  await auditar(`link: ${quien}`, 'link de carga · curso cargado', `${fila.nombre} · ciclo ${l.ciclo}`, {
    entidad: 'curso', entidad_id: nuevo.id,
    datos: {
      link: refToken(l.token), destino: l.destino, ciclo: l.ciclo, estado,
      legajo: s.legajo, dependencia_origen: s.mia || null, dependencia_destino: l.destino, multidependencia: esMultidependencia,
    },
  });
  revalidatePath(`/carga/${token}`);
  revalidatePath('/gestion/propuestas');
  return { ok: true, id: nuevo.id };
}
