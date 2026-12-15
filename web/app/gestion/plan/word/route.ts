import { cicloActual } from '@/lib/catalogos';
import { sesion } from '@/lib/datos';
import { filasDelPlan } from '@/lib/planFilas';
import { planWord } from '@/lib/word';

export const dynamic = 'force-dynamic';

/** Plan Anual completo en Word (.doc) editable: D.G.I.I. puede agregar encabezados de elevación o firmas antes de imprimir */
export async function GET(req: Request) {
  const s = await sesion();
  const ciclo = Number(new URL(req.url).searchParams.get('ciclo')) || cicloActual();
  const filas = await filasDelPlan(s, ciclo);
  if (!filas.length) return new Response('No hay propuestas aprobadas en este ciclo.', { status: 404 });
  return new Response('﻿' + planWord(ciclo, filas), {
    headers: { 'Content-Type': 'application/msword; charset=utf-8', 'Content-Disposition': `attachment; filename="Plan_Anual_Capacitacion_${ciclo}.doc"`, 'Cache-Control': 'no-store' },
  });
}
