const tz = 'America/Argentina/Tucuman';

export function fecha(v?: string | null) {
  if (!v) return '—';
  const d = v.length === 10 ? new Date(v + 'T12:00:00') : new Date(v);
  return d.toLocaleDateString('es-AR', { timeZone: tz, day: '2-digit', month: '2-digit', year: 'numeric' });
}

export function fechaHora(v?: string | null) {
  if (!v) return '—';
  return new Date(v).toLocaleString('es-AR', { timeZone: tz, day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
}

/** Fecha de hoy en Tucumán (AAAA-MM-DD) */
export function hoyISO() {
  return new Date().toLocaleDateString('en-CA', { timeZone: tz });
}

/** Suma días a una fecha AAAA-MM-DD */
export function sumarDias(iso: string, dias: number) {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

export const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
export const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** Acepta legajo (12345 → 12345@dominio) o un email completo */
export const legajoAEmail = (legajo: string) => {
  const v = legajo.trim().toLowerCase();
  if (v.includes('@')) return v;
  return `${v.replace(/[^a-z0-9._-]/g, '')}@${process.env.NEXT_PUBLIC_DOMINIO_LOGIN || 'capacitaciones.policia.tuc'}`;
};

/** Legajo o DNI sin puntos ni espacios */
export const limpiarDoc = (v: unknown) => String(v ?? '').trim().replace(/\.0$/, '').replace(/[.\s-]/g, '').toUpperCase();

export function mensajeError(e: any) {
  const m: string = e?.message ?? String(e);
  if (m.includes('row-level security')) return 'No tiene permiso para esta acción.';
  if (m.includes('Invalid login')) return 'Legajo o contraseña incorrectos.';
  if (m.includes('duplicate key')) return 'Ese registro ya existe.';
  return m;
}

export const urlBase = () => (process.env.NEXT_PUBLIC_URL_BASE || '').replace(/\/$/, '');
