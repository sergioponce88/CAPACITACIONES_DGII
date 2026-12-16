import { type NextRequest } from 'next/server';
import { auditar, curso, db, puedeGestionar, sesion } from '@/lib/datos';
import { pdfActa } from '@/lib/pdf';
import { oficialHabilitado, paginaBloqueada, resolucionDe } from '@/lib/resolucion';

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await sesion();
  const c = await curso(id);
  if (!c || !puedeGestionar(s, c)) return new Response('No encontrado', { status: 404 });
  // Primero aprobación y resolución en el sistema, después papel
  if (!oficialHabilitado(c)) return paginaBloqueada('El acta de notificación', `/gestion/curso/${id}`);
  const dep = req.nextUrl.searchParams.get('dep') ?? '';
  const { data } = await db().from('inscripciones').select('legajo, personal(*)').eq('curso_id', id).in('estado', ['CONFIRMADA', 'AVALADA']);
  const personas = ((data ?? []) as any[]).map((i) => ({ ...i.personal, legajo: i.legajo }))
    .filter((p) => !dep || (p.dependencia || 'Sin dependencia') === dep)
    .sort((a, b) => `${a.apellido}`.localeCompare(`${b.apellido}`));
  await db().from('notificaciones').insert(personas.map((p) => ({ curso_id: id, legajo: p.legajo, canal: 'Acta PDF', destino: dep || 'todas', asunto: 'Acta de notificación', estado: 'emitida', usuario: s.legajo })));
  await auditar(s.legajo, 'acta', `${c.nombre} ${dep}`);
  const bytes = await pdfActa(c, personas, dep, resolucionDe(c));
  return new Response(Buffer.from(bytes), { headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="acta_${id.slice(0, 8)}.pdf"` } });
}
