/**
 * Aula Virtual (cursos de modalidad Virtual o Semipresencial).
 * Módulo puro (sin dependencias del servidor): lo usan las pantallas de gestión, del instructor y del cursante, y las acciones.
 * Ultraliviano: los videos se incrustan desde YouTube / Drive y el material es un link; la base solo guarda textos y progreso.
 */
import { NOTA_APROBACION } from './catalogos';

/** Estados de inscripción que dan acceso al aula (el examen cambia CONFIRMADA ⇄ APROBADO / DESAPROBADO) */
export const ESTADOS_AULA = ['CONFIRMADA', 'APROBADO', 'DESAPROBADO'];
/** true = el examen se abre solo cuando el cursante marcó todas las clases como vistas · false = solo avisa */
export const EXAMEN_REQUIERE_CLASES = false;
export const MAX_PREGUNTA = 600;
export const MAX_OPCION = 200;
export const OPCIONES_MAX = 4;
export const MSG_SQL_AULA = ' ¿Ejecutaste en Supabase el SQL 0015 (supabase/0015_aula_virtual.sql)?';

/** Cursos con aula: modalidad Virtual (sincrónica o asincrónica) o Semipresencial */
export const esVirtual = (modalidad?: string | null) => /virtual|semipresencial/i.test(String(modalidad ?? ''));

export type VideoEmbed = { tipo: 'youtube' | 'drive'; src: string };

const ID_YT = /^[\w-]{11}$/;
const ID_DRIVE = /^[\w-]{10,}$/;

/** Devuelve la URL normalizada si es http(s) válida; si no, null */
export function urlHttps(v?: string | null): string | null {
  const t = String(v ?? '').trim();
  if (!t) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Link de video de YouTube o de Google Drive → dirección para incrustar (null si no es de esos sitios) */
export function embedDe(url?: string | null): VideoEmbed | null {
  const t = urlHttps(url);
  if (!t) return null;
  const u = new URL(t);
  const host = u.hostname.replace(/^www\./, '').replace(/^m\./, '');
  if (host === 'youtu.be') {
    const id = u.pathname.split('/')[1] ?? '';
    return ID_YT.test(id) ? { tipo: 'youtube', src: `https://www.youtube-nocookie.com/embed/${id}?rel=0` } : null;
  }
  if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const partes = u.pathname.split('/').filter(Boolean);
    const id = u.searchParams.get('v') ?? (['embed', 'shorts', 'live', 'v'].includes(partes[0]) ? partes[1] ?? '' : '');
    return ID_YT.test(id) ? { tipo: 'youtube', src: `https://www.youtube-nocookie.com/embed/${id}?rel=0` } : null;
  }
  if (host === 'drive.google.com') {
    const m = u.pathname.match(/\/file\/d\/([\w-]+)/);
    const id = m?.[1] ?? u.searchParams.get('id') ?? '';
    return ID_DRIVE.test(id) ? { tipo: 'drive', src: `https://drive.google.com/file/d/${id}/preview` } : null;
  }
  return null;
}

/** Material (PDF): para Drive arma vista previa y descarga directa; para cualquier otro https usa el mismo link */
export function linkMaterial(url?: string | null): { ver: string; descargar: string } | null {
  const t = urlHttps(url);
  if (!t) return null;
  const u = new URL(t);
  if (u.hostname === 'drive.google.com') {
    const id = u.pathname.match(/\/file\/d\/([\w-]+)/)?.[1] ?? u.searchParams.get('id') ?? '';
    if (ID_DRIVE.test(id)) return { ver: `https://drive.google.com/file/d/${id}/preview`, descargar: `https://drive.google.com/uc?export=download&id=${id}` };
  }
  return { ver: t, descargar: t };
}

/** Nota oficial de 1 a 10 (de a medio punto) según el porcentaje de aciertos. 60 % de aciertos = 6 = aprobado */
export function notaDesde(aciertos: number, total: number): number {
  if (!total) return 1;
  return Math.max(1, Math.round((aciertos / total) * 20) / 2);
}
export const apruebaNota = (nota: number) => nota >= NOTA_APROBACION;

// ── Tipos que viajan entre servidor y pantallas ──
export type Modulo = { id: string; orden: number; titulo: string; descripcion: string | null; video_url: string | null; material_url: string | null; activo: boolean };
export type Pregunta = { id: string; orden: number; pregunta: string; opciones: string[]; respuesta_correcta: number };

// ── DNI del cursante en la pestaña (se pide una sola vez; se borra al cerrarla) ──
const CLAVE_DNI = 'aula_dni';
export function guardarDniAula(dni: string) {
  try { if (typeof window !== 'undefined') window.sessionStorage.setItem(CLAVE_DNI, dni); } catch { /* sin almacenamiento: se vuelve a pedir */ }
}
export function leerDniAula(): string {
  try { return typeof window !== 'undefined' ? window.sessionStorage.getItem(CLAVE_DNI) ?? '' : ''; } catch { return ''; }
}
export function borrarDniAula() {
  try { if (typeof window !== 'undefined') window.sessionStorage.removeItem(CLAVE_DNI); } catch { /* nada */ }
}
