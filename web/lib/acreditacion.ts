/** Acreditación de usuarios desde un Link de Carga: quién puede cargar con cada link. */
import { type Sesion, sesionOpcional } from './datos';
import type { LinkCarga } from './links';

/**
 * Usuario que abrió el link y si puede cargar con él.
 * Con el link vigente (lo verifica quien llama), todo usuario con sesión activa queda autorizado; si su dependencia
 * principal es otra (personal con funciones en más de una dependencia) se marca `esMultidependencia` para auditarlo.
 */
export async function usuarioDelLink(l: Pick<LinkCarga, 'dependencia_id' | 'destino'>): Promise<{ s: Sesion | null; autorizado: boolean; esMultidependencia: boolean }> {
  const s = await sesionOpcional();
  if (!s || (s as { activo?: boolean }).activo === false) return { s: null, autorizado: false, esMultidependencia: false };
  const propia = l.dependencia_id != null ? s.dependencia?.id === l.dependencia_id : s.mia === l.destino;
  return { s, autorizado: true, esMultidependencia: !propia };
}

export const normalizar = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
