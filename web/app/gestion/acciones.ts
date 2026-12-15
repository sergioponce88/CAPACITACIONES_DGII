'use server';

import { randomBytes } from 'crypto';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { CAMPOS_CURSO, cicloActual, type Curso, DGII, EDITABLES, emisoraPorSigla, ESTADOS_CURSO, NOTA_APROBACION, OCUPAN_CUPO, PUBLICOS } from '@/lib/catalogos';
import { agregarHistorial, auditar, curso, db, puedeGestionar, sesion } from '@/lib/datos';
import { hoyISO, mensajeError, sumarDias } from '@/lib/formato';
import { type LinkCarga, mensajeLinkCarga, refToken, tokenValido } from '@/lib/links';
import { enviarEmail, mensajes } from '@/lib/notif';
import { resolverTipo } from '@/lib/tipos';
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
  let lugar = await libres(c);
  let conf = 0, espera = 0;
  for (const legajo of legajos) {
    const estado = lugar > 0 ? 'CONFIRMADA' : 'ESPERA';
    const { error } = await db().from('inscripciones').insert({ curso_id: id, legajo, via: 'ESCUELA', estado, usuario: quien(s) });
    if (!error) { if (estado === 'CONFIRMADA') { conf++; lugar--; } else espera++; }
  }
  await auditar(quien(s), 'designación', `${c.nombre}: ${conf} confirmados, ${espera} en espera`);
  // Curso obligatorio: la fecha límite de notificación se fija junto con la designación de la promoción
  let aviso = '';
  const limite = t(form, 'fecha_limite');
  if (limite && c.caracter === 'Obligatorio') {
    if (!fechaValida(limite) || limite < hoyISO()) aviso = ' La fecha límite de notificación no es válida (debe ser hoy o posterior): no se guardó.';
    else {
      const { error: eL } = await db().from('cursos').update({ fecha_limite_notificacion: limite, actualizado_at: new Date().toISOString() }).eq('id', id);
      if (eL) aviso = ` No se pudo guardar la fecha límite: ${/fecha_limite_notificacion/.test(eL.message) ? 'falta ejecutar el SQL 0012 en Supabase.' : mensajeError(eL)}`;
      else {
        await agregarHistorial(id, quien(s), `Fecha límite de notificación: ${limite.split('-').reverse().join('/')}`);
        await auditar(quien(s), 'notificación obligatoria · fecha límite', `${c.nombre} · ${limite}`, { entidad: 'curso', entidad_id: id, datos: { fecha_limite: limite, promociones: c.promociones ?? null } });
      }
    }
  }
  revalidatePath(`/gestion/curso/${id}`);
  volver(`/gestion/curso/${id}?ver=inscriptos`, `${conf} confirmado(s)${espera ? ` y ${espera} en lista de espera` : ''}. Notificalos desde «Notificar».${aviso}`, !aviso);
}

/** Fija, cambia o quita la fecha límite para que la promoción designada se notifique (solo cursos obligatorios) */
export async function guardarFechaLimiteNotificacion(form: FormData) {
  const id = t(form, 'curso');
  const { s, c } = await cursoGestionable(id);
  const ruta = `/gestion/curso/${id}?ver=${t(form, 'ver') === 'notificar' ? 'notificar' : 'inscriptos'}`;
  if (c.caracter !== 'Obligatorio') return volver(ruta, 'La notificación obligatoria aplica solo a cursos de carácter Obligatorio.', false);
  const limite = t(form, 'fecha_limite');
  if (limite && (!fechaValida(limite) || limite < hoyISO())) return volver(ruta, 'La fecha límite debe ser hoy o una fecha posterior.', false);
  const { error } = await db().from('cursos').update({ fecha_limite_notificacion: limite || null, actualizado_at: new Date().toISOString() }).eq('id', id);
  if (error) return volver(ruta, `${/fecha_limite_notificacion/.test(error.message) ? 'Falta ejecutar el SQL 0012 en Supabase.' : mensajeError(error)}`, false);
  await agregarHistorial(id, quien(s), limite ? `Fecha límite de notificación: ${limite.split('-').reverse().join('/')}` : 'Fecha límite de notificación quitada');
  await auditar(quien(s), 'notificación obligatoria · fecha límite', `${c.nombre} · ${limite || 'sin fecha'}`, { entidad: 'curso', entidad_id: id, datos: { fecha_limite: limite || null, promociones: c.promociones ?? null } });
  revalidatePath(`/gestion/curso/${id}`); revalidatePath('/mis-cursos');
  return volver(ruta, limite ? `Fecha límite de notificación: ${limite.split('-').reverse().join('/')}.` : 'Se quitó la fecha límite de notificación.');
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
