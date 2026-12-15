/** Ayudas de la Bandeja de revisión: quién cargó cada propuesta y qué cursos pueden estar repetidos. */
import { type Curso, ESTADOS_CURSO } from './catalogos';
import { similitud } from './validar';

export type Cargador = {
  /** Grado, apellido y legajo de quien cargó */
  persona: string;
  /** Escuela, Instituto o Unidad a la que pertenece el link */
  destino: string;
  /** Dependencia de origen cuando cargó un referente con funciones en más de una dependencia */
  origen: string | null;
  multidependencia: boolean;
  porLink: boolean;
};

/**
 * El servidor guarda «creado_por» como `link: <destino> · <grado apellido (legajo)>` y, si el referente cargó desde otra dependencia,
 * le suma ` · de <dependencia de origen>`. Se lee de ahí para no depender de columnas nuevas.
 */
export function quienCargo(c: { creado_por?: string | null }): Cargador {
  const raw = String(c.creado_por ?? '').trim();
  if (!raw.startsWith('link: ')) return { persona: raw || '—', destino: '', origen: null, multidependencia: false, porLink: false };
  const partes = raw.slice(6).split(' · ');
  const ultima = partes.length > 2 ? partes[partes.length - 1] : '';
  const origen = ultima.startsWith('de ') ? ultima.slice(3).trim() || null : null;
  return { persona: partes[1]?.trim() || '—', destino: partes[0]?.trim() ?? '', origen, multidependencia: !!origen, porLink: true };
}

export type Repetido = {
  id: string; nombre: string; quien: string; estado: string; fechas: string;
  /** 0 a 1: cuánto se parecen los nombres */
  parecido: number;
  /** Casi el mismo nombre: casi seguro es el mismo curso */
  identico: boolean;
  /** Mismo organizador dictando en fechas que se pisan */
  superpone: boolean;
};

const PARECIDO = 0.45;
const IDENTICO = 0.85;
const superponen = (a1?: string | null, a2?: string | null, b1?: string | null, b2?: string | null) => !!(a1 && a2 && b1 && b2 && a1 <= b2 && b1 <= a2);
const dmy = (v?: string | null) => (v ? v.slice(0, 10).split('-').reverse().join('/') : 's/f');

type Fila = Partial<Curso> & { id: string; estado: string };

/** Otros cursos del mismo ciclo (sin rechazados ni borradores) con tema parecido o que se pisan con el mismo organizador */
export function repetidosDe(c: Fila, todos: Fila[]): Repetido[] {
  const salida: Repetido[] = [];
  for (const o of todos) {
    if (o.id === c.id || o.ciclo !== c.ciclo || ['RECHAZADO', 'BORRADOR'].includes(o.estado)) continue;
    const parecido = similitud(c.nombre ?? '', o.nombre ?? '');
    const superpone = !!o.organiza && o.organiza === c.organiza && superponen(c.fecha_inicio, c.fecha_fin, o.fecha_inicio, o.fecha_fin);
    if (parecido < PARECIDO && !superpone) continue;
    salida.push({
      id: o.id, nombre: o.nombre ?? '', quien: o.propone || o.escuela || '—', estado: ESTADOS_CURSO[o.estado]?.texto ?? o.estado,
      fechas: `${dmy(o.fecha_inicio)} al ${dmy(o.fecha_fin)}`, parecido, identico: parecido >= IDENTICO, superpone,
    });
  }
  return salida.sort((a, b) => b.parecido - a.parecido).slice(0, 3);
}
