'use server';

import { randomBytes } from 'crypto';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { type Curso, EDITABLES, ESTADOS_CURSO, NOTA_APROBACION, OCUPAN_CUPO } from '@/lib/catalogos';
import { agregarHistorial, auditar, curso, db, puedeGestionar, sesion } from '@/lib/datos';
import { mensajeError } from '@/lib/formato';
import { enviarEmail, mensajes } from '@/lib/notif';
import { fichaCompleta } from '@/lib/validar';

const t = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
const quien = (s: Awaited<ReturnType<typeof sesion>>) => `${s.grado} ${s.apellido} (${s.legajo})`.trim();
const volver = (ruta: string, msg: string, ok = true): never =>
  redirect(`${ruta}${ruta.includes('?') ? '&' : '?'}${ok ? 'ok' : 'error'}=${encodeURIComponent(msg)}`);

// ── Cursos ────────────────────────────────────────────────────────────
const CAMPOS: (keyof Curso)[] = ['ciclo', 'caracter', 'propone', 'escuela', 'organiza', 'nombre', 'edicion', 'tipo', 'area', 'modalidad',
  'destinatarios', 'promociones', 'cupo', 'horas', 'internado', 'fecha_inicio', 'fecha_fin', 'horario', 'lugar', 'inscripcion_desde',
  'inscripcion_hasta', 'docentes', 'objetivos', 'contenidos', 'normativa', 'evaluacion', 'requisitos', 'certifica', 'difusion'];

export async function guardarCurso(id: string | null, datos: Curso, enviar: boolean) {
  const s = await sesion();
  const fila: Record<string, any> = {};
  CAMPOS.forEach((k) => { const v = (datos as any)[k]; fila[k] = v === '' ? null : v; });
  fila.docentes = (datos.docentes ?? []).filter((d) => d.nombre?.trim());
  if (fila.caracter !== 'Voluntario') { fila.inscripcion_desde = null; fila.inscripcion_hasta = null; }
  if (enviar) {
    const { errores } = fichaCompleta(fila as Curso);
    if (errores.length) return { ok: false, error: errores.join(' ') };
  } else if (String(fila.nombre ?? '').trim().length < 3) return { ok: false, error: 'Poné al menos el nombre del curso para guardar el borrador.' };

  if (id) {
    const actual = await curso(id);
    if (!actual) return { ok: false, error: 'El curso no existe.' };
    const propio = [actual.propone, actual.escuela].includes(s.mia);
    if (!s.esGestion && !(propio && EDITABLES.includes(actual.estado))) return { ok: false, error: 'No puede modificar este curso en su estado actual.' };
    const estado = s.esGestion && !EDITABLES.includes(actual.estado) ? actual.estado : enviar ? 'ENVIADO' : actual.estado === 'RECIBIDO' ? 'RECIBIDO' : 'BORRADOR';
    const { error } = await db().from('cursos').update({ ...fila, propone: actual.propone, escuela: actual.escuela, estado, actualizado_at: new Date().toISOString() }).eq('id', id);
    if (error) return { ok: false, error: mensajeError(error) };
    await agregarHistorial(id, quien(s), enviar ? `Enviado (${ESTADOS_CURSO[estado].texto})` : 'Ficha actualizada');
    await auditar(quien(s), 'curso', `${id} ${fila.nombre}`);
    revalidatePath('/gestion');
    return { ok: true, id };
  }

  if (s.rol === 'dependencia') return { ok: false, error: 'Su rol no carga propuestas de cursos.' };
  const escuela = datos.escuela || s.mia;
  const { data, error } = await db().from('cursos').insert({
    ...fila, propone: s.mia, escuela, estado: enviar ? 'ENVIADO' : 'BORRADOR', canal: 'usuario', creado_por: quien(s),
    historial: [{ fecha: new Date().toISOString(), usuario: quien(s), accion: enviar ? 'Creado y enviado a D.G.I.I.' : 'Borrador creado' }],
  }).select('id').single();
  if (error) return { ok: false, error: mensajeError(error) };
  await auditar(quien(s), 'curso nuevo', `${data.id} ${fila.nombre}`);
  revalidatePath('/gestion');
  return { ok: true, id: data.id as string };
}

