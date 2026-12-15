/** Datos de la ficha de un proyecto aprobado, compartidos por el PDF y el Word (así los dos documentos dicen exactamente lo mismo). */
import type { Curso } from './catalogos';
import { fecha } from './formato';

/** Un proyecto aprobado del Plan Anual, listo para volcarse a un documento */
export type PlanFila = {
  /** Número de orden con dos dígitos: 01, 02, 03… */
  n: string;
  escuela: string;
  c: Curso;
  /** Etiqueta de carrera de varios años («Año 2 de 3»), si corresponde */
  cursada?: string;
  /** Carrera de un ciclo anterior que sigue cursándose: figura en el plan pero no suma horas ni plazas del año */
  continuacion?: boolean;
};

export function datosFicha(c: Curso) {
  const ins = c.caracter === 'Voluntario' ? `${fecha(c.inscripcion_desde)} al ${fecha(c.inscripcion_hasta)}` : 'Por designación';
  const filas: string[][] = [
    ['Carácter', c.caracter, 'Tipo', c.tipo ?? ''],
    ['Área', c.area ?? '', 'Modalidad', c.modalidad ?? ''],
    ['Propone', c.propone, 'Organiza', c.organiza ?? ''],
    ['Destinatarios', (c.destinatarios ?? []).join(', '), 'Promociones', c.promociones || '—'],
    ['Cupo', String(c.cupo), 'Carga horaria', `${c.horas} hs reloj${c.internado ? ' · internado' : ''}`],
    ['Fechas', `${fecha(c.fecha_inicio)} al ${fecha(c.fecha_fin)}`, 'Horario', c.horario ?? ''],
    ['Lugar', c.lugar || '—', 'Inscripción', ins],
  ];
  const candidatas: [string, string | null | undefined][] = [
    ['Fundamentación', (c as any).fundamentacion],
    ['Objetivos', c.objetivos],
    ['Contenidos mínimos', c.contenidos],
    ['Normativa de referencia', c.normativa],
    ['Evaluación y aprobación', c.evaluacion],
    ['Requisitos para los cursantes', c.requisitos],
    ['Certificación', c.certifica],
  ];
  const secciones = candidatas.filter(([, v]) => !!v) as [string, string][];
  const docentes = (c.docentes ?? []).filter((d) => d?.nombre?.trim());
  return { filas, secciones, docentes };
}

/** Cuadro resumen por escuela/unidad: solo cuenta lo que empieza en el ciclo (igual que los totales de /gestion/plan) */
export function resumenPorEscuela(filas: PlanFila[]) {
  const propias = filas.filter((f) => !f.continuacion);
  const mapa = new Map<string, { n: number; ob: number; h: number; cupo: number }>();
  for (const f of propias) {
    const r = mapa.get(f.escuela) ?? { n: 0, ob: 0, h: 0, cupo: 0 };
    r.n++; if (f.c.caracter === 'Obligatorio') r.ob++;
    r.h += Number(f.c.horas || 0); r.cupo += Number(f.c.cupo || 0);
    mapa.set(f.escuela, r);
  }
  const num = (v: number) => v.toLocaleString('es-AR');
  const lineas = [...mapa.entries()].sort(([a], [b]) => a.localeCompare(b, 'es'))
    .map(([e, r]) => [e, String(r.n), String(r.ob), String(r.n - r.ob), num(r.h), num(r.cupo)]);
  const t = [...mapa.values()].reduce((a, r) => ({ n: a.n + r.n, ob: a.ob + r.ob, h: a.h + r.h, cupo: a.cupo + r.cupo }), { n: 0, ob: 0, h: 0, cupo: 0 });
  return {
    cab: ['Escuela / Unidad', 'Propuestas', 'Obligatorias', 'Voluntarias', 'Horas reloj', 'Plazas'],
    filas: [...lineas, ['TOTAL', String(t.n), String(t.ob), String(t.n - t.ob), num(t.h), num(t.cupo)]],
    escuelas: mapa.size,
    heredadas: filas.length - propias.length,
  };
}

const parte = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

/** Nombre de descarga: 01_IESP_Nombre_del_Curso_2027.pdf */
export function nombreArchivo(n: string | number, sigla: string, nombre: string, ciclo: number | string, ext: 'pdf' | 'doc') {
  const nn = String(n).padStart(2, '0');
  const curso = parte(nombre).slice(0, 60).replace(/_+$/, '');
  return `${nn}_${parte(sigla) || 'DGII'}_${curso || 'Curso'}_${ciclo}.${ext}`;
}
