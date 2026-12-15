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

// ── Inscripción pública completa: datos de contacto y destino actual ──────────────────────────────────────────────
export type DatosInscripcion = {
  legajo: string; dni: string; jerarquia: string; apellido: string; nombre: string; dependencia: string; celular: string; email: string;
};
export type ConsultaEfectivo =
  | { estado: 'faltan'; mensaje: string }
  | { estado: 'nuevo'; mensaje: string }
  | { estado: 'dni'; mensaje: string }
  | { estado: 'inactivo'; mensaje: string }
  | { estado: 'encontrado'; mensaje: string; datos: { jerarquia: string; apellido: string; nombre: string; dependencia: string; celular: string; email: string } };

const sinTildes = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
const texto = (v: unknown, max = 80) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const emailValido = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);

/** Consulta rápida: solo devuelve datos si legajo y DNI coinciden (para autocompletar el formulario) */
export async function consultarEfectivo(legajo: string, dni: string): Promise<ConsultaEfectivo> {
  const lg = limpiarDoc(legajo), dn = limpiarDoc(dni);
  if (!lg || !dn) return { estado: 'faltan', mensaje: 'Ingresá tu legajo y tu DNI.' };
  let { data } = await db().from('personal').select('*').eq('legajo', lg).maybeSingle();
  if (!data) {
    // El legajo cambia con cada ascenso, el DNI no: si el DNI ya está cargado con otro legajo, es el mismo efectivo
    const { data: porDni } = await db().from('personal').select('*').eq('dni', dn).order('activo', { ascending: false }).limit(1);
    const previo = porDni?.[0];
    if (previo) {
      if (!previo.activo) return { estado: 'inactivo', mensaje: 'Tu DNI figura inactivo. Consultá en tu dependencia.' };
      return {
        estado: 'encontrado', mensaje: `Encontramos tus datos por DNI (figuraba el legajo ${previo.legajo}). Al inscribirte actualizamos tu legajo al nuevo número; verificá tu jerarquía y el resto de los datos.`,
        datos: {
          jerarquia: previo.jerarquia ?? '', apellido: previo.apellido ?? '', nombre: previo.nombre ?? '',
          dependencia: previo.dependencia ?? '', celular: previo.celular ?? '', email: previo.email ?? '',
        },
      };
    }
    return { estado: 'nuevo', mensaje: 'Tu legajo todavía no está en el sistema. Completá tus datos: quedarás registrado al inscribirte.' };
  }
  if (limpiarDoc(data.dni) !== dn) return { estado: 'dni', mensaje: 'El legajo existe pero el DNI no coincide. Revisá ambos números; si son correctos, consultá en tu dependencia.' };
  if (!data.activo) return { estado: 'inactivo', mensaje: 'Tu legajo figura inactivo. Consultá en tu dependencia.' };
  return {
    estado: 'encontrado', mensaje: 'Encontramos tus datos. Verificá que estén al día (dependencia, WhatsApp y email) antes de inscribirte.',
    datos: {
      jerarquia: data.jerarquia ?? '', apellido: data.apellido ?? '', nombre: data.nombre ?? '',
      dependencia: data.dependencia ?? '', celular: data.celular ?? '', email: data.email ?? '',
    },
  };
}

/**
 * Inscripción con datos completos. Valida legajo + DNI, y al confirmar deja al efectivo cargado/actualizado en «personal»:
 *  - si no estaba: se da de alta como autoinscripto (sin verificar) en la dependencia que indicó;
 *  - si estaba: se actualizan dependencia, WhatsApp y email, y se completan los datos de identidad que faltaban.
 * Así el jefe de la dependencia lo ve en su personal y la escuela puede notificarlo por WhatsApp/Email.
 */
