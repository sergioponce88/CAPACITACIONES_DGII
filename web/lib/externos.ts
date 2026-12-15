// Canal especial: personal del Servicio Penitenciario de Tucumán y de otras fuerzas (provinciales o federales).
// Vive aparte del padrón de la Policía de Tucumán («personal»): estas personas NUNCA se dan de alta en «personal».

export const FUERZAS_EXTERNAS = [
  { valor: 'Servicio Penitenciario de Tucumán', pideDetalle: false, ayuda: '' },
  { valor: 'Policía de otra provincia', pideDetalle: true, ayuda: 'Indicá de qué provincia (ej.: Policía de Salta).' },
  { valor: 'Fuerza Federal', pideDetalle: true, ayuda: 'Indicá cuál (Gendarmería, PFA, Prefectura, PSA…).' },
] as const;

export type FuerzaExterna = (typeof FUERZAS_EXTERNAS)[number]['valor'];

/** Estados de una inscripción externa (tabla inscripciones_externas) */
export const ESTADOS_EXT: Record<string, { texto: string; clase: string }> = {
  PENDIENTE_VALIDACION: { texto: 'Pendiente de validación (Otra fuerza)', clase: 'ambar' },
  CONFIRMADA: { texto: 'Confirmada', clase: 'celeste' },
  RECHAZADA: { texto: 'Rechazada', clase: 'gris' },
  BAJA: { texto: 'Baja', clase: 'gris' },
};

const norm = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * ¿El curso admite cursantes de otras fuerzas? Solo si entre sus destinatarios figura expresamente
 * «Personal de otras fuerzas» o un grupo externo (penitenciario, provincial, federal, externos).
 * Si el curso no lo dice, el canal queda cerrado (cierre por defecto).
 */
export function aceptaExternos(destinatarios: string[] | null | undefined): boolean {
  return (destinatarios ?? []).some((g) => /otras? fuerzas|externo|penitenciari|federal|provincial/.test(norm(String(g))));
}
