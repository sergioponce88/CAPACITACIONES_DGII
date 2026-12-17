'use server';

/**
 * Aula Virtual · acciones del cursante.
 * Igual que «Mis cursos»: se identifica con el DNI contra el padrón activo; el aula solo abre si la inscripción es suya, está
 * confirmada y el curso es Virtual o Semipresencial. Las respuestas correctas NUNCA viajan al navegador: el examen se corrige acá.
 */
import { revalidatePath } from 'next/cache';
import { apruebaNota, embedDe, ESTADOS_AULA, esVirtual, EXAMEN_REQUIERE_CLASES, linkMaterial, notaDesde, type VideoEmbed } from '@/lib/aula';
import { NOTA_APROBACION } from '@/lib/catalogos';
import { auditar, db } from '@/lib/datos';
import { limpiarDoc } from '@/lib/formato';

export type ModuloVista = {
  id: string; orden: number; titulo: string; descripcion: string | null;
  video: VideoEmbed | null; videoOriginal: string | null; material: { ver: string; descargar: string } | null; visto: boolean;
};
export type ExamenVista = {
  habilitado: boolean; totalPreguntas: number; puedeRendir: boolean; motivo: string;
  preguntas: { id: string; pregunta: string; opciones: string[] }[];
  intentos: number; nota: number | null; aprobado: boolean | null; recuperatorio: boolean;
};
export type RespuestaAula = { error: string } | { persona: string; curso: { nombre: string; escuela: string; modalidad: string }; modulos: ModuloVista[]; hechos: number; examen: ExamenVista };
export type ResultadoExamen = { ok: boolean; mensaje: string; nota?: number; aciertos?: number; total?: number; aprobado?: boolean };

type Acceso = { error: string } | { i: any; p: any; c: any };

/** Error técnico → mensaje claro para el cursante (si faltan las tablas, es porque falta correr el SQL 0015) */
const errDb = (m: string) => (/aula_|column|relation|schema cache/i.test(m)
  ? 'El aula virtual todavía no está habilitada en el sistema. Avisá a la D.G.I.I.'
  : 'No se pudo completar la operación. Probá de nuevo.');

/** DNI en el padrón activo + inscripción propia, confirmada y de un curso con aula */
async function acceso(inscripcionId: string, dni: string): Promise<Acceso> {
  const dn = limpiarDoc(dni);
  if (!dn) return { error: 'Ingresá tu DNI.' };
  const { data: activos } = await db().from('personal').select('*').eq('dni', dn).eq('activo', true);
  if (!activos?.length) return { error: 'No figurás en el padrón activo de la Policía de Tucumán. Consultá en tu dependencia o en la D.G.I.I.' };
  if (activos.length > 1) return { error: 'Tu DNI figura con más de una ficha activa. Consultá a tu dependencia o a la D.G.I.I.' };
  const { data: filas } = await db().from('personal').select('legajo').eq('dni', dn);
  const legajos = [...new Set(((filas ?? []) as any[]).map((x) => String(x.legajo)))];

  const { data: i, error } = await db().from('inscripciones')
    .select('id, legajo, estado, nota, curso_id, aula_intentos, aula_nota, aula_recuperatorio, aula_examen_at')
    .eq('id', String(inscripcionId ?? '')).maybeSingle();
  if (error) return { error: errDb(error.message) };
  if (!i || !legajos.includes(String((i as any).legajo))) return { error: 'No encontramos esa inscripción entre tus cursos.' };
  if (!ESTADOS_AULA.includes((i as any).estado)) return { error: 'Tu inscripción todavía no está confirmada: el aula se abre cuando la Escuela confirma tu lugar.' };

  const { data: c, error: eC } = await db().from('cursos').select('id, nombre, escuela, modalidad, aula_examen_habilitado').eq('id', (i as any).curso_id).maybeSingle();
  if (eC) return { error: errDb(eC.message) };
  if (!c || !esVirtual((c as any).modalidad)) return { error: 'Este curso no tiene aula virtual.' };
  return { i, p: activos[0], c };
}

