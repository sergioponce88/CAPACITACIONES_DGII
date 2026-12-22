'use server';

import { randomBytes } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { claveTipo, errorTipo, normalizarJerarquia, normalizarTipo } from '@/lib/catalogos';
import { auditar, db, sesion } from '@/lib/datos';
import { legajoAEmail, limpiarDoc, mensajeError } from '@/lib/formato';

const t = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
const volver = (ver: string, msg: string, ok = true): never => redirect(`/gestion/config?ver=${ver}&${ok ? 'ok' : 'error'}=${encodeURIComponent(msg)}`);

async function soloGestion(admin = false) {
  const s = await sesion();
  if (admin ? s.rol !== 'admin' : !s.esGestion) volver('dependencias', 'Sin permiso.', false);
  return s;
}

export async function guardarDependencia(form: FormData) {
  const s = await soloGestion();
  const fila = { nombre: t(form, 'nombre'), sigla: t(form, 'sigla') || null, tipo: t(form, 'tipo') || 'dependencia', email: t(form, 'email') || null,
    whatsapp: t(form, 'whatsapp') || null, jefe: t(form, 'jefe') || null, activa: form.get('activa') !== 'off' };
  if (!fila.nombre) volver('dependencias', 'El nombre es obligatorio.', false);
  const id = Number(t(form, 'id'));
  const { error } = id ? await db().from('dependencias').update(fila).eq('id', id) : await db().from('dependencias').insert(fila);
  if (error) volver('dependencias', mensajeError(error), false);
  await auditar(s.legajo, 'dependencia', fila.nombre);
  revalidatePath('/gestion');
  volver('dependencias', `Guardada: ${fila.nombre}.`);
}

/** Tipos de capacitación: D.G.I.I. renombra, activa/desactiva o agrega (los referentes también los suman desde el formulario) */
export async function guardarTipo(form: FormData) {
  const s = await sesion();
  if (!s.esGestion) volver('tipos', 'Sin permiso.', false);
  const id = Number(t(form, 'id')) || 0;
  const nombre = normalizarTipo(t(form, 'nombre'));
  const activo = form.get('activo') === 'on';
  const err = errorTipo(nombre);
  if (err) volver('tipos', err, false);
  const clave = claveTipo(nombre);

  let dup = db().from('tipos_capacitacion').select('id').eq('clave', clave);
  if (id) dup = dup.neq('id', id);
  const { data: repetido, error: e0 } = await dup.maybeSingle();
  if (e0) volver('tipos', mensajeError(e0), false);
  if (repetido) volver('tipos', `Ya existe un tipo llamado «${nombre}».`, false);

  if (!id) {
    const { error } = await db().from('tipos_capacitacion').insert({ nombre, clave, orden: 100, activo: true, creado_por: `${s.grado} ${s.apellido} (${s.legajo})`.trim() });
    if (error) volver('tipos', mensajeError(error), false);
    await auditar(s.legajo, 'tipo de capacitación · alta', nombre, { entidad: 'tipo_capacitacion', datos: { nombre, origen: 'configuración' } });
    revalidatePath('/gestion');
    volver('tipos', `Tipo agregado: ${nombre}.`);
  }

  const { data: ant } = await db().from('tipos_capacitacion').select('*').eq('id', id).maybeSingle();
  if (!ant) volver('tipos', 'El tipo no existe.', false);
  if (ant!.bloqueado && (nombre !== ant!.nombre || !activo)) volver('tipos', `«${ant!.nombre}» activa reglas propias del sistema (pide promociones): no se renombra ni se desactiva.`, false);
  const { error } = await db().from('tipos_capacitacion').update({ nombre, clave, activo }).eq('id', id);
  if (error) volver('tipos', mensajeError(error), false);
  // Si lo renombraron, los cursos ya cargados pasan a mostrar el nombre nuevo
  if (nombre !== ant!.nombre) await db().from('cursos').update({ tipo: nombre }).eq('tipo', ant!.nombre);
  await auditar(s.legajo, 'tipo de capacitación · cambio', `${ant!.nombre} → ${nombre}${activo ? '' : ' (desactivado)'}`, {
    entidad: 'tipo_capacitacion', entidad_id: String(id), datos: { antes: ant!.nombre, ahora: nombre, activo },
  });
  revalidatePath('/gestion');
  volver('tipos', `Guardado: ${nombre}${activo ? '' : ' (desactivado: ya no aparece en los formularios nuevos)'}.`);
}

