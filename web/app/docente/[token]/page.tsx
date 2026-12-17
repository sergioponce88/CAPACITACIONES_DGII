import { AulaArmado } from '@/components/AulaArmado';
import { Mensajes } from '@/components/Mensajes';
import { db } from '@/lib/datos';
import { esVirtual } from '@/lib/aula';
import { fecha } from '@/lib/formato';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Aula Virtual · Instructor', robots: { index: false, follow: false } };

/**
 * Link directo del Instructor: sin usuario ni contraseña. El token identifica UN curso (columna cursos.aula_token) y solo permite
 * armar sus clases y su evaluación. No muestra alumnos, notas ni datos del padrón. La Escuela puede anularlo cuando quiera.
 */
export default async function PaginaDocente({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { token } = await params;
  const q = await searchParams;
  const { data, error } = /^[\w-]{20,80}$/.test(token)
    ? await db().from('cursos').select('id, nombre, escuela, organiza, modalidad, fecha_inicio, fecha_fin, estado').eq('aula_token', token).maybeSingle()
    : { data: null, error: null };
  const c = data as any;

  if (error || !c || !esVirtual(c.modalidad) || ['RECHAZADO'].includes(c.estado)) {
    return (
      <main style={{ maxWidth: 560, margin: '48px auto', padding: 16 }}>
        <div className="panel">
          <h1 style={{ marginTop: 0 }}>🔒 Link no válido</h1>
          <p>Este link del Aula Virtual no existe, fue anulado o el curso ya no tiene aula. Pedile uno nuevo a la Escuela que organiza el curso.</p>
        </div>
      </main>
    );
  }

  return (
    <main style={{ maxWidth: 900, margin: '0 auto', padding: 12 }}>
      <header style={{ margin: '8px 0 12px' }}>
        <div className="tenue">Policía de Tucumán · D.G.I.I. · Capacitaciones · Panel del Instructor</div>
        <h1 style={{ margin: '4px 0' }}>{c.nombre}</h1>
        <div className="tenue">🏫 {c.organiza || c.escuela} · {c.modalidad} · {fecha(c.fecha_inicio)} al {fecha(c.fecha_fin)}</div>
      </header>
      <Mensajes ok={q.ok} error={q.error} />
      <AulaArmado c={{ id: c.id, nombre: c.nombre }} modo="docente" token={token} />
    </main>
  );
}
