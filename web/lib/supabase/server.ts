import { createServerClient } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { claveAnon, claveServicio, urlSupabase } from './config';

export async function supabaseServidor() {
  const store = await cookies();
  return createServerClient(
    urlSupabase(),
    claveAnon(),
    {
      cookies: {
        getAll() {
          return store.getAll();
        },
        setAll(lista) {
          try {
            lista.forEach(({ name, value, options }) => store.set(name, value, options));
          } catch {
            // Llamado desde un Server Component: el middleware renueva la sesión.
          }
        },
      },
    },
  );
}

/** Cliente con service role: solo en el servidor y solo para administración. */
export function supabaseAdmin() {
  return createClient(
    urlSupabase(),
    claveServicio(),
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}
