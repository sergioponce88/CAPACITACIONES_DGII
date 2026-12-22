import { NextResponse } from 'next/server';
import { auditar, db } from '@/lib/datos';
import { hoyISO, sumarDias } from '@/lib/formato';
import { emailConfigurado, enviarEmail, mensajes } from '@/lib/notif';
import { mensajeLinkCarga, urlLink, type LinkCarga } from '@/lib/links';

export const dynamic = 'force-dynamic';

/**
 * Avisos automáticos por email (una corrida diaria, ver vercel.json). Se protege con CRON_SECRET: Vercel lo envía como Bearer.
 *  1) Recordatorio de inicio a quienes tienen la inscripción CONFIRMADA en cursos que empiezan en 2 días.
 *  2) Recordatorio a los referentes de links de carga activos SIN cursos cargados cuando faltan 7, 3 o 1 día(s) para el cierre.
 * Sin RESEND_API_KEY no envía nada (las notificaciones siguen por WhatsApp/mail manual desde el sistema).
 */
export async function GET(req: Request) {
  const secreto = process.env.CRON_SECRET;
  if (!secreto || req.headers.get('authorization') !== `Bearer ${secreto}`) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }
  if (!emailConfigurado()) return NextResponse.json({ ok: true, enviados: 0, nota: 'RESEND_API_KEY no configurada: no se envió nada.' });

  const hoy = hoyISO();
  let inicio = 0, links = 0, fallidos = 0;

  // 1) Cursos que empiezan en 2 días
  const { data: cursos } = await db().from('cursos').select('*').eq('fecha_inicio', sumarDias(hoy, 2)).in('estado', ['PUBLICADO', 'APROBADO', 'EN_CURSO']);
  for (const c of cursos ?? []) {
    const { data: insc } = await db().from('inscripciones').select('legajo').eq('curso_id', c.id).eq('estado', 'CONFIRMADA');
    const legajos = (insc ?? []).map((i: any) => i.legajo);
    if (!legajos.length) continue;
    const { data: personas } = await db().from('personal').select('legajo, jerarquia, apellido, nombre, email').in('legajo', legajos);
    for (const p of personas ?? []) {
      if (!p.email) continue;
      const r = await enviarEmail(p.email, `Recordatorio: ${c.nombre} comienza en 2 días`, mensajes.recordatorio(c, p));
      if (r.ok) inicio++; else fallidos++;
    }
    await auditar('sistema', 'aviso automático · inicio de curso', `${c.nombre} · ${legajos.length} confirmados`, { entidad: 'curso', entidad_id: c.id });
  }

  // 2) Links de carga activos sin cursos cargados
  const { data: ls } = await db().from('v_links_carga').select('*').eq('estado', 'ACTIVO');
  const faltan = new Set([sumarDias(hoy, 7), sumarDias(hoy, 3), sumarDias(hoy, 1)]);
  for (const l of (ls ?? []) as LinkCarga[]) {
    if (!l.email || Number(l.cursos_cargados ?? 0) > 0 || !faltan.has(String(l.vence).slice(0, 10))) continue;
    const texto = `Recordatorio: el link de carga del Plan Anual de Capacitación ${l.ciclo} de ${l.destino} vence el ${String(l.vence).slice(0, 10)} y todavía no se cargó ningún curso.\n\n${mensajeLinkCarga(l)}\n${urlLink(l.token)}`;
    const r = await enviarEmail(l.email, `Plan Anual ${l.ciclo}: recordatorio de carga de propuestas`, texto);
    if (r.ok) links++; else fallidos++;
  }
  await auditar('sistema', 'avisos automáticos', `inicio: ${inicio} · links: ${links} · fallidos: ${fallidos}`);
  return NextResponse.json({ ok: true, inicio, links, fallidos });
}
