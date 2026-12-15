import Link from 'next/link';
import { claveAnon, claveServicio, urlSupabase } from '@/lib/supabase/config';

export const dynamic = 'force-dynamic';

/** Diagnóstico de la instalación: muestra qué falta sin revelar ninguna clave. */
type Chequeo = { nombre: string; ok: boolean; detalle: string; ayuda?: string };

function rolDeClave(k: string) {
  if (k.startsWith('sb_publishable_')) return 'publishable';
  if (k.startsWith('sb_secret_')) return 'secret';
  try {
    const p = JSON.parse(Buffer.from(k.split('.')[1], 'base64url').toString());
    return p.role as string;
  } catch { return ''; }
}

const oculta = (k: string) => (k ? `${k.slice(0, 6)}… (${k.length} caracteres)` : 'vacía');

async function probar(url: string, clave: string, ruta: string) {
  try {
    const r = await fetch(`${url}${ruta}`, { headers: { apikey: clave, Authorization: `Bearer ${clave}` }, cache: 'no-store', signal: AbortSignal.timeout(8000) });
    const texto = await r.text();
    return { status: r.status, texto: texto.slice(0, 200) };
  } catch (e: any) {
    return { status: 0, texto: `${e?.message ?? e}${e?.cause ? ` (${e.cause.code ?? e.cause.message ?? e.cause})` : ''}` };
  }
}

export default async function Estado() {
  const url = urlSupabase(), anon = claveAnon(), serv = claveServicio();
  const crudo = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? '');
  const c: Chequeo[] = [];

  c.push({ nombre: 'NEXT_PUBLIC_SUPABASE_URL', ok: /^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(url),
    detalle: url ? `${url}${crudo.trim() !== url ? ' (corregida automáticamente desde lo cargado)' : ''}` : 'no está cargada',
    ayuda: 'Debe ser https://<id-del-proyecto>.supabase.co, sin barra final. El id es el que aparece en supabase.com/dashboard/project/<id>.' });
  const rAnon = rolDeClave(anon);
  c.push({ nombre: 'NEXT_PUBLIC_SUPABASE_ANON_KEY', ok: ['anon', 'publishable'].includes(rAnon), detalle: `${oculta(anon)} · tipo: ${rAnon || 'no reconocida'}`,
    ayuda: 'Supabase → Project Settings → API Keys → «anon public» (en «Legacy API keys»).' });
  const rServ = rolDeClave(serv);
  c.push({ nombre: 'SUPABASE_SERVICE_ROLE_KEY', ok: ['service_role', 'secret'].includes(rServ), detalle: `${oculta(serv)} · tipo: ${rServ || 'no reconocida'}`,
    ayuda: 'Supabase → Project Settings → API Keys → «service_role secret» (en «Legacy API keys»). Cuidado de no pegar la anon dos veces.' });
  c.push({ nombre: 'NEXT_PUBLIC_DOMINIO_LOGIN', ok: !!process.env.NEXT_PUBLIC_DOMINIO_LOGIN, detalle: process.env.NEXT_PUBLIC_DOMINIO_LOGIN || 'no está (se usa capacitaciones.policia.tuc)' });
  c.push({ nombre: 'NEXT_PUBLIC_URL_BASE', ok: !!process.env.NEXT_PUBLIC_URL_BASE, detalle: process.env.NEXT_PUBLIC_URL_BASE || 'no está: los links de carga saldrán incompletos' });
  c.push({ nombre: 'INSTALACION_CLAVE', ok: !!process.env.INSTALACION_CLAVE, detalle: process.env.INSTALACION_CLAVE ? 'cargada' : 'no está: no se puede crear el primer administrador' });

  if (url) {
    const salud = await probar(url, anon, '/auth/v1/health');
    c.push({ nombre: 'Conexión con Supabase', ok: salud.status === 200, detalle: salud.status ? `respuesta ${salud.status}` : `sin conexión: ${salud.texto}`,
      ayuda: salud.status === 0 ? 'Vercel no llega a esa dirección: revisá la URL o si el proyecto de Supabase está en pausa (botón «Restore project»).'
        : salud.status === 401 ? 'La dirección responde pero la clave anon no corresponde a este proyecto.' : undefined });
    const tabla = await probar(url, serv, '/rest/v1/dependencias?select=id&limit=1');
    c.push({ nombre: 'Base de datos instalada', ok: tabla.status === 200, detalle: tabla.status === 200 ? 'tablas creadas' : `respuesta ${tabla.status}: ${tabla.texto}`,
      ayuda: tabla.status === 404 || tabla.texto.includes('does not exist') ? 'Falta correr supabase/INSTALAR_TODO.sql en el SQL Editor.'
        : tabla.status === 401 ? 'La service_role key no corresponde a este proyecto.' : undefined });
    if (tabla.status === 200) {
      const admin = await probar(url, serv, '/rest/v1/perfiles?select=id&limit=1');
      const hay = admin.status === 200 && admin.texto.trim() !== '[]';
      c.push({ nombre: 'Administrador', ok: hay, detalle: hay ? 'ya hay usuarios' : 'todavía no hay usuarios', ayuda: hay ? undefined : 'Entrá a /instalar para crear el primero.' });
    }
  }

  const todoOk = c.every((x) => x.ok);
  return (
    <main className="publico">
      <div className="cabecera"><div><h1>Estado de la instalación</h1><p>No muestra ninguna clave completa.</p></div></div>
      <div className={`aviso ${todoOk ? 'ok' : 'error'}`}>{todoOk ? 'Todo listo. Ya podés ingresar.' : 'Hay puntos para corregir (en rojo). Después de cambiar una variable en Vercel hacé Redeploy.'}</div>
      <div className="panel">
        <table className="tabla"><tbody>
          {c.map((x) => (
            <tr key={x.nombre}>
              <td style={{ width: 30 }}>{x.ok ? '✅' : '❌'}</td>
              <td><b>{x.nombre}</b><div className="tenue">{x.detalle}</div>{!x.ok && x.ayuda && <div style={{ color: 'var(--ambar)', fontSize: '.85rem' }}>{x.ayuda}</div>}</td>
            </tr>
          ))}
        </tbody></table>
      </div>
      <p className="tenue"><Link href="/instalar">Crear administrador</Link> · <Link href="/login">Ingresar</Link> · <Link href="/">Cursos disponibles</Link></p>
    </main>
  );
}
