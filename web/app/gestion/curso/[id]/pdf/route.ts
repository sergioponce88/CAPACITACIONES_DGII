import { curso, puedeGestionar, sesion } from '@/lib/datos';
import { pdfFicha } from '@/lib/pdf';
import { oficialHabilitado } from '@/lib/resolucion';

/**
 * Ficha del curso en PDF.
 *  - Curso aprobado con su Resolución registrada → ficha oficial definitiva (con la Resolución en la carátula).
 *  - Cualquier otro caso → solo vista previa en BORRADOR, sin valor oficial (no sirve para tramitar en papel).
 */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await sesion();
  const c = await curso(id);
  if (!c || (!puedeGestionar(s, c) && c.propone !== s.mia)) return new Response('No encontrado', { status: 404 });
  const oficial = oficialHabilitado(c);
  const bytes = await pdfFicha(c, undefined, undefined, { borrador: !oficial });
  return new Response(Buffer.from(bytes), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${oficial ? 'ficha' : 'borrador_ficha'}_${id.slice(0, 8)}.pdf"`,
      'Cache-Control': 'no-store',
    },
  });
}
