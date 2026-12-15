'use server';

import { revalidatePath } from 'next/cache';
import { usuarioDelLink } from '@/lib/acreditacion';
import { CAMPOS_CURSO, type Curso, EN_CARTELERA, GRUPOS_POR_PUBLICO, JERARQUIAS, type Publico } from '@/lib/catalogos';
import { auditar, db } from '@/lib/datos';
import { hoyISO, limpiarDoc } from '@/lib/formato';
import { type LinkCarga, refToken, tokenValido, vaDirectoADGII, vigente } from '@/lib/links';
import { enviarEmail, linkWhatsapp, mensajes } from '@/lib/notif';
import { resolverTipo } from '@/lib/tipos';
import { aceptaExternos, ESTADOS_EXT, FUERZAS_EXTERNAS } from '@/lib/externos';
import { etiquetaCartelera, fichaCompleta, puedeInscribirse } from '@/lib/validar';
import { fechaHoraAR, fueraDePlazo, limiteDesdeInput } from '@/lib/notificacion-oficial';

/** El DNI es el identificador permanente: el legajo / N° de cargo cambia con los ascensos y ya no se exige (el parámetro se conserva por compatibilidad) */
export async function inscribirse(cursoId: string, _legajo: string, dni: string) {
  const v = await validarPadron(dni);
  if ('error' in v) return { ok: false, mensaje: v.error };
  const p = v.p;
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

// ── Inscripción pública completa: datos de contacto y destino actual ──────────────────────────────────────────────
// Policía de Tucumán: el efectivo se identifica SOLO con su DNI. Los datos oficiales salen del padrón («personal»).
// `legajo` es opcional (N° de cargo actual, para actualizarlo si ascendió); celular y email vacíos conservan los del padrón.
export type DatosInscripcion = { legajo?: string; dni: string; celular: string; email: string };
export type PrevioAlta = { jerarquia: string; apellido: string; nombre: string; dependencia: string };
export type ConsultaEfectivo =
  | { estado: 'faltan' | 'error'; mensaje: string }
  | { estado: 'noPadron'; mensaje: string; previo?: PrevioAlta }
  | { estado: 'encontrado'; mensaje: string; datos: { jerarquia: string; apellido: string; nombre: string; dependencia: string; legajo: string; celularRegistrado: string; emailRegistrado: string } };

const MSG_NO_PADRON = 'No figurás en el padrón activo de la Policía de Tucumán. Solicitá tu carga a tu dependencia o a la D.G.I.I.';

const MSG_ALTA_RECHAZADA = 'Tu solicitud de alta en el padrón no fue aprobada. Consultá en tu dependencia o en la D.G.I.I.';
const MSG_ALTA_GENERICO = 'No pudimos registrar tu solicitud con esos datos. Comunicate con tu dependencia o con la D.G.I.I.';

const sinTildes = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
const texto = (v: unknown, max = 80) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const emailValido = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);

type Validacion = { p: any } | { error: string };

/** Contacto registrado, enmascarado: el DNI es el único dato que se pide, así que el celular y el email completos no se devuelven al navegador */
const mascaraCelular = (c: unknown) => { const d = String(c ?? '').replace(/\D/g, ''); return d.length >= 8 ? `••••${d.slice(-3)}` : ''; };
const mascaraEmail = (e: unknown) => { const t = String(e ?? '').trim(); return emailValido(t) ? `${t.slice(0, 1)}•••${t.slice(t.indexOf('@'))}` : ''; };

/**
 * Blindaje del padrón: el efectivo DEBE existir en «personal» en estado activo. Se busca SOLO por DNI (identificador permanente):
 * el legajo / N° de cargo cambia con cada ascenso y la base puede estar desactualizada, así que nunca bloquea.
 *  - Un registro activo con ese DNI -> válido.
 *  - Ninguno (no figura o está inactivo) o más de uno -> bloqueado.
 */
async function validarPadron(dniIn: string): Promise<Validacion> {
  const dn = limpiarDoc(dniIn);
  if (!dn) return { error: 'Ingresá tu DNI.' };
  const { data } = await db().from('personal').select('*').eq('dni', dn).eq('activo', true);
  const activos = (data ?? []) as any[];
  if (!activos.length) return { error: MSG_NO_PADRON };
  if (activos.length > 1) return { error: 'Tu DNI figura con más de una ficha activa. Consultá a tu dependencia o a la D.G.I.I.' };
  return { p: activos[0] };
}