export async function crearUsuario(form: FormData) {
  const s = await soloGestion(true);
  const legajo = t(form, 'legajo'), clave = t(form, 'clave');
  if (!legajo || clave.length < 8) volver('usuarios', 'Legajo obligatorio y contraseña de al menos 8 caracteres.', false);
  const { data, error } = await db().auth.admin.createUser({ email: legajoAEmail(legajo), password: clave, email_confirm: true });
  if (error || !data?.user) volver('usuarios', mensajeError(error), false);
  const { error: e2 } = await db().from('perfiles').insert({
    id: data!.user!.id, legajo, grado: normalizarJerarquia(t(form, 'grado')), apellido: t(form, 'apellido').toUpperCase(), nombre: t(form, 'nombre'),
    rol: t(form, 'rol'), dependencia_id: Number(t(form, 'dependencia')) || null, email: t(form, 'email') || null, whatsapp: t(form, 'whatsapp') || null,
  });
  if (e2) { await db().auth.admin.deleteUser(data!.user!.id); volver('usuarios', mensajeError(e2), false); }
  await auditar(s.legajo, 'usuario nuevo', legajo);
  volver('usuarios', `Usuario ${legajo} creado. Ingresa con su legajo y la contraseña asignada.`);
}

export type Creado = { etiqueta: string; legajo: string; clave: string; whatsapp: string; funcion: string; escuela: string; apellido: string; grado: string };
export type ResultadoAlta = { error?: string; creados?: Creado[]; fallas?: string[] } | null;

/** Contraseña temporal legible (sin 0/O/1/I/L) para pasarla por WhatsApp */
function claveTemporal() {
  const abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const s = Array.from(randomBytes(8), (b) => abc[b % abc.length]).join('');
  return `${s.slice(0, 4)}-${s.slice(4)}`;
}

/**
 * Alta rápida de los responsables del área de capacitaciones y los técnicos de una escuela o unidad.
 * Hasta 6 personas por envío. El rol sale del tipo de la dependencia (escuela o unidad); nadie queda con permisos de D.G.I.I.
 * El legajo se toma del padrón por DNI; si no figura, se usa el DNI. Devuelve las credenciales UNA vez, para enviarlas.
 */
