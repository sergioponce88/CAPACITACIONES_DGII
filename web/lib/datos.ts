import { cache } from 'react';
import { redirect } from 'next/navigation';
import { type Curso, type Rol } from './catalogos';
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

export async function auditar(usuario: string, accion: string, detalle = '') {
  await db().from('auditoria').insert({ usuario, accion, detalle: detalle.slice(0, 2000) });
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
