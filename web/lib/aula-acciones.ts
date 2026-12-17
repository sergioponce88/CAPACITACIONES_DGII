'use server';

/**
 * Aula Virtual · acciones de la Escuela / D.G.I.I. y del Instructor.
 * Dos formas de entrar (las dos validadas en el servidor, nunca desde el navegador):
 *  - con usuario de gestión que puede gestionar el curso (pestaña «🎓 Aula Virtual»), o
 *  - con el link directo del instructor (/docente/[token]): solo clases y preguntas del curso de ese token.
 * Toda acción termina con redirect a la misma pantalla con un mensaje (?ok= / ?error=).
 */
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { embedDe, MAX_OPCION, MAX_PREGUNTA, MSG_SQL_AULA, OPCIONES_MAX, urlHttps } from '@/lib/aula';
import { agregarHistorial, auditar, curso, db, puedeGestionar, sesion } from '@/lib/datos';

type Ctx = { c: any; id: string; token: string; quien: string; base: string };

const txt = (fd: FormData, k: string, max = 500) => String(fd.get(k) ?? '').replace(/\r/g, '').trim().slice(0, max);
const errDb = (m: string) => (/aula_|relation|column|schema cache/i.test(m) ? `${m}.${MSG_SQL_AULA}` : m);

function ir(base: string, mensaje: string, ok = true, ancla = ''): never {
  const sep = base.includes('?') ? '&' : '?';
  return redirect(`${base}${sep}${ok ? 'ok' : 'error'}=${encodeURIComponent(mensaje)}${ancla}`);
}

function iguales(a: unknown, b: string) {
  const x = Buffer.from(String(a ?? '')), y = Buffer.from(b);
  return x.length > 0 && x.length === y.length && timingSafeEqual(x, y);
}

/** Quién hace la acción y sobre qué curso. `soloGestion`: el instructor con link no puede hacerla */
async function contexto(fd: FormData, soloGestion = false): Promise<Ctx> {
  const id = txt(fd, 'curso', 60);
  const token = txt(fd, 'token', 80);
  if (!/^[0-9a-f-]{36}$/i.test(id)) return redirect('/');
  const base = token ? `/docente/${encodeURIComponent(token)}` : `/gestion/curso/${id}?ver=aula`;
  if (token) {
    if (soloGestion) return ir(base, 'Esa acción la hace la Escuela desde la gestión del curso.', false);
    const { data } = await db().from('cursos').select('id, nombre, modalidad, estado, escuela, aula_token').eq('id', id).maybeSingle();
    if (!data || !iguales((data as any).aula_token, token)) return ir(base, 'El link del instructor no es válido o fue anulado. Pedí uno nuevo a la Escuela.', false);
    return { c: data, id, token, quien: `instructor (link ${token.slice(0, 6)})`, base };
  }
  let s: any;
  try { s = await sesion(); } catch { return redirect('/login'); }
  const c = await curso(id);
  if (!c || !puedeGestionar(s, c)) return ir(`/gestion/curso/${id}`, 'No tenés acceso a este curso.', false);
  return { c, id, token: '', quien: `${s.grado ?? ''} ${s.apellido ?? ''} (${s.legajo ?? ''})`.trim(), base };
}

const refrescar = (id: string) => { revalidatePath(`/gestion/curso/${id}`); };
const registrar = (x: Ctx, accion: string, detalle: string, datos: Record<string, unknown> = {}) =>
  auditar(x.quien, accion, `${x.c.nombre} · ${detalle}`, { entidad: 'curso', entidad_id: x.id, datos: { ...datos, via: x.token ? 'link instructor' : 'gestión' } });

// ── Paso 1 · Clases / módulos ─────────────────────────────────────────────────────────────────────────────────────

