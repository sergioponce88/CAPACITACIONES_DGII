import { cicloActual, type Curso } from '@/lib/catalogos';
import { dependencias, sesion, sigla } from '@/lib/datos';
import { nombreArchivo } from '@/lib/fichaDatos';
import { pdfFicha } from '@/lib/pdf';
import { planAprobado } from '@/lib/proyectos';
import { documentoWord, fichaHtml } from '@/lib/word';

export const dynamic = 'force-dynamic';

/**
 * Descarga individual de una propuesta aprobada del Plan Anual: ?f=pdf (por defecto) o ?f=doc (Word editable).
 * Nombre del archivo: 01_IESP_Nombre_del_Curso_2027.pdf / .doc
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const url = new URL(req.url);
  const ciclo = Number(url.searchParams.get('ciclo')) || cicloActual();
  const formato = url.searchParams.get('f') === 'doc' ? 'doc' : 'pdf';
  const s = await sesion();
  // Solo propuestas aprobadas del plan y que el usuario puede ver (igual que el resto del Plan Anual)
  const f = (await planAprobado(ciclo)).find((x) => String(x.c.id) === id && (s.esGestion || [x.c.escuela, x.c.propone].includes(s.mia)));
  if (!f) return new Response('Propuesta no encontrada en el plan aprobado de este ciclo.', { status: 404 });

  const nombre = nombreArchivo(f.n, sigla(await dependencias(), f.escuela), f.c.nombre, ciclo, formato);
  const num = String(f.n).padStart(2, '0');
  const cursada = f.cursada?.etiqueta;
  const curso = f.c as unknown as Curso;

  if (formato === 'doc') {
    const html = documentoWord(`${num} · ${curso.nombre}`, fichaHtml(curso, { num, cursada }));
    return new Response('﻿' + html, {
      headers: { 'Content-Type': 'application/msword; charset=utf-8', 'Content-Disposition': `attachment; filename="${nombre}"`, 'Cache-Control': 'no-store' },
    });
  }
  const bytes = await pdfFicha(curso, num, cursada);
  return new Response(Buffer.from(bytes), {
    headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${nombre}"`, 'Cache-Control': 'no-store' },
  });
}
