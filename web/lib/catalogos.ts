/** Catálogos y reglas del Sistema de Capacitaciones D.G.I.I. */

export const SISTEMA = 'Capacitaciones D.G.I.I.';
export const INSTITUCION = 'Dirección General de Institutos e Instrucción · Policía de Tucumán';
export const DGII = 'Dirección General de Institutos e Instrucción';

export type Rol = 'admin' | 'dgii' | 'escuela' | 'unidad' | 'dependencia';
export const ROLES: Record<Rol, string> = {
  admin: 'Administrador', dgii: 'D.G.I.I.', escuela: 'Escuela / Instituto', unidad: 'Unidad Especial', dependencia: 'Dependencia',
};
export const TIPOS_DEPENDENCIA = ['dgii', 'escuela', 'unidad', 'dependencia', 'externo'] as const;

/** Público al que va dirigida una capacitación de Unidad Especial */
export type Publico = 'Oficiales' | 'Suboficiales' | 'Ambos';
export const PUBLICOS: Publico[] = ['Oficiales', 'Suboficiales', 'Ambos'];

/** Grupos de destinatarios (GRUPOS) que corresponden a cada público; 'Ambos' no restringe */
export const GRUPOS_POR_PUBLICO: Record<Publico, string[] | null> = {
  Oficiales: ['Oficiales Superiores', 'Oficiales Jefes', 'Oficiales Subalternos'],
  Suboficiales: ['Suboficiales', 'Agentes'],
  Ambos: null,
};

/**
 * Escuelas e Institutos habilitados para emitir links a Unidades Especiales y revisar sus propuestas
 * (aval previo antes de elevarlas a D.G.I.I.). Se reconocen por sigla, que no cambia aunque se edite el nombre.
 * `publico` fijo: se aplica solo; `null`: quien emite elige Oficiales, Suboficiales o Ambos.
 */
export const ESCUELAS_EMISORAS: { sigla: string; nombre: string; publico: Publico | null }[] = [
  { sigla: 'E.S.P.', nombre: 'Escuela Superior de Policía', publico: 'Oficiales' },
  { sigla: 'E.Sy.A.', nombre: 'Escuela de Suboficiales y Agentes "Agte. Juan José Vides"', publico: 'Suboficiales' },
  { sigla: 'C.I.T.T.U.', nombre: 'Centro de Instrucción y Tiro Táctico', publico: null },
  { sigla: 'Pollitos Azules', nombre: 'Dirección Jardín Materno Infantil "Pollitos Azules"', publico: null },
];
export const emisoraPorSigla = (sigla?: string | null) => ESCUELAS_EMISORAS.find((e) => e.sigla === (sigla ?? '').trim()) ?? null;

/** Destinatarios sugeridos al abrir el formulario de un link según su público */
export const destinatariosDe = (p?: string | null): string[] => GRUPOS_POR_PUBLICO[p as Publico] ?? [];

export const CARACTER = ['Obligatorio', 'Voluntario'] as const;
export const CARACTER_AYUDA: Record<string, string> = {
  Obligatorio: 'El personal es designado (por promoción de egreso o por su dependencia). No se autoinscribe.',
  Voluntario: 'El personal se inscribe solo desde Cursos disponibles con legajo y DNI, con aval de su jefe.',
};

export const TIPOS_CURSO = [
  'Capacitación por promoción de egreso', 'Curso extracurricular / especial', 'Jornada / taller',
  'Especialidad (Unidad Especial)', 'Diplomatura / trayecto acreditado', 'Externo (otra provincia u organismo)',
  'Carrera (de más de un año)',
];
export const PROMOCION = TIPOS_CURSO[0];

/** Clave para comparar tipos sin duplicar: minúsculas, sin tildes y con espacios simples (igual que la columna «clave» de la base) */
export const claveTipo = (v: string) =>
  String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

const CONECTORES = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'y', 'e', 'en', 'a', 'al', 'para', 'por', 'con', 'o', 'u']);
export const TIPO_MAX = 60;

/**
 * Deja el nombre de un tipo prolijo: espacios simples y mayúscula inicial.
 * Si lo escribieron todo en mayúsculas o todo en minúsculas, pone mayúscula en cada palabra (menos conectores: «de», «y», «en»…);
 * si ya tiene mayúsculas mezcladas (siglas, nombres propios) las respeta y solo asegura la primera letra.
 */