export async function altaResponsables(_previo: ResultadoAlta, form: FormData): Promise<ResultadoAlta> {
  const s = await sesion();
  if (s.rol !== 'admin') return { error: 'Sin permiso: solo el administrador crea usuarios.' };
  const { data: dep } = await db().from('dependencias').select('id, nombre, sigla, tipo').eq('id', Number(t(form, 'dependencia')) || 0).maybeSingle();
  if (!dep || !['escuela', 'unidad'].includes(dep.tipo)) return { error: 'Elegí una Escuela, Instituto o Unidad Especial.' };
  const creados: Creado[] = [];
  const fallas: string[] = [];
  for (let i = 0; i < 6; i++) {
    const apellido = t(form, `apellido_${i}`).toUpperCase();
    const dni = limpiarDoc(form.get(`dni_${i}`));
    if (!apellido && !dni) continue;
    if (!apellido || dni.length < 6) { fallas.push(`Fila ${i + 1}: faltan el apellido o el DNI (mínimo 6 dígitos).`); continue; }
    const { data: pers } = await db().from('personal').select('legajo, jerarquia, nombre').eq('dni', dni).eq('activo', true).limit(1).maybeSingle();
    const legajo = limpiarDoc(pers?.legajo) || dni;
    const quien = `${apellido} (DNI ${dni})`;
    const { data: existe } = await db().from('perfiles').select('id').eq('legajo', legajo).maybeSingle();
    if (existe) { fallas.push(`${quien}: ya tiene usuario (legajo ${legajo}). No se modificó.`); continue; }
    const clave = claveTemporal();
    const { data, error } = await db().auth.admin.createUser({ email: legajoAEmail(legajo), password: clave, email_confirm: true, user_metadata: { cambiar_clave: true } });
    if (error || !data?.user) { fallas.push(`${quien}: ${mensajeError(error)}`); continue; }
    const grado = normalizarJerarquia(t(form, `grado_${i}`)) || normalizarJerarquia(pers?.jerarquia ?? '');
    const nombre = t(form, `nombre_${i}`) || String(pers?.nombre ?? '');
    const whatsapp = String(form.get(`celular_${i}`) ?? '').replace(/[^\d]/g, '');
    const { error: e2 } = await db().from('perfiles').insert({
      id: data.user.id, legajo, grado, apellido, nombre, rol: dep.tipo, dependencia_id: dep.id,
      email: t(form, `email_${i}`).toLowerCase() || null, whatsapp: whatsapp || null,
    });
    if (e2) { await db().auth.admin.deleteUser(data.user.id); fallas.push(`${quien}: ${mensajeError(e2)}`); continue; }
    const funcion = t(form, `funcion_${i}`) === 'Responsable' ? 'Responsable del Área de Capacitaciones' : 'Técnico';
    await auditar(s.legajo, 'alta responsable/técnico', `${legajo} · ${funcion} · ${dep.nombre}`, { entidad: 'perfil', entidad_id: data.user.id, datos: { legajo, funcion, dependencia: dep.nombre, rol: dep.tipo } });
    creados.push({ etiqueta: `${grado} ${apellido}${nombre ? `, ${nombre}` : ''}`.trim(), legajo, clave, whatsapp, funcion, escuela: dep.sigla || dep.nombre, apellido, grado });
  }
  if (!creados.length && !fallas.length) return { error: 'Completá al menos una persona (apellido y DNI).' };
  revalidatePath('/gestion/config');
  return { creados, fallas };
}

export type ResultadoClave = { error?: string; clave?: string } | null;

/** Restablece la contraseña de un usuario: genera una temporal (se muestra UNA vez al administrador) y lo obliga a elegir la suya al ingresar */
export async function restablecerClave(_previo: ResultadoClave, form: FormData): Promise<ResultadoClave> {
  const s = await sesion();
  if (s.rol !== 'admin') return { error: 'Sin permiso: solo el administrador restablece contraseñas.' };
  const id = t(form, 'id');
  if (!id) return { error: 'Falta el usuario.' };
  const { data: perfil } = await db().from('perfiles').select('id, legajo, activo').eq('id', id).maybeSingle();
  if (!perfil) return { error: 'El usuario no existe.' };
  if (perfil.legajo === s.legajo) return { error: 'Tu propia contraseña no se restablece desde acá.' };
  const clave = claveTemporal();
  const { error } = await db().auth.admin.updateUserById(id, { password: clave, user_metadata: { cambiar_clave: true } });
  if (error) return { error: mensajeError(error) };
  await auditar(s.legajo, 'restablecer contraseña', String(perfil.legajo), { entidad: 'perfil', entidad_id: id });
  return { clave };
}

export async function modificarUsuario(form: FormData) {
  const s = await soloGestion(true);
  const id = t(form, 'id');
  const { error } = await db().from('perfiles').update({
    rol: t(form, 'rol'), dependencia_id: Number(t(form, 'dependencia')) || null, activo: form.get('activo') === 'on',
    ...(form.has('grado') ? { grado: normalizarJerarquia(t(form, 'grado')) } : {}),
  }).eq('id', id);
  if (error) volver('usuarios', mensajeError(error), false);
  if (t(form, 'clave')) {
    if (t(form, 'clave').length < 8) volver('usuarios', 'La contraseña debe tener al menos 8 caracteres.', false);
    await db().auth.admin.updateUserById(id, { password: t(form, 'clave') });
  }
  await auditar(s.legajo, 'usuario', id);
  volver('usuarios', 'Usuario actualizado.');
}