/** Todo lo que necesita la pantalla del aula (sin las respuestas correctas) */
export async function abrirAula(inscripcionId: string, dni: string): Promise<RespuestaAula> {
  const a = await acceso(inscripcionId, dni);
  if ('error' in a) return a;
  const { i, p, c } = a;

  const { data: mods, error: eM } = await db().from('aula_modulos').select('id, orden, titulo, descripcion, video_url, material_url')
    .eq('curso_id', c.id).eq('activo', true).order('orden').order('creado_at');
  if (eM) return { error: errDb(eM.message) };
  const { data: prog } = await db().from('aula_progreso').select('modulo_id').eq('inscripcion_id', i.id);
  const vistos = new Set(((prog ?? []) as any[]).map((x) => String(x.modulo_id)));
  const modulos: ModuloVista[] = ((mods ?? []) as any[]).map((m) => ({
    id: String(m.id), orden: m.orden, titulo: m.titulo, descripcion: m.descripcion ?? null,
    video: embedDe(m.video_url), videoOriginal: m.video_url ?? null, material: linkMaterial(m.material_url), visto: vistos.has(String(m.id)),
  }));
  const hechos = modulos.filter((m) => m.visto).length;

  const { data: pr } = await db().from('aula_preguntas').select('id, pregunta, opciones').eq('curso_id', c.id).order('orden').order('creado_at');
  const todas = (pr ?? []) as any[];
  const intentos = Number(i.aula_intentos ?? 0);
  const nota: number | null = i.aula_nota != null ? Number(i.aula_nota) : intentos > 0 && i.nota != null ? Number(i.nota) : null;
  const habilitado = !!c.aula_examen_habilitado;
  let motivo = '';
  if (!habilitado) motivo = 'El examen final todavía no está habilitado. Cuando la Escuela lo habilite vas a poder rendirlo desde acá.';
  else if (!todas.length) motivo = 'El examen todavía no tiene preguntas cargadas.';
  else if (i.estado === 'APROBADO') motivo = 'Ya aprobaste el examen final.';
  else if (intentos > 0 && !i.aula_recuperatorio) motivo = 'Ya rendiste el examen. Si querés un recuperatorio, pedile a tu Escuela que lo habilite.';
  else if (EXAMEN_REQUIERE_CLASES && hechos < modulos.length) motivo = `Primero marcá todas las clases como vistas (te faltan ${modulos.length - hechos}).`;
  const puedeRendir = !motivo;
  return {
    persona: `${p.jerarquia ?? ''} ${p.apellido ?? ''}, ${p.nombre ?? ''}`.trim(),
    curso: { nombre: c.nombre, escuela: c.escuela, modalidad: c.modalidad },
    modulos, hechos,
    examen: {
      habilitado, totalPreguntas: todas.length, puedeRendir, motivo,
      preguntas: puedeRendir ? todas.map((q) => ({ id: String(q.id), pregunta: q.pregunta, opciones: (q.opciones ?? []) as string[] })) : [],
      intentos, nota, aprobado: nota != null ? apruebaNota(nota) : null, recuperatorio: !!i.aula_recuperatorio,
    },
  };
}

/** Marca (o desmarca) una clase como vista */
export async function marcarClase(inscripcionId: string, dni: string, moduloId: string, visto = true): Promise<{ ok: boolean; mensaje: string }> {
  const a = await acceso(inscripcionId, dni);
  if ('error' in a) return { ok: false, mensaje: a.error };
  const { data: m } = await db().from('aula_modulos').select('id').eq('id', String(moduloId ?? '')).eq('curso_id', a.c.id).eq('activo', true).maybeSingle();
  if (!m) return { ok: false, mensaje: 'No encontramos esa clase.' };
  const { error } = visto
    ? await db().from('aula_progreso').upsert({ inscripcion_id: a.i.id, modulo_id: (m as any).id }, { onConflict: 'inscripcion_id,modulo_id', ignoreDuplicates: true })
    : await db().from('aula_progreso').delete().eq('inscripcion_id', a.i.id).eq('modulo_id', (m as any).id);
  if (error) return { ok: false, mensaje: errDb(error.message) };
  revalidatePath(`/gestion/curso/${a.c.id}`);
  return { ok: true, mensaje: visto ? 'Clase marcada como vista.' : 'Clase desmarcada.' };
}

