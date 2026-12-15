import { DGII } from '@/lib/catalogos';
import { db, type sesion } from '@/lib/datos';

/** Ayudas de la mensajería interna (Mesa General y mensajes directos entre dependencias). Solo servidor. */
export type SesionChat = Awaited<ReturnType<typeof sesion>>;
export type HiloChat = { tipo: string; dep_a: string | null; dep_b: string | null };

const rolDe = (s: SesionChat) => String((s as any).rol ?? '').toLowerCase();

/** D.G.I.I., Escuelas / Institutos y Unidades Especiales */
export const puedeChatear = (s: SesionChat) => ['admin', 'dgii', 'escuela', 'unidad'].includes(rolDe(s));
/** La Mesa General es de D.G.I.I. y las Escuelas / Institutos */
export const veMesa = (s: SesionChat) => ['admin', 'dgii', 'escuela'].includes(rolDe(s));
/** Todo el personal de D.G.I.I. comparte el buzón «Dirección General de Institutos e Instrucción» */
export const identidadChat = (s: SesionChat) => ((s as any).esGestion ? DGII : String((s as any).mia ?? ''));
export const tipoChat = (s: SesionChat) => ((s as any).esGestion ? 'dgii' : rolDe(s));
export const legajoChat = (s: SesionChat) => String((s as any).legajo ?? '');

export const puedeVerHilo = (s: SesionChat, h: HiloChat) =>
  h.tipo === 'MESA_GENERAL' ? veMesa(s) : !!identidadChat(s) && [h.dep_a, h.dep_b].includes(identidadChat(s));

/** Escuela ↔ Escuela, Escuela ↔ Unidad y D.G.I.I. ↔ Escuela/Unidad. No hay mensajes directos Unidad ↔ Unidad. */
export const parPermitido = (tipoA: string, tipoB: string) => !(tipoA === 'unidad' && tipoB === 'unidad');

export const esUuid = (v: unknown) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v ?? ''));

/** Mensajes sin leer para el globo del menú. Nunca rompe la navegación: si falta el SQL, devuelve 0. */
export async function noLeidosChat(s: SesionChat): Promise<number> {
  try {
    if (!puedeChatear(s)) return 0;
    const { data, error } = await db().rpc('chat_no_leidos', { p_legajo: legajoChat(s), p_dep: identidadChat(s), p_mesa: veMesa(s) });
    return error ? 0 : Number(data) || 0;
  } catch {
    return 0;
  }
}

export async function marcarLeido(hiloId: string, legajo: string, ultimoId: number) {
  if (!legajo || !ultimoId) return;
  await db().from('chat_lecturas').upsert(
    { hilo_id: hiloId, usuario: legajo, ultimo_id: ultimoId, actualizado_at: new Date().toISOString() },
    { onConflict: 'hilo_id,usuario' },
  );
}
