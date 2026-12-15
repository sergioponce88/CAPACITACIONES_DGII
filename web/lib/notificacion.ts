/** Notificación obligatoria por promoción: estado de cada efectivo designado en un curso «Obligatorio». Sin dependencias de servidor. */
export const TZ_NOTIF = 'America/Argentina/Tucuman';
export type EstadoNotif = 'NOTIFICADO' | 'PENDIENTE' | 'VENCIDO';

/** AAAA-MM-DD en la hora de Tucumán */
export const diaLocal = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ_NOTIF }).format(new Date(iso));

/** Notificado si hay constancia; vencido si no se notificó y ya pasó la fecha límite; pendiente en cualquier otro caso */
export function estadoNotif(notificadoAt: string | null | undefined, limite: string | null | undefined, hoy: string): EstadoNotif {
  if (notificadoAt) return 'NOTIFICADO';
  if (limite && hoy > String(limite).slice(0, 10)) return 'VENCIDO';
  return 'PENDIENTE';
}

/** Se notificó, pero después de la fecha límite */
export const fueraDeTermino = (notificadoAt: string | null | undefined, limite: string | null | undefined) =>
  !!notificadoAt && !!limite && diaLocal(notificadoAt) > String(limite).slice(0, 10);

export const ETIQUETA_NOTIF: Record<EstadoNotif, { icono: string; texto: string; clase: string }> = {
  NOTIFICADO: { icono: '✅', texto: 'Notificado', clase: 'ok' },
  PENDIENTE: { icono: '⏳', texto: 'Pendiente de notificación', clase: 'ambar' },
  VENCIDO: { icono: '⚠️', texto: 'Vencido sin notificarse', clase: 'rojo' },
};

/** Estados de inscripción que cuentan como «designados» para la notificación */
export const NO_DESIGNADOS = ['BAJA', 'RECHAZADA', 'PENDIENTE_PADRON'];
