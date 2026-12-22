import { type NextRequest } from 'next/server';
import { pdfCertificados } from '@/lib/certificado';
import { auditar, curso, db, puedeGestionar, sesion } from '@/lib/datos';
import { oficialHabilitado, paginaBloqueada, resolucionDe } from '@/lib/resolucion';

/** Certificados de los cursantes APROBADOS: uno (?legajo=) o todos. Mismo criterio que el acta: requiere la resolución registrada. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await sesion();
  const c = await curso(id);
  if (!c || !puedeGestionar(s, c)) return new Response('No encontrado', { status: 404 });
  if (!oficialHabilitado(c)) return paginaBloqueada('El certificado', `/gestion/curso/${id}`);
  const legajo = req.nextUrl.searchParams.get('legajo') ?? '';
  let q = db().from('inscripciones').select('legajo, nota, personal(*)').eq('curso_id', id).eq('estado', 'APROBADO');
  if (legajo) q = q.eq('legajo', legajo);
  const { data } = await q;
  const personas = ((data ?? []) as any[])
    .map((i) => ({ legajo: i.legajo, nota: i.nota, jerarquia: i.personal?.jerarquia, apellido: i.personal?.apellido, nombre: i.personal?.nombre, dni: i.personal?.dni }))
    .sort((a, b) => `${a.apellido}`.localeCompare(`${b.apellido}`, 'es'));
  if (!personas.length) return new Response('No hay cursantes aprobados para certificar.', { status: 404 });
  await auditar(s.legajo, 'certificados', `${c.nombre} · ${personas.length} emitido(s)`, { entidad: 'curso', entidad_id: id });
  const bytes = await pdfCertificados(c as any, personas, resolucionDe(c));
  return new Response(Buffer.from(bytes), {
    headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="certificados_${id.slice(0, 8)}.pdf"` },
  });
}
