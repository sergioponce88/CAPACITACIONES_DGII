import { codigoValido } from '@/lib/certificado';
import { db } from '@/lib/datos';
import { fecha } from '@/lib/formato';
import { lineaResolucion, resolucionDe } from '@/lib/resolucion';

export const dynamic = 'force-dynamic';

/** Verificación pública de un certificado: se llega escaneando el QR. Solo muestra lo mínimo (sin DNI ni nota). */
export default async function Verificar({ searchParams }: { searchParams: Promise<{ c?: string; l?: string; k?: string }> }) {
  const { c = '', l = '', k = '' } = await searchParams;
  const uuid = /^[0-9a-f-]{36}$/i.test(c);
  let datos: { nombre: string; curso: any } | null = null;

  if (uuid && l && k && codigoValido(c, l, k)) {
    const { data } = await db().from('inscripciones').select('estado, personal(jerarquia, apellido, nombre), curso:cursos(*)').eq('curso_id', c).eq('legajo', l).maybeSingle();
    const i = data as any;
    if (i?.estado === 'APROBADO' && i.curso) {
      datos = { nombre: `${i.personal?.jerarquia ?? ''} ${i.personal?.apellido ?? ''}, ${i.personal?.nombre ?? ''}`.replace(/\s+/g, ' ').trim(), curso: i.curso };
    }
  }

  const res = datos ? resolucionDe(datos.curso) : null;
  return (
    <div className="panel" style={{ maxWidth: 640, margin: '30px auto' }}>
      <h1 style={{ marginTop: 0 }}>Verificación de certificado</h1>
      {datos ? (
        <>
          <div className="aviso ok" role="status"><b>✅ Certificado auténtico.</b> Figura aprobado en los registros de la D.G.I.I.</div>
          <p style={{ fontSize: '1.2rem' }}><b>{datos.nombre}</b></p>
          <p>aprobó el curso <b>«{datos.curso.nombre}»</b>{datos.curso.edicion ? ` (${datos.curso.edicion})` : ''}</p>
          <p className="tenue">
            {fecha(datos.curso.fecha_inicio)} al {fecha(datos.curso.fecha_fin)} · {Number(datos.curso.horas)} horas<br />
            Organizó: {datos.curso.organiza || datos.curso.escuela}
            {res && <><br />{lineaResolucion(res)}</>}
          </p>
        </>
      ) : (
        <div className="aviso error" role="alert">
          <b>⛔ No se pudo verificar este certificado.</b> El código no es válido o la persona no figura como aprobada. Si tenés el papel en mano, consultá en la D.G.I.I.
        </div>
      )}
    </div>
  );
}
