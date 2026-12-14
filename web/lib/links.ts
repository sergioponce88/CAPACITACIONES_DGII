/** Links de Carga del Plan Anual de Capacitación: tipo, estado y mensaje listo para WhatsApp. */
import { DGII, SISTEMA } from './catalogos';
import { fecha, hoyISO, urlBase } from './formato';

export type LinkCarga = {
  token: string;
  ciclo: number;
  destino: string;
  tipo_destino: 'escuela' | 'unidad' | 'dependencia' | 'externo' | null;
  dependencia_id: number | null;
  /** Quién revisa lo cargado (la propia escuela si el destino es una escuela; para una Unidad, la escuela emisora) */
  escuela: string;
  /** Quién emitió el link: D.G.I.I. (a Escuelas e Institutos) o una escuela emisora (a Unidades Especiales) */
  escuela_emisora: string | null;
  /** Para quiénes es la capacitación (links de Unidades Especiales) */
  publico: 'Oficiales' | 'Suboficiales' | 'Ambos' | null;
  referente_grado: string | null;
  referente_nombre: string | null;
  referente_cargo: string | null;
  whatsapp: string | null;
  email: string | null;
  vence: string;
  estado: 'ACTIVO' | 'CERRADO';
  activo: boolean;
  usos: number;
  accesos: number;
  ultimo_acceso_at: string | null;
  ultimo_uso_at: string | null;
  cerrado_at: string | null;
  cerrado_por: string | null;
  motivo_cierre: string | null;
  creado_por: string | null;
  creado_at: string;
  // Columnas de la vista v_links_carga
  vigente?: boolean;
  cursos_cargados?: number;
  en_revision?: number;
  observados?: number;
  aprobados?: number;
  rechazados?: number;
  ultimo_curso_at?: string | null;
  usuarios_acreditados?: number;
};

/** Máximo de usuarios que se pueden acreditar con un mismo link (limita el alcance si el link se filtra) */
export const MAX_USUARIOS_LINK = 5;

export const TIPOS_DESTINO: Record<string, string> = {
  escuela: 'Escuela / Instituto', unidad: 'Unidad Especial', dependencia: 'Dependencia', externo: 'Organismo externo',
};

/** Formato de los tokens (base64url) para descartar basura antes de consultar la base */
export const tokenValido = (t: string) => /^[A-Za-z0-9_-]{10,64}$/.test(t);
/** Referencia corta para auditoría: nunca se guarda el token completo en el registro */
export const refToken = (t: string) => `${t.slice(0, 8)}…`;

export const urlLink = (token: string) => `${urlBase()}/carga/${token}`;
export const vigente = (l: Pick<LinkCarga, 'estado' | 'vence'>) => l.estado === 'ACTIVO' && l.vence >= hoyISO();
/** El curso entra directo a D.G.I.I. (escuelas e institutos, o links que revisa D.G.I.I.) */
export const vaDirectoADGII = (l: Pick<LinkCarga, 'tipo_destino' | 'escuela'>) => l.tipo_destino === 'escuela' || l.escuela === DGII;

export function estadoLink(l: Pick<LinkCarga, 'estado' | 'vence'>) {
  if (l.estado === 'CERRADO') return { clave: 'cerrado', texto: 'Cerrado', clase: 'gris' };
  if (l.vence < hoyISO()) return { clave: 'vencido', texto: 'Vencido', clase: 'ambar' };
  return { clave: 'activo', texto: 'Activo', clase: 'ok' };
}

export const referente = (l: Pick<LinkCarga, 'referente_grado' | 'referente_nombre'>) =>
  [l.referente_grado, l.referente_nombre].filter(Boolean).join(' ').trim();

const receptor = (l: LinkCarga) => (vaDirectoADGII(l) ? 'la D.G.I.I.' : `${l.escuela}, que la avala antes de elevarla a la D.G.I.I.`);
const quienEmite = (l: LinkCarga) => (vaDirectoADGII(l) && l.tipo_destino === 'escuela' ? 'D.G.I.I.' : l.escuela_emisora || l.escuela);
const paraPublico = (l: LinkCarga) =>
  l.publico === 'Oficiales' ? ' (capacitación para *Oficiales*)' : l.publico === 'Suboficiales' ? ' (capacitación para *Suboficiales y Agentes*)'
    : l.publico === 'Ambos' ? ' (capacitación para *Oficiales y Suboficiales*)' : '';

/** Mensaje listo para pegar en WhatsApp: enlace, instrucciones breves y fecha límite */
export function mensajeLinkCarga(l: LinkCarga) {
  const quien = referente(l);
  const saludo = quien ? `${quien}${l.referente_cargo ? ` (${l.referente_cargo})` : ''}` : `Responsable de ${l.destino}`;
  return [
    `*${SISTEMA} · Plan Anual de Capacitación ${l.ciclo}*`,
    '',
    `${saludo}:`,
    `Se solicita cargar las propuestas de cursos de *${l.destino}*${paraPublico(l)} para el ciclo lectivo ${l.ciclo} en el siguiente enlace:`,
    '',
    `🔗 ${urlLink(l.token)}`,
    '',
    '*Instrucciones:*',
    '1. Ingresar al enlace y acreditarse: *"Soy nuevo / Acreditarme"* (legajo, DNI y datos personales) o *"Ya tengo usuario"*.',
    '2. Completar un formulario por cada curso. Con este mismo enlace se cargan todos los que hagan falta.',
    '3. Tener a mano: nombre del curso, destinatarios, carga horaria, fechas, docentes, objetivos y contenidos.',
    `4. Al enviar, la propuesta llega a ${receptor(l)}.`,
    '5. El enlace es propio de la unidad: no reenviarlo fuera de ella.',
    '',
    `⏰ *Fecha límite: ${fecha(l.vence)}*. Después el enlace se cierra solo.`,
    '',
    `Consultas: ${quienEmite(l)}.`,
  ].join('\n');
}