/** Transiciones permitidas: D.G.I.I. decide; la escuela solo revisa lo que le llega por link */
const DGII_PASA: Record<string, string[]> = {
  ENVIADO: ['APROBADO', 'OBSERVADO', 'RECHAZADO'],
  APROBADO: ['PUBLICADO', 'OBSERVADO'],
  PUBLICADO: ['EN_CURSO', 'SUSPENDIDO'],
  EN_CURSO: ['FINALIZADO'],
  SUSPENDIDO: ['PUBLICADO'],
  OBSERVADO: ['ENVIADO'],
};
const PIDEN_MOTIVO = ['OBSERVADO', 'RECHAZADO', 'SUSPENDIDO'];

export async function cambiarEstado(form: FormData) {
  const s = await sesion();
  const id = t(form, 'id'), nuevo = t(form, 'estado'), comentario = t(form, 'comentario');
  const ruta = t(form, 'volver') || `/gestion/curso/${id}`;
  const c = await curso(id);
  if (!c) volver(ruta, 'El curso no existe.', false);
  const escuelaRevisa = c!.estado === 'RECIBIDO' && c!.escuela === s.mia && ['ENVIADO', 'OBSERVADO'].includes(nuevo);
  if (!(s.esGestion && DGII_PASA[c!.estado]?.includes(nuevo)) && !escuelaRevisa) volver(ruta, 'No puede hacer ese cambio de estado.', false);
  if (PIDEN_MOTIVO.includes(nuevo) && !comentario) volver(ruta, 'Escribí el motivo u observación.', false);
  if (['APROBADO', 'PUBLICADO'].includes(nuevo) && fichaCompleta(c!).errores.length) volver(ruta, 'La ficha tiene datos incompletos: observala para que la corrijan.', false);
  const cambios: Record<string, any> = { estado: nuevo, actualizado_at: new Date().toISOString() };
  if (PIDEN_MOTIVO.includes(nuevo)) cambios.observaciones = comentario;
  await db().from('cursos').update(cambios).eq('id', id);
  await agregarHistorial(id, quien(s), `Estado → ${ESTADOS_CURSO[nuevo].texto}`, comentario);
  await auditar(quien(s), 'estado', `${id} → ${nuevo} ${comentario}`);
  revalidatePath('/gestion'); revalidatePath('/');
  volver(ruta, `Curso: ${ESTADOS_CURSO[nuevo].texto}.`);
}

export async function borrarCurso(form: FormData) {
  const s = await sesion();
  const c = await curso(t(form, 'id'));
  if (!c || (!s.esGestion && !(c.propone === s.mia && c.estado === 'BORRADOR'))) volver('/gestion/propuestas', 'No se puede borrar.', false);
  await db().from('cursos').delete().eq('id', c!.id);
  await auditar(quien(s), 'borrar curso', `${c!.id} ${c!.nombre}`);
  volver('/gestion/propuestas', 'Borrador eliminado.');
}

// ── Links de carga ────────────────────────────────────────────────────
export async function crearInvitacion(form: FormData) {
  const s = await sesion();
  if (!(s.esGestion || s.rol === 'escuela')) volver('/gestion/propuestas?ver=links', 'Solo escuelas y D.G.I.I. generan links.', false);
  const destino = t(form, 'otro') || t(form, 'destino');
  if (!destino) volver('/gestion/propuestas?ver=links', 'Indicá para quién es el link.', false);
  const token = randomBytes(12).toString('base64url');
  const vence = new Date(Date.now() + Math.max(1, Number(t(form, 'dias')) || 30) * 86_400_000).toISOString().slice(0, 10);
  const { error } = await db().from('invitaciones').insert({
    token, creado_por: quien(s), escuela: s.mia, destino, email: t(form, 'email') || null, whatsapp: t(form, 'whatsapp') || null, vence,
  });
  if (error) volver('/gestion/propuestas?ver=links', mensajeError(error), false);
  await auditar(quien(s), 'link de carga', `${destino} → ${s.mia}`);
  redirect(`/gestion/propuestas?ver=links&nuevo=${token}`);
}

