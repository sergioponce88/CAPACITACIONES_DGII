import { curso, puedeGestionar, sesion } from '@/lib/datos';
import { pdfFicha } from '@/lib/pdf';

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await sesion();
  const c = await curso(id);
  if (!c || (!puedeGestionar(s, c) && c.propone !== s.mia)) return new Response('No encontrado', { status: 404 });
  const bytes = await pdfFicha(c);
  return new Response(Buffer.from(bytes), { headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="ficha_${id.slice(0, 8)}.pdf"` } });
}
