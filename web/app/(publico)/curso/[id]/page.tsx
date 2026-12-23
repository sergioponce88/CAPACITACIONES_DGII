import Link from 'next/link';
import { notFound } from 'next/navigation';
import { BannerCurso } from '@/components/BannerCurso';
import { Copiar } from '@/components/Copiar';
import { Caracter } from '@/components/Etiqueta';
import { EN_CARTELERA } from '@/lib/catalogos';
import { curso, db, ocupacion } from '@/lib/datos';
import { fecha, hoyISO } from '@/lib/formato';
import { lineaResolucion, resolucionDe } from '@/lib/resolucion';
import { linkWhatsapp, mensajes } from '@/lib/notif';
import { aceptaExternos } from '@/lib/externos';
import { etiquetaCartelera } from '@/lib/validar';
import { textoPromocion } from '@/lib/promocion';
import { Inscribir } from './Inscribir';

export const dynamic = 'force-dynamic';

export default async function DetalleCurso({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const c = await curso(id);
  if (!c || ![...EN_CARTELERA, 'FINALIZADO'].includes(c.estado)) notFound();
  const e = etiquetaCartelera(c, hoyISO());
  const voluntario = c.caracter === 'Voluntario';
  const libres = Math.max(0, c.cupo - ((await ocupacion([id]))[id]?.ocupados ?? 0));
  const difusion = mensajes.difusion(c);
  const abierta = voluntario && e.abierta;
  const docentes = (c.docentes ?? []).filter((d) => d.nombre?.trim());
  const claseLugares = libres === 0 ? 'cero' : libres <= Math.max(3, Math.round(c.cupo * 0.15)) ? 'poco' : 'ok';
  // Flyer del curso (consulta aparte: no falla si aún no se corrió el SQL de banners)
  const { data: bn } = await db().from('cursos').select('banner_url').eq('id', id).maybeSingle();
  const banner = ((bn as any)?.banner_url as string | null) ?? null;
  // Resolución de aprobación (consulta aparte: no falla si aún no se corrió el SQL 0014)
  const { data: rs } = await db().from('cursos')
    .select('resolucion_nombre, resolucion_numero, resolucion_anio, resolucion_fecha, resolucion_autoridad, resolucion_registrada_at')
    .eq('id', id).maybeSingle();
  const resolucion = resolucionDe(rs);
  const promocion = textoPromocion(c.promociones);
  const admiteExternos = aceptaExternos(c.destinatarios);
  // El título ya figura en grande en el encabezado: la bajada de difusión solo se muestra si aporta algo más que repetir el nombre del curso
  const plano = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const bajada = c.difusion && plano(c.difusion).replace(plano(c.nombre), '').trim().length > 12 ? c.difusion : null;

  return (
    <>
      <section className={`cz-ficha-cab ${abierta ? 'abierta' : ''}`}>
        <BannerCurso banner={banner} nombre={c.nombre} escuela={c.organiza || c.escuela} area={c.area} tipo={c.tipo} caracter={c.caracter}
          modalidad={c.modalidad} rango={`${fecha(c.fecha_inicio)} al ${fecha(c.fecha_fin)}`} horario={c.horario} lugar={c.lugar} horas={Number(c.horas)}
          cta={abierta ? 'Inscripción abierta' : undefined} ctaAbierta promocion={promocion} variante="cabecera" />
        {promocion && (
          <div className="cz-promo grande" role="note">
            <span aria-hidden>📣</span><span>{promocion}</span>
            <small style={{ flexBasis: '100%', letterSpacing: '.04em', fontWeight: 700 }}>Curso destinado al personal de {promocion.startsWith('PROMOCIONES') ? 'esas promociones' : 'esa promoción'} de egreso</small>
          </div>
        )}
        <div className="cz-badges">
          <Caracter valor={c.caracter} />
          <span className={`etiqueta ${e.clase}`}>{e.texto}</span>
          {c.modalidad && <span className="etiqueta gris">{c.modalidad}</span>}
          {c.tipo && <span className="etiqueta celeste">{c.tipo}</span>}
        </div>
        <h1>{c.nombre}{c.edicion ? ` · ${c.edicion}` : ''}</h1>
        <p className="cz-escuela">🏫 Dicta: {c.organiza || c.escuela}{c.organiza && c.organiza !== c.escuela ? ` · ${c.escuela}` : ''}</p>

        <div className="cz-hechos">
          <div className="cz-hecho"><small>📅 Fechas</small><b>{fecha(c.fecha_inicio)} al {fecha(c.fecha_fin)}</b></div>
          <div className="cz-hecho"><small>🕒 Horario</small><b>{c.horario || 'A confirmar'}</b></div>
          <div className="cz-hecho"><small>⏱️ Carga horaria</small><b>{Number(c.horas)} hs reloj</b></div>
          <div className="cz-hecho"><small>📍 Lugar</small><b>{c.lugar || c.modalidad || 'A confirmar'}</b></div>
          <div className="cz-hecho">
            <small>🪑 Lugares</small>
            {voluntario
              ? <b className={`cz-lugares ${claseLugares}`}>{libres === 0 ? 'Cupo completo' : `${libres} de ${c.cupo} disponibles`}</b>
              : <b>Por designación · cupo {c.cupo}</b>}
          </div>
          {voluntario && c.inscripcion_hasta
            ? <div className="cz-hecho"><small>✍️ Inscripción hasta</small><b>{fecha(c.inscripcion_hasta)}</b></div>
            : <div className="cz-hecho"><small>👥 Destinatarios</small><b>{c.destinatarios.join(', ') || 'Todo el personal'}</b></div>}
          {voluntario && c.inscripcion_hasta && <div className="cz-hecho ancho"><small>👥 Destinatarios</small><b>{c.destinatarios.join(', ') || 'Todo el personal'}</b></div>}
        </div>

        {resolucion && <p className="tenue" style={{ margin: '8px 0 0' }}>📄 Aprobado por {lineaResolucion(resolucion)}</p>}

        {abierta && (
          <a href="#inscripcion" className="cz-btn primario grande">{libres === 0 ? '📝 Anotarme en lista de espera' : '✍️ Quiero inscribirme'}</a>
        )}
      </section>

      <div className="grilla g2" style={{ marginTop: 14, alignItems: 'start' }}>
        <div className="panel cz-seccion">
          {bajada && <p><b>{bajada}</b></p>}
          {c.objetivos && <><h2>Objetivo</h2><p>{c.objetivos}</p></>}
          {c.contenidos && <><h2>Contenidos</h2><p style={{ whiteSpace: 'pre-wrap' }}>{c.contenidos}</p></>}
          {c.requisitos && <><h2>Requisitos</h2><p>{c.requisitos}</p></>}
          {c.certifica && <><h2>Certificación</h2><p>{c.certifica}</p></>}
          {!!docentes.length && (
            <>
              <h2>Docentes</h2>
              <ul className="cz-docentes">
                {docentes.map((d, i) => (
                  <li key={i}>{d.nombre}{(d.titulo || d.organismo) && <small>{[d.titulo, d.organismo].filter(Boolean).join(' · ')}</small>}</li>
                ))}
              </ul>
            </>
          )}
        </div>
        <div>
          <div id="inscripcion" style={{ scrollMarginTop: 14 }}>
            {abierta ? <Inscribir cursoId={id} aceptaExternos={admiteExternos} />
              : <div className="panel"><b>{e.texto}</b><p className="tenue">
                {c.caracter === 'Obligatorio' ? 'Este curso es obligatorio: el personal lo designa la escuela o su dependencia.' : 'La inscripción no está abierta en este momento.'}</p>
                <Link href="/mis-cursos" className="cz-btn">👤 Ver mis cursos</Link></div>}
          </div>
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

      {abierta && (
        <div className="cz-cta-fija">
          <a href="#inscripcion" className="cz-btn primario grande">{libres === 0 ? '📝 Lista de espera' : '✍️ Quiero inscribirme'}</a>
        </div>
      )}
    </>
  );
}
