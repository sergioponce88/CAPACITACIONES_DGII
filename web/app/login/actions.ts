'use server';

import { redirect } from 'next/navigation';
import { supabaseAdmin, supabaseServidor } from '@/lib/supabase/server';
import { legajoAEmail, mensajeError } from '@/lib/formato';

export async function ingresar(form: FormData) {
  const legajo = String(form.get('legajo') ?? '');
  const clave = String(form.get('clave') ?? '');
  const volverRaw = String(form.get('volver') ?? '/gestion');
  const volver = volverRaw.startsWith('/') && !volverRaw.startsWith('//') ? volverRaw : '/gestion';
  const sb = await supabaseServidor();
  const { error } = await sb.auth.signInWithPassword({ email: await emailDeUsuario(legajo), password: clave });
  if (error) {
    const m = mensajeError(error);
    redirect(`/login?error=${encodeURIComponent(m.includes('fetch failed') ? 'No hay conexión con la base de datos. Revisá la instalación en /estado.' : m)}`);
  }
  redirect(volver);
}

export async function salir() {
  const sb = await supabaseServidor();
  await sb.auth.signOut();
  redirect('/login');
}

/** Legajo → email real del usuario (sirve aunque se haya creado con un email personal) */
async function emailDeUsuario(entrada: string) {
  const v = entrada.trim();
  if (v.includes('@')) return legajoAEmail(v);
  try {
    const admin = supabaseAdmin();
    const { data: perfil } = await admin.from('perfiles').select('id').eq('legajo', v).maybeSingle();
    if (perfil?.id) {
      const { data } = await admin.auth.admin.getUserById(perfil.id);
      if (data?.user?.email) return data.user.email;
    }
  } catch {
    // si falla la búsqueda se intenta con el formato legajo@dominio
  }
  return legajoAEmail(v);
}
