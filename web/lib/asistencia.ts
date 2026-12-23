/** Asistencia por QR: el código del día se calcula con una clave del servidor (curso + fecha), así no se puede inventar ni usar otro día. */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { urlBase } from './formato';

const secreto = () => process.env.CERT_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || '';

export function codigoAsistencia(cursoId: string, fecha: string) {
  return createHmac('sha256', secreto()).update(`asistencia:${cursoId}:${fecha}`).digest('hex').slice(0, 16);
}

export function codigoAsistenciaValido(cursoId: string, fecha: string, codigo: string) {
  if (!secreto() || !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return false;
  const a = Buffer.from(codigoAsistencia(cursoId, fecha));
  const b = Buffer.from(String(codigo));
  return a.length === b.length && timingSafeEqual(a, b);
}

export const urlAsistencia = (cursoId: string, fecha: string) =>
  `${urlBase()}/asistencia/${cursoId}?${new URLSearchParams({ d: fecha, k: codigoAsistencia(cursoId, fecha) })}`;