/** Consulta rápida por DNI: valida contra el padrón y devuelve la ficha oficial (solo lectura) y el legajo registrado (editable) */
export async function consultarEfectivo(dni: string): Promise<ConsultaEfectivo> {
  const v = await validarPadron(dni);
  if ('error' in v) {
    if (!limpiarDoc(dni)) return { estado: 'faltan', mensaje: v.error };
    if (v.error !== MSG_NO_PADRON) return { estado: 'error', mensaje: v.error };
    // No figura activo: puede tener un alta provisoria propia pendiente (o rechazada). Con otro caso, ofrece pedir el alta.
    const { data: alta } = await db().from('personal').select('*').eq('dni', limpiarDoc(dni)).maybeSingle();
    const a = (alta ?? null) as any;
    const origen = String(a?.origen ?? '').toLowerCase();
    if (a && origen === 'autoinscripcion_rechazada') return { estado: 'error', mensaje: MSG_ALTA_RECHAZADA };
    if (a && origen === 'autoinscripcion_pendiente' && a.verificado === false) {
      return { estado: 'noPadron', mensaje: v.error, previo: { jerarquia: a.jerarquia ?? '', apellido: a.apellido ?? '', nombre: a.nombre ?? '', dependencia: a.dependencia ?? '' } };
    }
    return { estado: 'noPadron', mensaje: v.error };
  }
  const d = v.p;
  return {
    estado: 'encontrado', mensaje: 'Datos validados con el padrón por tu DNI. Revisá tu legajo, WhatsApp y email antes de inscribirte.',
    datos: {
      jerarquia: d.jerarquia ?? '', apellido: d.apellido ?? '', nombre: d.nombre ?? '', dependencia: d.dependencia ?? '', legajo: String(d.legajo ?? ''),
      celularRegistrado: mascaraCelular(d.celular), emailRegistrado: mascaraEmail(d.email),
    },
  };
}

/**
 * Inscripción de la Policía de Tucumán (flujo validado con el padrón). NO da de alta a nadie en «personal».
 *  - El efectivo debe figurar activo en el padrón: se identifica SOLO por DNI.
 *  - Jerarquía, apellido, nombre y dependencia salen del padrón y no se pueden modificar desde acá.
 *  - Editables: WhatsApp, email (vacíos = se conservan los del padrón) y el legajo / N° de cargo actual (opcional).
 *    Una diferencia o un problema al actualizar el legajo NUNCA bloquea la inscripción.
 */
export async function inscribirseCompleto(cursoId: string, d: DatosInscripcion) {
  const dni = limpiarDoc(d.dni), legajoNuevo = limpiarDoc(d.legajo ?? '');
  const v = await validarPadron(dni);
  if ('error' in v) return { ok: false, mensaje: v.error };
  const ex = v.p;
  const celular = String(d.celular ?? '').replace(/\D/g, '') || String(ex.celular ?? '').replace(/\D/g, '');
  const email = texto(d.email, 120).toLowerCase() || String(ex.email ?? '').trim().toLowerCase();
  if (celular.length < 8 || celular.length > 15) return { ok: false, mensaje: 'El WhatsApp debe tener entre 8 y 15 dígitos (con código de área, sin 0 ni 15).' };
  if (!emailValido(email)) return { ok: false, mensaje: 'El email no es válido.' };
  const legajoPrevio = String(ex.legajo);
  let legajo = legajoPrevio;
  const dependencia = String(ex.dependencia ?? '');

  const { data: c } = await db().from('cursos').select('*').eq('id', cursoId).maybeSingle();
  if (!c) return { ok: false, mensaje: 'El curso no existe.' };
  // Se controla si puede inscribirse y si ya está anotado ANTES de escribir nada en la base
  const p = { ...ex, celular, email } as any;
  const motivo = puedeInscribirse(c as Curso, p, hoyISO());
  if (motivo) return { ok: false, mensaje: motivo };
  const { data: ya } = await db().from('inscripciones').select('id').eq('curso_id', cursoId).eq('legajo', legajoPrevio).maybeSingle();
  if (ya) return { ok: false, mensaje: 'Ya figurás inscripto en este curso.' };

  // Solo se tocan legajo (si lo cambió), WhatsApp y email. Ningún problema con el legajo frena la inscripción: se avisa y se sigue.
  const ahora = new Date().toISOString();
  const notas: string[] = [];
  let legajoActualizado = false;
  if (legajoNuevo && legajoNuevo !== legajoPrevio) {
    const { data: ocupado } = await db().from('personal').select('legajo').eq('legajo', legajoNuevo).maybeSingle();
    if (ocupado) {
      notas.push(`El legajo ${legajoNuevo} ya figura en otra ficha del padrón, así que no lo actualizamos; consultá en tu dependencia o en la D.G.I.I.`);
    } else {
      const { error } = await db().from('personal').update({ legajo: legajoNuevo, actualizado: ahora }).eq('legajo', legajoPrevio).eq('dni', dni);
      if (error) notas.push('No pudimos actualizar tu legajo en este momento; avisá a tu dependencia o a la D.G.I.I.');
      else {
        legajo = legajoNuevo;
        legajoActualizado = true;
        await auditar(`DNI ${dni}`, 'personal · legajo actualizado por el efectivo', `legajo: ${legajoPrevio} → ${legajoNuevo}`,
          { entidad: 'personal', entidad_id: legajoNuevo, datos: { dni, legajo_anterior: legajoPrevio, legajo_nuevo: legajoNuevo } });
      }
    }
  }
  const cambios: Record<string, string> = {};
  if (String(ex.celular ?? '').replace(/\D/g, '') !== celular) cambios.celular = celular;
  if (String(ex.email ?? '').toLowerCase() !== email) cambios.email = email;
  if (Object.keys(cambios).length) {
    const { error } = await db().from('personal').update({ ...cambios, actualizado: ahora }).eq('legajo', legajo).eq('dni', dni);
    if (error) notas.push('No pudimos guardar tus datos de contacto en el padrón; la inscripción sí quedó registrada.');
    else await auditar(`legajo ${legajo}`, 'personal · contacto actualizado por autoinscripción', Object.keys(cambios).map((k) => `${k}: actualizado`).join(' · '),
      { entidad: 'personal', entidad_id: legajo, datos: { dni } });
  }

  const { error: eIns } = await db().from('inscripciones').insert({ curso_id: cursoId, legajo, via: 'AUTO', estado: 'SOLICITADA', usuario: `autoinscripción ${legajo}` });
  if (eIns) return { ok: false, mensaje: eIns.message.includes('duplicate') ? 'Ya figurás inscripto en este curso.' : eIns.message };
  await auditar(`legajo ${legajo}`, 'autoinscripción', `${c.nombre}`);

  // Aviso al jefe de la dependencia del padrón: link de WhatsApp para que lo mande el propio efectivo, y email si está configurado
  const { data: dep } = await db().from('dependencias').select('*').eq('nombre', dependencia).maybeSingle();
  const aviso = mensajes.avalJefe(c as Curso, p);
  let wa = '';
  if (dep?.whatsapp) {
    wa = linkWhatsapp(dep.whatsapp, aviso);
    await db().from('notificaciones').insert({ curso_id: cursoId, legajo, canal: 'WhatsApp', destino: dep.whatsapp, asunto: 'Pedido de aval', mensaje: aviso, estado: 'link generado', usuario: 'cartelera' });
  }
  if (dep?.email) {
    const r = await enviarEmail(dep.email, `Pedido de aval: ${c.nombre}`, aviso);
    await db().from('notificaciones').insert({ curso_id: cursoId, legajo, canal: 'Email', destino: dep.email, asunto: 'Pedido de aval', mensaje: aviso, estado: r.ok ? 'enviado' : r.detalle, usuario: 'cartelera' });
  }
  revalidatePath('/');
  const extra = [
    legajoActualizado ? `Actualizamos tu legajo (${legajoPrevio} → ${legajo}) sin perder tu historial.` : Object.keys(cambios).length ? 'Actualizamos tus datos de contacto.' : '',
    ...notas,
  ].filter(Boolean).map((x) => ` ${x}`).join('');
  return { ok: true, mensaje: `Listo, ${p.jerarquia ?? ''} ${p.apellido}. Tu solicitud quedó registrada: falta el aval de tu jefe y la confirmación de la escuela.${extra}`, wa };
}

