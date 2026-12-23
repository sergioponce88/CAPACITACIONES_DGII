/** Mensajes de aviso, enlaces de WhatsApp/email y envío de email (Resend, opcional). */
import { type Curso, SISTEMA } from './catalogos';
import { fecha, urlBase } from './formato';
import { textoPromocion } from './promocion';

type Persona = { legajo?: string; jerarquia?: string | null; apellido?: string | null; nombre?: string | null };

export const tratamiento = (p: Persona) => `${p.jerarquia ?? ''} ${p.apellido ?? ''} ${p.nombre ?? ''}`.replace(/\s+/g, ' ').trim();
const lugar = (c: Curso) => c.lugar || c.modalidad || '';

export const mensajes = {
  convocatoria: (c: Curso, p: Persona) =>
    `*${SISTEMA}*\n\n${tratamiento(p)}: queda convocado/a al curso *${c.nombre}* (${c.caracter.toLowerCase()}).\n` +
    `📅 Del ${fecha(c.fecha_inicio)} al ${fecha(c.fecha_fin)} · ${c.horario ?? ''}\n📍 ${lugar(c)}\n🏫 ${c.escuela}\n` +
    'Presentarse 15 minutos antes, correctamente uniformado/a. La asistencia es obligatoria.',
  confirmacion: (c: Curso, p: Persona) =>
    `*${SISTEMA}*\n\n${tratamiento(p)}: tu inscripción a *${c.nombre}* quedó *CONFIRMADA*.\n📅 Inicio: ${fecha(c.fecha_inicio)} · ${c.horario ?? ''}\n📍 ${lugar(c)}`,
  recordatorio: (c: Curso, p: Persona) =>
    `*${SISTEMA}*\n\nRecordatorio: ${tratamiento(p)}, el curso *${c.nombre}* comienza el ${fecha(c.fecha_inicio)} a las ${c.horario ?? ''} en ${lugar(c)}.`,
  avalJefe: (c: Curso, p: Persona) =>
    `*${SISTEMA}*\n\n${tratamiento(p)} (legajo ${p.legajo}) se inscribió al curso voluntario *${c.nombre}* ` +
    `(${fecha(c.fecha_inicio)} al ${fecha(c.fecha_fin)}).\nSe solicita el aval de su dependencia en el sistema.` +
    (urlBase() ? `\n${urlBase()}/gestion/personal` : ''),
  rechazo: (c: Curso, p: Persona & { motivo?: string | null }) =>
    `*${SISTEMA}*\n\n${tratamiento(p)}: tu inscripción a *${c.nombre}* no fue aceptada.${p.motivo ? `\nMotivo: ${p.motivo}` : ''}`,
  resultado: (c: Curso, p: Persona & { estado?: string; nota?: number | null }) => {
    const txt = p.estado === 'APROBADO' ? 'APROBÓ' : p.estado === 'DESAPROBADO' ? 'DESAPROBÓ' : 'figura AUSENTE en';
    return `*${SISTEMA}*\n\n${tratamiento(p)}: ${txt} el curso *${c.nombre}*${p.nota ? ` con nota ${p.nota}` : ''}.` +
      (p.estado === 'APROBADO' ? '' : '\nConsultá en la escuela la fecha del examen recuperatorio.');
  },
  difusion: (c: Curso & { id?: string }) =>
    `📢 *${c.nombre}*\n` + (textoPromocion(c.promociones) ? `🎖️ *${textoPromocion(c.promociones)}*\n` : '') + `🏫 ${c.escuela}\n📅 Del ${fecha(c.fecha_inicio)} al ${fecha(c.fecha_fin)} · ${c.horas} hs\n` +
    `👥 ${c.destinatarios.join(', ')} · Cupo ${c.cupo}\n` +
    (c.caracter === 'Voluntario' ? `📝 Inscripción hasta el ${fecha(c.inscripcion_hasta)}` : '📌 Curso obligatorio: por designación') +
    (urlBase() && c.id ? `\n${urlBase()}/curso/${c.id}` : ''),
};

export const PLANTILLAS: Record<string, { texto: string; estados: string[] }> = {
  convocatoria: { texto: 'Convocatoria', estados: ['CONFIRMADA'] },
  confirmacion: { texto: 'Confirmación de inscripción', estados: ['CONFIRMADA'] },
  recordatorio: { texto: 'Recordatorio de inicio', estados: ['CONFIRMADA'] },
  resultado: { texto: 'Resultado del curso', estados: ['APROBADO', 'DESAPROBADO', 'AUSENTE'] },
  rechazo: { texto: 'Inscripción rechazada', estados: ['RECHAZADA'] },
};

/** Celular argentino → formato de WhatsApp (549 + característica + número, sin 0 ni 15) */
export function normalizarCelular(cel?: string | null) {
  let n = String(cel ?? '').replace(/\D/g, '');
  if (!n) return '';
  if (n.startsWith('54')) return n;
  if (n.startsWith('0')) n = n.slice(1);
  if ((n.length === 8 || n.length === 9) && n.startsWith('15')) n = '381' + n.slice(2);
  if (n.length === 12) for (const i of [3, 4, 2]) if (n.slice(i, i + 2) === '15') { n = n.slice(0, i) + n.slice(i + 2); break; }
  return '549' + n;
}

export const linkWhatsapp = (cel: string | null | undefined, texto: string) => {
  const n = normalizarCelular(cel);
  return `https://wa.me/${n}?text=${encodeURIComponent(texto)}`;
};

export const linkMail = (dest: string, asunto: string, texto: string) =>
  `mailto:${dest}?subject=${encodeURIComponent(asunto)}&body=${encodeURIComponent(texto.replace(/\*/g, ''))}`;

export const emailConfigurado = () => !!process.env.RESEND_API_KEY;

/** Envío por Resend (https://resend.com). Sin RESEND_API_KEY se usa el correo del usuario (mailto). */
export async function enviarEmail(dest: string, asunto: string, texto: string): Promise<{ ok: boolean; detalle: string }> {
  if (!dest?.includes('@')) return { ok: false, detalle: 'Sin email válido' };
  if (!emailConfigurado()) return { ok: false, detalle: 'Email automático no configurado' };
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: process.env.EMAIL_REMITENTE || 'Capacitaciones DGII <onboarding@resend.dev>', to: [dest], subject: asunto, text: texto.replace(/\*/g, '') }),
    });
    return r.ok ? { ok: true, detalle: 'enviado' } : { ok: false, detalle: `Error ${r.status}` };
  } catch (e: any) {
    return { ok: false, detalle: e?.message ?? 'falló el envío' };
  }
}