export async function anularInvitacion(form: FormData) {
  const s = await sesion();
  const { data: inv } = await db().from('invitaciones').select('token, escuela').eq('token', t(form, 'token')).maybeSingle();
  if (!inv || (!s.esGestion && inv.escuela !== s.mia)) volver('/gestion/propuestas?ver=links', 'No puede anular ese link.', false);
  await db().from('invitaciones').update({ activo: false }).eq('token', inv!.token);
  volver('/gestion/propuestas?ver=links', 'Link anulado.');
}

// ── Inscripciones ─────────────────────────────────────────────────────
async function cursoGestionable(id: string) {
  const s = await sesion();
  const c = await curso(id);
  if (!c || !puedeGestionar(s, c)) volver(`/gestion/curso/${id}`, 'No puede gestionar este curso.', false);
  return { s, c: c! };
}

async function libres(c: { id: string; cupo: number }) {
  const { count } = await db().from('inscripciones').select('id', { count: 'exact', head: true }).eq('curso_id', c.id).in('estado', OCUPAN_CUPO);
  return c.cupo - (count ?? 0);
}

/** La escuela o D.G.I.I. designa personal: queda confirmado hasta llenar el cupo; el resto, en lista de espera */
export async function designar(form: FormData) {
  const id = t(form, 'curso');
  const { s, c } = await cursoGestionable(id);
  const legajos = form.getAll('legajo').map(String).filter(Boolean);
  if (!legajos.length) volver(`/gestion/curso/${id}?ver=designar`, 'Seleccioná al menos un efectivo.', false);
  let lugar = await libres(c);
  let conf = 0, espera = 0;
  for (const legajo of legajos) {
    const estado = lugar > 0 ? 'CONFIRMADA' : 'ESPERA';
    const { error } = await db().from('inscripciones').insert({ curso_id: id, legajo, via: 'ESCUELA', estado, usuario: quien(s) });
    if (!error) { if (estado === 'CONFIRMADA') { conf++; lugar--; } else espera++; }
  }
  await auditar(quien(s), 'designación', `${c.nombre}: ${conf} confirmados, ${espera} en espera`);
  revalidatePath(`/gestion/curso/${id}`);
  volver(`/gestion/curso/${id}?ver=inscriptos`, `${conf} confirmado(s)${espera ? ` y ${espera} en lista de espera` : ''}. Notificalos desde «Notificar».`);
}

export async function confirmar(form: FormData) {
  const id = t(form, 'curso');
  const { s, c } = await cursoGestionable(id);
  const estado = (await libres(c)) > 0 ? 'CONFIRMADA' : 'ESPERA';
  await db().from('inscripciones').update({ estado, usuario: quien(s), actualizado_at: new Date().toISOString() }).eq('id', t(form, 'id')).eq('curso_id', id);
  revalidatePath(`/gestion/curso/${id}`);
  volver(`/gestion/curso/${id}?ver=inscriptos`, estado === 'CONFIRMADA' ? 'Inscripción confirmada.' : 'No hay cupo: quedó en lista de espera.');
}

export async function cambiarInscripcion(form: FormData) {
  const id = t(form, 'curso');
  const { s } = await cursoGestionable(id);
  const estado = t(form, 'estado');
  if (!['RECHAZADA', 'BAJA'].includes(estado)) volver(`/gestion/curso/${id}?ver=inscriptos`, 'Estado no válido.', false);
  if (!t(form, 'motivo')) volver(`/gestion/curso/${id}?ver=inscriptos`, 'Indicá el motivo.', false);
  await db().from('inscripciones').update({ estado, motivo: t(form, 'motivo'), usuario: quien(s), actualizado_at: new Date().toISOString() }).eq('id', t(form, 'id')).eq('curso_id', id);
  revalidatePath(`/gestion/curso/${id}`);
  volver(`/gestion/curso/${id}?ver=inscriptos`, estado === 'BAJA' ? 'Baja registrada.' : 'Inscripción rechazada.');
}

