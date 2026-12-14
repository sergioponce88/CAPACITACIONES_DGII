import { cache } from 'react';
import { redirect } from 'next/navigation';
import { type Curso, type Rol } from './catalogos';
import { limpiarDoc } from './formato';
import { supabaseAdmin, supabaseServidor } from './supabase/server';

export type Dependencia = { id: number; nombre: string; sigla: string | null; tipo: string; email: string | null; whatsapp: string | null; jefe: string | null; activa: boolean };

export type Sesion = {
  id: string;
  legajo: string;
  grado: string;
  apellido: string;
  nombre: string;
  rol: Rol;
  dependencia: Dependencia | null;
  /** Nombre de la dependencia del usuario (escuela, unidad o dependencia) */
  mia: string;
  esGestion: boolean;
};

/** Usuario actual con su perfil. Redirige al login si no hay sesión. */
export const sesion = cache(async function sesion(): Promise<Sesion> {
  const sb = await supabaseServidor();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) redirect('/login');
  const { data: p } = await db().from('perfiles')
    .select('legajo, grado, apellido, nombre, rol, activo, dependencia:dependencias(*)').eq('id', user.id).maybeSingle();
  if (!p || !p.activo) redirect('/login?error=' + encodeURIComponent('Su usuario no está habilitado en Capacitaciones.'));
  const dep = (p as any).dependencia as Dependencia | null;
  return {
    id: user.id, legajo: p.legajo, grado: p.grado ?? '', apellido: p.apellido, nombre: p.nombre ?? '',
    rol: p.rol as Rol, dependencia: dep, mia: dep?.nombre ?? '', esGestion: ['admin', 'dgii'].includes(p.rol),
  };
});

/** Usuario actual si lo hay y está habilitado; a diferencia de sesion(), no redirige (páginas públicas como /carga/[token]). */
export async function sesionOpcional(): Promise<Sesion | null> {
  const sb = await supabaseServidor();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return null;
  const { data: p } = await db().from('perfiles')
    .select('legajo, grado, apellido, nombre, rol, activo, dependencia:dependencias(*)').eq('id', user.id).maybeSingle();
  if (!p || !p.activo) return null;
  const dep = (p as any).dependencia as Dependencia | null;
  return {
    id: user.id, legajo: p.legajo, grado: p.grado ?? '', apellido: p.apellido, nombre: p.nombre ?? '',
    rol: p.rol as Rol, dependencia: dep, mia: dep?.nombre ?? '', esGestion: ['admin', 'dgii'].includes(p.rol),
  };
}

/** Efectivo en actividad cuyo legajo y DNI coinciden con la base de personal (o null) */
export async function buscarEfectivo(legajo: string, dni: string) {
  const l = limpiarDoc(legajo), d = limpiarDoc(dni);
  if (!l || !d) return null;
  const { data } = await db().from('personal').select('*').eq('legajo', l).eq('activo', true).maybeSingle();
  return data && limpiarDoc(data.dni) === d ? data : null;
}

/** Cliente con service role: toda lectura/escritura pasa por el servidor, que controla los permisos. */
export const db = () => supabaseAdmin();

export const dependencias = cache(async (tipos?: string[]) => {
  let q = db().from('dependencias').select('*').eq('activa', true).order('tipo').order('nombre');
  if (tipos?.length) q = q.in('tipo', tipos);
  const { data } = await q;
  return (data ?? []) as Dependencia[];
});

export const sigla = (deps: Dependencia[], nombre?: string | null) => deps.find((d) => d.nombre === nombre)?.sigla || nombre || '—';

export async function curso(id: string) {
  const { data } = await db().from('cursos').select('*').eq('id', id).maybeSingle();
  return data as (Curso & { id: string; estado: string; creado_at: string }) | null;
}

export async function ocupacion(ids: string[]) {
  if (!ids.length) return {} as Record<string, { ocupados: number; pendientes: number; espera: number }>;
  const { data } = await db().from('v_ocupacion').select('*').in('curso_id', ids);
  const m: Record<string, { ocupados: number; pendientes: number; espera: number }> = {};
  (data ?? []).forEach((r: any) => { m[r.curso_id] = { ocupados: Number(r.ocupados), pendientes: Number(r.pendientes), espera: Number(r.espera) }; });
  return m;
}

export type Rastro = { entidad?: string; entidad_id?: string; datos?: Record<string, unknown> };

/** Registra una acción en la auditoría. Con «rastro» guarda además la entidad afectada y datos estructurados. */
export async function auditar(usuario: string, accion: string, detalle = '', rastro?: Rastro) {
  const base = { usuario: usuario.slice(0, 200), accion, detalle: detalle.slice(0, 2000) };
  const fila = rastro ? { ...base, entidad: rastro.entidad ?? null, entidad_id: rastro.entidad_id ?? null, datos: rastro.datos ?? null } : base;
  const { error } = await db().from('auditoria').insert(fila);
  if (error && rastro) {
    // Si todavía no se corrió la migración 0003 (sin columnas entidad/datos), se registra igual lo básico
    const r = await db().from('auditoria').insert(base);
    if (r.error) console.error('auditoría:', r.error.message);
  } else if (error) console.error('auditoría:', error.message);
}

export async function agregarHistorial(id: string, usuario: string, accion: string, comentario = '') {
  const c = await curso(id);
  if (!c) return;
  const h = [...(c.historial ?? []), { fecha: new Date().toISOString(), usuario, accion, comentario }];
  await db().from('cursos').update({ historial: h }).eq('id', id);
}

/** ¿El usuario puede gestionar (inscriptos, notificaciones) este curso? */
export function puedeGestionar(s: Sesion, c: { escuela?: string | null; propone?: string | null; organiza?: string | null }) {
  return s.esGestion || [c.escuela, c.propone, c.organiza].includes(s.mia);
}
