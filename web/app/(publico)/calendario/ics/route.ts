import { EN_CARTELERA } from '@/lib/catalogos';
import { db } from '@/lib/datos';

export const dynamic = 'force-dynamic';

const esc = (v: string) => v.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const dia = (iso: string) => iso.replace(/-/g, '');
/** Fin exclusivo (los eventos de día completo terminan al día siguiente) */
const diaSiguiente = (iso: string) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10).replace(/-/g, '');
};
/** Líneas de más de 75 caracteres se pliegan, como pide el formato iCalendar */
const plegar = (l: string) => (l.length <= 74 ? l : l.match(/.{1,73}/g)!.join('\r\n '));

/** Calendario suscribible (.ics) con los cursos publicados: se agrega a Google Calendar, Outlook o el celular */
export async function GET(req: Request) {
  const base = (process.env.NEXT_PUBLIC_URL_BASE || new URL(req.url).origin).replace(/\/$/, '');
  const { data } = await db().from('cursos').select('id, nombre, fecha_inicio, fecha_fin, estado')
    .in('estado', [...EN_CARTELERA, 'FINALIZADO']).not('fecha_inicio', 'is', null).order('fecha_inicio');

  const sello = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const lineas = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Policia de Tucuman//Capacitaciones D.G.I.I.//ES', 'CALSCALE:GREGORIAN',
    'X-WR-CALNAME:Capacitaciones D.G.I.I.', 'X-WR-TIMEZONE:America/Argentina/Tucuman',
  ];
  for (const c of (data ?? []) as any[]) {
    const ini = String(c.fecha_inicio);
    const fin = String(c.fecha_fin || c.fecha_inicio);
    lineas.push(
      'BEGIN:VEVENT', `UID:curso-${c.id}@capacitaciones-dgii`, `DTSTAMP:${sello}`,
      `DTSTART;VALUE=DATE:${dia(ini)}`, `DTEND;VALUE=DATE:${diaSiguiente(fin)}`,
      `SUMMARY:${esc(String(c.nombre))}`, `URL:${base}/curso/${c.id}`, `DESCRIPTION:${esc(`Inscripción e información: ${base}/curso/${c.id}`)}`,
      'END:VEVENT',
    );
  }
  lineas.push('END:VCALENDAR');
  return new Response(lineas.map(plegar).join('\r\n') + '\r\n', {
    headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'inline; filename="capacitaciones-dgii.ics"', 'Cache-Control': 'public, max-age=900' },
  });
}