/**
 * Inscripción directa desde «Mis cursos»: solo con el DNI, usando el WhatsApp y el email que ya figuran en el padrón.
 * Si falta alguno, no inscribe y manda a la página del curso, donde se completan.
 */
export async function inscribirseDirecto(cursoId: string, dni: string): Promise<{ ok: boolean; mensaje: string; wa?: string; faltaContacto?: boolean }> {
  const v = await validarPadron(dni);
  if ('error' in v) return { ok: false, mensaje: v.error };
  const cel = String(v.p.celular ?? '').replace(/\D/g, '');
  if (cel.length < 8 || cel.length > 15 || !emailValido(String(v.p.email ?? '').trim())) {
    return { ok: false, faltaContacto: true, mensaje: 'Para inscribirte necesitamos tu WhatsApp y tu email: completalos desde la página del curso.' };
  }
  return inscribirseCompleto(cursoId, { dni, celular: '', email: '' });
}

// ── Alta provisoria: efectivo de la Policía de Tucumán que todavía no está cargado en el padrón ──────────────────────────────────────
// Se guarda en «personal» como INACTIVO, verificado = false y origen = 'autoinscripcion_pendiente' (no entra al padrón activo ni pasa el
// blindaje de inscripción hasta que D.G.I.I. / la escuela / el jefe verifiquen su identidad). Su inscripción queda en
// PENDIENTE_PADRON: no ocupa cupo ni genera pedido de aval hasta ser verificada.
export type DatosAlta = { legajo?: string; dni: string; jerarquia: string; apellido: string; nombre: string; dependencia: string; celular: string; email: string };

/** Nombres de dependencias para elegir la dependencia actual en el pedido de alta */
export async function dependenciasParaAlta(): Promise<string[]> {
  const { data } = await db().from('dependencias').select('nombre, tipo, activa').eq('activa', true).order('nombre');
  return ((data ?? []) as any[]).filter((d) => d.tipo !== 'externo').map((d) => String(d.nombre));
}