export async function guardarModulo(fd: FormData) {
  const x = await contexto(fd);
  const A = '#paso1';
  const idm = txt(fd, 'modulo', 60);
  const titulo = txt(fd, 'titulo', 160);
  if (titulo.length < 3) return ir(x.base, 'Escribí el título de la clase (mínimo 3 letras).', false, A);
  const descripcion = txt(fd, 'descripcion', 2000) || null;
  const videoIn = txt(fd, 'video_url', 500), matIn = txt(fd, 'material_url', 500);
  let video: string | null = null, material: string | null = null;
  if (videoIn) {
    if (!embedDe(videoIn)) return ir(x.base, 'El link del video tiene que ser de YouTube o de Google Drive (copiá la dirección completa).', false, A);
    video = urlHttps(videoIn);
  }
  if (matIn) {
    material = urlHttps(matIn);
    if (!material) return ir(x.base, 'El link del material no es válido: pegá la dirección completa (https://…).', false, A);
  }
  if (!video && !material && !descripcion) return ir(x.base, 'Cargá al menos una consigna, un video o un material para la clase.', false, A);

  const ahora = new Date().toISOString();
  if (idm) {
    const { data, error } = await db().from('aula_modulos').update({ titulo, descripcion, video_url: video, material_url: material, actualizado_at: ahora })
      .eq('id', idm).eq('curso_id', x.id).select('id');
    if (error) return ir(x.base, errDb(error.message), false, A);
    if (!data?.length) return ir(x.base, 'No encontramos esa clase.', false, A);
  } else {
    const { data: ult, error: eUlt } = await db().from('aula_modulos').select('orden').eq('curso_id', x.id).order('orden', { ascending: false }).limit(1);
    if (eUlt) return ir(x.base, errDb(eUlt.message), false, A);
    const orden = ((ult?.[0] as any)?.orden ?? 0) + 1;
    const { error } = await db().from('aula_modulos').insert({ curso_id: x.id, orden, titulo, descripcion, video_url: video, material_url: material });
    if (error) return ir(x.base, errDb(error.message), false, A);
  }
  await registrar(x, `aula virtual · clase ${idm ? 'editada' : 'agregada'}`, titulo);
  refrescar(x.id);
  return ir(x.base, idm ? 'Clase actualizada.' : 'Clase agregada. Ya la ven los cursantes.', true, A);
}

export async function borrarModulo(fd: FormData) {
  const x = await contexto(fd);
  const idm = txt(fd, 'modulo', 60);
  const { data, error } = await db().from('aula_modulos').delete().eq('id', idm).eq('curso_id', x.id).select('titulo');
  if (error) return ir(x.base, errDb(error.message), false, '#paso1');
  await registrar(x, 'aula virtual · clase borrada', String((data?.[0] as any)?.titulo ?? idm));
  refrescar(x.id);
  return ir(x.base, 'Clase borrada (también su progreso).', true, '#paso1');
}

export async function alternarModulo(fd: FormData) {
  const x = await contexto(fd);
  const idm = txt(fd, 'modulo', 60);
  const activo = txt(fd, 'activo', 3) === 'si';
  const { error } = await db().from('aula_modulos').update({ activo, actualizado_at: new Date().toISOString() }).eq('id', idm).eq('curso_id', x.id);
  if (error) return ir(x.base, errDb(error.message), false, '#paso1');
  await registrar(x, `aula virtual · clase ${activo ? 'mostrada' : 'ocultada'}`, idm);
  refrescar(x.id);
  return ir(x.base, activo ? 'La clase vuelve a verse en el aula.' : 'La clase quedó oculta para los cursantes.', true, '#paso1');
}

