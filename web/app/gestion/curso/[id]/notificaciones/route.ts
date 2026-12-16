import { csv } from '@/lib/csv';
import { ESTADOS_INSC } from '@/lib/catalogos';
import { curso, db, puedeGestionar, sesion } from '@/lib/datos';
import { fecha, fechaHora, hoyISO } from '@/lib/formato';
import { estadoNotif, ETIQUETA_NOTIF, fueraDeTermino, NO_DESIGNADOS } from '@/lib/notificacion';
import { lineaResolucion, oficialHabilitado, paginaBloqueada, resolucionDe } from '@/lib/resolucion';

export const dynamic = 'force-dynamic';

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] as string));

/** Listado (CSV) o acta imprimible de la notificación obligatoria por promoción */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await sesion();
  const c = await curso(id);
  if (!c || !puedeGestionar(s, c)) return new Response('No encontrado', { status: 404 });
  const formato = new URL(req.url).searchParams.get('f') === 'csv' ? 'csv' : 'acta';
  // El acta imprimible es documento de papel: primero aprobación y resolución en el sistema (el CSV de seguimiento sigue disponible)
  if (formato === 'acta' && !oficialHabilitado(c)) return paginaBloqueada('El acta de notificaciones', `/gestion/curso/${id}`);
  const res = resolucionDe(c);

  const { data } = await db().from('inscripciones').select('*, personal(*)').eq('curso_id', id).order('creado_at');
  const { data: lim } = await db().from('cursos').select('fecha_limite_notificacion').eq('id', id).maybeSingle();
  const limite: string | null = (lim as any)?.fecha_limite_notificacion ?? null;
  const hoy = hoyISO();
  const filas = ((data ?? []) as any[])
    .filter((i) => !NO_DESIGNADOS.includes(i.estado) && i.via !== 'AUTO')
    .map((i) => ({ ...i, e: estadoNotif(i.notificado_at, limite, hoy) }))
    .sort((a, b) => String(a.personal?.apellido ?? '').localeCompare(String(b.personal?.apellido ?? '')));
  const nombreBase = String(c.nombre).slice(0, 40).replace(/[^\w]+/g, '_');

  if (formato === 'csv') {
    return csv([
      ['Legajo', (i) => i.legajo], ['Jerarquía', (i) => i.personal?.jerarquia], ['Apellido', (i) => i.personal?.apellido], ['Nombre', (i) => i.personal?.nombre],
      ['DNI', (i) => i.personal?.dni], ['Dependencia', (i) => i.personal?.dependencia], ['Estado inscripción', (i) => ESTADOS_INSC[i.estado]?.texto],
      ['Estado notificación', (i) => ETIQUETA_NOTIF[i.e as keyof typeof ETIQUETA_NOTIF].texto],
      ['Notificado el', (i) => (i.notificado_at ? fechaHora(i.notificado_at) : '')],
      ['Fuera de término', (i) => (fueraDeTermino(i.notificado_at, limite) ? 'Sí' : '')],
      ['Fecha límite', (i) => (limite ? fecha(limite) : '')],
    ], filas, `notificaciones_${nombreBase}.csv`);
  }

  const n = { NOTIFICADO: 0, PENDIENTE: 0, VENCIDO: 0 } as Record<string, number>;
  filas.forEach((f) => { n[f.e]++; });
  const cuerpo = filas.map((i, k) => `<tr><td>${k + 1}</td><td>${esc(i.legajo)}</td><td>${esc(i.personal?.jerarquia)} ${esc(i.personal?.apellido)}, ${esc(i.personal?.nombre)}</td>`
    + `<td>${esc(i.personal?.dni)}</td><td>${esc(i.personal?.dependencia)}</td>`
    + `<td>${ETIQUETA_NOTIF[i.e as keyof typeof ETIQUETA_NOTIF].icono} ${i.e === 'NOTIFICADO' ? `Notificado ${esc(fechaHora(i.notificado_at))}${fueraDeTermino(i.notificado_at, limite) ? ' (fuera de término)' : ''}` : esc(ETIQUETA_NOTIF[i.e as keyof typeof ETIQUETA_NOTIF].texto)}</td></tr>`).join('');
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Acta de notificaciones · ${esc(c.nombre)}</title>
<style>body{font:13px/1.4 Arial,sans-serif;margin:24px;color:#111}h1{font-size:18px;margin:0 0 4px}table{border-collapse:collapse;width:100%;margin-top:12px}
th,td{border:1px solid #888;padding:4px 6px;text-align:left}th{background:#eee}.r{margin:6px 0}.firma{margin-top:48px;display:flex;gap:40px}.firma div{flex:1;border-top:1px solid #000;text-align:center;padding-top:4px}
@media print{.no{display:none}}</style></head><body>
<button class="no" onclick="print()">🖨️ Imprimir / Guardar PDF</button>
<h1>ACTA DE NOTIFICACIONES · CURSO OBLIGATORIO</h1>
<div class="r"><b>${esc(c.nombre)}</b>${c.promociones ? ` · Promoción ${esc(c.promociones)}` : ''} · ${esc(c.escuela)}</div>
${res ? `<div class="r">Aprobado por <b>${esc(lineaResolucion(res))}</b></div>` : ''}
<div class="r">Curso: ${esc(fecha(c.fecha_inicio))} al ${esc(fecha(c.fecha_fin))} · ${esc(c.horario)} · ${esc(c.lugar || c.modalidad || '')}</div>
<div class="r">Fecha límite para notificarse: <b>${limite ? esc(fecha(limite)) : 'sin fecha límite'}</b> · Emitida el ${esc(fechaHora(new Date().toISOString()))}</div>
<div class="r">✅ Notificados: <b>${n.NOTIFICADO}</b> · ⏳ Pendientes: <b>${n.PENDIENTE}</b> · ⚠️ Vencidos sin notificarse: <b>${n.VENCIDO}</b> · Total designados: <b>${filas.length}</b></div>
<table><thead><tr><th>#</th><th>Legajo</th><th>Efectivo</th><th>DNI</th><th>Dependencia</th><th>Notificación</th></tr></thead><tbody>${cuerpo || '<tr><td colspan="6">Sin personal designado.</td></tr>'}</tbody></table>
<div class="firma"><div>Firma y aclaración · Responsable</div><div>Sello D.G.I.I. / Escuela</div></div>
</body></html>`;
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}
