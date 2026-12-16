/**
 * Planilla oficial de notificación obligatoria.
 *   GET /gestion/curso/[id]/planilla            → hoja imprimible (A4 apaisada; «Guardar como PDF» desde el diálogo de impresión)
 *   GET /gestion/curso/[id]/planilla?f=csv      → CSV para Excel (separador «;», UTF-8 con BOM)
 * Columnas oficiales: ORD, APELLIDO Y NOMBRE, GRADO, CARGO, D.N.I., DESTINO, CELULAR, DIRECCION DE MAIL, FECHA NACIMIENTO, ESTADO / FECHA DE NOTIFICACION.
 */
import { curso, db, puedeGestionar, sesion } from '@/lib/datos';
import { NO_DESIGNADOS } from '@/lib/notificacion';
import { COLUMNAS_PLANILLA, fechaHoraAR, fueraDePlazo, LEYENDA_LEGAL, limiteDesdeInput, limiteVencido } from '@/lib/notificacion-oficial';
import { lineaResolucion, oficialHabilitado, paginaBloqueada, resolucionDe } from '@/lib/resolucion';

export const dynamic = 'force-dynamic';

const esc = (v: unknown) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const dmy = (v?: string | null) => (v && /^\d{4}-\d{2}-\d{2}/.test(v) ? `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)}` : '');
const celdaCsv = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`;
const nombreArchivo = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'curso';

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await sesion();
  const c: any = await curso(id);
  if (!c) return new Response('El curso no existe.', { status: 404 });
  if (!puedeGestionar(s, c)) return new Response('No tiene acceso a esta planilla.', { status: 403 });
  // Primero aprobación y resolución en el sistema, después papel (aplica a la hoja imprimible y al CSV oficial)
  if (!oficialHabilitado(c)) return paginaBloqueada('La planilla de notificados', `/gestion/curso/${id}`);
  const res = resolucionDe(c);

  // Fecha y hora límite (SQL 0013; si no existe todavía, la fecha del 0012 hasta las 23:59)
  let limiteAt: string | null = null;
  const l1 = await db().from('cursos').select('fecha_limite_notificacion, fecha_limite_notificacion_at').eq('id', id).maybeSingle();
  if (!l1.error) {
    const d: any = l1.data;
    limiteAt = d?.fecha_limite_notificacion_at ?? (d?.fecha_limite_notificacion ? limiteDesdeInput(`${d.fecha_limite_notificacion}T23:59`) : null);
  } else {
    const l0 = await db().from('cursos').select('fecha_limite_notificacion').eq('id', id).maybeSingle();
    const d: any = l0.error ? null : l0.data;
    limiteAt = d?.fecha_limite_notificacion ? limiteDesdeInput(`${d.fecha_limite_notificacion}T23:59`) : null;
  }

  const { data } = await db().from('inscripciones').select('*, personal(*)').eq('curso_id', id);
  const obligatorio = c.caracter === 'Obligatorio';
  const filas = ((data ?? []) as any[])
    .map((i) => ({ ...i, p: i.personal ?? {} }))
    .filter((i) => !NO_DESIGNADOS.includes(i.estado) && (!obligatorio || i.via !== 'AUTO'))
    .sort((a, b) => `${a.p.apellido ?? ''} ${a.p.nombre ?? ''}`.localeCompare(`${b.p.apellido ?? ''} ${b.p.nombre ?? ''}`, 'es'))
    .map((i, n) => {
      const estado = i.notificado_at
        ? `NOTIFICADO ${fechaHoraAR(i.notificado_at)}${fueraDePlazo(i.notificado_at, limiteAt) ? ' (fuera de término)' : ''}`
        : obligatorio ? (limiteVencido(limiteAt) ? 'NO NOTIFICADO (plazo vencido)' : 'PENDIENTE DE NOTIFICACIÓN') : '—';
      return [
        String(n + 1), `${(i.p.apellido ?? '').toString().toUpperCase()}, ${i.p.nombre ?? ''}`.trim(), i.p.jerarquia ?? '', String(i.legajo ?? ''),
        String(i.p.dni ?? ''), i.p.dependencia ?? '', i.p.celular ?? '', i.p.email ?? '', dmy(i.p.fecha_nacimiento), estado,
      ];
    });

  const url = new URL(req.url);
  const base = nombreArchivo(c.nombre ?? 'curso');
  if (url.searchParams.get('f') === 'csv') {
    const lineas = [COLUMNAS_PLANILLA.map(celdaCsv).join(';'), ...filas.map((f) => f.map(celdaCsv).join(';'))];
    return new Response('﻿' + lineas.join('\r\n') + '\r\n', {
      headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="planilla-notificacion-${base}.csv"`, 'Cache-Control': 'no-store' },
    });
  }

  const notificados = filas.filter((f) => f[9].startsWith('NOTIFICADO')).length;
  const html = `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><title>Planilla de notificación · ${esc(c.nombre)}</title>
<style>
  @page { size: A4 landscape; margin: 10mm; }
  * { box-sizing: border-box; }
  body { font: 11px/1.35 Arial, Helvetica, sans-serif; color: #111; margin: 0; padding: 12px; }
  h1 { font-size: 15px; margin: 0 0 2px; text-transform: uppercase; }
  .sub { margin: 0 0 8px; color: #333; }
  .datos { display: flex; flex-wrap: wrap; gap: 2px 18px; margin: 6px 0; }
  .ley { border: 1.5px solid #000; padding: 6px 8px; margin: 8px 0; font-weight: bold; }
  table { width: 100%; border-collapse: collapse; }
  th, td { border: 1px solid #000; padding: 3px 4px; vertical-align: top; }
  th { background: #e5e5e5; font-size: 10px; text-transform: uppercase; }
  tr { page-break-inside: avoid; }
  .firmas { display: flex; justify-content: space-around; margin-top: 36px; }
  .firmas div { width: 30%; border-top: 1px solid #000; text-align: center; padding-top: 3px; }
  .barra { margin-bottom: 10px; }
  .barra button { font-size: 14px; padding: 6px 14px; cursor: pointer; }
  @media print { .barra { display: none; } body { padding: 0; } }
</style></head><body>
<div class="barra"><button onclick="window.print()">🖨️ Imprimir / Guardar como PDF</button></div>
<h1>Policía de Tucumán · Planilla de notificación${obligatorio ? ' obligatoria' : ''}</h1>
<p class="sub">Dirección General de Institutos e Instrucción</p>
<div class="datos">
  <div><b>Curso:</b> ${esc(c.nombre)}${c.edicion ? ` · ${esc(c.edicion)}` : ''}</div>
  <div><b>Escuela:</b> ${esc(c.organiza || c.escuela)}</div>
  ${res ? `<div><b>Aprobado por:</b> ${esc(lineaResolucion(res))}</div>` : ''}
  <div><b>Modalidad:</b> ${esc(c.modalidad)}</div>
  <div><b>Fechas:</b> ${esc(dmy(c.fecha_inicio))} al ${esc(dmy(c.fecha_fin))}</div>
  <div><b>Horario:</b> ${esc(c.horario)}</div>
  <div><b>Lugar:</b> ${esc(c.lugar || '—')}</div>
  ${limiteAt ? `<div><b>Plazo límite de notificación:</b> ${esc(fechaHoraAR(limiteAt))}</div>` : ''}
  <div><b>Notificados:</b> ${notificados} de ${filas.length}</div>
</div>
${obligatorio ? `<div class="ley">${esc(LEYENDA_LEGAL)}</div>` : ''}
<table>
  <thead><tr>${COLUMNAS_PLANILLA.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>
  <tbody>${filas.length ? filas.map((f) => `<tr>${f.map((v) => `<td>${esc(v)}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${COLUMNAS_PLANILLA.length}" style="text-align:center">Sin personal designado.</td></tr>`}</tbody>
</table>
<p style="margin-top:6px">Emitida el ${esc(fechaHoraAR(new Date().toISOString()))}.</p>
<div class="firmas"><div>Responsable de la Escuela</div><div>Jefe de Instrucción D.G.I.I.</div></div>
</body></html>`;
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}
