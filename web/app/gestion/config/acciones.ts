'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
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

export async function crearUsuario(form: FormData) {
  const s = await soloGestion(true);
  const legajo = t(form, 'legajo'), clave = t(form, 'clave');
  if (!legajo || clave.length < 8) volver('usuarios', 'Legajo obligatorio y contraseña de al menos 8 caracteres.', false);
  const { data, error } = await db().auth.admin.createUser({ email: legajoAEmail(legajo), password: clave, email_confirm: true });
  if (error || !data?.user) volver('usuarios', mensajeError(error), false);
  const { error: e2 } = await db().from('perfiles').insert({
    id: data!.user!.id, legajo, grado: t(form, 'grado'), apellido: t(form, 'apellido').toUpperCase(), nombre: t(form, 'nombre'),
    rol: t(form, 'rol'), dependencia_id: Number(t(form, 'dependencia')) || null, email: t(form, 'email') || null, whatsapp: t(form, 'whatsapp') || null,
  });
  if (e2) { await db().auth.admin.deleteUser(data!.user!.id); volver('usuarios', mensajeError(e2), false); }
  await auditar(s.legajo, 'usuario nuevo', legajo);
  volver('usuarios', `Usuario ${legajo} creado. Ingresa con su legajo y la contraseña asignada.`);
}

export async function modificarUsuario(form: FormData) {
  const s = await soloGestion(true);
  const id = t(form, 'id');
  const { error } = await db().from('perfiles').update({
    rol: t(form, 'rol'), dependencia_id: Number(t(form, 'dependencia')) || null, activo: form.get('activo') === 'on',
  }).eq('id', id);
  if (error) volver('usuarios', mensajeError(error), false);
  if (t(form, 'clave')) {
    if (t(form, 'clave').length < 8) volver('usuarios', 'La contraseña debe tener al menos 8 caracteres.', false);
    await db().auth.admin.updateUserById(id, { password: t(form, 'clave') });
  }
  await auditar(s.legajo, 'usuario', id);
  volver('usuarios', 'Usuario actualizado.');
}

/** Alta/actualización masiva del personal en actividad (desde Excel pegado o CSV) */
export async function importarPersonal(filas: Record<string, string>[], marcarInactivos: boolean) {
  const s = await sesion();
  if (!s.esGestion) return { ok: false, error: 'Sin permiso.' };
  const limpio = filas.map((r) => ({
    legajo: limpiarDoc(r.legajo), dni: limpiarDoc(r.dni), apellido: String(r.apellido ?? '').trim().toUpperCase() || null,
    nombre: String(r.nombre ?? '').trim() || null, jerarquia: String(r.jerarquia ?? '').trim() || null, escalafon: String(r.escalafon ?? '').trim() || null,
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
