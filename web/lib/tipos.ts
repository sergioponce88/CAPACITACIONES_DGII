/** Tipos de capacitación dinámicos (tabla «tipos_capacitacion»). Solo servidor. */
import { claveTipo, errorTipo, normalizarTipo, TIPOS_CURSO } from './catalogos';
import { db } from './datos';

export type TipoCapacitacion = { id: number; nombre: string; clave: string; orden: number; activo: boolean; bloqueado: boolean; creado_por: string | null };

/**
 * Tipos activos para las tarjetas del formulario, en orden.
 * Si la tabla todavía no existe (falta correr 0005), cae al catálogo fijo para que el formulario siga andando.
 * `incluir` suma el tipo propio de un curso que se está editando aunque D.G.I.I. lo haya desactivado después.
 */
export async function tiposCurso(incluir?: string | null): Promise<string[]> {
  const { data, error } = await db().from('tipos_capacitacion').select('nombre, clave, orden, activo').eq('activo', true).order('orden').order('nombre');
  const lista = error || !data?.length ? [...TIPOS_CURSO] : (data as { nombre: string }[]).map((t) => t.nombre);
  const extra = String(incluir ?? '').trim();
  if (extra && !lista.some((t) => claveTipo(t) === claveTipo(extra))) lista.push(extra);
  return lista;
}

/**
 * Deja registrado un tipo escrito por un usuario y devuelve el nombre definitivo.
 *  - Normaliza las mayúsculas iniciales.
 *  - Si ya existe (aunque con otras mayúsculas, tildes o espacios) usa el nombre que ya está: no duplica.
 *  - Si es nuevo, lo agrega para todos los próximos formularios.
 * Nunca frena el envío de una propuesta por un problema de catálogo: si la tabla no existe o falla el alta, devuelve el nombre normalizado
 * y el curso se guarda igual con ese texto.
 */
export type ResTipo = { ok: boolean; tipo: string; nuevo: boolean; error?: string };

export async function resolverTipo(texto: string | null | undefined, usuario: string): Promise<ResTipo> {
  const crudo = String(texto ?? '').trim();
  if (!crudo) return { ok: true, tipo: '', nuevo: false };
  const nombre = normalizarTipo(crudo);
  const clave = claveTipo(nombre);

  // Un tipo del catálogo fijo se acepta tal cual (también cuando la tabla no existe)
  const fijo = TIPOS_CURSO.find((t) => claveTipo(t) === clave);

  const { data: existente, error: e1 } = await db().from('tipos_capacitacion').select('nombre').eq('clave', clave).maybeSingle();
  if (e1) return { ok: true, tipo: fijo ?? nombre, nuevo: false }; // sin la migración 0005
  if (existente) return { ok: true, tipo: existente.nombre as string, nuevo: false };
  if (fijo) return { ok: true, tipo: fijo, nuevo: false };

  const err = errorTipo(nombre);
  if (err) return { ok: false, tipo: '', nuevo: false, error: err };

  const { error: e2 } = await db().from('tipos_capacitacion').insert({ nombre, clave, orden: 100, activo: true, creado_por: usuario.slice(0, 200) });
  if (e2) {
    // Carrera: otro usuario lo agregó en el mismo instante
    const { data: ya } = await db().from('tipos_capacitacion').select('nombre').eq('clave', clave).maybeSingle();
    if (ya) return { ok: true, tipo: ya.nombre as string, nuevo: false };
    return { ok: true, tipo: nombre, nuevo: false };
  }
  return { ok: true, tipo: nombre, nuevo: true };
}
