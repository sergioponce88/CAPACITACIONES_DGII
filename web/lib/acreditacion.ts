/** Acreditación de usuarios desde un Link de Carga: quién puede cargar con cada link. */
import { type Sesion, sesionOpcional } from './datos';
import type { LinkCarga } from './links';

/** Usuario que abrió el link y si corresponde a la Escuela, Instituto o Unidad a la que pertenece el link */
export async function usuarioDelLink(l: Pick<LinkCarga, 'dependencia_id' | 'destino'>): Promise<{ s: Sesion | null; autorizado: boolean }> {
  const s = await sesionOpcional();
  if (!s) return { s: null, autorizado: false };
  const autorizado = l.dependencia_id != null ? s.dependencia?.id === l.dependencia_id : s.mia === l.destino;
  return { s, autorizado };
}

export const normalizar = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
