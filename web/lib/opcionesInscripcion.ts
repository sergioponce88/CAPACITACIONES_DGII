import { db } from '@/lib/datos';

/** Jerarquías policiales de referencia: se usan solo si la base de personal todavía tiene pocas cargadas */
export const JERARQUIAS_BASE = [
  'Comisario General', 'Comisario Mayor', 'Comisario Inspector', 'Comisario', 'Subcomisario',
  'Oficial Principal', 'Oficial Inspector', 'Oficial Subinspector', 'Oficial Ayudante',
  'Suboficial Mayor', 'Suboficial Principal', 'Sargento Ayudante', 'Sargento Primero', 'Sargento',
  'Cabo Primero', 'Cabo', 'Agente',
];

type Opciones = { jerarquias: string[]; dependencias: string[] };
let memo: { t: number; v: Opciones } | null = null;
const TTL = 10 * 60 * 1000;
const ES = (a: string, b: string) => a.localeCompare(b, 'es');

/**
 * Opciones de los desplegables de la inscripción pública. Las jerarquías salen de las que ya usa la base de personal
 * (así se escriben igual que en el resto del sistema); si hay pocas, se usa la lista policial de referencia.
 * Las dependencias son las del catálogo (las mismas que ve cada jefe en «Mi personal»). Se guarda en memoria 10 minutos.
 */
export async function opcionesInscripcion(): Promise<Opciones> {
  if (memo && Date.now() - memo.t < TTL) return memo.v;
  const [{ data: p }, { data: d }] = await Promise.all([
    db().from('personal').select('jerarquia').eq('activo', true).not('jerarquia', 'is', null).limit(30000),
    db().from('dependencias').select('nombre, tipo').eq('activa', true).neq('tipo', 'externo').order('nombre'),
  ]);
  const enBase = [...new Set(((p ?? []) as any[]).map((x) => String(x.jerarquia ?? '').trim()).filter(Boolean))].sort(ES);
  const v: Opciones = {
    jerarquias: enBase.length >= 5 ? enBase : JERARQUIAS_BASE,
    dependencias: ((d ?? []) as any[]).map((x) => String(x.nombre)).sort(ES),
  };
  memo = { t: Date.now(), v };
  return v;
}