export async function moverModulo(fd: FormData) {
  const x = await contexto(fd);
  const idm = txt(fd, 'modulo', 60);
  const baja = txt(fd, 'dir', 5) === 'baja';
  const { data, error } = await db().from('aula_modulos').select('id').eq('curso_id', x.id).order('orden').order('creado_at');
  if (error) return ir(x.base, errDb(error.message), false, '#paso1');
  const ids = ((data ?? []) as any[]).map((m) => String(m.id));
  const i = ids.indexOf(idm), j = baja ? i + 1 : i - 1;
  if (i < 0 || j < 0 || j >= ids.length) return ir(x.base, 'La clase ya está en ese extremo.', false, '#paso1');
  [ids[i], ids[j]] = [ids[j], ids[i]];
  await Promise.all(ids.map((mid, k) => db().from('aula_modulos').update({ orden: k + 1 }).eq('id', mid).eq('curso_id', x.id)));
  refrescar(x.id);
  return ir(x.base, 'Orden actualizado.', true, '#paso1');
}

// ── Paso 2 · Evaluación final ─────────────────────────────────────────────────────────────────────────────────────

export async function guardarPregunta(fd: FormData) {
  const x = await contexto(fd);
  const A = '#paso2';
  const idp = txt(fd, 'pregunta_id', 60);
  const pregunta = txt(fd, 'pregunta', MAX_PREGUNTA);
  if (pregunta.length < 3) return ir(x.base, 'Escribí la pregunta.', false, A);
  const marcada = Number(fd.get('correcta'));
  const opciones: string[] = [];
  let correcta = -1;
  for (let i = 0; i < OPCIONES_MAX; i++) {
    const o = txt(fd, `op${i}`, MAX_OPCION);
    if (!o) continue;
    if (i === marcada) correcta = opciones.length;
    opciones.push(o);
  }
  if (opciones.length < 2) return ir(x.base, 'Cargá al menos 2 opciones de respuesta.', false, A);
  if (correcta < 0) return ir(x.base, 'Marcá cuál es la respuesta correcta (botón «✔ Correcta» de una opción que tenga texto).', false, A);

  const ahora = new Date().toISOString();
  if (idp) {
    const { data, error } = await db().from('aula_preguntas').update({ pregunta, opciones, respuesta_correcta: correcta, actualizado_at: ahora })
      .eq('id', idp).eq('curso_id', x.id).select('id');
    if (error) return ir(x.base, errDb(error.message), false, A);
    if (!data?.length) return ir(x.base, 'No encontramos esa pregunta.', false, A);
  } else {
    const { data: ult, error: eUlt } = await db().from('aula_preguntas').select('orden').eq('curso_id', x.id).order('orden', { ascending: false }).limit(1);
    if (eUlt) return ir(x.base, errDb(eUlt.message), false, A);
    const orden = ((ult?.[0] as any)?.orden ?? 0) + 1;
    const { error } = await db().from('aula_preguntas').insert({ curso_id: x.id, orden, pregunta, opciones, respuesta_correcta: correcta });
    if (error) return ir(x.base, errDb(error.message), false, A);
  }
  await registrar(x, `aula virtual · pregunta ${idp ? 'editada' : 'agregada'}`, pregunta.slice(0, 80));
  refrescar(x.id);
  return ir(x.base, idp ? 'Pregunta actualizada.' : 'Pregunta agregada.', true, A);
}

export async function borrarPregunta(fd: FormData) {
  const x = await contexto(fd);
  const idp = txt(fd, 'pregunta_id', 60);
  const { error } = await db().from('aula_preguntas').delete().eq('id', idp).eq('curso_id', x.id);
  if (error) return ir(x.base, errDb(error.message), false, '#paso2');
  await registrar(x, 'aula virtual · pregunta borrada', idp);
  refrescar(x.id);
  return ir(x.base, 'Pregunta borrada.', true, '#paso2');
}

