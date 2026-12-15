/** Validaciones de la ficha del curso y de la inscripción (se usan en el navegador y en el servidor). */
import {
  AVISO_CIERRE_DIAS, type Curso, gruposDe, HORAS_MINIMAS, MAX_HS_DIA_HABIL, MAX_HS_DIA_INTERNADO, PROMOCION,
} from './catalogos';

const aFecha = (v?: string | null) => (v && /^\d{4}-\d{2}-\d{2}/.test(v) ? new Date(v.slice(0, 10) + 'T12:00:00') : null);
const DIA = 86_400_000;

export function diasCorridos(ini?: string | null, fin?: string | null) {
  const a = aFecha(ini), b = aFecha(fin);
  return a && b && b >= a ? Math.round((+b - +a) / DIA) + 1 : 0;
}

export function diasHabiles(ini?: string | null, fin?: string | null) {
  const a = aFecha(ini), b = aFecha(fin);
  if (!a || !b || b < a) return 0;
  let n = 0;
  for (let t = +a; t <= +b; t += DIA) { const d = new Date(t).getDay(); if (d !== 0 && d !== 6) n++; }
  return n;
}

export function cargaDiaria(horas: number, ini?: string | null, fin?: string | null, internado = false) {
  const d = internado ? diasCorridos(ini, fin) : diasHabiles(ini, fin);
  return d ? Math.round((Number(horas || 0) / d) * 10) / 10 : 0;
}

const largo = (v?: string | null) => String(v ?? '').trim().length;

export function pasoBasico(c: Partial<Curso>) {
  const e: string[] = [];
  if (largo(c.nombre) < 8) e.push('Escribí el nombre completo del curso (mínimo 8 caracteres).');
  if (!c.caracter) e.push('Elegí si es obligatorio o voluntario.');
  if (!c.tipo) e.push('Elegí el tipo de capacitación.');
  if (!c.area) e.push('Elegí el área temática.');
  if (!largo(c.organiza)) e.push('Indicá quién organiza o dicta el curso.');
  if (!c.modalidad) e.push('Elegí la modalidad.');
  return e;
}

export function pasoDestinatarios(c: Partial<Curso>) {
  const e: string[] = [];
  if (!c.destinatarios?.length) e.push('Elegí al menos un grupo de destinatarios.');
  if (!(Number(c.cupo) >= 1)) e.push('El cupo debe ser de al menos 1 cursante.');
  if (c.tipo === PROMOCION) {
    const promos = String(c.promociones ?? '').match(/\d{4}/g) ?? [];
    if (!promos.length) e.push('Una capacitación por promoción debe indicar la o las promociones (ej.: 2017).');
    else if (promos.some((p) => Number(p) >= Number(c.ciclo))) e.push('Las promociones deben ser anteriores al ciclo lectivo.');
  }
  return e;
}

/** Nota informativa (no bloqueante) para charlas, talleres y jornadas de menos de 15 hs cátedra. null si no corresponde. */
export function notaActividadBreve(c: Partial<Curso>): string | null {
  const horas = Number(c.horas || 0);
  return horas > 0 && horas < HORAS_MINIMAS
    ? `Actividad breve: ${horas} hs, menos de ${HORAS_MINIMAS} hs cátedra (charla, taller o jornada). Es solo informativo: podés continuar y enviarla normalmente.`
    : null;
}

export function pasoFechas(c: Partial<Curso>) {
  const e: string[] = [], a: string[] = [];
  const ini = aFecha(c.fecha_inicio), fin = aFecha(c.fecha_fin);
  const horas = Number(c.horas || 0);
  if (!ini || !fin) { e.push('Indicá fecha de inicio y de finalización.'); return { errores: e, avisos: a }; }
  if (fin < ini) e.push('La fecha de finalización es anterior a la de inicio.');
  if (ini.getFullYear() !== Number(c.ciclo)) e.push(`El curso debe empezar dentro del ciclo lectivo ${c.ciclo}.`);
  if (horas <= 0) e.push('Indicá la carga horaria en horas reloj.');
  if (horas > 0 && fin >= ini) {
    const hd = cargaDiaria(horas, c.fecha_inicio, c.fecha_fin, !!c.internado);
    const tope = c.internado ? MAX_HS_DIA_INTERNADO : MAX_HS_DIA_HABIL;
    const base = c.internado ? 'día corrido' : 'día hábil';
    if (hd === 0) e.push('Entre esas fechas no hay días hábiles: revisá las fechas o marcá régimen de internado.');
    else if (hd > tope) e.push(`${horas} hs entre esas fechas son ${hd} hs por ${base}: no es posible. Revisá si son horas cátedra, ampliá las fechas o marcá régimen de internado.`);
    else if (hd > 8) a.push(`Carga intensa: ${hd} hs por ${base}.`);
  }
  // Menos de 15 hs ya NO es un error ni un aviso de alerta: es solo una nota informativa (ver notaActividadBreve)
  if (c.caracter === 'Voluntario') {
    const d = aFecha(c.inscripcion_desde), h = aFecha(c.inscripcion_hasta);
    if (!d || !h) e.push('Un curso voluntario necesita período de inscripción (apertura y cierre).');
    else {
      if (h < d) e.push('El cierre de inscripción es anterior a la apertura.');
      if (h >= ini) e.push('La inscripción debe cerrar antes de la fecha de inicio.');
    }
  }
  if (['Presencial', 'Semipresencial'].includes(String(c.modalidad)) && !largo(c.lugar)) e.push('Indicá el lugar de realización.');
  if (!largo(c.horario)) e.push('Indicá el horario (desde y hasta).');
  return { errores: e, avisos: a };
}