export async function inscribirseCompleto(cursoId: string, d: DatosInscripcion) {
  const legajo = limpiarDoc(d.legajo), dni = limpiarDoc(d.dni);
  const jerarquia = texto(d.jerarquia, 60), apellido = texto(d.apellido), nombre = texto(d.nombre);
  const celular = String(d.celular ?? '').replace(/\D/g, ''), email = texto(d.email, 120).toLowerCase();
  const faltan: string[] = [];
  if (!legajo) faltan.push('legajo');
  if (!dni) faltan.push('DNI');
  if (!jerarquia) faltan.push('jerarquía');
  if (apellido.length < 2) faltan.push('apellido');
  if (nombre.length < 2) faltan.push('nombre');
  if (!texto(d.dependencia)) faltan.push('dependencia');
  if (faltan.length) return { ok: false, mensaje: `Completá los datos obligatorios: ${faltan.join(', ')}.` };
  if (celular.length < 8 || celular.length > 15) return { ok: false, mensaje: 'El WhatsApp debe tener entre 8 y 15 dígitos (con código de área, sin 0 ni 15).' };
  if (!emailValido(email)) return { ok: false, mensaje: 'El email no es válido.' };

  // La dependencia debe ser una del catálogo (así la ve el jefe en su personal), salvo que sea la que ya tenía cargada
  const { data: deps } = await db().from('dependencias').select('nombre').eq('activa', true);
  const catalogo = ((deps ?? []) as any[]).map((x) => String(x.nombre));
  let { data: ex } = await db().from('personal').select('*').eq('legajo', legajo).maybeSingle();
  // Ascenso: el DNI ya existe con un legajo anterior. Se reutiliza esa misma ficha y se actualiza el legajo (sin duplicar)
  let legajoPrevio = legajo;
  if (!ex) {
    const { data: porDni } = await db().from('personal').select('*').eq('dni', dni).order('activo', { ascending: false }).limit(1);
    if (porDni?.length) { ex = porDni[0]; legajoPrevio = String(ex.legajo); }
  }
  const ascenso = !!ex && legajoPrevio !== legajo;
  const pedida = sinTildes(String(d.dependencia));
  const dependencia = catalogo.find((n) => sinTildes(n) === pedida) ?? (ex && sinTildes(String(ex.dependencia ?? '')) === pedida ? String(ex.dependencia) : '');
  if (!dependencia) return { ok: false, mensaje: 'Elegí tu dependencia de la lista (escribila y seleccioná la opción que aparece).' };

  if (ex) {
    if (limpiarDoc(ex.dni) !== dni) return { ok: false, mensaje: 'Legajo y DNI no coinciden. Revisá ambos números; si son correctos, consultá en tu dependencia.' };
    if (!ex.activo) return { ok: false, mensaje: 'Tu legajo figura inactivo. Consultá en tu dependencia.' };
  }

  const { data: c } = await db().from('cursos').select('*').eq('id', cursoId).maybeSingle();
  if (!c) return { ok: false, mensaje: 'El curso no existe.' };
  // Se arma cómo quedaría el efectivo y se controla si puede inscribirse ANTES de escribir nada en la base
  const p = {
    ...(ex ?? {}), legajo, dni, activo: true, dependencia, celular, email,
    jerarquia: ex?.jerarquia || jerarquia, apellido: ex?.apellido || apellido, nombre: ex?.nombre || nombre,
  } as any;
  const motivo = puedeInscribirse(c as Curso, p, hoyISO());
  if (motivo) return { ok: false, mensaje: motivo };

  // Alta o actualización en «personal»
  const ahora = new Date().toISOString();
  let alta = false;
  const cambios: Record<string, string> = {};
  if (!ex) {
    const fila = { legajo, dni, jerarquia, apellido, nombre, dependencia, celular, email, activo: true, actualizado: ahora };
    let { error } = await db().from('personal').insert({ ...fila, origen: 'AUTOINSCRIPCION', verificado: false });
    if (error) ({ error } = await db().from('personal').insert(fila)); // aún sin las columnas de origen/verificación
    if (error) return { ok: false, mensaje: `No se pudo registrar tus datos: ${error.message}` };
    alta = true;
    await auditar(`legajo ${legajo}`, 'personal · alta por autoinscripción', `${apellido}, ${nombre} · ${dependencia}`, { entidad: 'personal', entidad_id: legajo });
  } else {
    if (ascenso) cambios.legajo = legajo;
    if (ascenso && jerarquia && sinTildes(String(ex.jerarquia ?? '')) !== sinTildes(jerarquia)) cambios.jerarquia = jerarquia;
    if (sinTildes(String(ex.dependencia ?? '')) !== sinTildes(dependencia)) cambios.dependencia = dependencia;
    if (String(ex.celular ?? '').replace(/\D/g, '') !== celular) cambios.celular = celular;
    if (String(ex.email ?? '').toLowerCase() !== email) cambios.email = email;
    if (!ex.jerarquia && !cambios.jerarquia) cambios.jerarquia = jerarquia;
    if (!ex.apellido) cambios.apellido = apellido;
    if (!ex.nombre) cambios.nombre = nombre;
    if (Object.keys(cambios).length) {
      const { error } = await db().from('personal').update({ ...cambios, actualizado: ahora }).eq('legajo', legajoPrevio);
      if (error) return { ok: false, mensaje: `No se pudieron actualizar tus datos${ascenso ? ' (cambio de legajo por ascenso)' : ''}: ${error.message}` };
      await auditar(`legajo ${legajo}`, ascenso ? 'personal · legajo actualizado por ascenso' : 'personal · datos actualizados por autoinscripción',
        Object.keys(cambios).map((k) => `${k}: ${k === 'dependencia' ? `${ex.dependencia ?? '—'} → ${dependencia}` : k === 'legajo' ? `${legajoPrevio} → ${legajo}` : 'actualizado'}`).join(' · '), { entidad: 'personal', entidad_id: legajo, datos: { dni, legajo_anterior: legajoPrevio, legajo_nuevo: legajo } });
    }
  }

  const { error: eIns } = await db().from('inscripciones').insert({ curso_id: cursoId, legajo, via: 'AUTO', estado: 'SOLICITADA', usuario: `autoinscripción ${legajo}` });
  if (eIns) return { ok: false, mensaje: eIns.message.includes('duplicate') ? 'Ya figurás inscripto en este curso.' : eIns.message };
  await auditar(`legajo ${legajo}`, 'autoinscripción', `${c.nombre}`);

  // Aviso al jefe de la dependencia ACTUAL: link de WhatsApp para que lo mande el propio efectivo, y email si está configurado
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
  const extra = alta ? ' Te registramos en el sistema: tu jefe de dependencia ya puede verte en su personal.' : ascenso ? ` Actualizamos tu legajo (${legajoPrevio} → ${legajo}) sin perder tu historial.` : Object.keys(cambios).length ? ' Actualizamos tus datos de contacto/destino.' : '';
  return { ok: true, mensaje: `Listo, ${p.jerarquia ?? ''} ${p.apellido}. Tu solicitud quedó registrada: falta el aval de tu jefe y la confirmación de la escuela.${extra}`, wa };
}

/** Consulta solo por DNI (el legajo cambia con los ascensos): reúne las inscripciones de todos los legajos que haya tenido ese DNI */
export async function misCursos(dni: string, _legajoObsoleto?: string) {
  const dn = limpiarDoc(dni);
  if (!dn) return { error: 'Ingresá tu DNI.' };
  const { data: filas } = await db().from('personal').select('*').eq('dni', dn).order('activo', { ascending: false });
  const personas = (filas ?? []) as any[];
  if (!personas.length) return { error: 'No encontramos ese DNI en el sistema. Revisá el número; si es correcto, consultá en tu dependencia.' };
  const p = personas[0];
  const legajos = [...new Set(personas.map((x) => String(x.legajo)))];
  const { data } = await db().from('inscripciones')
    .select('id, legajo, estado, nota, motivo, curso:cursos(id, nombre, fecha_inicio, fecha_fin, horario, lugar, escuela, modalidad)')
    .in('legajo', legajos).order('creado_at', { ascending: false });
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
