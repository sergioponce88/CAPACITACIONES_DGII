import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { cicloActual } from '@/lib/catalogos';
import { sesion } from '@/lib/datos';
import { pdfPlan } from '@/lib/pdf';
import { filasDelPlan } from '@/lib/planFilas';

export const dynamic = 'force-dynamic';

/** Plan Anual completo en PDF (A4): carátula, cuadro resumen y todas las propuestas aprobadas del ciclo */
export async function GET(req: Request) {
  const s = await sesion();
  const ciclo = Number(new URL(req.url).searchParams.get('ciclo')) || cicloActual();
  const filas = await filasDelPlan(s, ciclo);
  if (!filas.length) return new Response('No hay propuestas aprobadas en este ciclo.', { status: 404 });
  let logo: Uint8Array | undefined;
  try { logo = new Uint8Array(await readFile(path.join(process.cwd(), 'public', 'logo.png'))); } catch { /* sin escudo */ }
  const bytes = await pdfPlan(ciclo, filas, logo);
  return new Response(Buffer.from(bytes), {
    headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="Plan_Anual_Capacitacion_${ciclo}.pdf"`, 'Cache-Control': 'no-store' },
  });
}
