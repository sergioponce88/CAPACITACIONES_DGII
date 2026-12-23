import Link from 'next/link';
import { notFound } from 'next/navigation';
import QRCode from 'qrcode';
import { urlAsistencia } from '@/lib/asistencia';
import { curso, db, puedeGestionar, sesion } from '@/lib/datos';
import { fecha, fechaHora, hoyISO } from '@/lib/formato';

export const dynamic = 'force-dynamic';

/** Pantalla del docente: QR del día para proyectar o imprimir, y quiénes ya marcaron presente */
export default async function AsistenciaQR({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ d?: string }> }) {
  const { id } = await params;
  const q = await searchParams;
  const s = await sesion();
  const c = await curso(id);
  if (!c || !puedeGestionar(s, c)) notFound();
  const hoy = hoyISO();
  const d = /^\d{4}-\d{2}-\d{2}$/.test(q.d ?? '') ? q.d! : hoy;
  const url = urlAsistencia(id, d);
  const qr = await QRCode.toDataURL(url, { margin: 1, width: 420 });

  const { data: marcas, error } = await db().from('asistencias').select('legajo, marcada_at').eq('curso_id', id).eq('fecha', d).order('marcada_at');
  const { data: insc } = await db().from('inscripciones').select('legajo, personal(jerarquia, apellido, nombre)').eq('curso_id', id).eq('estado', 'CONFIRMADA');
  const confirmados = ((insc ?? []) as any[]).sort((a, b) => `${a.personal?.apellido}`.localeCompare(`${b.personal?.apellido}`, 'es'));
  const hora = new Map(((marcas ?? []) as any[]).map((m) => [String(m.legajo), m.marcada_at as string]));
  const presentes = confirmados.filter((i) => hora.has(String(i.legajo))).length;
  const esHoy = d === hoy;

  return (
    <>
      <Link href={`/gestion/curso/${id}?ver=notas`} className="tenue">← Volver al curso</Link>
      <div className="cabecera" style={{ marginTop: 8 }}>
        <div><h1>📲 Asistencia por QR</h1><p>{c.nombre} · {fecha(d)}{esHoy ? ' (hoy)' : ''}</p></div>
      </div>
      {error && <div className="aviso error" role="alert">Falta ejecutar en Supabase el SQL <b>0016_asistencia_qr.sql</b> (carpeta supabase). {error.message}</div>}
      {!esHoy && <div className="aviso">Este QR es de otro día: no sirve para marcar hoy. Los cursantes solo pueden marcar con el QR del día en curso.</div>}
      <div className="grilla g2">
        <div className="panel" style={{ textAlign: 'center' }}>
          <div className="sub-titulo">Mostrá este QR en el aula</div>
          <img src={qr} alt="Código QR para marcar asistencia" width={320} height={320} style={{ background: '#fff', padding: 8, borderRadius: 12, maxWidth: '100%', height: 'auto' }} />
          <p className="tenue">Cada cursante lo escanea con el celular y pone su DNI. El código cambia cada día de cursada.</p>
          <a className="btn chico" href={url} target="_blank" rel="noreferrer">Abrir el enlace</a>
        </div>
        <div className="panel">
          <div className="sub-titulo">Presentes: {presentes} de {confirmados.length}</div>
          {!confirmados.length && <p className="tenue">No hay inscriptos confirmados en este curso.</p>}
          {confirmados.map((i) => {
            const h = hora.get(String(i.legajo));
            return (
              <div key={i.legajo} className={`insc-fila ${h ? 'tono-ok' : ''}`} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '4px 0' }}>
                <span>{i.personal?.jerarquia} <b>{i.personal?.apellido}</b>, {i.personal?.nombre}</span>
                <span className="tenue">{h ? `✅ ${fechaHora(h)}` : '—'}</span>
              </div>
            );
          })}
          <p className="tenue">Actualizá la página para ver las marcas nuevas.</p>
        </div>
      </div>
    </>
  );
}
