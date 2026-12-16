/**
 * Aprobación por Resolución de Jefatura / Subjefatura de Policía.
 * Regla: primero aprobación y resolución en el sistema, después papel.
 * Módulo puro (sin dependencias del servidor): lo usan la ficha, las rutas de descarga y los PDF.
 */
import { fecha } from './formato';

/** Estados que cuentan como «aprobado» (mismos que ESTADOS_PLAN de proyectos.ts) */
export const ESTADOS_APROBADOS = ['APROBADO', 'PUBLICADO', 'EN_CURSO', 'FINALIZADO'];
export const AUTORIDADES = ['Jefe de Policía', 'Subjefe de Policía'] as const;
export const BUCKET_RESOLUCIONES = 'resoluciones-cursos';
export const MAX_ARCHIVO_RESOLUCION = 10 * 1024 * 1024;
export const EXT_RESOLUCION = ['pdf', 'jpg', 'jpeg', 'png', 'webp'];
export const MIME_RESOLUCION: Record<string, string> = {
  pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
};
/** true = no se puede registrar la resolución sin adjuntar el escaneo firmado · false = el archivo se puede adjuntar después */
export const ARCHIVO_OBLIGATORIO = false;

export const MSG_PENDIENTE = 'Pendiente de aprobación y resolución en el sistema';

export type Resolucion = {
  nombre: string; numero: string; anio: number | null; fecha: string | null; autoridad: string | null;
  por: string | null; at: string | null; archivo: string | null; archivoNombre: string | null;
};

/** Datos de la resolución del curso, o null si todavía no se registró */
export function resolucionDe(c: any): Resolucion | null {
  const numero = String(c?.resolucion_numero ?? '').trim();
  if (!numero || !c?.resolucion_registrada_at) return null;
  return {
    nombre: String(c.resolucion_nombre ?? '').trim() || nombreResolucion(numero, c.resolucion_anio, c.resolucion_autoridad),
    numero, anio: c.resolucion_anio ?? null, fecha: c.resolucion_fecha ?? null, autoridad: c.resolucion_autoridad ?? null,
    por: c.resolucion_registrada_por ?? null, at: c.resolucion_registrada_at ?? null,
    archivo: c.resolucion_archivo_url ?? null, archivoNombre: c.resolucion_archivo_nombre ?? null,
  };
}

export const estaAprobado = (c: any) => ESTADOS_APROBADOS.includes(String(c?.estado ?? '').trim().toUpperCase());

/** Curso aprobado Y con su Resolución registrada: habilita las descargas e impresiones oficiales en papel */
export const oficialHabilitado = (c: any) => estaAprobado(c) && !!resolucionDe(c);

/** «Resolución N.º 245/2026 – Jefatura de Policía» */
export function nombreResolucion(numero: string | number, anio?: number | string | null, autoridad?: string | null) {
  const org = autoridad === 'Subjefe de Policía' ? 'Subjefatura de Policía' : 'Jefatura de Policía';
  return `Resolución N.º ${String(numero).trim()}${anio ? `/${anio}` : ''} – ${org}`;
}

/** Línea para imprimir en carátula, ficha, acta y planilla: nombre completo (con número) y fecha */
export function lineaResolucion(r: Resolucion) {
  let t = r.nombre;
  if (!t.includes(r.numero)) t += ` (N.º ${r.numero}${r.anio ? `/${r.anio}` : ''})`;
  if (r.fecha) t += ` · de fecha ${fecha(r.fecha)}`;
  return t;
}

/** Valores para dejar sin efecto la resolución (quitarla o anularla por observación) */
export const LIMPIAR_RESOLUCION = {
  resolucion_nombre: null, resolucion_numero: null, resolucion_anio: null, resolucion_fecha: null, resolucion_autoridad: null,
  resolucion_registrada_por: null, resolucion_registrada_at: null, resolucion_archivo_url: null, resolucion_archivo_nombre: null,
};

const escHtml = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] as string));

/** Respuesta de las rutas de descarga oficial cuando el curso todavía no está aprobado con su Resolución */
export function paginaBloqueada(documento: string, volver: string) {
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${escHtml(MSG_PENDIENTE)}</title>
<style>body{font:15px/1.5 Arial,sans-serif;margin:0;padding:48px 20px;background:#f3f5f8;color:#14213d}
.c{max-width:560px;margin:0 auto;background:#fff;border:2px solid #d97706;border-radius:12px;padding:28px}
h1{font-size:20px;margin:0 0 10px}a{display:inline-block;margin-top:16px;padding:8px 16px;border-radius:8px;background:#0b2a55;color:#fff;text-decoration:none}</style></head>
<body><div class="c"><h1>🔒 ${escHtml(MSG_PENDIENTE)}</h1>
<p>${escHtml(documento)} es un documento oficial para tramitación en papel y se habilita recién cuando el curso está <b>aprobado</b> y D.G.I.I. registró su <b>Resolución de Jefatura / Subjefatura de Policía</b> en el sistema.</p>
<a href="${escHtml(volver)}">← Volver a la ficha del curso</a></div></body></html>`;
  return new Response(html, { status: 403, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}
