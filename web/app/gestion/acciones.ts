'use server';

import { randomBytes } from 'crypto';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { CAMPOS_CURSO, cicloActual, type Curso, DGII, EDITABLES, emisoraPorSigla, ESTADOS_CURSO, NOTA_APROBACION, OCUPAN_CUPO, PUBLICOS } from '@/lib/catalogos';
import { agregarHistorial, auditar, curso, db, puedeGestionar, sesion } from '@/lib/datos';
import { hoyISO, mensajeError, sumarDias } from '@/lib/formato';
import { gruposDe } from '@/lib/catalogos';
import { type LinkCarga, mensajeLinkCarga, refToken, tokenValido } from '@/lib/links';
import { enviarEmail, mensajes } from '@/lib/notif';
import { resolverTipo } from '@/lib/tipos';
import { LIMPIAR_RESOLUCION, lineaResolucion, resolucionDe } from '@/lib/resolucion';
import { diaAR, fechaHoraAR, limiteDesdeInput, parsearDnis } from '@/lib/notificacion-oficial';
import { fichaCompleta } from '@/lib/validar';

const t = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
const quien = (s: Awaited<ReturnType<typeof sesion>>) => `${s.grado} ${s.apellido} (${s.legajo})`.trim();
const volver = (ruta: string, msg: string, ok = true): never =>
  redirect(`${ruta}${ruta.includes('?') ? '&' : '?'}${ok ? 'ok' : 'error'}=${encodeURIComponent(msg)}`);

// ── Cursos ────────────────────────────────────────────────────────────
const CAMPOS = CAMPOS_CURSO;