/** Corrige el examen en el servidor y guarda la nota oficial (1 a 10; aprueba con 6) */
export async function rendirExamen(inscripcionId: string, dni: string, respuestas: Record<string, number>): Promise<ResultadoExamen> {
  const a = await acceso(inscripcionId, dni);
  if ('error' in a) return { ok: false, mensaje: a.error };
  const { i, c } = a;
  const intentos = Number(i.aula_intentos ?? 0);
  if (!c.aula_examen_habilitado) return { ok: false, mensaje: 'El examen no está habilitado.' };
  if (i.estado === 'APROBADO') return { ok: false, mensaje: 'Ya aprobaste el examen final.' };
  if (intentos > 0 && !i.aula_recuperatorio) return { ok: false, mensaje: 'Ya rendiste el examen. Pedile a tu Escuela que habilite el recuperatorio.' };

  const { data: pr, error } = await db().from('aula_preguntas').select('id, respuesta_correcta, opciones').eq('curso_id', c.id).order('orden');
  if (error) return { ok: false, mensaje: errDb(error.message) };
  const preguntas = (pr ?? []) as any[];
  if (!preguntas.length) return { ok: false, mensaje: 'El examen todavía no tiene preguntas.' };
  if (EXAMEN_REQUIERE_CLASES) {
    const { count: total } = await db().from('aula_modulos').select('id', { count: 'exact', head: true }).eq('curso_id', c.id).eq('activo', true);
    const { count: hechos } = await db().from('aula_progreso').select('modulo_id', { count: 'exact', head: true }).eq('inscripcion_id', i.id);
    if ((hechos ?? 0) < (total ?? 0)) return { ok: false, mensaje: 'Primero marcá todas las clases como vistas.' };
  }
  const elegidas: Record<string, number> = {};
  for (const q of preguntas) {
    const r = Number(respuestas?.[String(q.id)]);
    if (!Number.isInteger(r) || r < 0 || r >= (q.opciones ?? []).length) return { ok: false, mensaje: 'Contestá todas las preguntas antes de enviar el examen.' };
    elegidas[String(q.id)] = r;
  }
  const aciertos = preguntas.filter((q) => elegidas[String(q.id)] === q.respuesta_correcta).length;
  const nota = notaDesde(aciertos, preguntas.length);
  const aprobado = apruebaNota(nota);
  const ahora = new Date().toISOString();

  // Guarda solo si nadie rindió en el mismo instante (doble clic / dos pestañas): el contador de intentos actúa de candado
  const { data: upd, error: eUp } = await db().from('inscripciones').update({
    nota, estado: aprobado ? 'APROBADO' : 'DESAPROBADO', aula_nota: nota, aula_intentos: intentos + 1, aula_examen_at: ahora,
    aula_recuperatorio: false, aula_respuestas: elegidas, actualizado_at: ahora,
  }).eq('id', i.id).eq('aula_intentos', intentos).select('id');
  if (eUp) return { ok: false, mensaje: errDb(eUp.message) };
  if (!upd?.length) return { ok: false, mensaje: 'Tu examen ya había sido enviado. Actualizá la pantalla para ver tu resultado.' };

  await auditar(`legajo ${i.legajo}`, 'aula virtual · examen rendido', `${c.nombre} · nota ${nota} (${aciertos}/${preguntas.length}) · ${aprobado ? 'aprobado' : 'desaprobado'} · intento ${intentos + 1}`, {
    entidad: 'inscripcion', entidad_id: String(i.id), datos: { curso_id: c.id, legajo: i.legajo, nota, aciertos, total: preguntas.length, aprobado, intento: intentos + 1 },
  });
  revalidatePath(`/gestion/curso/${c.id}`);
  return {
    ok: true, nota, aciertos, total: preguntas.length, aprobado,
    mensaje: aprobado ? `¡Aprobaste! Tu nota oficial es ${nota}.` : `Tu nota es ${nota}: se aprueba con ${NOTA_APROBACION} o más. Pedile a tu Escuela el recuperatorio.`,
  };
}