export function normalizarTipo(v: string) {
  const t = String(v ?? '').replace(/\s+/g, ' ').trim();
  if (!t) return '';
  const letras = t.replace(/[^A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/g, '');
  const mezcla = letras !== letras.toUpperCase() && letras !== letras.toLowerCase();
  if (mezcla) return t.charAt(0).toUpperCase() + t.slice(1);
  return t.toLowerCase().split(' ').map((p, i) => (i > 0 && CONECTORES.has(p) ? p : p.charAt(0).toUpperCase() + p.slice(1))).join(' ');
}

/** Mensaje de error si el texto no sirve como nombre de tipo (null si está bien) */
export function errorTipo(v: string) {
  const t = String(v ?? '').trim();
  if (t.length < 3) return 'El nombre del tipo debe tener al menos 3 letras.';
  if (t.length > TIPO_MAX) return `El nombre del tipo no puede superar los ${TIPO_MAX} caracteres.`;
  if (!/^[\p{L}\p{N}][\p{L}\p{N} /().,'"-]*$/u.test(t)) return 'El tipo solo puede llevar letras, números, espacios y / ( ) . , - ';
  return null;
}
export const MODALIDADES = ['Presencial', 'Virtual sincrónica', 'Virtual asincrónica', 'Semipresencial'];
export const AREAS = [
  'Jurídico-procesal y sumarial', 'Operativa y táctica', 'Tiro y uso racional de la fuerza', 'Investigación criminal',
  'Derechos humanos, género y diversidad', 'Niñez, adolescencia y familia', 'Tecnología, cibercrimen y evidencia digital',
  'Gestión, conducción y administración', 'Salud, primeros auxilios y calidad de vida', 'Comunicación, idiomas y lengua de señas',
  'Seguridad vial', 'Emergencias, siniestros y explosivos', 'Docencia y formación de formadores', 'Otra',
];
export const GRUPOS = [
  'Oficiales Superiores', 'Oficiales Jefes', 'Oficiales Subalternos', 'Suboficiales', 'Agentes',
  'Cadetes / Aspirantes', 'Personal civil', 'Personal de otras fuerzas',
];

/** Jerarquía → grupo de destinatarios. Verificar contra la Ley de Personal antes de usar en producción. */
export const JERARQUIAS: Record<string, string> = {
  'Comisario General': 'Oficiales Superiores', 'Comisario Mayor': 'Oficiales Superiores', 'Comisario Inspector': 'Oficiales Superiores',
  'Comisario Principal': 'Oficiales Jefes', 'Comisario': 'Oficiales Jefes', 'Subcomisario': 'Oficiales Jefes',
  'Oficial Principal': 'Oficiales Subalternos', 'Oficial Inspector': 'Oficiales Subalternos',
  'Oficial Ayudante': 'Oficiales Subalternos', 'Oficial Auxiliar': 'Oficiales Subalternos', 'Oficial Subayudante': 'Oficiales Subalternos',
  'Suboficial Mayor': 'Suboficiales', 'Suboficial Principal': 'Suboficiales', 'Sargento Ayudante': 'Suboficiales',
  'Sargento Primero': 'Suboficiales', 'Sargento': 'Suboficiales', 'Cabo Primero': 'Suboficiales', 'Cabo': 'Suboficiales',
  'Agente': 'Agentes', 'Personal Transitorio Policial': 'Agentes',
  'Cadete': 'Cadetes / Aspirantes', 'Aspirante': 'Cadetes / Aspirantes', 'Civil': 'Personal civil',
};
/**
 * Escalas equivalentes: el Personal Transitorio Policial (PTP) cuenta como Agentes (su grupo principal en JERARQUIAS) y también como Suboficiales,
 * para que pueda inscribirse en cursos dirigidos a Suboficiales y/o Agentes. Para validar destinatarios usá `gruposDe`, no `grupoDe`.
 */
const GRUPOS_EXTRA: Record<string, string[]> = { 'Personal Transitorio Policial': ['Suboficiales'] };
/** En la Policía de Tucumán no existe «Oficial Subinspector»: la jerarquía inicial de oficiales es «Oficial Subayudante». Textos viejos o abreviados se corrigen acá. */
export const ALIAS_JERARQUIA: Record<string, string> = {
  'oficial subinspector': 'Oficial Subayudante', 'subinspector': 'Oficial Subayudante', 'subayudante': 'Oficial Subayudante',
};
/** Jerarquía en minúsculas → nombre oficial (el padrón suele traerlas en MAYÚSCULAS, p. ej. «PERSONAL TRANSITORIO POLICIAL») */
const JERARQUIA_OFICIAL: Record<string, string> = Object.fromEntries(Object.keys(JERARQUIAS).map((k) => [k.toLowerCase(), k]));
export const normalizarJerarquia = (j?: string | null) => {
  const t = String(j ?? '').replace(/\s+/g, ' ').trim();
  const k = t.toLowerCase();
  return ALIAS_JERARQUIA[k] ?? JERARQUIA_OFICIAL[k] ?? t;
};
export const grupoDe = (jerarquia?: string | null) => JERARQUIAS[normalizarJerarquia(jerarquia)] ?? null;
/** Todos los grupos de destinatarios a los que pertenece una jerarquía (el principal primero, y los equivalentes) */
export const gruposDe = (jerarquia?: string | null): string[] => {
  const g = grupoDe(jerarquia);
  return g ? [g, ...(GRUPOS_EXTRA[normalizarJerarquia(jerarquia)] ?? [])] : [];
};

export const ESTADOS_CURSO: Record<string, { texto: string; clase: string }> = {
  BORRADOR: { texto: 'Borrador', clase: 'gris' },
  RECIBIDO: { texto: 'Recibido por la escuela', clase: 'celeste' },
  ENVIADO: { texto: 'Enviado a D.G.I.I.', clase: 'azul' },
  OBSERVADO: { texto: 'Observado', clase: 'ambar' },
  APROBADO: { texto: 'Aprobado', clase: 'ok' },
  PUBLICADO: { texto: 'Publicado en cursos disponibles', clase: 'ok' },
  EN_CURSO: { texto: 'En curso', clase: 'celeste' },
  FINALIZADO: { texto: 'Finalizado', clase: 'gris' },
  RECHAZADO: { texto: 'Rechazado', clase: 'rojo' },
  SUSPENDIDO: { texto: 'Suspendido', clase: 'violeta' },
};
export const EDITABLES = ['BORRADOR', 'OBSERVADO', 'RECIBIDO'];
export const EN_CARTELERA = ['PUBLICADO', 'EN_CURSO'];

export const ESTADOS_INSC: Record<string, { texto: string; clase: string }> = {
  PENDIENTE_PADRON: { texto: 'Pendiente de verificación de padrón', clase: 'ambar' },
  SOLICITADA: { texto: 'Espera aval del jefe', clase: 'celeste' },
  AVALADA: { texto: 'Avalada por la dependencia', clase: 'azul' },
  CONFIRMADA: { texto: 'Confirmada', clase: 'ok' },
  ESPERA: { texto: 'Lista de espera', clase: 'ambar' },
  RECHAZADA: { texto: 'Rechazada', clase: 'rojo' },
  BAJA: { texto: 'Baja', clase: 'gris' },
  APROBADO: { texto: 'Aprobó', clase: 'ok' },
  DESAPROBADO: { texto: 'Desaprobó', clase: 'rojo' },
  AUSENTE: { texto: 'Ausente', clase: 'gris' },
};
export const OCUPAN_CUPO = ['CONFIRMADA', 'APROBADO', 'DESAPROBADO', 'AUSENTE'];
export const VIAS: Record<string, string> = { AUTO: 'Autoinscripción', DEPENDENCIA: 'Designado por su dependencia', ESCUELA: 'Designado por la escuela / D.G.I.I.' };

// Reglas del reglamento de capacitaciones
export const NOTA_APROBACION = 6;
export const HORAS_MINIMAS = 15;
export const MAX_HS_DIA_HABIL = 10;
export const MAX_HS_DIA_INTERNADO = 14;
export const AVISO_CIERRE_DIAS = 5;
export const EVAL_SUGERIDA = 'Examen final escrito u oral. Escala de 1 a 10; aprueba con 6 o más. Ausente o menos de 6: aplazo y examen recuperatorio.';

export type Docente = { nombre: string; titulo?: string; organismo?: string; contacto?: string };
export type Curso = {
  id?: string; ciclo: number; estado?: string; caracter: string; propone: string; escuela: string; organiza?: string | null;
  nombre: string; edicion?: string | null; tipo?: string | null; area?: string | null; modalidad?: string | null;
  destinatarios: string[]; promociones?: string | null; cupo: number; horas: number; internado: boolean;
  fecha_inicio?: string | null; fecha_fin?: string | null; horario?: string | null; lugar?: string | null;
  inscripcion_desde?: string | null; inscripcion_hasta?: string | null; docentes: Docente[];
  objetivos?: string | null; contenidos?: string | null; normativa?: string | null; evaluacion?: string | null;
  requisitos?: string | null; certifica?: string | null; difusion?: string | null; observaciones?: string | null;
  historial?: { fecha: string; usuario: string; accion: string; comentario?: string }[]; canal?: string | null;
};

/** Campos de la ficha que se aceptan desde un formulario (lista blanca: el resto lo pone el servidor) */
export const CAMPOS_CURSO: (keyof Curso)[] = ['ciclo', 'caracter', 'propone', 'escuela', 'organiza', 'nombre', 'edicion', 'tipo', 'area', 'modalidad',
  'destinatarios', 'promociones', 'cupo', 'horas', 'internado', 'fecha_inicio', 'fecha_fin', 'horario', 'lugar', 'inscripcion_desde',
  'inscripcion_hasta', 'docentes', 'objetivos', 'contenidos', 'normativa', 'evaluacion', 'requisitos', 'certifica', 'difusion'];

/** Ciclo lectivo que se está planificando: desde octubre, el del año siguiente */
export function cicloActual() {
  const h = new Date();
  return h.getMonth() >= 9 ? h.getFullYear() + 1 : h.getFullYear();
}
