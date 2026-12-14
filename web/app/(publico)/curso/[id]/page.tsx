import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Copiar } from '@/components/Copiar';
import { TarjetaCurso } from '@/components/TarjetaCurso';
import { EN_CARTELERA } from '@/lib/catalogos';
import { curso, ocupacion } from '@/lib/datos';
import { hoyISO } from '@/lib/formato';
import { linkWhatsapp, mensajes } from '@/lib/notif';
import { etiquetaCartelera } from '@/lib/validar';
import { Inscribir } from './Inscribir';

export const dynamic = 'force-dynamic';

export default async function DetalleCurso({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const c = await curso(id);
  if (!c || ![...EN_CARTELERA, 'FINALIZADO'].includes(c.estado)) notFound();
  const e = etiquetaCartelera(c, hoyISO());
  const libres = Math.max(0, c.cupo - ((await ocupacion([id]))[id]?.ocupados ?? 0));
  const difusion = mensajes.difusion(c);

  return (
    <>
      <Link href="/" className="tenue">← Volver a la cartelera</Link>
      <div style={{ marginTop: 10 }}>
        <TarjetaCurso c={c} etiqueta={<span className={`etiqueta ${e.clase}`}>{e.texto}</span>}
          extra={c.caracter === 'Voluntario' ? <>🪑 {libres} lugares disponibles</> : null} />
      </div>
      <div className="grilla g2" style={{ marginTop: 14 }}>
        <div className="panel">
          {c.difusion && <p>{c.difusion}</p>}
          <div className="sub-titulo">Objetivo</div><p>{c.objetivos}</p>
          <div className="sub-titulo">Contenidos</div><p style={{ whiteSpace: 'pre-wrap' }}>{c.contenidos}</p>
          {c.requisitos && <><div className="sub-titulo">Requisitos</div><p>{c.requisitos}</p></>}
          <div className="sub-titulo">Lugar y organización</div>
          <p>{c.lugar || c.modalidad} · Organiza: {c.organiza}</p>
          {!!c.docentes?.length && <><div className="sub-titulo">Docentes</div><p>{c.docentes.map((d) => d.nombre).join(' · ')}</p></>}
        </div>
        <div>
          {e.abierta ? <Inscribir cursoId={id} />
            : <div className="panel"><b>{e.texto}</b><p className="tenue">
              {c.caracter === 'Obligatorio' ? 'Este curso es obligatorio: el personal lo designa la escuela o su dependencia.' : 'La inscripción no está abierta en este momento.'}</p></div>}
          <div className="panel">
            <div className="sub-titulo">Difundir</div>
            <p className="tenue" style={{ whiteSpace: 'pre-wrap' }}>{difusion}</p>
            <div className="fila">
              <Copiar texto={difusion} />
              <a className="btn chico" style={{ flex: 'none' }} href={linkWhatsapp('', difusion)} target="_blank" rel="noreferrer">Compartir por WhatsApp</a>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