export async function guardarNotas(form: FormData) {
  const id = t(form, 'curso');
  const { s } = await cursoGestionable(id);
  const ids = form.getAll('insc').map(String);
  for (const iid of ids) {
    const notaTxt = t(form, `nota_${iid}`).replace(',', '.');
    const asisTxt = t(form, `asis_${iid}`).replace(',', '.');
    const nota = notaTxt ? Math.min(10, Math.max(1, Number(notaTxt))) : null;
    const ausente = form.get(`aus_${iid}`) === 'on';
    const estado = ausente ? 'AUSENTE' : nota == null ? 'CONFIRMADA' : nota >= NOTA_APROBACION ? 'APROBADO' : 'DESAPROBADO';
    await db().from('inscripciones').update({ nota: ausente ? null : nota, asistencia: asisTxt ? Number(asisTxt) : null, estado, usuario: quien(s), actualizado_at: new Date().toISOString() })
      .eq('id', iid).eq('curso_id', id);
  }
  await auditar(quien(s), 'notas', `${id}: ${ids.length} cursantes`);
  revalidatePath(`/gestion/curso/${id}`);
  volver(`/gestion/curso/${id}?ver=notas`, 'Resultados guardados.');
}

// ── Dependencia: aval y designación de su personal ────────────────────
export async function avalar(form: FormData) {
  const s = await sesion();
  const { data: i } = await db().from('inscripciones').select('id, legajo, personal(dependencia)').eq('id', t(form, 'id')).maybeSingle();
  if (!i || ((i as any).personal?.dependencia !== s.mia && !s.esGestion)) volver('/gestion/personal', 'No corresponde a su dependencia.', false);
  const avala = t(form, 'decision') === 'si';
  if (!avala && !t(form, 'motivo')) volver('/gestion/personal', 'Indicá el motivo por el que no se avala.', false);
  await db().from('inscripciones').update({ estado: avala ? 'AVALADA' : 'RECHAZADA', motivo: avala ? null : `Sin aval: ${t(form, 'motivo')}`, usuario: quien(s), actualizado_at: new Date().toISOString() }).eq('id', i!.id);
  await auditar(quien(s), avala ? 'aval' : 'sin aval', `${i!.id}`);
  revalidatePath('/gestion/personal');
  volver('/gestion/personal', avala ? 'Aval registrado: la escuela confirma según el cupo.' : 'Registrado sin aval.');
}

export async function designarPropio(form: FormData) {
  const s = await sesion();
  const id = t(form, 'curso');
  const legajos = form.getAll('legajo').map(String);
  const { data: propios } = await db().from('personal').select('legajo').in('legajo', legajos).eq('dependencia', s.mia);
  const validos = (propios ?? []).map((p: any) => p.legajo);
  let n = 0;
  for (const legajo of validos) {
    const { error } = await db().from('inscripciones').insert({ curso_id: id, legajo, via: 'DEPENDENCIA', estado: 'AVALADA', usuario: quien(s) });
    if (!error) n++;
  }
  await auditar(quien(s), 'designación dependencia', `${id}: ${n}`);
  volver(`/gestion/personal?curso=${id}`, `${n} efectivo(s) designado(s). La escuela confirma según el cupo.`);
}

// ── Notificaciones ────────────────────────────────────────────────────
export async function registrarNotificaciones(form: FormData) {
  const id = t(form, 'curso');
  const { s, c } = await cursoGestionable(id);
  const tipo = t(form, 'tipo') as keyof typeof mensajes;
  const canal = t(form, 'canal');
  const { data } = await db().from('inscripciones').select('id, legajo, estado, nota, motivo, personal(*)').eq('curso_id', id).in('id', form.getAll('insc').map(String));
  let ok = 0;
  for (const i of (data ?? []) as any[]) {
    const p = { ...i.personal, estado: i.estado, nota: i.nota, motivo: i.motivo };
    const texto = (mensajes as any)[tipo](c, p) as string;
    if (canal === 'Email') {
      const r = await enviarEmail(p.email, `${c.nombre}`, texto);
      ok += r.ok ? 1 : 0;
      await db().from('notificaciones').insert({ curso_id: id, legajo: i.legajo, canal, destino: p.email, asunto: tipo, mensaje: texto, estado: r.ok ? 'enviado' : r.detalle, usuario: quien(s) });
    } else {
      ok++;
      await db().from('notificaciones').insert({ curso_id: id, legajo: i.legajo, canal, destino: p.celular, asunto: tipo, mensaje: texto, estado: 'enviado', usuario: quien(s) });
    }
  }
  revalidatePath(`/gestion/curso/${id}`);
  volver(`/gestion/curso/${id}?ver=notificar`, `${ok} aviso(s) ${canal === 'Email' ? 'enviados por email' : 'registrados como enviados'}.`);
}
