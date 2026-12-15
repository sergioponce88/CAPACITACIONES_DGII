// Plan Anual de Capacitación · utilidades de destino de publicación y documento adjunto del proyecto
import { db, dependencias, sigla } from '@/lib/datos';
import { hoyISO } from '@/lib/formato';
import { continuaciones, cursadaDe, type Cursada } from '@/lib/plurianual';

export const BUCKET = 'proyectos-adjuntos';
/** Estados que cuentan como «aprobado» y por lo tanto integran la Gran Propuesta del Plan Anual */
export const ESTADOS_PLAN = ['APROBADO', 'PUBLICADO', 'EN_CURSO', 'FINALIZADO'];
/** Estados en los que el curso ya está visible en la Cartelera Pública */
export const ESTADOS_CARTELERA = ['PUBLICADO', 'EN_CURSO', 'FINALIZADO'];
export const MAX_ADJUNTO = 10 * 1024 * 1024;

/** Roles que deciden por D.G.I.I. (mismo criterio que acciones.ts) */
export const decideDGII = (s: any) => !!s?.esGestion || ['dgii', 'admin'].includes(String(s?.rol ?? '').toLowerCase());

/** «Capacitación de Tiro Táctico» → «CapacitacionDeTiroTactico» (sin tildes ni símbolos, apto para nombre de archivo) */
export const juntar = (t: string, max = 40) =>
  String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, ' ').trim()
    .split(' ').filter(Boolean).map((p) => p[0].toUpperCase() + p.slice(1)).join('').slice(0, max);

export const extDe = (nombre?: string | null) => {
  const m = /\.([A-Za-z0-9]{2,5})$/.exec(nombre ?? '');
  return m ? m[1].toLowerCase() : 'pdf';
};
export const esPdf = (nombre?: string | null) => extDe(nombre) === 'pdf';

/** Ej.: 01_ESP_CursoDeTiro_2027.pdf */
export const nombreNormalizado = (n: number, escuela: string, curso: string, ciclo: number | string, archivo?: string | null) =>
  `${String(n).padStart(2, '0')}_${juntar(escuela, 14) || 'Escuela'}_${juntar(curso, 50) || 'Curso'}_${ciclo}.${extDe(archivo)}`;

export type FilaPlan = {
  n: number;
  c: any;
  escuela: string;
  enCartelera: boolean;
  enCalendario: boolean;
  reservado: boolean;
  tieneDoc: boolean;
  docNombre: string | null;
  descarga: string | null;
  pdf: boolean;
  visado: boolean;
  /** Carrera de más de un año: «Año k de n · Cohorte …». null si dura un solo año */
  cursada: Cursada | null;
};

/**
 * Todos los cursos aprobados del ciclo, numerados de forma estable (fecha de inicio, nombre, id).
 * Al final se suman las carreras plurianuales de ciclos anteriores que siguen cursándose este año («Año 2 de 3», etc.).
 */
export async function planAprobado(ciclo: number): Promise<FilaPlan[]> {
  const deps = await dependencias();
  const hoy = hoyISO();
  const { data } = await db().from('cursos').select('*').eq('ciclo', ciclo).in('estado', ESTADOS_PLAN);
  const ordenar = (a: any, b: any) =>
    String(a.fecha_inicio ?? '9999').localeCompare(String(b.fecha_inicio ?? '9999')) ||
    String(a.nombre).localeCompare(String(b.nombre), 'es') || String(a.id).localeCompare(String(b.id));
  const propios = ((data ?? []) as any[]).sort(ordenar).map((c) => ({ c, cursada: cursadaDe(c, ciclo, 0, hoy) }));
  const heredados = (await continuaciones(ciclo, hoy)).sort((a, b) => ordenar(a.c, b.c));
  return [...propios, ...heredados].map(({ c, cursada }, i) => {
    const esc = sigla(deps, c.escuela) || c.escuela;
    const tieneDoc = !!c.proyecto_archivo_url;
    const enCartelera = ESTADOS_CARTELERA.includes(c.estado);
    return {
      n: i + 1, c, escuela: esc, enCartelera,
      enCalendario: !!c.en_plan_anual,
      reservado: c.estado === 'APROBADO' && !!c.en_plan_anual,
      tieneDoc, docNombre: c.proyecto_archivo_nombre ?? null,
      // El nombre lleva el año del plan que se está armando (el mismo que usa la descarga con ?ciclo=)
      descarga: tieneDoc ? nombreNormalizado(i + 1, esc, c.nombre, ciclo, c.proyecto_archivo_nombre) : null,
      pdf: tieneDoc && esPdf(c.proyecto_archivo_nombre),
      visado: !!c.proyecto_visado_at,
      cursada: cursada.n > 1 ? cursada : null,
    };
  });
}

/** Nombre de descarga normalizado de un curso en el plan de `ciclo` (por defecto, el de su año de inicio; sin aprobar lleva «00») */
export async function nombreDescarga(c: { id: string; ciclo: number; escuela: string; nombre: string }, archivo?: string | null, ciclo?: number) {
  const año = ciclo && ciclo >= c.ciclo ? ciclo : c.ciclo;
  const f = (await planAprobado(año)).find((x) => x.c.id === c.id);
  if (f) return nombreNormalizado(f.n, f.escuela, c.nombre, año, archivo);
  const deps = await dependencias();
  return nombreNormalizado(0, sigla(deps, c.escuela) || c.escuela, c.nombre, año, archivo);
}

export const etiquetaDestino = (f: Pick<FilaPlan, 'enCartelera' | 'enCalendario'>) =>
  f.enCartelera && f.enCalendario ? '📢 Cursos disponibles + 🗓️ Calendario anual'
    : f.enCartelera ? '📢 Solo cursos disponibles'
    : f.enCalendario ? '🗓️ Reservado en calendario anual' : 'Sin destino';
