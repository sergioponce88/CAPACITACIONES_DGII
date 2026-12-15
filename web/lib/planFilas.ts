import type { Curso } from './catalogos';
import type { PlanFila } from './fichaDatos';
import { planAprobado } from './proyectos';

/** Propuestas aprobadas del ciclo que el usuario puede ver (todas para D.G.I.I.; las propias para una escuela), en el orden y con la numeración del plan */
export async function filasDelPlan(s: { esGestion?: boolean; mia?: string | null }, ciclo: number): Promise<PlanFila[]> {
  return (await planAprobado(ciclo))
    .filter((f) => s.esGestion || [f.c.escuela, f.c.propone].includes(s.mia as string))
    .map((f) => ({
      n: String(f.n).padStart(2, '0'),
      escuela: f.escuela,
      c: f.c as unknown as Curso,
      cursada: f.cursada?.etiqueta,
      continuacion: !!f.cursada?.continuacion,
    }));
}
