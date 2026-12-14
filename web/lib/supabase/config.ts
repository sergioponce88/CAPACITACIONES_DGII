/**
 * Variables de Supabase "limpias": corrige los errores típicos al pegarlas en Vercel
 * (espacios, comillas, barra final, dirección del panel en lugar de la del proyecto).
 */
const limpiar = (v?: string) => (v ?? '').trim().replace(/^["']+|["']+$/g, '').trim();

export function urlSupabase() {
  let u = limpiar(process.env.NEXT_PUBLIC_SUPABASE_URL).replace(/\/+$/, '');
  // Pegaron la dirección del panel: supabase.com/dashboard/project/<ref>/...
  const panel = u.match(/supabase\.com\/dashboard\/project\/([a-z0-9]+)/i);
  if (panel) u = `https://${panel[1]}.supabase.co`;
  // Pegaron solo el ID del proyecto
  if (/^[a-z0-9]{20}$/i.test(u)) u = `https://${u}.supabase.co`;
  if (u && !/^https?:\/\//.test(u)) u = `https://${u}`;
  return u.replace(/\/(rest|auth)\/v1.*$/, '');
}

export const claveAnon = () => limpiar(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
export const claveServicio = () => limpiar(process.env.SUPABASE_SERVICE_ROLE_KEY);