export async function guardarCurso(id: string | null, datos: Curso, enviar: boolean) {
  const s = await sesion();
  const fila: Record<string, any> = {};
  CAMPOS.forEach((k) => { const v = (datos as any)[k]; fila[k] = v === '' ? null : v; });
  fila.docentes = (datos.docentes ?? []).filter((d) => d.nombre?.trim());
  if (fila.caracter !== 'Voluntario') { fila.inscripcion_desde = null; fila.inscripcion_hasta = null; }
  // Tipo de capacitación: si es nuevo («+ Otro tipo») queda registrado para todos los próximos formularios, sin duplicar
  const rt = await resolverTipo(fila.tipo, quien(s));
  if (!rt.ok) return { ok: false, error: rt.error ?? 'El tipo de capacitación no es válido.' };
  fila.tipo = rt.tipo || null;
  if (rt.nuevo) await auditar(quien(s), 'tipo de capacitación · alta', rt.tipo, { entidad: 'tipo_capacitacion', datos: { nombre: rt.tipo, origen: 'formulario' } });
  if (enviar) {
    const { errores } = fichaCompleta(fila as Curso);
    if (errores.length) return { ok: false, error: errores.join(' ') };
  } else if (String(fila.nombre ?? '').trim().length < 3) return { ok: false, error: 'Poné al menos el nombre del curso para guardar el borrador.' };

  if (id) {
    const actual = await curso(id);
    if (!actual) return { ok: false, error: 'El curso no existe.' };
    const propio = [actual.propone, actual.escuela].includes(s.mia);
    // Corrección de una propuesta OBSERVADA por quien la cargó (referente de la Escuela/Unidad, aunque también tenga rol D.G.I.I.):
    // al guardar se reenvía sí o sí, para que deje de figurar como «observación pendiente».
    const corrige = String(actual.estado ?? '').trim().toUpperCase() === 'OBSERVADO' && propio;
    if (!s.esGestion && !(propio && (EDITABLES.includes(actual.estado) || corrige))) return { ok: false, error: 'No puede modificar este curso en su estado actual.' };
    if (corrige && !enviar) {
      const { errores } = fichaCompleta(fila as Curso);
      if (errores.length) return { ok: false, error: errores.join(' ') };
    }
    const enviarEf = enviar || corrige;
    // Una Unidad que cargó por el link de una escuela vuelve a elevar a esa escuela (aval previo), no directo a D.G.I.I.
    const viaEscuela = !!(actual as any).invitacion_token && actual.escuela !== DGII && actual.escuela !== actual.propone && s.mia === actual.propone;
    const estado = !corrige && s.esGestion && !EDITABLES.includes(actual.estado) ? actual.estado : enviarEf ? (viaEscuela ? 'RECIBIDO' : 'ENVIADO') : actual.estado === 'RECIBIDO' ? 'RECIBIDO' : 'BORRADOR';
    const { error } = await db().from('cursos').update({ ...fila, propone: actual.propone, escuela: actual.escuela, estado, ...(corrige ? { observaciones: '' } : {}), actualizado_at: new Date().toISOString() }).eq('id', id);
    if (error) return { ok: false, error: mensajeError(error) };
    await agregarHistorial(id, quien(s), corrige ? `Corrección enviada por ${quien(s)} (${ESTADOS_CURSO[estado].texto})` : enviarEf ? `Enviado (${ESTADOS_CURSO[estado].texto})` : 'Ficha actualizada');
    revalidatePath(`/gestion/curso/${id}`);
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
/** Roles que deciden por D.G.I.I.: «dgii» y «admin» (Administrador · D.G.I.I.), además de lo que ya marque esGestion */
const decideDGII = (s: Awaited<ReturnType<typeof sesion>>) => !!s.esGestion || ['dgii', 'admin'].includes(String((s as any).rol ?? '').toLowerCase());

/** Variante para botones con formAction.bind(null, estado): no depende de que el navegador mande name/value del botón */
export async function cambiarEstadoA(estado: string, form: FormData) {
  form.set('estado', estado);
  return cambiarEstado(form);
}

export async function cambiarEstado(form: FormData) {
  const s = await sesion();
  const id = t(form, 'id'), nuevo = t(form, 'estado').toUpperCase(), comentario = t(form, 'comentario');
  const ruta = t(form, 'volver') || `/gestion/curso/${id}`;
  const c = await curso(id);
  if (!c) volver(ruta, 'El curso no existe.', false);
  const actual = String(c!.estado ?? '').trim().toUpperCase();
  const escuelaRevisa = actual === 'RECIBIDO' && c!.escuela === s.mia && ['ENVIADO', 'OBSERVADO'].includes(nuevo);
  if (!(decideDGII(s) && DGII_PASA[actual]?.includes(nuevo)) && !escuelaRevisa) {
    volver(ruta, `No puede hacer ese cambio de estado (${actual || '—'} → ${nuevo || 'sin estado'}).`, false);
  }
  if (PIDEN_MOTIVO.includes(nuevo) && !comentario) volver(ruta, 'Escribí el motivo u observación.', false);
  if (['APROBADO', 'PUBLICADO'].includes(nuevo) && fichaCompleta(c!).errores.length) volver(ruta, 'La ficha tiene datos incompletos: observala para que la corrijan.', false);
  // Destino al aprobar (ENVIADO → APROBADO) o al publicar (APROBADO → PUBLICADO): Cartelera Pública y/o Calendario Anual (Plan Anual)
  // Si el formulario no trae el selector (otros botones de aprobación), se aprueba y se reserva en el calendario anual sin publicar
  const traeDestino = form.has('dest_visible');
  const destCart = traeDestino && form.get('dest_cartelera') === 'on';
  const destPlan = traeDestino ? form.get('dest_plan') === 'on' : true;
  const ahora = new Date().toISOString();
  let final = nuevo;
  const destino: Record<string, any> = {};
  if (decideDGII(s) && actual === 'ENVIADO' && nuevo === 'APROBADO') {
    if (!destCart && !destPlan) volver(ruta, 'Elegí al menos un destino: Cursos disponibles y/o Calendario Anual del Plan Anual.', false);
    if (destCart) final = 'PUBLICADO';
    destino.en_plan_anual = destPlan;
    destino.plan_anual_at = destPlan ? ahora : null;
    destino.destino_publicacion = destCart && destPlan ? 'AMBOS' : destCart ? 'CARTELERA' : 'PLAN_ANUAL';
  } else if (decideDGII(s) && actual === 'APROBADO' && nuevo === 'PUBLICADO' && form.has('dest_plan_visible')) {
    destino.en_plan_anual = destPlan;
    destino.plan_anual_at = destPlan ? ahora : null;
    destino.destino_publicacion = destPlan ? 'AMBOS' : 'CARTELERA';
  }
  const cambios: Record<string, any> = { estado: final, actualizado_at: ahora };
  if (PIDEN_MOTIVO.includes(nuevo)) cambios.observaciones = comentario;
  let { error } = await db().from('cursos').update({ ...cambios, ...destino }).eq('id', id);
  let aviso = '';
  if (error && Object.keys(destino).length) {
    // Aún no se corrió el SQL de destino: se cambia el estado igual y se avisa
    ({ error } = await db().from('cursos').update(cambios).eq('id', id));
    aviso = ' Falta ejecutar en Supabase el SQL de destino de publicación (columnas en_plan_anual / destino_publicacion).';
  }
  if (error) volver(ruta, mensajeError(error), false);
  const detalleDestino = destino.destino_publicacion
    ? ` · destino: ${[destino.destino_publicacion !== 'PLAN_ANUAL' ? 'Cursos disponibles' : '', destino.en_plan_anual ? `Calendario Anual ${c!.ciclo}` : ''].filter(Boolean).join(' + ')}`
    : '';
  // El comentario queda en el historial (visible para la escuela/referente) y en «observaciones» para que lo corrija y reenvíe
  await agregarHistorial(id, quien(s), `Estado → ${ESTADOS_CURSO[final].texto}${detalleDestino}`, comentario);
  await auditar(quien(s), 'estado', `${id} → ${final}${detalleDestino} ${comentario}`);
  // Un curso aprobado que vuelve a observación pierde su resolución: se corrige la ficha y se vuelve a aprobar y registrar (queda asentado)
  const resPrevia = nuevo === 'OBSERVADO' ? resolucionDe(c) : null;
  if (resPrevia) {
    const { error: eRes } = await db().from('cursos').update({ ...LIMPIAR_RESOLUCION, actualizado_at: new Date().toISOString() }).eq('id', id);
    if (!eRes) {
      await agregarHistorial(id, quien(s), `Resolución dejada sin efecto por observación: ${lineaResolucion(resPrevia)}`, 'Se vuelve a habilitar el papel cuando se apruebe de nuevo y se registre la resolución.');
      await auditar(quien(s), 'resolución · baja por observación', `${id} ${c!.nombre} · ${resPrevia.nombre}`, { entidad: 'curso', entidad_id: id, datos: { nombre: resPrevia.nombre, numero: resPrevia.numero, anio: resPrevia.anio, archivo: resPrevia.archivo, motivo: comentario } });
    }
  }
  revalidatePath('/gestion'); revalidatePath('/gestion/plan'); revalidatePath('/calendario'); revalidatePath('/');
  volver(ruta, `Curso: ${ESTADOS_CURSO[final].texto}${detalleDestino}.${aviso}`);
}

/** D.G.I.I. suma o quita un curso aprobado del Calendario Anual (Gran Propuesta del Plan Anual) sin cambiar su estado */
export async function guardarDestinoPlan(form: FormData) {
  const s = await sesion();
  const id = t(form, 'id');
  const ruta = t(form, 'volver') || `/gestion/curso/${id}`;
  const c = await curso(id);
  if (!c) return volver(ruta, 'El curso no existe.', false);
  if (!decideDGII(s)) return volver(ruta, 'Solo D.G.I.I. define el destino del curso.', false);
  const estado = String(c.estado ?? '').trim().toUpperCase();
  if (!['APROBADO', 'PUBLICADO', 'EN_CURSO', 'FINALIZADO'].includes(estado)) return volver(ruta, 'Solo los cursos aprobados pueden integrarse al calendario anual.', false);
  const plan = form.get('dest_plan') === 'on';
  const enCartelera = ['PUBLICADO', 'EN_CURSO', 'FINALIZADO'].includes(estado);
  if (!plan && !enCartelera) return volver(ruta, 'Un curso aprobado sin publicar necesita al menos un destino: publicalo en cursos disponibles o dejalo en el calendario anual.', false);
  const { error } = await db().from('cursos').update({
    en_plan_anual: plan, plan_anual_at: plan ? new Date().toISOString() : null,
    destino_publicacion: plan ? (enCartelera ? 'AMBOS' : 'PLAN_ANUAL') : 'CARTELERA', actualizado_at: new Date().toISOString(),
  }).eq('id', id);
  if (error) return volver(ruta, `${mensajeError(error)} · ¿Ejecutaste el SQL de destino de publicación en Supabase?`, false);
  await agregarHistorial(id, quien(s), plan ? `Incorporado al Calendario Anual ${c.ciclo}` : `Quitado del Calendario Anual ${c.ciclo}`);
  await auditar(quien(s), 'destino plan anual', `${id} ${plan ? 'incorporado' : 'quitado'}`);
  revalidatePath(`/gestion/curso/${id}`); revalidatePath('/gestion/plan'); revalidatePath('/calendario');
  return volver(ruta, plan ? `Incorporado al Calendario Anual ${c.ciclo}.` : `Quitado del Calendario Anual ${c.ciclo}.`);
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
// (Plan Anual de Capacitación: links por Escuela, Instituto o Unidad Especial, con ciclo, vencimiento, referente y trazabilidad)
const RUTA_LINKS = '/gestion/propuestas?ver=links';
const rutaCiclo = (ciclo?: number | string | null) => (ciclo ? `${RUTA_LINKS}&ciclo=${ciclo}` : RUTA_LINKS);
const fechaValida = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

/** Link que el usuario puede administrar: D.G.I.I. todos; una escuela, solo los que revisa ella */
async function linkPropio(s: Awaited<ReturnType<typeof sesion>>, token: string) {
  if (!tokenValido(token)) return null;
  const { data } = await db().from('invitaciones').select('*').eq('token', token).maybeSingle();
  const l = data as LinkCarga | null;
  if (!l || (!s.esGestion && l.escuela !== s.mia)) return null;
  return l;
}

/**
 * Circuito jerárquico de emisión:
 *  - D.G.I.I. genera links únicamente para Escuelas e Institutos.
 *  - Las Unidades Especiales reciben su link de una escuela emisora (E.S.P., E.Sy.A., C.I.T.T.U., Pollitos Azules),
 *    que fija el público (Oficiales / Suboficiales / Ambos) y avala lo que carguen antes de elevarlo a D.G.I.I.
 */
export async function crearLinkCarga(form: FormData) {
  const s = await sesion();
  const emisora = s.rol === 'escuela' ? emisoraPorSigla(s.dependencia?.sigla) : null;
  if (!s.esGestion && !emisora) {
    return volver(RUTA_LINKS, 'Solo la D.G.I.I. y las escuelas emisoras (E.S.P., E.Sy.A., C.I.T.T.U. y Pollitos Azules) generan links de carga.', false);
  }
  const anio = Number(hoyISO().slice(0, 4));
  const ciclo = Number(t(form, 'ciclo')) || cicloActual();
  const ruta = rutaCiclo(ciclo);
  if (!Number.isInteger(ciclo) || ciclo < anio || ciclo > anio + 2) return volver(ruta, `El ciclo debe estar entre ${anio} y ${anio + 2}.`, false);

  // Destino: siempre una dependencia del catálogo (no se aceptan nombres escritos a mano)
  const { data: dep } = await db().from('dependencias').select('*').eq('id', Number(t(form, 'destino')) || 0).eq('activa', true).maybeSingle();
  if (!dep) return volver(ruta, s.esGestion ? 'Elegí la Escuela o Instituto que recibe el link.' : 'Elegí la Unidad Especial que recibe el link.', false);
  const destino: string = dep.nombre;
  const tipo: string = dep.tipo;

  let escuela: string, escuela_emisora: string, publico: string | null = null;
  if (s.esGestion) {
    // D.G.I.I. -> Escuela / Instituto: sus cursos llegan directo a D.G.I.I.
    if (tipo !== 'escuela') {
      return volver(ruta, 'La D.G.I.I. genera links solo para Escuelas e Institutos. Las Unidades Especiales reciben su link de la escuela que corresponda (E.S.P., E.Sy.A., C.I.T.T.U. o Pollitos Azules).', false);
    }
    escuela = destino;
    escuela_emisora = DGII;
  } else {
    // Escuela emisora -> Unidad Especial: la escuela avala antes de elevar a D.G.I.I.
    if (tipo !== 'unidad') return volver(ruta, 'Las escuelas generan links solo para Unidades Especiales.', false);
    escuela = s.mia;
    escuela_emisora = s.mia;
    publico = emisora!.publico ?? t(form, 'publico');
    if (!(PUBLICOS as string[]).includes(publico)) return volver(ruta, 'Indicá si la capacitación es para Oficiales, Suboficiales o Ambos.', false);
  }

  const hoy = hoyISO();
  const vence = t(form, 'vence');
  if (!fechaValida(vence) || vence < hoy) return volver(ruta, 'La fecha límite debe ser hoy o una fecha posterior.', false);
  if (vence > sumarDias(hoy, 365)) return volver(ruta, 'La fecha límite no puede superar un año.', false);

  const referente_nombre = t(form, 'referente_nombre').slice(0, 200);
  if (referente_nombre.length < 3) return volver(ruta, 'Indicá el encargado o referente que va a cargar los cursos.', false);

  const { count: previos } = await db().from('invitaciones').select('token', { count: 'exact', head: true })
    .eq('ciclo', ciclo).eq('destino', destino).eq('escuela_emisora', escuela_emisora).eq('estado', 'ACTIVO').gte('vence', hoy);

  const token = randomBytes(18).toString('base64url');
  const fila = {
    token, ciclo, destino, tipo_destino: tipo, dependencia_id: dep.id, escuela, escuela_emisora, publico, vence, estado: 'ACTIVO',
    referente_grado: t(form, 'referente_grado').slice(0, 80) || null,
    referente_nombre,
    referente_cargo: t(form, 'referente_cargo').slice(0, 120) || null,
    whatsapp: t(form, 'whatsapp') || dep.whatsapp || null,
    email: t(form, 'email') || dep.email || null,
    creado_por: quien(s),
  };
  const { error } = await db().from('invitaciones').insert(fila);
  if (error) return volver(ruta, mensajeError(error), false);
  await auditar(quien(s), 'link de carga · alta', `${destino} → ${escuela} · ciclo ${ciclo} · vence ${vence}`, {
    entidad: 'link_carga', entidad_id: refToken(token),
    datos: { ciclo, destino, tipo, escuela, emisora: escuela_emisora, publico, vence, referente: referente_nombre, cargo: fila.referente_cargo },
  });
  revalidatePath('/gestion/propuestas');
  const aviso = previos ? `&error=${encodeURIComponent(`Atención: ${destino} ya tenía ${previos} link(s) activo(s) para ${ciclo}. Cerrá los que no correspondan.`)}` : '';
  redirect(`${ruta}&nuevo=${token}&ok=${encodeURIComponent('Link generado. Copiá el mensaje y envialo por WhatsApp.')}${aviso}`);
}

export async function cerrarLinkCarga(form: FormData) {
  const s = await sesion();
  const l = await linkPropio(s, t(form, 'token'));
  if (!l) return volver(RUTA_LINKS, 'No puede cerrar ese link.', false);
  const ruta = rutaCiclo(l.ciclo);
  if (l.estado === 'CERRADO') return volver(ruta, 'El link ya estaba cerrado.', false);
  const motivo = t(form, 'motivo').slice(0, 300) || 'Cierre manual';
  const { error } = await db().from('invitaciones')
    .update({ estado: 'CERRADO', cerrado_por: quien(s), cerrado_at: new Date().toISOString(), motivo_cierre: motivo, actualizado_at: new Date().toISOString() })
    .eq('token', l.token);
  if (error) return volver(ruta, mensajeError(error), false);
  await auditar(quien(s), 'link de carga · cierre', `${l.destino} · ciclo ${l.ciclo} · ${motivo}`, {
    entidad: 'link_carga', entidad_id: refToken(l.token), datos: { motivo, cursos: l.usos },
  });
  revalidatePath('/gestion/propuestas');
  volver(ruta, `Link de ${l.destino} cerrado: ya no admite cargas.`);
}

/** Reabre un link cerrado o vencido con una nueva fecha límite (o prorroga uno activo) */
export async function reabrirLinkCarga(form: FormData) {
  const s = await sesion();
  const l = await linkPropio(s, t(form, 'token'));
  if (!l) return volver(RUTA_LINKS, 'No puede reabrir ese link.', false);
  const ruta = rutaCiclo(l.ciclo);
  const hoy = hoyISO();
  const vence = t(form, 'vence');
  if (!fechaValida(vence) || vence < hoy) return volver(ruta, 'La nueva fecha límite debe ser hoy o posterior.', false);
  if (vence > sumarDias(hoy, 365)) return volver(ruta, 'La fecha límite no puede superar un año.', false);
  const { error } = await db().from('invitaciones').update({ estado: 'ACTIVO', vence, actualizado_at: new Date().toISOString() }).eq('token', l.token);
  if (error) return volver(ruta, mensajeError(error), false);
  await auditar(quien(s), l.estado === 'CERRADO' ? 'link de carga · reapertura' : 'link de carga · prórroga',
    `${l.destino} · ciclo ${l.ciclo} · vence ${l.vence} → ${vence}`, { entidad: 'link_carga', entidad_id: refToken(l.token), datos: { antes: l.vence, ahora: vence } });
  revalidatePath('/gestion/propuestas');
  volver(ruta, `Link de ${l.destino} activo hasta el ${vence.split('-').reverse().join('/')}. Avisá la nueva fecha al referente.`);
}

/** Deja constancia de que el mensaje del link se copió o se abrió en WhatsApp/email (lo llama el botón) */
export async function registrarEnvioLink(token: string, canal: string) {
  const s = await sesion();
  const l = await linkPropio(s, token);
  if (!l) return;
  const medio = ['copia mensaje', 'copia link', 'WhatsApp', 'Email'].includes(canal) ? canal : 'otro';
  await db().from('notificaciones').insert({
    curso_id: null, legajo: null, canal: medio, destino: medio === 'Email' ? l.email : l.whatsapp,
    asunto: `Link de carga ${l.ciclo} · ${l.destino}`, mensaje: mensajeLinkCarga(l),
    estado: medio.startsWith('copia') ? 'copiado' : 'abierto', usuario: quien(s),
  });
  await auditar(quien(s), 'link de carga · envío', `${l.destino} · ${medio}`, { entidad: 'link_carga', entidad_id: refToken(l.token), datos: { canal: medio } });
}

/** Compatibilidad con los formularios anteriores */
export async function crearInvitacion(form: FormData) { return crearLinkCarga(form); }
export async function anularInvitacion(form: FormData) { return cerrarLinkCarga(form); }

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
  const r = await designarLegajos(id, c, s, legajos);
  const aviso = await guardarNotificacionOficial(id, c, s, form);
  await auditar(quien(s), 'designación', `${c.nombre}: ${r.conf} confirmados, ${r.espera} en espera`);
  revalidatePath(`/gestion/curso/${id}`);
  volver(`/gestion/curso/${id}?ver=inscriptos`, `${r.conf} confirmado(s)${r.espera ? ` y ${r.espera} en lista de espera` : ''}${r.ya ? ` · ${r.ya} ya estaba(n) inscripto(s)` : ''}. Notificalos desde «Notificar».${aviso}`, !aviso);
}

/** Inscribe como designados (vía ESCUELA) a los legajos indicados, respetando el cupo. Los ya inscriptos se omiten. */
async function designarLegajos(id: string, c: any, s: Awaited<ReturnType<typeof sesion>>, legajos: string[]) {
  const unicos = [...new Set(legajos)];
  const yaInscriptos = new Set<string>();
  for (let i = 0; i < unicos.length; i += 200) {
    const { data } = await db().from('inscripciones').select('legajo').eq('curso_id', id).in('legajo', unicos.slice(i, i + 200));
    (data ?? []).forEach((r: any) => yaInscriptos.add(r.legajo));
  }
  const nuevos = unicos.filter((l) => !yaInscriptos.has(l));
  let lugar = await libres(c);
  let conf = 0, espera = 0;
  const filas = nuevos.map((legajo) => {
    const estado = lugar > 0 ? 'CONFIRMADA' : 'ESPERA';
    if (estado === 'CONFIRMADA') lugar--;
    return { curso_id: id, legajo, via: 'ESCUELA', estado, usuario: quien(s) };
  });
  for (let i = 0; i < filas.length; i += 300) {
    const lote = filas.slice(i, i + 300);
    const { error } = await db().from('inscripciones').insert(lote);
    if (!error) { lote.forEach((f) => { if (f.estado === 'CONFIRMADA') conf++; else espera++; }); continue; }
    // Si el lote falla, se prueba de a uno para no perder al resto
    for (const f of lote) {
      const { error: e1 } = await db().from('inscripciones').insert(f);
      if (!e1) { if (f.estado === 'CONFIRMADA') conf++; else espera++; }
    }
  }
  return { conf, espera, ya: yaInscriptos.size };
}

/**
 * Curso obligatorio: guarda la fecha y hora límite de notificación y las observaciones operativas (uniforme, examen / aula virtual, otras).
 * Devuelve un texto de aviso (vacío si salió todo bien). Tolera que todavía no se haya corrido el SQL 0013.
 */
async function guardarNotificacionOficial(id: string, c: any, s: Awaited<ReturnType<typeof sesion>>, form: FormData): Promise<string> {
  if (c.caracter !== 'Obligatorio') return '';
  const crudo = t(form, 'fecha_limite_at');
  const dia = t(form, 'fecha_limite');
  const uniforme = t(form, 'notif_uniforme'), examen = t(form, 'notif_examen'), obs = t(form, 'notif_observaciones');
  const hayCampos = form.has('notif_uniforme') || form.has('notif_examen') || form.has('notif_observaciones');
  if (!crudo && !dia && !hayCampos) return '';
  const cambios: Record<string, any> = { actualizado_at: new Date().toISOString() };
  let aviso = '';
  if (crudo) {
    const iso = limiteDesdeInput(crudo);
    if (!iso) aviso = ' La fecha y hora límite no es válida: no se guardó.';
    else if (Date.parse(iso) < Date.now()) aviso = ' La fecha y hora límite ya pasó: no se guardó.';
    else { cambios.fecha_limite_notificacion_at = iso; cambios.fecha_limite_notificacion = diaAR(iso); }
  } else if (dia) {
    if (!fechaValida(dia) || dia < hoyISO()) aviso = ' La fecha límite no es válida (debe ser hoy o posterior): no se guardó.';
    else { cambios.fecha_limite_notificacion = dia; cambios.fecha_limite_notificacion_at = limiteDesdeInput(`${dia}T23:59`); }
  } else if (form.has('fecha_limite_at')) { cambios.fecha_limite_notificacion_at = null; cambios.fecha_limite_notificacion = null; }
  if (hayCampos) { cambios.notif_uniforme = uniforme || null; cambios.notif_examen = examen || null; cambios.notif_observaciones = obs || null; }
  if (Object.keys(cambios).length === 1) return aviso;
  let { error } = await db().from('cursos').update(cambios).eq('id', id);
  if (error && /fecha_limite_notificacion_at|notif_/.test(error.message)) {
    // Falta el SQL 0013: se guarda al menos la fecha (sin hora) y se avisa
    const { fecha_limite_notificacion_at: _a, notif_uniforme: _b, notif_examen: _c, notif_observaciones: _d, ...basicos } = cambios;
    const r2 = Object.keys(basicos).length > 1 ? await db().from('cursos').update(basicos).eq('id', id) : { error: null };
    aviso += ` Falta ejecutar el SQL 0013 en Supabase: la hora límite y las observaciones no se guardaron${r2.error ? ' (tampoco la fecha: falta también el 0012)' : ''}.`;
    error = r2.error;
  }
  if (error) return `${aviso} No se pudo guardar la notificación: ${mensajeError(error)}`;
  if (!aviso.includes('0013')) {
    const det = [cambios.fecha_limite_notificacion_at ? `límite ${fechaHoraAR(cambios.fecha_limite_notificacion_at)}` : '', hayCampos ? 'observaciones operativas' : ''].filter(Boolean).join(' · ');
    await agregarHistorial(id, quien(s), `Notificación obligatoria: ${det || 'sin fecha límite'}`);
    await auditar(quien(s), 'notificación obligatoria · fecha límite', `${c.nombre} · ${det || 'sin fecha'}`, {
      entidad: 'curso', entidad_id: id,
      datos: { fecha_limite_at: cambios.fecha_limite_notificacion_at ?? null, uniforme: uniforme || null, examen: examen || null, observaciones: obs || null, promociones: c.promociones ?? null },
    });
  }
  return aviso;
}

/** Designa a todo el personal activo de los años de promoción indicados (ej.: «2020, 2027»), existan o no en la ficha del curso */
export async function designarPorPromocion(form: FormData) {
  const id = t(form, 'curso');
  const { s, c } = await cursoGestionable(id);
  const anios = [...new Set(t(form, 'anios').match(/\d{4}/g) ?? [])];
  const ruta = `/gestion/curso/${id}?ver=designar&modo=promocion`;
  if (!anios.length) return volver(ruta, 'Escribí al menos un año de promoción de 4 cifras (ej.: 2020).', false);
  const grupos: string[] = c.destinatarios ?? [];
  const legajos: string[] = []; let fuera = 0;
  for (let desde = 0; desde < 30000; desde += 1000) {
    const { data, error } = await db().from('personal').select('legajo, jerarquia').eq('activo', true).in('promocion', anios).order('legajo').range(desde, desde + 999);
    if (error) return volver(ruta, mensajeError(error), false);
    for (const p of (data ?? []) as any[]) {
      const gs = gruposDe(p.jerarquia);
      if (form.get('solo_destinatarios') && grupos.length && gs.length && !gs.some((g) => grupos.includes(g))) { fuera++; continue; }
      legajos.push(p.legajo);
    }
    if ((data ?? []).length < 1000) break;
  }
  if (!legajos.length) return volver(ruta, `No hay personal activo de la(s) promoción(es) ${anios.join(', ')}.`, false);
  const r = await designarLegajos(id, c, s, legajos);
  const aviso = await guardarNotificacionOficial(id, c, s, form);
  await auditar(quien(s), 'designación por promoción', `${c.nombre} · promoción ${anios.join(', ')}: ${r.conf} confirmados, ${r.espera} en espera, ${r.ya} ya inscriptos${fuera ? `, ${fuera} fuera de destinatarios` : ''}`, { entidad: 'curso', entidad_id: id, datos: { anios } });
  revalidatePath(`/gestion/curso/${id}`);
  return volver(`/gestion/curso/${id}?ver=inscriptos`, `Promoción ${anios.join(', ')}: ${r.conf} confirmado(s)${r.espera ? `, ${r.espera} en lista de espera` : ''}${r.ya ? `, ${r.ya} ya estaba(n) inscripto(s)` : ''}${fuera ? `, ${fuera} omitido(s) por no ser destinatarios` : ''}.${aviso}`, !aviso);
}

/** Designa pegando un listado de DNIs (desde Excel o texto): uno por renglón o separados por espacio, coma o punto y coma */
export async function designarPorDnis(form: FormData) {
  const id = t(form, 'curso');
  const { s, c } = await cursoGestionable(id);
  const ruta = `/gestion/curso/${id}?ver=designar&modo=dnis`;
  const { dnis, invalidos } = parsearDnis(String(form.get('dnis') ?? ''));
  if (!dnis.length) return volver(ruta, 'Pegá al menos un DNI válido (7 a 9 dígitos).', false);
  if (dnis.length > 5000) return volver(ruta, 'El listado tiene más de 5.000 DNIs: dividilo en partes.', false);
  const encontrados = new Map<string, string>(); // dni → legajo
  for (let i = 0; i < dnis.length; i += 200) {
    // los DNIs pueden estar guardados con o sin puntos: se busca la forma sin puntos
    const { data, error } = await db().from('personal').select('legajo, dni').eq('activo', true).in('dni', dnis.slice(i, i + 200));
    if (error) return volver(ruta, mensajeError(error), false);
    (data ?? []).forEach((p: any) => encontrados.set(String(p.dni).replace(/\D/g, ''), p.legajo));
  }
  const faltan = dnis.filter((d) => !encontrados.has(d));
  if (!encontrados.size) return volver(ruta, `Ninguno de los ${dnis.length} DNIs figura en el padrón activo.`, false);
  const r = await designarLegajos(id, c, s, [...encontrados.values()]);
  const aviso = await guardarNotificacionOficial(id, c, s, form);
  await auditar(quien(s), 'designación por listado de DNI', `${c.nombre}: ${r.conf} confirmados, ${r.espera} en espera, ${r.ya} ya inscriptos, ${faltan.length} sin padrón`, { entidad: 'curso', entidad_id: id, datos: { recibidos: dnis.length, sin_padron: faltan.slice(0, 200) } });
  revalidatePath(`/gestion/curso/${id}`);
  const detalle = [faltan.length ? `${faltan.length} DNI no figuran en el padrón activo (${faltan.slice(0, 8).join(', ')}${faltan.length > 8 ? '…' : ''})` : '', invalidos.length ? `${invalidos.length} renglón(es) ignorado(s) por no ser DNI` : ''].filter(Boolean).join(' · ');
  return volver(`/gestion/curso/${id}?ver=inscriptos`, `${r.conf} confirmado(s)${r.espera ? `, ${r.espera} en lista de espera` : ''}${r.ya ? `, ${r.ya} ya inscripto(s)` : ''}${detalle ? ` · ${detalle}` : ''}.${aviso}`, !aviso);
}

/** Fija, cambia o quita la fecha límite para que la promoción designada se notifique (solo cursos obligatorios) */
export async function guardarFechaLimiteNotificacion(form: FormData) {
  const id = t(form, 'curso');
  const { s, c } = await cursoGestionable(id);
  const ruta = `/gestion/curso/${id}?ver=${t(form, 'ver') === 'notificar' ? 'notificar' : 'inscriptos'}`;
  if (c.caracter !== 'Obligatorio') return volver(ruta, 'La notificación obligatoria aplica solo a cursos de carácter Obligatorio.', false);
  const aviso = await guardarNotificacionOficial(id, c, s, form);
  revalidatePath(`/gestion/curso/${id}`); revalidatePath('/mis-cursos');
  return volver(ruta, aviso ? aviso.trim() : 'Notificación obligatoria actualizada (fecha y hora límite y observaciones).', !aviso);
}

export async function confirmar(form: FormData) {
  const id = t(form, 'curso');
  const { s, c } = await cursoGestionable(id);
  const estado = (await libres(c)) > 0 ? 'CONFIRMADA' : 'ESPERA';
  await db().from('inscripciones').update({ estado, usuario: quien(s), actualizado_at: new Date().toISOString() }).eq('id', t(form, 'id')).eq('curso_id', id);
  revalidatePath(`/gestion/curso/${id}`);
  volver(`/gestion/curso/${id}?ver=inscriptos`, estado === 'CONFIRMADA' ? 'Inscripción confirmada.' : 'No hay cupo: quedó en lista de espera.');
}

/**
 * Lista de espera automática: si queda cupo libre, pasa a CONFIRMADA a quienes esperan, en orden de llegada, y les registra el aviso
 * (email si tiene; si no, queda el mensaje listo para WhatsApp en Notificaciones). Devuelve los promovidos.
 */
async function promoverEspera(id: string, c: any, s: Awaited<ReturnType<typeof sesion>>) {
  const promovidos: string[] = [];
  let lugar = await libres(c);
  if (lugar <= 0) return promovidos;
  const { data } = await db().from('inscripciones').select('id, legajo, personal(*)').eq('curso_id', id).eq('estado', 'ESPERA').order('creado_at', { ascending: true }).limit(lugar);
  for (const i of (data ?? []) as any[]) {
    if (lugar <= 0) break;
    const { error } = await db().from('inscripciones').update({ estado: 'CONFIRMADA', usuario: `${quien(s)} · promoción desde lista de espera`, actualizado_at: new Date().toISOString() }).eq('id', i.id).eq('estado', 'ESPERA');
    if (error) continue;
    lugar--;
    promovidos.push(i.legajo);
    const p = i.personal ?? {};
    const cuando = c.fecha_inicio ? ` Comienza el ${String(c.fecha_inicio).split('-').reverse().join('/')}.` : '';
    const texto = `Policía de Tucumán · D.G.I.I.\n\n${p.jerarquia ?? ''} ${p.apellido ?? ''}: se liberó un cupo y tu inscripción al curso «${c.nombre}» pasó de la lista de espera a CONFIRMADA.${cuando} Consultá los detalles en «Mis cursos» con tu DNI.`.trim();
    if (p.email) {
      const r = await enviarEmail(p.email, `Cupo confirmado: ${c.nombre}`, texto);
      await db().from('notificaciones').insert({ curso_id: id, legajo: i.legajo, canal: 'Email', destino: p.email, asunto: 'Promoción desde lista de espera', mensaje: texto, estado: r.ok ? 'enviado' : r.detalle, usuario: quien(s) });
    }
    await db().from('notificaciones').insert({ curso_id: id, legajo: i.legajo, canal: 'WhatsApp', destino: p.celular ?? null, asunto: 'Promoción desde lista de espera', mensaje: texto, estado: 'pendiente de envío', usuario: quien(s) });
    await agregarHistorial(id, quien(s), `Cupo liberado: ${p.apellido ?? i.legajo} pasa de lista de espera a confirmado`);
  }
  if (promovidos.length) await auditar(quien(s), 'lista de espera · promoción', `${c.nombre}: ${promovidos.length} promovido(s)`, { entidad: 'curso', entidad_id: id, datos: { legajos: promovidos } });
  return promovidos;
}

export async function cambiarInscripcion(form: FormData) {
  const id = t(form, 'curso');
  const { s, c } = await cursoGestionable(id);
  const estado = t(form, 'estado');
  if (!['RECHAZADA', 'BAJA'].includes(estado)) volver(`/gestion/curso/${id}?ver=inscriptos`, 'Estado no válido.', false);
  if (!t(form, 'motivo')) volver(`/gestion/curso/${id}?ver=inscriptos`, 'Indicá el motivo.', false);
  await db().from('inscripciones').update({ estado, motivo: t(form, 'motivo'), usuario: quien(s), actualizado_at: new Date().toISOString() }).eq('id', t(form, 'id')).eq('curso_id', id);
  const promovidos = await promoverEspera(id, c, s);
  revalidatePath(`/gestion/curso/${id}`);
  const extra = promovidos.length ? ` Se liberó cupo: ${promovidos.length} persona(s) pasaron de la lista de espera a confirmadas (aviso registrado en Notificar).` : '';
  volver(`/gestion/curso/${id}?ver=inscriptos`, `${estado === 'BAJA' ? 'Baja registrada.' : 'Inscripción rechazada.'}${extra}`);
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
