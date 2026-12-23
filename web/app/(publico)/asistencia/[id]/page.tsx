import { codigoAsistenciaValido } from '@/lib/asistencia';
import { db } from '@/lib/datos';
import { fecha as fmt, hoyISO } from '@/lib/formato';
import { Marcar } from './Marcar';

export const dynamic = 'force-dynamic';

/** Página que abre el QR de asistencia: el cursante pone su DNI y queda marcado el día */
export default async function Asistencia({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ d?: string; k?: string }> }) {
  const { id } = await params;
  const { d = '', k = '' } = await searchParams;
  if (!codigoAsistenciaValido(id, d, k)) return <div className="aviso error" role="alert">⛔ El código QR no es válido. Pedí al docente que lo muestre de nuevo.</div>;
  const { data: c } = await db().from('cursos').select('nombre, escuela, horario, lugar').eq('id', id).maybeSingle();
  if (!c) return <div className="aviso error">El curso no existe.</div>;
  if (d !== hoyISO()) return <div className="aviso error" role="alert">⛔ Este QR es del {fmt(d)}. Escaneá el QR de hoy.</div>;
  return (
    <>
      <div className="cabecera"><div><h1>📲 Asistencia</h1><p>{c.nombre} · {c.escuela} · {fmt(d)}</p></div></div>
      <Marcar cursoId={id} fecha={d} codigo={k} />
    </>
  );
}
