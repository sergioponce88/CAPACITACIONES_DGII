'use client';

import { createBrowserClient } from '@supabase/ssr';
import { claveAnon, urlSupabase } from './config';

let cliente: ReturnType<typeof createBrowserClient> | null = null;

/** Cliente del navegador (tiempo real). Usa la sesión guardada en cookies. */
export function supabaseNavegador() {
  if (!cliente) {
    cliente = createBrowserClient(urlSupabase(), claveAnon());
  }
  return cliente;
}
