'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { esUuid, identidadChat, legajoChat, marcarLeido, parPermitido, puedeChatear, puedeVerHilo, tipoChat, veMesa } from '@/lib/chat';
import { auditar, db, sesion } from '@/lib/datos';

const RUTA = '/gestion/mensajes';
const linea = (v: unknown, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const cuerpo = (v: unknown) => String(v ?? '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 2000);
const FALTA_SQL = 'La mensajería todavía no está habilitada: falta ejecutar supabase/0011_chat_interno.sql en Supabase.';
const errorSql = (m: string) => (/chat_|relation|does not exist|schema cache/i.test(m) ? FALTA_SQL : m);

function volverError(mensaje: string): never {
  redirect(`${RUTA}?nuevo=1&error=${encodeURIComponent(mensaje)}`);
}

/** Mensaje nuevo dentro de una conversación (lo llama el cuadro de escritura del chat) */
export async function enviarMensaje(hiloId: string, texto: string): Promise<{ ok: boolean; error?: string }> {
  const s = await sesion();
  if (!puedeChatear(s)) return { ok: false, error: 'Tu usuario no tiene acceso a la mensajería.' };
  const t = cuerpo(texto);
  if (!t) return { ok: false, error: 'Escribí un mensaje.' };
  if (!esUuid(hiloId)) return { ok: false, error: 'Conversación inválida.' };
  const { data: h, error: eh } = await db().from('chat_hilos').select('id, tipo, dep_a, dep_b').eq('id', hiloId).maybeSingle();
  if (eh) return { ok: false, error: errorSql(eh.message) };
  if (!h || !puedeVerHilo(s, h as any)) return { ok: false, error: 'No tenés acceso a esta conversación.' };

  const { data: m, error } = await db().from('chat_mensajes').insert({
    hilo_id: hiloId, autor_legajo: legajoChat(s), autor_grado: String((s as any).grado ?? ''), autor_apellido: String((s as any).apellido ?? ''),
    dependencia: identidadChat(s), texto: t,
  }).select('id').single();
  if (error) return { ok: false, error: errorSql(error.message) };
  await db().from('chat_hilos').update({ ultimo_mensaje_at: new Date().toISOString() }).eq('id', hiloId);
  await marcarLeido(hiloId, legajoChat(s), Number((m as any).id));
  revalidatePath(RUTA);
  return { ok: true };
}

/**
 * «+ Nueva consulta»: abre un tema en la Mesa General (D.G.I.I. + Escuelas) o un hilo privado entre dos dependencias,
 * con un curso de referencia opcional. Reglas: D.G.I.I. ↔ Escuela/Unidad, Escuela ↔ Escuela, Escuela ↔ Unidad (nunca Unidad ↔ Unidad).
 */
export async function crearConsulta(form: FormData) {
  const s = await sesion();
  if (!puedeChatear(s)) redirect('/gestion');
  const yo = identidadChat(s), miTipo = tipoChat(s);
  const modalidad = String(form.get('modalidad') ?? '') === 'MESA' ? 'MESA' : 'DIRECTO';
  const asunto = linea(form.get('asunto'), 120), texto = cuerpo(form.get('texto'));
  const destino = linea(form.get('destino'), 200), cursoId = String(form.get('curso') ?? '').trim();
  if (asunto.length < 3) volverError('Escribí un asunto (mínimo 3 letras).');
  if (!texto) volverError('Escribí el mensaje.');

  let depB: string | null = null;
  if (modalidad === 'MESA') {
    if (!veMesa(s)) volverError('La Mesa General es para D.G.I.I. y las Escuelas / Institutos.');
  } else {
    if (!destino) volverError('Elegí la dependencia destinataria.');
    if (destino === yo) volverError('No podés enviarte un mensaje a tu propia dependencia.');
    const { data: d } = await db().from('dependencias').select('nombre, tipo, activa').eq('nombre', destino).maybeSingle();
    if (!d || !(d as any).activa || !['dgii', 'escuela', 'unidad'].includes((d as any).tipo)) volverError('La dependencia elegida no está disponible para mensajes.');
    if (!parPermitido(miTipo, (d as any).tipo)) volverError('Entre Unidades Especiales no hay mensajes directos: escribí a la Escuela o a D.G.I.I.');
    depB = destino;
  }

  let curso: string | null = null;
  if (cursoId) {
    if (!esUuid(cursoId)) volverError('El curso de referencia no es válido.');
    const { data: c } = await db().from('cursos').select('id, propone, escuela, organiza').eq('id', cursoId).maybeSingle();
    const involucrados = [yo, depB].filter(Boolean);
    const permitido = c && ((s as any).esGestion || involucrados.some((n) => [(c as any).propone, (c as any).escuela, (c as any).organiza].includes(n)));
    if (!permitido) volverError('Ese curso no está vinculado a ninguna de las dependencias de la conversación.');
    curso = cursoId;
  }

  const { data: h, error } = await db().from('chat_hilos').insert({
    tipo: modalidad === 'MESA' ? 'MESA_GENERAL' : 'DIRECTO', asunto, dep_a: yo, dep_b: depB, curso_id: curso, creado_por: legajoChat(s),
  }).select('id').single();
  if (error) volverError(errorSql(error.message));
  const hiloId = String((h as any).id);

  const { data: m, error: em } = await db().from('chat_mensajes').insert({
    hilo_id: hiloId, autor_legajo: legajoChat(s), autor_grado: String((s as any).grado ?? ''), autor_apellido: String((s as any).apellido ?? ''),
    dependencia: yo, texto,
  }).select('id').single();
  if (em) {
    await db().from('chat_hilos').delete().eq('id', hiloId);
    volverError(errorSql(em.message));
  }
  await db().from('chat_hilos').update({ ultimo_mensaje_at: new Date().toISOString() }).eq('id', hiloId);
  await marcarLeido(hiloId, legajoChat(s), Number((m as any).id));
  await auditar(`${(s as any).grado ?? ''} ${(s as any).apellido ?? ''} (${legajoChat(s)})`.replace(/\s+/g, ' ').trim(), 'chat · consulta creada', `${modalidad === 'MESA' ? 'Mesa General' : `${yo} → ${depB}`} · ${asunto}`, {
    entidad: 'chat_hilo', entidad_id: hiloId, datos: { tipo: modalidad, dep_a: yo, dep_b: depB, curso_id: curso },
  });
  revalidatePath(RUTA);
  redirect(`${RUTA}?hilo=${hiloId}`);
}
