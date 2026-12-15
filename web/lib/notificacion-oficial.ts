/**
 * Notificación obligatoria oficial: fórmula reglamentaria, fecha y hora límite (hora de Tucumán) y datos de la planilla.
 * Solo funciones puras y constantes: se usa tanto en el servidor como en el navegador.
 */

/** Tucumán está en UTC-3 todo el año (sin horario de verano) */
export const ZONA = 'America/Argentina/Tucuman';
const OFFSET_MS = 3 * 3_600_000;

/** Advertencia legal que va en el cartel de notificación de «Mis cursos» y en la planilla oficial */
export const LEYENDA_LEGAL =
  "Carácter OBLIGATORIO Y SIN PERJUICIO DEL SERVICIO. En caso de resultar desaprobado y/o registrar dos (2) o más inasistencias, será de aplicación el Artículo 91, Inciso 'h', de la Ley del Personal Policial N.º 3.823 (Inhabilitación para el ascenso).";

/** Columnas oficiales de la planilla de notificados */
export const COLUMNAS_PLANILLA = [
  'ORD', 'APELLIDO Y NOMBRE', 'GRADO', 'CARGO', 'D.N.I.', 'DESTINO', 'CELULAR', 'DIRECCION DE MAIL', 'FECHA NACIMIENTO', 'ESTADO / FECHA DE NOTIFICACION',
] as const;

/** "2026-11-05T10:00" (campo datetime-local, hora de Tucumán) → instante ISO en UTC. null si no es una fecha y hora válidas */
export function limiteDesdeInput(v: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(String(v ?? '').trim());
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  const base = new Date(Date.UTC(y, mo - 1, d, h, mi));
  if (base.getUTCFullYear() !== y || base.getUTCMonth() !== mo - 1 || base.getUTCDate() !== d || h > 23 || mi > 59) return null;
  return new Date(+base + OFFSET_MS).toISOString();
}

/** Instante ISO → valor para un campo datetime-local en hora de Tucumán ("2026-11-05T10:00") */
export const limiteAInput = (iso?: string | null) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isNaN(t) ? '' : new Date(t - OFFSET_MS).toISOString().slice(0, 16);
};

/** "05/11/2026" (hora de Tucumán) */
export const fechaAR = (iso?: string | null) => {
  const v = limiteAInput(iso);
  return v ? `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)}` : '';
};

/** "05/11/2026 10:00 hs" (hora de Tucumán) */
export const fechaHoraAR = (iso?: string | null) => {
  const v = limiteAInput(iso);
  return v ? `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)} ${v.slice(11, 16)} hs` : '';
};

/** Fecha (yyyy-mm-dd) en hora de Tucumán de un instante ISO */
export const diaAR = (iso?: string | null) => limiteAInput(iso).slice(0, 10);

/** ¿Ya pasó el límite? Sin límite nunca vence. */
export const limiteVencido = (limiteAt?: string | null, ahora: number = Date.now()) => {
  const t = limiteAt ? Date.parse(limiteAt) : NaN;
  return !Number.isNaN(t) && ahora > t;
};

/** ¿Se notificó después del límite? */
export const fueraDePlazo = (notificadoAt?: string | null, limiteAt?: string | null) => {
  const n = notificadoAt ? Date.parse(notificadoAt) : NaN, l = limiteAt ? Date.parse(limiteAt) : NaN;
  return !Number.isNaN(n) && !Number.isNaN(l) && n > l;
};

/** Texto del listado de DNIs pegado (Excel o texto) → DNIs únicos de 6 a 9 dígitos, y los renglones que no sirven */
export function parsearDnis(texto: string): { dnis: string[]; invalidos: string[] } {
  const vistos = new Set<string>(), invalidos: string[] = [];
  for (const crudo of String(texto ?? '').split(/[\s,;\t]+/)) {
    if (!crudo) continue;
    const d = crudo.replace(/\D/g, '');
    if (d.length >= 6 && d.length <= 9 && !/[A-Za-z]/.test(crudo)) vistos.add(d);
    else invalidos.push(crudo);
  }
  return { dnis: [...vistos], invalidos };
}