export async function solicitarAltaProvisoria(cursoId: string, d: DatosAlta) {
  const dni = limpiarDoc(d.dni);
  const jerarquia = texto(d.jerarquia, 60), apellido = texto(d.apellido), nombre = texto(d.nombre), dependencia = texto(d.dependencia, 120);
  const celular = String(d.celular ?? '').replace(/\D/g, ''), email = texto(d.email, 120).toLowerCase();
  const faltan: string[] = [];
  if (dni.length < 6) faltan.push('DNI');
  if (!Object.keys(JERARQUIAS).includes(jerarquia)) faltan.push('jerarquía');
  if (apellido.length < 2) faltan.push('apellido');
  if (nombre.length < 2) faltan.push('nombre');
  if (!dependencia) faltan.push('dependencia actual');
  if (faltan.length) return { ok: false, mensaje: `Completá los datos obligatorios: ${faltan.join(', ')}.` };
  if (celular.length < 8 || celular.length > 15) return { ok: false, mensaje: 'El WhatsApp debe tener entre 8 y 15 dígitos (con código de área, sin 0 ni 15).' };
  if (!emailValido(email)) return { ok: false, mensaje: 'El email no es válido.' };

  // 1) Debe seguir sin figurar en el padrón activo (si figura, usa el flujo validado)
  const v = await validarPadron(dni);
  if (!('error' in v)) return { ok: false, mensaje: 'Ya figurás en el padrón activo: usá «Validar con el padrón» para inscribirte.' };
  if (v.error !== MSG_NO_PADRON) return { ok: false, mensaje: MSG_ALTA_GENERICO };

  // 2) No puede haber otra ficha con ese DNI (en ningún estado), salvo su propia solicitud pendiente. Mensaje genérico: no revela qué dato choca.
  const { data: porDni } = await db().from('personal').select('legajo, dni, origen, verificado').eq('dni', dni);
  const filasDni = (porDni ?? []) as any[];
  const propia = filasDni.length === 1 && String(filasDni[0].origen ?? '').toLowerCase() === 'autoinscripcion_pendiente' && filasDni[0].verificado === false;
  if (filasDni.length && !propia) return { ok: false, mensaje: MSG_ALTA_GENERICO };
  // El legajo es opcional: la ficha se identifica por DNI. Si no lo informa (o no lo tiene), el DNI hace de legajo interno hasta que lo actualice.
  const legajo = propia ? String(filasDni[0].legajo) : (limpiarDoc(d.legajo ?? '') || dni);
  if (!propia) {
    const { data: porLegajo } = await db().from('personal').select('legajo').eq('legajo', legajo).limit(1);
    if (porLegajo?.length) return { ok: false, mensaje: MSG_ALTA_GENERICO };
  }

  // 3) Curso: abierto, voluntario y apto para esta jerarquía (se controla antes de escribir nada)
  const { data: c } = await db().from('cursos').select('*').eq('id', cursoId).maybeSingle();
  if (!c) return { ok: false, mensaje: 'El curso no existe.' };
  const e = etiquetaCartelera(c as Curso, hoyISO());
  if (c.caracter !== 'Voluntario' || !EN_CARTELERA.includes(c.estado) || !e.abierta) return { ok: false, mensaje: 'La inscripción a este curso no está abierta.' };
  const motivo = puedeInscribirse(c as Curso, { legajo, dni, jerarquia, apellido, nombre, dependencia, celular, email, activo: true } as any, hoyISO());
  if (motivo) return { ok: false, mensaje: motivo };
  const { data: ya } = await db().from('inscripciones').select('id').eq('curso_id', cursoId).eq('legajo', legajo).maybeSingle();
  if (ya) return { ok: false, mensaje: 'Ya figurás inscripto en este curso.' };

  // 4) Alta provisoria (o actualización de contacto si ya la había pedido) + inscripción pendiente de verificación
  const ahora = new Date().toISOString();
  const falloSql = (m: string) => /origen|verificado|estado_check|check constraint/i.test(m)
    ? 'Falta ejecutar en Supabase el SQL supabase/0011_chat_interno.sql (alta provisoria). Avisá a la D.G.I.I.' : m;
  if (propia) {
    await db().from('personal').update({ celular, email, actualizado: ahora }).eq('legajo', legajo);
  } else {
    const { error } = await db().from('personal').insert({
      legajo, dni, jerarquia, apellido, nombre, dependencia, celular, email,
      activo: false, verificado: false, origen: 'autoinscripcion_pendiente', actualizado: ahora,
    });
    if (error) return { ok: false, mensaje: `No se pudo registrar la solicitud: ${falloSql(error.message)}` };
  }
  const { error: eIns } = await db().from('inscripciones').insert({ curso_id: cursoId, legajo, via: 'AUTO', estado: 'PENDIENTE_PADRON', usuario: `autoinscripción provisoria ${legajo}` });
  if (eIns) {
    if (!propia) await db().from('personal').delete().eq('legajo', legajo).eq('origen', 'autoinscripcion_pendiente');
    return { ok: false, mensaje: eIns.message.includes('duplicate') ? 'Ya figurás inscripto en este curso.' : `No se pudo registrar la inscripción: ${falloSql(eIns.message)}` };
  }
  await auditar(`legajo ${legajo}`, 'alta provisoria · solicitud', `${jerarquia} ${apellido}, ${nombre} · DNI ${dni} · ${dependencia} · ${c.nombre}`, {
    entidad: 'personal', entidad_id: legajo, datos: { dni, dependencia, curso_id: cursoId, curso: c.nombre, reutiliza_alta: propia },
  });
  revalidatePath('/gestion/personal');
  revalidatePath(`/gestion/curso/${cursoId}`);
  return {
    ok: true,
    mensaje: `Recibimos tu pedido, ${jerarquia} ${apellido}. Quedaste pre-inscripto de forma provisoria: la D.G.I.I. o tu escuela verificará tu identidad antes de confirmar tu cupo, que por ahora no está asegurado.`,
  };
}

