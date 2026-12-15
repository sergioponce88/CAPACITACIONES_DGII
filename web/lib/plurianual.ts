// Carreras plurianuales: un curso cuyo fin cae en un año posterior al ciclo de inicio figura en TODOS los Planes Anuales que abarca.
// Todo se deduce de ciclo + fecha_fin (no depende de columnas nuevas); duracion_anios / ciclo_fin en la base son un espejo para reportes SQL.
import { db } from '@/lib/datos';

/** Estados en los que una cohorte puede seguir cursando en años posteriores */
export const ESTADOS_CURSANDO = ['APROBADO', 'PUBLICADO', 'EN_CURSO'];
/** Inscripciones que cuentan como cursante activo (confirmado o ya con alguna nota aprobada; excluye bajas, aplazos y ausentes) */
export const INSC_ACTIVAS = ['CONFIRMADA', 'APROBADO'];

export const anioDe = (f?: string | null) => (f ? Number(String(f).slice(0, 4)) : NaN);
/** Último año calendario de la cursada (nunca anterior al ciclo) */
export const cicloFinDe = (c: { ciclo: number; fecha_fin?: string | null }) => {
  const y = anioDe(c.fecha_fin);
  return Number.isFinite(y) ? Math.max(Number(c.ciclo), y) : Number(c.ciclo);
};
export const aniosDe = (c: { ciclo: number; fecha_fin?: string | null }) => cicloFinDe(c) - Number(c.ciclo) + 1;
export const esPlurianual = (c: { ciclo: number; fecha_fin?: string | null }) => aniosDe(c) > 1;

export type Cursada = {
  /** Año de la cursada dentro de la carrera (1 = año de inicio) */
  k: number;
  /** Duración total en años */
  n: number;
  /** true cuando es un año posterior al de inicio (la carrera viene de un ciclo anterior) */
  continuacion: boolean;
  /** Cursantes activos hoy */
  activos: number;
  /** Cohorte aprobada que todavía no empezó (no tiene cursantes pero ya está programada en todos sus años) */
  programada: boolean;
  etiqueta: string;
};

/** «Año 2 de 3 · Cohorte 2027–2029 en curso» (vacío si el curso dura un solo año) */
export function etiquetaCursada(c: { ciclo: number; fecha_fin?: string | null; estado?: string }, k: number, n = aniosDe(c)) {
  if (n <= 1) return '';
  const fin = Number(c.ciclo) + n - 1;
  return `Año ${k} de ${n} · Cohorte ${c.ciclo}–${fin}${c.estado === 'EN_CURSO' ? ' en curso' : ''}`;
}

export function cursadaDe(c: any, ciclo: number, activos = 0, hoy = ''): Cursada {
  const n = aniosDe(c);
  const k = ciclo - Number(c.ciclo) + 1;
  return {
    k, n, continuacion: k > 1, activos,
    programada: activos === 0 && !!hoy && String(c.fecha_inicio ?? '') > hoy,
    etiqueta: etiquetaCursada(c, k, n),
  };
}

/**
 * Carreras de ciclos anteriores que siguen cursándose en `ciclo`: aprobadas/publicadas/en curso, con fin en ese año o después
 * y con cursantes activos (o aún sin empezar, en cuyo caso figuran como cohorte programada).
 */
export async function continuaciones(ciclo: number, hoy: string): Promise<{ c: any; cursada: Cursada }[]> {
  const { data } = await db().from('cursos').select('*').lt('ciclo', ciclo).gte('fecha_fin', `${ciclo}-01-01`).in('estado', ESTADOS_CURSANDO);
  const lista = (data ?? []) as any[];
  if (!lista.length) return [];
  const conteos = await Promise.all(lista.map(async (c) => {
    const { count } = await db().from('inscripciones').select('id', { count: 'exact', head: true }).eq('curso_id', c.id).in('estado', INSC_ACTIVAS);
    return count ?? 0;
  }));
  return lista
    .map((c, i) => ({ c, cursada: cursadaDe(c, ciclo, conteos[i], hoy) }))
    .filter((x) => x.cursada.activos > 0 || x.cursada.programada);
}