/**
 * Carga por lotes (archivo .csv grande, ~13.500 filas): el cliente manda lotes de 1.000 a importarPersonal(lote, false)
 * y, si quiere dar de baja a quien no figura en el archivo, usa este par. `importarPersonal(..., true)` NO sirve por lotes
 * porque compara contra las filas de esa sola llamada y daría de baja a casi todos.
 */
export async function iniciarCargaPersonal() {
  const s = await sesion();
  if (!s.esGestion) return { ok: false as const, error: 'Sin permiso.' };
  return { ok: true as const, inicio: new Date().toISOString() };
}

/** Da de baja (activo = false) a quien no fue tocado desde `inicio`; se niega si lo cargado no alcanza lo esperado */
export async function cerrarCargaPersonal(inicio: string, esperados: number) {
  const s = await sesion();
  if (!s.esGestion) return { ok: false as const, error: 'Sin permiso.' };
  if (!inicio || Number.isNaN(Date.parse(inicio)) || !(esperados > 0)) return { ok: false as const, error: 'Datos de cierre inválidos.' };
  const { count: tocados, error: e1 } = await db().from('personal').select('legajo', { count: 'exact', head: true }).gte('actualizado', inicio);
  if (e1) return { ok: false as const, error: mensajeError(e1) };
  if ((tocados ?? 0) < esperados) return { ok: false as const, error: `Solo ${tocados ?? 0} de ${esperados} registros figuran como cargados: no se dio de baja a nadie.` };
  const { count, error } = await db().from('personal').update({ activo: false }, { count: 'exact' }).eq('activo', true).or(`actualizado.is.null,actualizado.lt.${new Date(inicio).toISOString()}`);
  if (error) return { ok: false as const, error: mensajeError(error) };
  await auditar(s.legajo, 'carga personal · cierre', `${esperados} cargados, ${count ?? 0} inactivos`);
  return { ok: true as const, bajas: count ?? 0 };
}

/** Alta/actualización masiva del personal en actividad (desde Excel pegado o CSV) */
export async function importarPersonal(filas: Record<string, string>[], marcarInactivos: boolean) {
  const s = await sesion();
  if (!s.esGestion) return { ok: false, error: 'Sin permiso.' };
  const limpio = filas.map((r) => ({
    legajo: limpiarDoc(r.legajo), dni: limpiarDoc(r.dni), apellido: String(r.apellido ?? '').trim().toUpperCase() || null,
    nombre: String(r.nombre ?? '').trim() || null, jerarquia: normalizarJerarquia(String(r.jerarquia ?? '')) || null, escalafon: String(r.escalafon ?? '').trim() || null,
    dependencia: String(r.dependencia ?? '').trim() || null, promocion: limpiarDoc(r.promocion).slice(0, 4) || null,
    email: String(r.email ?? '').trim().toLowerCase() || null, celular: String(r.celular ?? '').replace(/[^\d]/g, '') || null,
    activo: true, actualizado: new Date().toISOString(),
  })).filter((r) => r.legajo && r.dni);
  for (let i = 0; i < limpio.length; i += 500) {
    const { error } = await db().from('personal').upsert(limpio.slice(i, i + 500), { onConflict: 'legajo' });
    if (error) return { ok: false, error: mensajeError(error) };
  }
  let bajas = 0;
  if (marcarInactivos && limpio.length) {
    const presentes = new Set(limpio.map((r) => r.legajo));
    const { data } = await db().from('personal').select('legajo').eq('activo', true).limit(50000);
    const fuera = (data ?? []).map((r: any) => r.legajo).filter((l: string) => !presentes.has(l));
    for (let i = 0; i < fuera.length; i += 500) await db().from('personal').update({ activo: false }).in('legajo', fuera.slice(i, i + 500));
    bajas = fuera.length;
  }
  await auditar(s.legajo, 'carga personal', `${limpio.length} registros, ${bajas} inactivos`);
  return { ok: true, cargados: limpio.length, descartados: filas.length - limpio.length, bajas };
}