/** Mis cursos de quien pidió un alta provisoria: solo sus pre-inscripciones; no habilita nuevas inscripciones hasta ser verificado */
async function consultaProvisoria(dni: string): Promise<RespuestaMisCursos | null> {
  const { data: alta } = await db().from('personal').select('*').eq('dni', dni).maybeSingle();
  const a = (alta ?? null) as any;
  if (!a) return null;
  const legajo = String(a.legajo);
  const origen = String(a.origen ?? '').toLowerCase();
  if (origen === 'autoinscripcion_rechazada') return { error: MSG_ALTA_RECHAZADA };
  if (origen !== 'autoinscripcion_pendiente' || a.verificado !== false) return null;
  const { data } = await db().from('inscripciones')
    .select('id, legajo, estado, nota, motivo, curso_id, curso:cursos(id, nombre, fecha_inicio, fecha_fin, horario, lugar, escuela, modalidad)')
    .eq('legajo', legajo).order('creado_at', { ascending: false });
  return { provisoria: true, persona: `${a.jerarquia ?? ''} ${a.apellido ?? ''}, ${a.nombre ?? ''}`.trim(), dependencia: a.dependencia ?? '', lista: (data ?? []) as any[], abiertos: [] };
}

/**
 * Notificación obligatoria por promoción: el efectivo designado en un curso obligatorio confirma desde «Mis cursos» que se dio por notificado.
 * Se valida solo con el DNI (igual que la consulta) y se registra la fecha y hora exactas; una vez notificado no se vuelve a sobrescribir.
 * El tercer parámetro (legajo) se conserva por compatibilidad y se ignora.
 */
export type ContactoNotificacion = { celular: string; email: string; confirmaRegistrados: boolean; aceptaLeyenda: boolean };

