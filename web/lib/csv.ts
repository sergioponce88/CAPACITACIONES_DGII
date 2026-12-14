/** CSV con ; y BOM: Excel lo abre directo con acentos */
export function csv(columnas: [string, (r: any) => unknown][], filas: any[], nombre: string) {
  const celda = (v: unknown) => {
    const s = v == null ? '' : Array.isArray(v) ? v.join(', ') : String(v);
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const cuerpo = '﻿' + [columnas.map(([t]) => t).join(';'), ...filas.map((r) => columnas.map(([, f]) => celda(f(r))).join(';'))].join('\r\n');
  return new Response(cuerpo, {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${nombre}"` },
  });
}
