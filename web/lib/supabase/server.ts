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

/**
 * Cliente con service role: solo en el servidor. Todas las lecturas y escrituras de datos pasan por acá;
 * la clave pública no lee tablas (RLS activa y sin permisos para anon).
 */
export function supabaseAdmin() {
  if (typeof window !== 'undefined') throw new Error('El cliente de servicio solo se usa en el servidor.');
  const clave = claveServicio();
  if (!clave) throw new Error('Falta SUPABASE_SERVICE_ROLE_KEY en las variables de entorno del servidor.');
  if (clave === claveAnon()) throw new Error('SUPABASE_SERVICE_ROLE_KEY tiene la clave pública (anon): pegá la clave service_role.');
  return createClient(
    urlSupabase(),
    clave,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}