/** Interruptor grande «Habilitar examen para rendir» */
export async function alternarExamen(fd: FormData) {
  const x = await contexto(fd);
  const habilitar = txt(fd, 'habilitar', 3) === 'si';
  if (habilitar) {
    const { count, error } = await db().from('aula_preguntas').select('id', { count: 'exact', head: true }).eq('curso_id', x.id);
    if (error) return ir(x.base, errDb(error.message), false, '#paso2');
    if (!count) return ir(x.base, 'Para habilitar el examen cargá primero al menos una pregunta.', false, '#paso2');
  }
  const { error } = await db().from('cursos').update({ aula_examen_habilitado: habilitar, actualizado_at: new Date().toISOString() }).eq('id', x.id);
  if (error) return ir(x.base, errDb(error.message), false, '#paso2');
  await agregarHistorial(x.id, x.quien, `Aula virtual: examen final ${habilitar ? 'habilitado' : 'deshabilitado'}`, '');
  await registrar(x, `aula virtual · examen ${habilitar ? 'habilitado' : 'deshabilitado'}`, x.id);
  refrescar(x.id);
  return ir(x.base, habilitar ? 'Examen habilitado: los cursantes ya pueden rendirlo.' : 'Examen deshabilitado: los cursantes ya no pueden rendirlo.', true, '#paso2');
}

// ── Paso 3 · Seguimiento (solo Escuela / D.G.I.I.) ────────────────────────────────────────────────────────────────

/** Habilita un nuevo intento para un cursante desaprobado, con un clic */
export async function habilitarRecuperatorio(fd: FormData) {
  const x = await contexto(fd, true);
  const A = '#paso3';
  const idi = txt(fd, 'inscripcion', 60);
  const { data, error } = await db().from('inscripciones').select('id, legajo, estado, aula_intentos').eq('id', idi).eq('curso_id', x.id).maybeSingle();
  if (error) return ir(x.base, errDb(error.message), false, A);
  const i = data as any;
  if (!i) return ir(x.base, 'No encontramos esa inscripción.', false, A);
  if (i.estado === 'APROBADO') return ir(x.base, 'Ese cursante ya aprobó: no necesita recuperatorio.', false, A);
  const { error: eUp } = await db().from('inscripciones').update({ aula_recuperatorio: true, actualizado_at: new Date().toISOString() }).eq('id', idi);
  if (eUp) return ir(x.base, errDb(eUp.message), false, A);
  await agregarHistorial(x.id, x.quien, `Aula virtual: recuperatorio habilitado (legajo ${i.legajo})`, '');
  await auditar(x.quien, 'aula virtual · recuperatorio habilitado', `${x.c.nombre} · legajo ${i.legajo}`, { entidad: 'inscripcion', entidad_id: idi, datos: { curso_id: x.id, legajo: i.legajo, intentos: i.aula_intentos } });
  refrescar(x.id);
  return ir(x.base, 'Recuperatorio habilitado: el cursante puede volver a rendir.', true, A);
}

// ── Link directo para el instructor (solo Escuela / D.G.I.I.) ─────────────────────────────────────────────────────

export async function generarTokenAula(fd: FormData) {
  const x = await contexto(fd, true);
  const token = randomBytes(18).toString('base64url');
  const { error } = await db().from('cursos').update({ aula_token: token, actualizado_at: new Date().toISOString() }).eq('id', x.id);
  if (error) return ir(x.base, errDb(error.message), false);
  await agregarHistorial(x.id, x.quien, `Aula virtual: ${x.c.aula_token ? 'nuevo' : 'generado el'} link para el instructor`, '');
  await registrar(x, 'aula virtual · link del instructor generado', `link ${token.slice(0, 6)}…`);
  refrescar(x.id);
  return ir(x.base, 'Link del instructor listo. Si ya existía uno, dejó de funcionar.');
}

export async function revocarTokenAula(fd: FormData) {
  const x = await contexto(fd, true);
  const { error } = await db().from('cursos').update({ aula_token: null, actualizado_at: new Date().toISOString() }).eq('id', x.id);
  if (error) return ir(x.base, errDb(error.message), false);
  await agregarHistorial(x.id, x.quien, 'Aula virtual: link del instructor anulado', '');
  await registrar(x, 'aula virtual · link del instructor anulado', x.id);
  refrescar(x.id);
  return ir(x.base, 'Link del instructor anulado: ya no se puede usar.');
}