export async function confirmarNotificacion(inscripcionId: string, dni: string, _legajo = '', contacto?: ContactoNotificacion): Promise<{ ok: boolean; mensaje: string; notificado_at?: string }> {
  const dn = limpiarDoc(dni);
  const v = await validarPadron(dn);
  if ('error' in v) return { ok: false, mensaje: v.error };
  const ex = v.p;
  // Fórmula reglamentaria: antes de notificarse debe leer la advertencia y confirmar o completar su celular particular y su correo (Gmail)
  if (!contacto?.aceptaLeyenda) return { ok: false, mensaje: 'Para notificarte tenés que declarar que leíste la advertencia de carácter obligatorio.' };
  const celTipeado = String(contacto.celular ?? '').replace(/\D/g, '');
  const emailTipeado = texto(contacto.email, 120).toLowerCase();
  const celRegistrado = String(ex.celular ?? '').replace(/\D/g, '');
  const emailRegistrado = String(ex.email ?? '').trim().toLowerCase();
  const celular = celTipeado || (contacto.confirmaRegistrados ? celRegistrado : '');
  const email = emailTipeado || (contacto.confirmaRegistrados ? emailRegistrado : '');
  if (celular.length < 8 || celular.length > 15) return { ok: false, mensaje: 'Ingresá tu celular particular (8 a 15 dígitos, con código de área, sin 0 ni 15), o confirmá el que ya figura registrado.' };
  if (!emailValido(email)) return { ok: false, mensaje: 'Ingresá tu correo Gmail particular, o confirmá el que ya figura registrado.' };
  const { data: filas } = await db().from('personal').select('legajo').eq('dni', dn);
  const legajos = [...new Set(((filas ?? []) as any[]).map((x) => String(x.legajo)))];

  const { data: i, error } = await db().from('inscripciones')
    .select('id, legajo, estado, via, notificado_at, curso_id, curso:cursos(id, nombre, caracter, promociones, fecha_limite_notificacion)')
    .eq('id', String(inscripcionId ?? '')).maybeSingle();
  if (error) return { ok: false, mensaje: /notificado_at|fecha_limite/i.test(error.message) ? 'La notificación obligatoria todavía no está habilitada en el sistema. Avisá a la D.G.I.I.' : 'No se pudo registrar tu notificación. Probá de nuevo.' };
  const ins = i as any;
  if (!ins || !legajos.includes(String(ins.legajo))) return { ok: false, mensaje: 'No encontramos esa notificación entre tus cursos.' };
  if (ins.curso?.caracter !== 'Obligatorio') return { ok: false, mensaje: 'Este curso no requiere notificación obligatoria.' };
  if (['BAJA', 'RECHAZADA', 'PENDIENTE_PADRON'].includes(ins.estado)) return { ok: false, mensaje: 'Esta inscripción no admite notificación.' };
  if (ins.notificado_at) return { ok: true, mensaje: 'Ya estabas notificado de este curso.', notificado_at: ins.notificado_at };

  // 1) Datos de contacto en el padrón (solo si cambiaron). Si no se pueden guardar, no se registra la notificación: el contacto es parte de la fórmula.
  const ahora = new Date().toISOString();
  const cambiosContacto: Record<string, string> = {};
  if (celular !== celRegistrado) cambiosContacto.celular = celular;
  if (email !== emailRegistrado) cambiosContacto.email = email;
  if (Object.keys(cambiosContacto).length) {
    const { error: eC } = await db().from('personal').update({ ...cambiosContacto, actualizado: ahora }).eq('legajo', String(ex.legajo)).eq('dni', dn);
    if (eC) return { ok: false, mensaje: 'No pudimos guardar tus datos de contacto. Probá de nuevo en unos minutos.' };
  }
  // 2) Fecha y hora exactas de la notificación
  const { data: upd, error: eUpd } = await db().from('inscripciones')
    .update({ notificado_at: ahora, notificado_via: 'MIS_CURSOS', actualizado_at: ahora })
    .eq('id', ins.id).is('notificado_at', null).select('id');
  if (eUpd) return { ok: false, mensaje: 'No se pudo registrar tu notificación. Probá de nuevo.' };
  if (!upd?.length) return { ok: true, mensaje: 'Ya estabas notificado de este curso.' }; // otra pestaña lo registró en el mismo instante

  // Límite con hora (SQL 0013); si no existe todavía, se usa la fecha (hasta las 23:59)
  const { data: lim, error: eLim } = await db().from('cursos').select('fecha_limite_notificacion_at').eq('id', ins.curso_id).maybeSingle();
  const limiteAt: string | null = (!eLim && (lim as any)?.fecha_limite_notificacion_at) || (ins.curso?.fecha_limite_notificacion ? limiteDesdeInput(`${ins.curso.fecha_limite_notificacion}T23:59`) : null);
  const limite = limiteAt ? fechaHoraAR(limiteAt) : null;
  const fuera = fueraDePlazo(ahora, limiteAt);
  await auditar(`legajo ${ins.legajo}`, 'notificación obligatoria · notificado', `${ins.curso?.nombre ?? ins.curso_id} · ${fechaHoraAR(ahora)}${limite ? ` · límite ${limite}` : ''}${fuera ? ' · FUERA DE TÉRMINO' : ''}${Object.keys(cambiosContacto).length ? ` · contacto actualizado (${Object.keys(cambiosContacto).join(', ')})` : ' · contacto confirmado'}`, {
    entidad: 'inscripcion', entidad_id: String(ins.id),
    datos: { dni: dn, legajo: ins.legajo, curso_id: ins.curso_id, curso: ins.curso?.nombre, promociones: ins.curso?.promociones ?? null, notificado_at: ahora, fecha_limite_at: limiteAt, fuera_de_termino: fuera, contacto_actualizado: Object.keys(cambiosContacto), via: 'MIS_CURSOS' },
  });
  if (Object.keys(cambiosContacto).length) {
    await auditar(`legajo ${ins.legajo}`, 'personal · contacto actualizado en notificación obligatoria', Object.keys(cambiosContacto).map((k) => `${k}: actualizado`).join(' · '), { entidad: 'personal', entidad_id: String(ins.legajo), datos: { dni: dn, curso_id: ins.curso_id } });
  }
  revalidatePath(`/gestion/curso/${ins.curso_id}`);
  return { ok: true, mensaje: 'Quedaste notificado. Registramos la fecha y hora de tu notificación.', notificado_at: ahora };
}

export type CursoAbierto = { id: string; nombre: string; fecha_inicio: string; fecha_fin: string; escuela: string; lugar: string | null; modalidad: string | null };
/** Datos del padrón que se muestran en la fórmula de notificación (contacto enmascarado: solo se devuelve DNI-validado) */
export type PerfilNotificacion = { jerarquia: string; apellido: string; nombre: string; legajo: string; dni: string; dependencia: string; celularRegistrado: string; emailRegistrado: string };
export type RespuestaMisCursos =
  | { error: string }
  | { externa?: false; provisoria?: boolean; persona: string; dependencia: string; lista: any[]; abiertos: CursoAbierto[]; perfil?: PerfilNotificacion }
  | { externa: true; provisoria?: false; persona: string; dependencia: string; lista: any[]; abiertos: CursoAbierto[] };