export function pasoDocentes(c: Partial<Curso>) {
  const docentes = (c.docentes ?? []).filter((d) => largo(d.nombre));
  if (!docentes.length) return ['Cargá al menos un docente o instructor responsable.'];
  const sinDato = docentes.filter((d) => !largo(d.titulo) && !largo(d.organismo)).map((d) => d.nombre);
  return sinDato.length ? [`Indicá título u organismo de: ${sinDato.join(', ')}.`] : [];
}

export function pasoContenidos(c: Partial<Curso>) {
  const e: string[] = [];
  if (largo(c.objetivos) < 30) e.push('Desarrollá el objetivo (mínimo 30 caracteres).');
  if (largo(c.contenidos) < 60) e.push('Desarrollá los contenidos mínimos (mínimo 60 caracteres).');
  if (!largo(c.evaluacion)) e.push('Indicá cómo se evalúa y aprueba.');
  return e;
}

export function fichaCompleta(c: Partial<Curso>) {
  const f = pasoFechas(c);
  return {
    errores: [...pasoBasico(c), ...pasoDestinatarios(c), ...f.errores, ...pasoDocentes(c), ...pasoContenidos(c)],
    avisos: f.avisos,
  };
}

// ── Cruces con el resto del plan ─────────────────────────────────────
const VACIAS = new Set(('de la el los las y en para del con sobre curso jornada taller capacitacion basico basica nivel al a por un una o e ley ' +
  'personal policial policia i ii iii iv v vi vii viii ix x xi xii xiii xiv xv xvi xvii xviii xix xx xxv').split(' '));

export function palabras(t: string) {
  const n = t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  return new Set((n.match(/[a-z0-9]+/g) ?? []).filter((w) => w.length > 2 && !VACIAS.has(w)));
}

export function similitud(a: string, b: string) {
  const pa = palabras(a), pb = palabras(b);
  if (!pa.size || !pb.size) return 0;
  let comun = 0;
  pa.forEach((w) => { if (pb.has(w)) comun++; });
  return comun / (pa.size + pb.size - comun);
}

const superponen = (a1?: string | null, a2?: string | null, b1?: string | null, b2?: string | null) =>
  !!(a1 && a2 && b1 && b2 && a1 <= b2 && b1 <= a2);

export function cruces(c: Partial<Curso>, otros: Partial<Curso>[], umbral = 0.45) {
  const avisos: string[] = [];
  for (const o of otros) {
    if (o.id === c.id || ['RECHAZADO', 'BORRADOR'].includes(String(o.estado))) continue;
    if (similitud(c.nombre ?? '', o.nombre ?? '') >= umbral)
      avisos.push(`Tema parecido: «${o.nombre}» (${o.escuela || o.propone}, ${o.fecha_inicio ?? 'sin fecha'}). Evaluá unificarlos.`);
    if (o.organiza && o.organiza === c.organiza && superponen(c.fecha_inicio, c.fecha_fin, o.fecha_inicio, o.fecha_fin))
      avisos.push(`${c.organiza} dicta «${o.nombre}» en fechas superpuestas: revisá instructores.`);
  }
  return avisos;
}

// ── Inscripción y cartelera ──────────────────────────────────────────
export function puedeInscribirse(c: Curso, efectivo: { jerarquia?: string | null }, hoy: string) {
  if (c.caracter !== 'Voluntario') return 'Es un curso obligatorio: la designación la hace la escuela o tu dependencia.';
  if (c.estado !== 'PUBLICADO') return 'El curso no tiene la inscripción abierta.';
  if (c.inscripcion_desde && hoy < c.inscripcion_desde) return `La inscripción abre el ${c.inscripcion_desde.split('-').reverse().join('/')}.`;
  if (c.inscripcion_hasta && hoy > c.inscripcion_hasta) return 'La inscripción ya cerró.';
  // Basta con que alguno de sus grupos (p. ej. Personal Transitorio Policial = Agentes y Suboficiales) esté entre los destinatarios
  const gs = gruposDe(efectivo.jerarquia);
  if (c.destinatarios?.length && gs.length && !gs.some((g) => c.destinatarios.includes(g))) return `El curso está destinado a: ${c.destinatarios.join(', ')}.`;
  return '';
}

/** Etiqueta de la cartelera: texto y clase de color */
export function etiquetaCartelera(c: Curso, hoy: string): { texto: string; clase: string; abierta: boolean } {
  const ini = c.fecha_inicio ?? '', fin = c.fecha_fin ?? '';
  if (ini && fin && ini <= hoy && hoy <= fin) return { texto: 'En curso', clase: 'celeste', abierta: false };
  if (fin && hoy > fin) return { texto: 'Finalizado', clase: 'gris', abierta: false };
  if (c.caracter === 'Obligatorio') return { texto: 'Obligatorio · por designación', clase: 'violeta', abierta: false };
  if (c.inscripcion_desde && hoy < c.inscripcion_desde)
    return { texto: `Inscripción desde el ${c.inscripcion_desde.slice(8, 10)}/${c.inscripcion_desde.slice(5, 7)}`, clase: 'azul', abierta: false };
  if (c.inscripcion_hasta && hoy <= c.inscripcion_hasta) {
    const faltan = diasCorridos(hoy, c.inscripcion_hasta) - 1;
    if (faltan <= AVISO_CIERRE_DIAS)
      return { texto: faltan === 0 ? 'Cierra hoy' : `Cierra en ${faltan} día${faltan > 1 ? 's' : ''}`, clase: 'rojo', abierta: c.estado === 'PUBLICADO' };
    return { texto: 'Inscripción abierta', clase: 'ok', abierta: c.estado === 'PUBLICADO' };
  }
  return { texto: 'Inscripción cerrada', clase: 'gris', abierta: false };
}
