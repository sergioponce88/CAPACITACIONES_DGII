/**
 * Texto llamativo de la promoción de egreso a la que va dirigido un curso («PROMOCIÓN 2020»).
 * Sale del campo «promociones» de la ficha. Devuelve null si no hay ningún año, para no mostrar un cartel vacío.
 */
export function textoPromocion(promociones?: string | null): string | null {
  const t = String(promociones ?? '').trim();
  if (!t) return null;
  const anios = [...new Set(t.match(/(?:19|20)\d{2}/g) ?? [])];
  if (anios.length === 1) return `PROMOCIÓN ${anios[0]}`;
  if (anios.length > 1) return `PROMOCIONES ${anios.join(' · ')}`;
  return null;
}