/**
 * Mis cursos.
 *  - canal «policia»: exige estar en el padrón activo y se identifica SOLO con el DNI (ver validarPadron); el parámetro `legajo` ya no se usa.
 *    No modifica nada. Devuelve además los cursos abiertos para inscribirse.
 *  - canal «externo»: consulta por DNI las solicitudes de otras fuerzas (sin mostrar datos personales, solo curso, fuerza y estado).
 */
export async function misCursos(dni: string, _legajo = '', canal: 'policia' | 'externo' = 'policia'): Promise<RespuestaMisCursos> {
  const dn = limpiarDoc(dni);
  if (!dn) return { error: 'Ingresá tu DNI.' };

  if (canal === 'externo') {
    const { data, error } = await db().from('inscripciones_externas')
      .select('id, estado, motivo, fuerza_origen, detalle_fuerza, curso:cursos(id, nombre, fecha_inicio, fecha_fin, horario, lugar, escuela, modalidad)')
      .eq('dni', dn).order('creado_at', { ascending: false });
    if (error) return { error: 'No se pudo consultar en este momento. Probá de nuevo más tarde.' };
    if (!data?.length) return { error: 'No encontramos solicitudes de inscripción de otras fuerzas con ese DNI.' };
    const f = data[0] as any;
    return { externa: true, persona: [f.fuerza_origen, f.detalle_fuerza].filter(Boolean).join(' · '), dependencia: '', lista: data as any[], abiertos: [] };
  }

  const v = await validarPadron(dn);
  if ('error' in v) {
    // ¿Alta provisoria propia pendiente de verificación (o rechazada)? Solo se muestra lo que pidió; no se habilita nada más.
    const prov = v.error === MSG_NO_PADRON ? await consultaProvisoria(dn) : null;
    return prov ?? { error: v.error };
  }
  const p = v.p;
  const { data: filas } = await db().from('personal').select('legajo').eq('dni', dn);
  const legajos = [...new Set(((filas ?? []) as any[]).map((x) => String(x.legajo)))];
  // Con los SQL 0012 / 0013 trae los datos de la fórmula de notificación obligatoria; si todavía no se corrieron, usa la consulta anterior
  const CURSO = 'id, nombre, fecha_inicio, fecha_fin, horario, lugar, escuela, organiza, modalidad';
  const ORDEN = { ascending: false };
  const completa: any = await db().from('inscripciones')
    .select(`id, legajo, estado, nota, motivo, curso_id, via, notificado_at, curso:cursos(${CURSO}, caracter, tipo, promociones, fecha_limite_notificacion, fecha_limite_notificacion_at, notif_uniforme, notif_examen, notif_observaciones)`)
    .in('legajo', legajos).order('creado_at', ORDEN);
  const conNotif: any = completa.error
    ? await db().from('inscripciones')
      .select(`id, legajo, estado, nota, motivo, curso_id, via, notificado_at, curso:cursos(${CURSO}, caracter, tipo, promociones, fecha_limite_notificacion)`)
      .in('legajo', legajos).order('creado_at', ORDEN)
    : completa;
  const { data } = conNotif.error
    ? await db().from('inscripciones').select(`id, legajo, estado, nota, motivo, curso_id, curso:cursos(id, nombre, fecha_inicio, fecha_fin, horario, lugar, escuela, modalidad)`).in('legajo', legajos).order('creado_at', ORDEN)
    : conNotif;
  const lista = (data ?? []) as any[];

  // Cursos con inscripción abierta a los que este efectivo puede anotarse (y todavía no está anotado)
  const anotados = new Set(lista.map((i) => String(i.curso_id)));
  const hoy = hoyISO();
  const { data: cs } = await db().from('cursos').select('*').in('estado', [...EN_CARTELERA]).eq('caracter', 'Voluntario');
  const abiertos = ((cs ?? []) as any[])
    .filter((c) => etiquetaCartelera(c as Curso, hoy).abierta && !anotados.has(String(c.id)) && !puedeInscribirse(c as Curso, p, hoy))
    .sort((a, b) => String(a.fecha_inicio).localeCompare(String(b.fecha_inicio)))
    .slice(0, 20)
    .map((c) => ({ id: String(c.id), nombre: c.nombre, fecha_inicio: c.fecha_inicio, fecha_fin: c.fecha_fin, escuela: c.escuela, lugar: c.lugar ?? null, modalidad: c.modalidad ?? null }));
  const perfil: PerfilNotificacion = {
    jerarquia: p.jerarquia ?? '', apellido: p.apellido ?? '', nombre: p.nombre ?? '', legajo: String(p.legajo ?? ''), dni: dn, dependencia: p.dependencia ?? '',
    celularRegistrado: mascaraCelular(p.celular), emailRegistrado: mascaraEmail(p.email),
  };
  return { persona: `${p.jerarquia ?? ''} ${p.apellido}, ${p.nombre ?? ''}`.trim(), dependencia: p.dependencia ?? '', lista, abiertos, perfil };
}

