'use server';

import { redirect } from 'next/navigation';
import { auditar, db, sesion } from '@/lib/datos';
import { mensajeError } from '@/lib/formato';
import { supabaseServidor } from '@/lib/supabase/server';

const volverCon = (msg: string): never => redirect(`/cambiar-clave?error=${encodeURIComponent(msg)}`);

/** Cada usuario cambia su propia contraseña. Quita la marca de «contraseña temporal» y lo deja entrar al sistema. */
export async function cambiarClave(form: FormData) {
  const s = await sesion();
  const nueva = String(form.get('nueva') ?? '');
  const repetida = String(form.get('repetida') ?? '');
  if (nueva.length < 8) volverCon('La contraseña nueva debe tener al menos 8 caracteres.');
  if (!/[A-Za-z]/.test(nueva) || !/\d/.test(nueva)) volverCon('Usá letras y números.');
  if (nueva !== repetida) volverCon('Las dos contraseñas no coinciden.');
  const sb = await supabaseServidor();
  const { error } = await sb.auth.updateUser({ password: nueva });
  if (error) volverCon(mensajeError(error));
  await db().auth.admin.updateUserById(s.id, { user_metadata: { cambiar_clave: false } });
  await auditar(s.legajo, 'cambió su contraseña', s.legajo);
  redirect('/gestion?ok=' + encodeURIComponent('Contraseña actualizada. ¡Bienvenido!'));
}