// ── Canal especial: Servicio Penitenciario de Tucumán y otras fuerzas ──────────────────────────────────────────────────────
// No se crea ninguna ficha en «personal»: la solicitud queda en «inscripciones_externas» como PENDIENTE_VALIDACION
// hasta que la Escuela o la D.G.I.I. la apruebe manualmente. No ocupa cupo hasta ser confirmada.
export type DatosExterno = {
  fuerza: string; detalle: string; dni: string; credencial: string; jerarquia: string; apellido: string; nombre: string;
  unidad: string; celular: string; email: string;
};

export async function inscribirExterno(cursoId: string, d: DatosExterno) {
  const fuerza = FUERZAS_EXTERNAS.find((f) => sinTildes(f.valor) === sinTildes(String(d.fuerza ?? '')));
  if (!fuerza) return { ok: false, mensaje: 'Elegí tu fuerza de pertenencia.' };
  const detalle = texto(d.detalle, 80), dni = limpiarDoc(d.dni), credencial = texto(d.credencial, 40);
  const jerarquia = texto(d.jerarquia, 60), apellido = texto(d.apellido), nombre = texto(d.nombre), unidad = texto(d.unidad, 120);
  const celular = String(d.celular ?? '').replace(/\D/g, ''), email = texto(d.email, 120).toLowerCase();
  const faltan: string[] = [];
  if (fuerza.pideDetalle && detalle.length < 3) faltan.push(fuerza.valor === 'Fuerza Federal' ? 'qué fuerza federal' : 'de qué provincia');
  if (dni.length < 6) faltan.push('DNI');
  if (!credencial) faltan.push('credencial / legajo institucional');
  if (!jerarquia) faltan.push('jerarquía');
  if (apellido.length < 2) faltan.push('apellido');
  if (nombre.length < 2) faltan.push('nombre');
  if (!unidad) faltan.push('unidad / destino');
  if (faltan.length) return { ok: false, mensaje: `Completá los datos obligatorios: ${faltan.join(', ')}.` };
  if (celular.length < 8 || celular.length > 15) return { ok: false, mensaje: 'El WhatsApp debe tener entre 8 y 15 dígitos (con código de área, sin 0 ni 15).' };
  if (!emailValido(email)) return { ok: false, mensaje: 'El email no es válido.' };

  const { data: c } = await db().from('cursos').select('*').eq('id', cursoId).maybeSingle();
  if (!c) return { ok: false, mensaje: 'El curso no existe.' };
  const e = etiquetaCartelera(c as Curso, hoyISO());
  if (c.caracter !== 'Voluntario' || !EN_CARTELERA.includes(c.estado) || !e.abierta) return { ok: false, mensaje: 'La inscripción a este curso no está abierta.' };
  if (!aceptaExternos((c as any).destinatarios)) return { ok: false, mensaje: 'Este curso no está habilitado para personal de otras fuerzas.' };

  // Quien figura en el padrón de la Policía de Tucumán debe usar el flujo validado (evita saltear el control declarando otra fuerza)
  const { data: enPadron } = await db().from('personal').select('legajo').eq('dni', dni).limit(1);
  if (enPadron?.length) return { ok: false, mensaje: 'Ese DNI figura en el padrón de la Policía de Tucumán: inscribite con la opción «Policía de Tucumán».' };

  const { error } = await db().from('inscripciones_externas').insert({
    curso_id: cursoId, fuerza_origen: fuerza.valor, detalle_fuerza: detalle || null, dni, legajo_institucional: credencial,
    jerarquia, apellido, nombre, unidad_destino: unidad, celular, email, estado: 'PENDIENTE_VALIDACION',
  });
  if (error) {
    if (/duplicate|unique/i.test(error.message)) return { ok: false, mensaje: 'Ya hay una solicitud tuya para este curso. Podés ver su estado en «Mis cursos».' };
    if (/inscripciones_externas/i.test(error.message)) return { ok: false, mensaje: 'El canal de otras fuerzas todavía no está habilitado en el sistema. Avisá a la D.G.I.I.' };
    return { ok: false, mensaje: `No se pudo registrar la solicitud: ${error.message}` };
  }
  await auditar(`externo ${fuerza.valor} DNI ${dni}`, 'inscripción externa · solicitud', `${c.nombre} · ${apellido}, ${nombre} · ${[fuerza.valor, detalle].filter(Boolean).join(' · ')} · ${ESTADOS_EXT.PENDIENTE_VALIDACION.texto}`,
    { entidad: 'inscripcion_externa', entidad_id: cursoId, datos: { dni, fuerza: fuerza.valor, detalle, curso: c.nombre } });
  revalidatePath('/');
  revalidatePath(`/gestion/curso/${cursoId}`);
  return { ok: true, mensaje: `Recibimos tu solicitud, ${jerarquia} ${apellido}. Quedó en estado «${ESTADOS_EXT.PENDIENTE_VALIDACION.texto}»: la Escuela o la D.G.I.I. la revisa y, si corresponde, te confirma el cupo. Podés consultar el estado en «Mis cursos» con tu DNI.` };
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
