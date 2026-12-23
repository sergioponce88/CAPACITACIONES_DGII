import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AulaArmado } from '@/components/AulaArmado';
import { BadgeVerificar } from '@/components/BadgeVerificar';
import { BotonProyecto } from '@/components/BotonProyecto';
import { Copiar } from '@/components/Copiar';
import { Caracter, EstadoCurso, EstadoInsc } from '@/components/Etiqueta';
import { ListaDesignar } from '@/components/ListaDesignar';
import { Mensajes } from '@/components/Mensajes';
import { esVirtual } from '@/lib/aula';
import { DGII, EDITABLES, ESTADOS_CURSO, ESTADOS_INSC, grupoDe, gruposDe, NOTA_APROBACION, VIAS } from '@/lib/catalogos';
import { curso, db, ocupacion, puedeGestionar, sesion } from '@/lib/datos';
import { fecha, fechaHora, hoyISO } from '@/lib/formato';
import { ETIQUETA_NOTIF, NO_DESIGNADOS } from '@/lib/notificacion';
import { fechaHoraAR, limiteAInput, limiteDesdeInput, limiteVencido, fueraDePlazo } from '@/lib/notificacion-oficial';
import { ESTADOS_EXT } from '@/lib/externos';
import { emailConfigurado, linkMail, linkWhatsapp, mensajes, PLANTILLAS } from '@/lib/notif';
import { esPdf, nombreDescarga } from '@/lib/proyectos';
import { ARCHIVO_OBLIGATORIO, AUTORIDADES, estaAprobado, MSG_PENDIENTE, oficialHabilitado, resolucionDe } from '@/lib/resolucion';
import { cruces, fichaCompleta } from '@/lib/validar';
import { cambiarEstado, cambiarEstadoA, cambiarInscripcion, confirmar, designar, designarPorDnis, designarPorPromocion, guardarDestinoPlan, guardarFechaLimiteNotificacion, guardarNotas, registrarNotificaciones } from '../../acciones';
import { rechazarAltaProvisoria, verificarIdentidad } from '../../padron';
import { cambiarExterno, confirmarExterno } from './externos';

export const dynamic = 'force-dynamic';
type Q = { ver?: string; q?: string; modo?: string; dep?: string; anio?: string; tipo?: string; ok?: string; error?: string };

/** Botones de cambio de estado para D.G.I.I. (los que piden motivo usan el comentario) */
const DGII_ACCIONES: Record<string, { estado: string; texto: string; motivo?: boolean }[]> = {
  ENVIADO: [{ estado: 'APROBADO', texto: '✅ Aprobar con el destino elegido' }, { estado: 'OBSERVADO', texto: '↩️ Observar', motivo: true }, { estado: 'RECHAZADO', texto: '⛔ Rechazar', motivo: true }],
  APROBADO: [{ estado: 'PUBLICADO', texto: '📢 Publicar en cursos disponibles' }, { estado: 'OBSERVADO', texto: '↩️ Observar', motivo: true }],
  PUBLICADO: [{ estado: 'EN_CURSO', texto: '▶️ Iniciar cursada' }, { estado: 'SUSPENDIDO', texto: '⏸️ Suspender', motivo: true }],
  EN_CURSO: [{ estado: 'FINALIZADO', texto: '🏁 Finalizar' }],
  SUSPENDIDO: [{ estado: 'PUBLICADO', texto: '📢 Volver a publicar' }],
};

export default async function CursoGestion({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Q> }) {
  const { id } = await params;
  const q = await searchParams;
  const s = await sesion();
  const c = await curso(id);
  if (!c) notFound();
  const gestiona = puedeGestionar(s, c);
  if (!gestiona && c.propone !== s.mia) return <div className="aviso error">No tiene acceso a este curso.</div>;
  const conInscripcion = ['APROBADO', 'PUBLICADO', 'EN_CURSO', 'FINALIZADO'].includes(c.estado) && gestiona;
  // Curso obligatorio aprobado y todavía sin personal designado: se abre directo el panel para designar
  const { count: nDesignados } = conInscripcion && c.caracter === 'Obligatorio'
    ? await db().from('inscripciones').select('id', { count: 'exact', head: true }).eq('curso_id', id).neq('via', 'AUTO')
    : { count: 0 };
  const sinDesignar = conInscripcion && c.caracter === 'Obligatorio' && !nDesignados;
  const ver = q.ver ?? (sinDesignar ? 'designar' : 'ficha');
  const oc = (await ocupacion([id]))[id] ?? { ocupados: 0, pendientes: 0, espera: 0 };
  // Solicitudes de otras fuerzas pendientes de validación (si aún no se corrió el SQL 0010, queda en 0)
  const { count: nExtPend } = conInscripcion
    ? await db().from('inscripciones_externas').select('id', { count: 'exact', head: true }).eq('curso_id', id).eq('estado', 'PENDIENTE_VALIDACION')
    : { count: 0 };
  // Pre-inscripciones provisorias (efectivos que no figuraban en el padrón) a verificar
  const { count: nPadron } = conInscripcion
    ? await db().from('inscripciones').select('id', { count: 'exact', head: true }).eq('curso_id', id).eq('estado', 'PENDIENTE_PADRON')
    : { count: 0 };
  // Proyecto adjunto: consulta aparte para no depender de las columnas que trae curso()
  const { data: adj } = await db().from('cursos').select('proyecto_archivo_url, proyecto_archivo_nombre').eq('id', id).maybeSingle();
  const proyecto = (adj as any)?.proyecto_archivo_url ? { nombre: ((adj as any).proyecto_archivo_nombre as string | null) ?? null } : null;
  // Destino de publicación y datos de versión/visado (consulta aparte: no falla si aún no se corrió el SQL de destino)
  const { data: ex } = await db().from('cursos').select('en_plan_anual, destino_publicacion, proyecto_version, proyecto_visado_por, proyecto_visado_at').eq('id', id).maybeSingle();
  const extra = (ex ?? {}) as { en_plan_anual?: boolean; destino_publicacion?: string; proyecto_version?: number; proyecto_visado_por?: string; proyecto_visado_at?: string };
  const descarga = proyecto ? await nombreDescarga(c as any, proyecto.nombre) : null;
  const observado = String(c.estado).trim().toUpperCase() === 'OBSERVADO';
  const propio = [c.propone, c.escuela].includes(s.mia);
  const editable = s.esGestion || (propio && (EDITABLES.includes(c.estado) || observado));
  // Quien cargó el curso como referente de una Escuela/Unidad (aunque también tenga rol D.G.I.I.)
  const comoReferente = c.propone === s.mia && s.mia !== DGII;
  const tambienDecide = s.esGestion || ['dgii', 'admin'].includes(String((s as any).rol ?? '').toLowerCase());
  const pest = [['ficha', 'Ficha'], ...(conInscripcion ? [['inscriptos', `Inscriptos (${oc.ocupados}/${c.cupo})${nPadron ? ` · ⚠️ ${nPadron} a verificar` : ''}`], ['externos', `Otras fuerzas${nExtPend ? ` (${nExtPend} pendientes)` : ''}`], ['designar', c.caracter === 'Obligatorio' ? '👥 Designar personal (obligatorio)' : 'Designar personal'], ['notas', 'Asistencia y notas'], ['notificar', 'Notificar']] : [])];

  // Cursos Virtual / Semipresencial: pestaña para armar el aula (clases, examen final y seguimiento)
  const conAula = gestiona && esVirtual(c.modalidad);
  if (conAula) pest.push(['aula', '🎓 Aula Virtual']);

  return (
    <>
      <Link href="/gestion" className="tenue">← Volver</Link>
      <div className="cabecera" style={{ marginTop: 8 }}>
        <div>
          <h1>{c.nombre}{c.edicion ? ` · ${c.edicion}` : ''}</h1>
          <p><Caracter valor={c.caracter} /> <EstadoCurso estado={c.estado} /> · {c.escuela} · {fecha(c.fecha_inicio)} al {fecha(c.fecha_fin)}</p>
        </div>
        <div className="fila" style={{ flex: 'none' }}>
          {conInscripcion && ['PUBLICADO', 'EN_CURSO'].includes(c.estado) && <Link className="btn chico" href={`/gestion/curso/${id}/asistencia`}>📲 Asistencia QR</Link>}
          {proyecto && <BotonProyecto id={id} nombre={proyecto.nombre} chico />}
          <a className="btn chico" href={`/gestion/curso/${id}/pdf`} target="_blank" rel="noreferrer"
            title={oficialHabilitado(c) ? undefined : `${MSG_PENDIENTE}: sale solo como borrador sin valor oficial`}>{oficialHabilitado(c) ? '📄 Ficha oficial PDF' : '📄 Ficha PDF (borrador)'}</a>
          {editable && <Link className="btn chico primario" href={`/gestion/curso/${id}/editar`}>✏️ Editar</Link>}
        </div>
      </div>
      <Mensajes ok={q.ok} error={q.error} />
      {estaAprobado(c) && !resolucionDe(c) && (
        <div className="aviso" style={{ border: '1px solid #d97706' }}>
          🔒 <b>{MSG_PENDIENTE}.</b> La ficha oficial PDF, el acta y la planilla de notificados están bloqueados hasta que D.G.I.I. registre la Resolución de Jefatura / Subjefatura.
          {tambienDecide && <>{' '}<Link className="btn chico primario" href="?ver=ficha#resolucion">✅ Registrar resolución</Link></>}
        </div>
      )}
      {comoReferente && tambienDecide && (
        <div className="aviso" style={{ border: '1px solid var(--acento)' }}>👤 Estás viendo este proyecto como <b>Referente de {c.propone}</b>.</div>
      )}
      {observado && (
        <div className="obs-banner" role="alert">
          <div className="obs-banner-t">⛔ Observación pendiente de corregir</div>
          <p className="obs-banner-texto">{c.observaciones || 'Sin detalle de la observación: revisá el historial.'}</p>
          {editable && <p className="obs-banner-guia"><Link className="btn chico" href={`/gestion/curso/${id}/editar`}>✏️ Corregir ahora</Link></p>}
        </div>
      )}
      {conInscripcion && c.caracter === 'Obligatorio' && ver !== 'designar' && (
        <div className="aviso" style={{ border: '1px solid #dc2626' }}>
          📣 <b>Curso obligatorio.</b> {nDesignados ? `${nDesignados} designado(s).` : 'Todavía no hay personal designado.'}{' '}
          <Link className="btn chico primario" href="?ver=designar">👥 Designar personal por promoción o listado de DNIs</Link>
        </div>
      )}
      {pest.length > 1 && (
        <div className="pestanas">{pest.map(([k, t]) => <Link key={k} href={`?ver=${k}`} className={ver === k ? 'activa' : ''}>{t}</Link>)}</div>
      )}

      {ver === 'ficha' && <Ficha c={c} s={s} proyecto={proyecto} extra={extra} descarga={descarga} />}
      {ver === 'inscriptos' && conInscripcion && <Inscriptos id={id} c={c} />}
      {ver === 'externos' && conInscripcion && <Externos c={c} />}
      {ver === 'designar' && conInscripcion && <Designar c={c} q={q} />}
      {ver === 'notas' && conInscripcion && <Notas id={id} />}
      {ver === 'notificar' && conInscripcion && <Notificar c={c} tipo={q.tipo} />}
      {ver === 'aula' && conAula && <AulaArmado c={{ id, nombre: c.nombre }} modo="gestion" />}
    </>
  );
}

type Extra = { en_plan_anual?: boolean; destino_publicacion?: string; proyecto_version?: number; proyecto_visado_por?: string; proyecto_visado_at?: string };

async function Ficha({ c, s, proyecto, extra, descarga }: { c: any; s: Awaited<ReturnType<typeof sesion>>; proyecto: { nombre: string | null } | null; extra: Extra; descarga: string | null }) {
  const { errores, avisos } = fichaCompleta(c);
  const { data: otros } = await db().from('cursos').select('id, nombre, escuela, propone, organiza, fecha_inicio, fecha_fin, estado').eq('ciclo', c.ciclo);
  const todos = [...avisos, ...cruces(c, (otros ?? []) as any[])];
  const decide = s.esGestion || ['dgii', 'admin'].includes(String((s as any).rol ?? '').toLowerCase());
  const estadoC = String(c.estado).trim().toUpperCase();
  // Mientras el referente corrige su propio proyecto observado no se le ofrecen botones de decisión
  const corrigiendo = estadoC === 'OBSERVADO' || (c.propone === s.mia && s.mia !== DGII && ['BORRADOR', 'OBSERVADO'].includes(estadoC));
  const acciones = decide && !corrigiendo ? DGII_ACCIONES[estadoC] ?? [] : [];
  const escuelaRevisa = c.estado === 'RECIBIDO' && c.escuela === s.mia;
  // Selector de destino: al aprobar (ENVIADO) y mientras el curso aprobado siga en el plan (APROBADO / PUBLICADO / EN_CURSO)
  const pideDestino = decide && !corrigiendo && estadoC === 'ENVIADO';
  const editaPlan = decide && !corrigiendo && ['APROBADO', 'PUBLICADO', 'EN_CURSO'].includes(estadoC);
  const filas: [string, any][] = [
    ['Tipo', c.tipo], ['Área', c.area], ['Modalidad', c.modalidad], ['Propone', c.propone], ['Organiza', c.organiza],
    ['Destinatarios', c.destinatarios.join(', ')], ['Promociones', c.promociones || '—'], ['Cupo', c.cupo],
    ['Carga horaria', `${c.horas} hs reloj${c.internado ? ' · internado' : ''}`], ['Horario', c.horario], ['Lugar', c.lugar || '—'],
    ['Inscripción', c.caracter === 'Voluntario' ? `${fecha(c.inscripcion_desde)} al ${fecha(c.inscripcion_hasta)}` : 'Por designación'],
  ];
  return (
    <div className="grilla g2 ficha-grid">
      <div>
        <div className="panel">
          <table className="tabla apilable"><tbody>{filas.map(([k, v]) => <tr key={k}><td className="tenue" style={{ width: 130 }}>{k}</td><td>{v}</td></tr>)}</tbody></table>
        </div>
        {(proyecto || decide) && (
          <div className="panel"><div className="sub-titulo">Proyecto / Programa oficial adjunto</div>
            {proyecto ? (
              <>
                <p style={{ margin: '0 0 6px', overflowWrap: 'anywhere' }}>📎 {proyecto.nombre || 'Documento adjunto'}
                  {extra.proyecto_version ? <span className="tenue"> · versión {extra.proyecto_version}</span> : null}</p>
                {extra.proyecto_visado_at && <p className="tenue" style={{ margin: '0 0 6px' }}>✅ Visado por {extra.proyecto_visado_por || 'D.G.I.I.'} · {fechaHora(extra.proyecto_visado_at)}</p>}
                <p className="tenue" style={{ margin: '0 0 10px', overflowWrap: 'anywhere' }}>Se descarga como: <b>{descarga}</b></p>
                <div className="fila" style={{ marginBottom: 6 }}>
                  {esPdf(proyecto.nombre) && <a className="btn chico" style={{ flex: 'none' }} href={`/gestion/curso/${c.id}/proyecto?modo=ver`} target="_blank" rel="noreferrer">👁️ Vista previa</a>}
                  <a className="btn chico primario" style={{ flex: 'none' }} href={`/gestion/curso/${c.id}/proyecto`}>⬇️ Descargar</a>
                </div>
                {!esPdf(proyecto.nombre) && <p className="tenue" style={{ margin: '0 0 6px' }}>Los documentos Word no tienen vista previa: descargalo para abrirlo.</p>}
                <p className="tenue" style={{ margin: '0 0 6px' }}>Descargalo para anexarlo a la Planificación Anual.</p>
              </>
            ) : <p className="tenue">Este curso todavía no tiene proyecto adjunto.</p>}
            {decide && (
              <form method="post" action={`/gestion/curso/${c.id}/proyecto`} encType="multipart/form-data" style={{ marginTop: 8 }}>
                <div className="sub-titulo">{proyecto ? 'Reemplazar por versión corregida / visada' : 'Subir proyecto'}</div>
                <div className="fila">
                  <input type="file" name="archivo" accept=".pdf,.doc,.docx" required />
                  <button className="btn chico primario" style={{ flex: 'none' }}>📤 {proyecto ? 'Reemplazar' : 'Subir'}</button>
                </div>
                <p className="tenue" style={{ margin: '6px 0 0' }}>PDF o Word, hasta 10 MB. La versión anterior queda guardada y el cambio se registra en el historial como visado de D.G.I.I.</p>
              </form>
            )}
          </div>
        )}
        {[['Objetivo', c.objetivos], ['Contenidos mínimos', c.contenidos], ['Normativa', c.normativa], ['Evaluación', c.evaluacion],
          ['Requisitos', c.requisitos], ['Certificación', c.certifica]].filter(([, v]) => v).map(([t, v]) => (
          <div className="panel" key={t}><div className="sub-titulo">{t}</div><p style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{v}</p></div>
        ))}
        {!!c.docentes?.length && (
          <div className="panel"><div className="sub-titulo">Docentes</div>
            {c.docentes.map((d: any, i: number) => <div key={i}>{d.nombre} <span className="tenue">· {d.titulo || ''} {d.organismo ? `· ${d.organismo}` : ''} {d.contacto ? `· ${d.contacto}` : ''}</span></div>)}
          </div>
        )}
      </div>
      <div>
        {(acciones.length > 0 || escuelaRevisa) && (
          <form action={cambiarEstado} className="panel" style={{ borderColor: 'var(--acento)' }}>
            <div className="sub-titulo">Decisión</div>
            <input type="hidden" name="id" value={c.id} />
            <textarea name="comentario" rows={3} placeholder="Comentario u observación (obligatorio para observar, rechazar o suspender)" />
            {pideDestino && (
              <fieldset style={{ margin: '10px 0 0', border: '1px solid var(--acento)', borderRadius: 8, padding: '8px 12px' }}>
                <legend><b>¿Qué destino se le da al aprobar?</b> <span className="tenue">(una o ambas)</span></legend>
                <input type="hidden" name="dest_visible" value="1" />
                <label style={{ display: 'block', margin: '4px 0' }}><input type="checkbox" name="dest_cartelera" /> 📢 Publicar en Cursos disponibles (inscripción abierta)</label>
                <label style={{ display: 'block', margin: '4px 0' }}><input type="checkbox" name="dest_plan" defaultChecked /> 🗓️ Incorporar al Calendario Anual Vigente / Gran Propuesta del Plan Anual {c.ciclo}</label>
                <p className="tenue" style={{ margin: '4px 0 0' }}>Sin publicar en cursos disponibles, el curso queda aprobado y reservado en el calendario anual; se publica después con «Publicar en cursos disponibles».</p>
              </fieldset>
            )}
            {editaPlan && (
              <fieldset style={{ margin: '10px 0 0', border: '1px solid var(--borde)', borderRadius: 8, padding: '8px 12px' }}>
                <legend><b>Destino</b></legend>
                <input type="hidden" name="dest_plan_visible" value="1" />
                <input type="hidden" name="volver" value={`/gestion/curso/${c.id}`} />
                <p className="tenue" style={{ margin: '0 0 4px' }}>{['PUBLICADO', 'EN_CURSO'].includes(estadoC) ? '📢 Ya está en Cursos disponibles.' : '📢 Aún no está en cursos disponibles: «Publicar en cursos disponibles» abre la inscripción.'}</p>
                <label style={{ display: 'block', margin: '4px 0' }}><input type="checkbox" name="dest_plan" defaultChecked={!!extra.en_plan_anual} /> 🗓️ En el Calendario Anual / Gran Propuesta del Plan Anual {c.ciclo}</label>
                <button formAction={guardarDestinoPlan} className="btn chico" style={{ marginTop: 6 }}>💾 Guardar destino del plan</button>
              </fieldset>
            )}
            <div className="fila" style={{ marginTop: 10 }}>
              {acciones.map((a) => (
                <button key={a.estado} formAction={cambiarEstadoA.bind(null, a.estado)} className={`btn chico ${a.motivo ? '' : 'primario'}`}
                  disabled={['APROBADO', 'PUBLICADO'].includes(a.estado) && errores.length > 0}>{a.texto}</button>
              ))}
              {escuelaRevisa && <>
                <button formAction={cambiarEstadoA.bind(null, 'ENVIADO')} className="btn chico primario">📤 Enviar a D.G.I.I.</button>
                <button formAction={cambiarEstadoA.bind(null, 'OBSERVADO')} className="btn chico">↩️ Devolver con observaciones</button>
              </>}
            </div>
          </form>
        )}
        <BloqueResolucion c={c} decide={decide} />
        {errores.length > 0 && <div className="aviso error"><b>Datos incompletos:</b>{errores.map((e) => <div key={e}>• {e}</div>)}</div>}
        {todos.map((a) => <div key={a} className="aviso" style={{ border: '1px solid var(--ambar)' }}>⚠️ {a}</div>)}
        {c.observaciones && String(c.estado).trim().toUpperCase() !== 'OBSERVADO' && <div className="aviso" style={{ border: '1px solid var(--ambar)' }}><b>Observación:</b> {c.observaciones}</div>}
        <div className="panel">
          <div className="sub-titulo">Historial</div>
          {[...(c.historial ?? [])].reverse().map((h: any, i: number) => (
            <div key={i} style={{ marginBottom: 8 }}>
              <b>{h.accion}</b> <span className="tenue">· {fechaHora(h.fecha)} · {h.usuario}</span>
              {h.comentario && <div className="tenue">“{h.comentario}”</div>}
            </div>
          ))}
        </div>
        {['PUBLICADO', 'EN_CURSO'].includes(c.estado) && (
          <div className="panel"><div className="sub-titulo">Difusión</div>
            <p className="tenue" style={{ whiteSpace: 'pre-wrap' }}>{mensajes.difusion(c)}</p>
            <div className="fila"><Copiar texto={mensajes.difusion(c)} />
              <a className="btn chico" style={{ flex: 'none' }} href={`/curso/${c.id}`} target="_blank" rel="noreferrer">Ver en cursos disponibles</a></div>
          </div>
        )}
      </div>
    </div>
  );
}

/** ✅ Aprobación y resolución: registro de la Resolución de Jefatura / Subjefatura que habilita el papel oficial */
function BloqueResolucion({ c, decide }: { c: any; decide: boolean }) {
  const r = resolucionDe(c);
  const aprobado = estaAprobado(c);
  const ruta = `/gestion/curso/${c.id}/resolucion`;
  const hoy = hoyISO();
  const tipoArchivo = '.pdf,.jpg,.jpeg,.png,.webp';
  return (
    <div className="panel" id="resolucion" style={{ borderColor: r ? '#16a34a' : aprobado ? '#d97706' : undefined }}>
      <div className="sub-titulo">✅ Aprobación y resolución</div>
      {!aprobado && (
        <p className="tenue" style={{ margin: 0 }}>Todavía no está aprobado. Cuando D.G.I.I. apruebe el curso se registra acá la Resolución de Jefatura / Subjefatura de Policía; hasta entonces la ficha PDF sale solo como borrador y el acta y la planilla no se pueden imprimir.</p>
      )}
      {aprobado && !r && (
        <>
          <p style={{ margin: '0 0 8px' }}>🔒 <b>{MSG_PENDIENTE}.</b> <span className="tenue">Primero aprobación y resolución en el sistema, después papel.</span></p>
          {decide ? (
            <form method="post" action={ruta} encType="multipart/form-data">
              <input type="hidden" name="accion" value="registrar" />
              <div className="campo"><label>Autoridad que aprobó *</label>
                <select name="autoridad" defaultValue="" required><option value="">Elegí…</option>{AUTORIDADES.map((a) => <option key={a}>{a}</option>)}</select></div>
              <div className="fila">
                <div className="campo"><label>N.º de resolución *</label><input name="numero" required maxLength={20} placeholder="Ej.: 245" /></div>
                <div className="campo" style={{ maxWidth: 120 }}><label>Año</label><input name="anio" type="number" min={2000} max={2100} placeholder="de la fecha" /></div>
                <div className="campo"><label>Fecha de la resolución *</label><input name="fecha" type="date" max={hoy} required /></div>
              </div>
              <div className="campo"><label>Nombre completo (opcional)</label>
                <input name="nombre" maxLength={200} placeholder="Si queda vacío: «Resolución N.º 245/2026 – Jefatura de Policía»" /></div>
              <div className="campo"><label>Escaneo firmado (PDF o imagen){ARCHIVO_OBLIGATORIO ? ' *' : ' · opcional'}</label>
                <input type="file" name="archivo" accept={tipoArchivo} required={ARCHIVO_OBLIGATORIO} />
                <span className="tenue">PDF, JPG, PNG o WebP, hasta 10 MB.{ARCHIVO_OBLIGATORIO ? '' : ' Se puede adjuntar después.'}</span></div>
              <button className="btn primario">✅ Registrar aprobación por resolución</button>
            </form>
          ) : <p className="tenue" style={{ margin: 0 }}>La resolución la registra D.G.I.I.</p>}
        </>
      )}
      {aprobado && r && (
        <>
          <table className="tabla apilable"><tbody>
            <tr><td className="tenue" style={{ width: 130 }}>Resolución</td><td><b>{r.nombre}</b></td></tr>
            <tr><td className="tenue">Número / año</td><td>{r.numero}{r.anio ? ` / ${r.anio}` : ''}</td></tr>
            <tr><td className="tenue">Fecha</td><td>{fecha(r.fecha)}</td></tr>
            <tr><td className="tenue">Aprobó</td><td>{r.autoridad ?? '—'}</td></tr>
            <tr><td className="tenue">Registró</td><td>{r.por ?? '—'} · {fechaHora(r.at)}</td></tr>
            <tr><td className="tenue">Escaneo firmado</td><td>{r.archivo
              ? <><span style={{ overflowWrap: 'anywhere' }}>📎 {r.archivoNombre ?? 'archivo'}</span>{' '}
                  <a className="btn chico" href={`${ruta}?modo=ver`} target="_blank" rel="noreferrer">👁️ Ver</a>{' '}
                  <a className="btn chico" href={`${ruta}?modo=descargar`}>⬇️ Descargar</a></>
              : <span style={{ color: '#b45309' }}>⚠️ Sin archivo escaneado todavía</span>}</td></tr>
          </tbody></table>
          <p style={{ margin: '8px 0 0' }}>🔓 Habilitadas la ficha oficial PDF, el acta y la planilla de notificados, con la resolución impresa.</p>
          {decide && (
            <>
              <form method="post" action={ruta} encType="multipart/form-data" style={{ marginTop: 10 }}>
                <input type="hidden" name="accion" value="archivo" />
                <div className="sub-titulo">{r.archivo ? 'Reemplazar el escaneo firmado' : 'Adjuntar el escaneo firmado'}</div>
                <div className="fila">
                  <input type="file" name="archivo" accept={tipoArchivo} required />
                  <button className="btn chico" style={{ flex: 'none' }}>📤 {r.archivo ? 'Reemplazar' : 'Adjuntar'}</button>
                </div>
              </form>
              <details className="accion" style={{ marginTop: 10 }}>
                <summary>🗑️ Quitar la aprobación por resolución</summary>
                <form method="post" action={ruta} encType="multipart/form-data">
                  <input type="hidden" name="accion" value="quitar" />
                  <textarea name="motivo" required minLength={3} maxLength={300} placeholder="Motivo (queda en el historial y la auditoría). Las descargas oficiales vuelven a bloquearse." />
                  <button className="btn peligro">Quitar resolución</button>
                </form>
              </details>
            </>
          )}
        </>
      )}
    </div>
  );
}

const inscriptosDe = async (id: string) => {
  const { data } = await db().from('inscripciones').select('*, personal(*)').eq('curso_id', id).order('creado_at');
  return ((data ?? []) as any[]).map((i) => ({ ...i, p: i.personal ?? {} }));
};

type NotifCfg = { at: string | null; uniforme: string; examen: string; obs: string };

/** Fecha y hora límite + observaciones operativas. Consulta aparte para no fallar si todavía no se corrieron los SQL 0012 / 0013 */
async function limiteNotificacion(id: string): Promise<NotifCfg> {
  const completo = await db().from('cursos').select('fecha_limite_notificacion, fecha_limite_notificacion_at, notif_uniforme, notif_examen, notif_observaciones').eq('id', id).maybeSingle();
  let d: any = completo.data;
  if (completo.error) {
    const basico = await db().from('cursos').select('fecha_limite_notificacion').eq('id', id).maybeSingle();
    d = basico.error ? null : basico.data;
  }
  const at: string | null = d?.fecha_limite_notificacion_at ?? (d?.fecha_limite_notificacion ? limiteDesdeInput(`${d.fecha_limite_notificacion}T23:59`) : null);
  return { at, uniforme: d?.notif_uniforme ?? '', examen: d?.notif_examen ?? '', obs: d?.notif_observaciones ?? '' };
}

/** Campos de la notificación obligatoria que se agregan a los formularios de designación */
function BloqueNotif({ cfg }: { cfg: NotifCfg | null }) {
  return (
    <div className="campo" style={{ border: '1px solid #dc2626', borderRadius: 8, padding: '8px 12px', margin: '10px 0' }}>
      <label>📣 Fecha y hora límite para notificarse (hora de Tucumán)</label>
      <input type="datetime-local" name="fecha_limite_at" defaultValue={limiteAInput(cfg?.at)} />
      <span className="tenue">Ej.: 05/11/2026 10:00 hs. Los designados verán el cartel oficial en «Mis cursos» y deberán confirmar sus datos de contacto.</span>
      <label style={{ marginTop: 8 }}>Uniforme requerido (opcional)</label>
      <input name="notif_uniforme" defaultValue={cfg?.uniforme ?? ''} placeholder="Ej.: uniforme de servicio completo" maxLength={200} />
      <label style={{ marginTop: 8 }}>Examen final / aula virtual (opcional)</label>
      <input name="notif_examen" defaultValue={cfg?.examen ?? ''} placeholder="Ej.: examen final 20/11/2026 presencial · aula virtual: enlace por WhatsApp" maxLength={300} />
      <label style={{ marginTop: 8 }}>Otras observaciones operativas (opcional)</label>
      <textarea name="notif_observaciones" rows={2} defaultValue={cfg?.obs ?? ''} maxLength={600} />
    </div>
  );
}

function FormLimite({ id, limite, ver }: { id: string; limite: NotifCfg | null; ver: string }) {
  return (
    <form action={guardarFechaLimiteNotificacion}>
      <input type="hidden" name="curso" value={id} /><input type="hidden" name="ver" value={ver} />
      <BloqueNotif cfg={limite} />
      <button className="btn chico">💾 Guardar fecha y hora límite y observaciones</button>
    </form>
  );
}

/** Notificación obligatoria por promoción: estado de cada efectivo designado en un curso obligatorio */
function PanelNotificacion({ c, lista, limite, oficial }: { c: any; lista: any[]; limite: NotifCfg | null; oficial: boolean }) {
  const designados = lista.filter((i) => !NO_DESIGNADOS.includes(i.estado) && i.via !== 'AUTO');
  const filas = designados.map((i) => ({ i, e: (i.notificado_at ? 'NOTIFICADO' : limiteVencido(limite?.at) ? 'VENCIDO' : 'PENDIENTE') as 'NOTIFICADO' | 'VENCIDO' | 'PENDIENTE' }));
  const n = { NOTIFICADO: 0, PENDIENTE: 0, VENCIDO: 0 } as Record<string, number>;
  filas.forEach((f) => { n[f.e]++; });
  return (
    <div className="panel" style={{ borderColor: '#dc2626' }}>
      <div className="fila" style={{ justifyContent: 'space-between' }}>
        <div className="sub-titulo" style={{ flex: 'none' }}>📣 Notificación obligatoria{c.promociones ? ` · Promoción ${c.promociones}` : ''}</div>
        <div className="fila" style={{ flex: 'none' }}>
          {oficial ? (
            <>
              <a className="btn chico" href={`/gestion/curso/${c.id}/notificaciones?f=acta`} target="_blank" rel="noreferrer">📄 Acta de notificaciones</a>
              <a className="btn chico primario" href={`/gestion/curso/${c.id}/planilla`} target="_blank" rel="noreferrer">📋 Planilla oficial (imprimir / PDF)</a>
              <a className="btn chico" href={`/gestion/curso/${c.id}/planilla?f=csv`}>⬇️ Planilla oficial (CSV)</a>
            </>
          ) : <span className="etiqueta gris" title="El acta y la planilla se habilitan cuando el curso está aprobado y D.G.I.I. registró su resolución.">🔒 {MSG_PENDIENTE}</span>}
        </div>
      </div>
      <FormLimite id={c.id} limite={limite} ver="inscriptos" />
      <p className="tenue" style={{ margin: '8px 0' }}>
        {limite?.at ? `Vence el ${fechaHoraAR(limite.at)}.` : 'Sin fecha límite fijada.'} ✅ Notificados: {n.NOTIFICADO} · ⏳ Pendientes: {n.PENDIENTE} · ⚠️ Vencidos: {n.VENCIDO}. El efectivo se notifica ingresando a «Mis cursos» con su DNI.
      </p>
      {!filas.length ? <p className="tenue">Todavía no hay personal designado.</p> : (
        <div style={{ overflowX: 'auto' }}>
          <table className="tabla">
            <thead><tr><th>Legajo</th><th>Efectivo</th><th>Dependencia</th><th>Notificación</th></tr></thead>
            <tbody>{filas.map(({ i, e }) => (
              <tr key={i.id}>
                <td>{i.legajo}</td><td>{i.p.jerarquia} {i.p.apellido}, {i.p.nombre}</td><td className="tenue">{i.p.dependencia}</td>
                <td><span className={`etiqueta ${ETIQUETA_NOTIF[e].clase}`}>
                  {ETIQUETA_NOTIF[e].icono} {e === 'NOTIFICADO' ? `Notificado (${fechaHora(i.notificado_at)})` : ETIQUETA_NOTIF[e].texto}</span>
                  {fueraDePlazo(i.notificado_at, limite?.at) && <span className="tenue"> · fuera de término</span>}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}

async function Inscriptos({ id, c }: { id: string; c: any }) {
  const lista = await inscriptosDe(id);
  const limite = c.caracter === 'Obligatorio' ? await limiteNotificacion(id) : null;
  const pend = lista.filter((i) => ['PENDIENTE_PADRON', 'SOLICITADA', 'AVALADA', 'ESPERA'].includes(i.estado));
  const volver = `/gestion/curso/${id}?ver=inscriptos`;
  return (
    <>
      <div className="panel">
        <div className="sub-titulo">Por confirmar ({pend.length})</div>
        {!pend.length && <p className="tenue">No hay inscripciones pendientes.</p>}
        {pend.map((i) => i.p.verificado === false ? (
          <div key={i.id} className="fila" style={{ borderBottom: '1px solid var(--borde)', padding: '8px 6px', background: 'rgba(245,158,11,.10)', borderLeft: '4px solid #d97706', alignItems: 'flex-start' }}>
            <div style={{ flex: 3 }}>
              <BadgeVerificar /> <EstadoInsc estado={i.estado} /><br />
              <b>{i.p.jerarquia} {i.p.apellido}, {i.p.nombre}</b>
              <span className="tenue"> · leg. {i.legajo} · DNI {i.p.dni} · {i.p.dependencia} · {i.p.celular} · {i.p.email}</span>
              <div className="tenue">No ocupa cupo hasta que verifiques su identidad con su legajo. Al verificar, se confirma en este curso (o queda en lista de espera si no hay lugar).</div>
            </div>
            <form action={verificarIdentidad} style={{ flex: 'none' }}>
              <input type="hidden" name="curso" value={id} /><input type="hidden" name="legajo" value={i.legajo} /><input type="hidden" name="volver" value={volver} />
              <button className="btn chico primario">✅ Verificar identidad y confirmar</button></form>
            <form action={rechazarAltaProvisoria} className="fila" style={{ flex: 2 }}>
              <input type="hidden" name="curso" value={id} /><input type="hidden" name="legajo" value={i.legajo} /><input type="hidden" name="volver" value={volver} />
              <input name="motivo" placeholder="Motivo del rechazo" required /><button className="btn chico" style={{ flex: 'none' }}>Rechazar</button>
            </form>
          </div>
        ) : (
          <div key={i.id} className="fila" style={{ borderBottom: '1px solid var(--borde)', padding: '8px 0' }}>
            <div style={{ flex: 3 }}><EstadoInsc estado={i.estado} /> <b>{i.p.jerarquia} {i.p.apellido}, {i.p.nombre}</b>
              <span className="tenue"> · leg. {i.legajo} · {i.p.dependencia} · {VIAS[i.via]}</span></div>
            <form action={confirmar} style={{ flex: 'none' }}><input type="hidden" name="curso" value={id} /><input type="hidden" name="id" value={i.id} />
              <button className="btn chico primario">Confirmar</button></form>
            <form action={cambiarInscripcion} className="fila" style={{ flex: 2 }}>
              <input type="hidden" name="curso" value={id} /><input type="hidden" name="id" value={i.id} /><input type="hidden" name="estado" value="RECHAZADA" />
              <input name="motivo" placeholder="Motivo del rechazo" /><button className="btn chico" style={{ flex: 'none' }}>Rechazar</button>
            </form>
          </div>
        ))}
        {pend.some((i) => i.estado === 'SOLICITADA') && <p className="tenue">«Espera aval del jefe»: la escuela puede confirmarla igual si lo decide.</p>}
      </div>
      {c.caracter === 'Obligatorio' && <PanelNotificacion c={c} lista={lista} limite={limite} oficial={oficialHabilitado(c)} />}
      <div className="panel">
        <div className="fila" style={{ justifyContent: 'space-between' }}>
          <div className="sub-titulo" style={{ flex: 'none' }}>Listado completo ({lista.length})</div>
          <a className="btn chico" style={{ flex: 'none' }} href={`/gestion/curso/${id}/csv`}>⬇️ Excel (CSV)</a>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table className="tabla">
            <thead><tr><th>Legajo</th><th>Efectivo</th><th>Dependencia</th><th>Vía</th><th>Estado</th><th>Baja</th></tr></thead>
            <tbody>{lista.map((i) => (
              <tr key={i.id}>
                <td>{i.legajo}</td><td>{i.p.jerarquia} {i.p.apellido}, {i.p.nombre}{i.p.verificado === false && <div><BadgeVerificar corto /></div>}</td><td className="tenue">{i.p.dependencia}</td>
                <td className="tenue">{VIAS[i.via]}</td><td><EstadoInsc estado={i.estado} />{i.motivo && <div className="tenue">{i.motivo}</div>}</td>
                <td>{!['BAJA', 'RECHAZADA'].includes(i.estado) && (
                  <form action={cambiarInscripcion} className="fila" style={{ flexWrap: 'nowrap' }}>
                    <input type="hidden" name="curso" value={id} /><input type="hidden" name="id" value={i.id} /><input type="hidden" name="estado" value="BAJA" />
                    <select name="motivo" defaultValue=""><option value="">Motivo…</option><option>Nota médica</option><option>Licencia</option>
                      <option>Ya realizó el curso</option><option>Razones de servicio</option></select>
                    <button className="btn chico" style={{ flex: 'none' }}>Dar de baja</button>
                  </form>)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </div>
    </>
  );
}

/** Inscripciones de Servicio Penitenciario y otras fuerzas: la Escuela o D.G.I.I. las valida a mano antes de confirmar cupo */
async function Externos({ c }: { c: any }) {
  const { data, error } = await db().from('inscripciones_externas').select('*').eq('curso_id', c.id).order('creado_at');
  if (error) return <div className="aviso error">No se pudo leer el canal de otras fuerzas. ¿Se corrió el SQL <b>supabase/0010_inscripciones_otras_fuerzas.sql</b>?</div>;
  const lista = (data ?? []) as any[];
  const pend = lista.filter((i) => i.estado === 'PENDIENTE_VALIDACION');
  const resto = lista.filter((i) => i.estado !== 'PENDIENTE_VALIDACION');
  const etiqueta = (e: string) => { const x = ESTADOS_EXT[e] ?? { texto: e, clase: 'gris' }; return <span className={`etiqueta ${x.clase}`}>{x.texto}</span>; };
  const quien = (i: any) => <>
    <b>{i.jerarquia} {i.apellido}, {i.nombre}</b>
    <span className="tenue"> · {i.fuerza_origen}{i.detalle_fuerza ? ` (${i.detalle_fuerza})` : ''} · DNI {i.dni} · cred. {i.legajo_institucional} · {i.unidad_destino}</span>
    <div className="tenue">{i.celular} · {i.email}{' '}
      <a href={linkWhatsapp(i.celular, `Hola ${i.jerarquia} ${i.apellido}, te escribimos por tu solicitud en «${c.nombre}».`)} target="_blank" rel="noreferrer">WhatsApp</a></div>
  </>;
  return (
    <>
      <div className="panel">
        <div className="sub-titulo">Pendientes de validación ({pend.length})</div>
        <p className="tenue">Personal de otras fuerzas: no ocupa cupo hasta que lo confirmes. Verificá su identidad y pertenencia (credencial, unidad) antes de aprobar.</p>
        {!pend.length && <p className="tenue">No hay solicitudes pendientes.</p>}
        {pend.map((i) => (
          <div key={i.id} className="fila" style={{ borderBottom: '1px solid var(--borde)', padding: '8px 0' }}>
            <div style={{ flex: 3 }}>{etiqueta(i.estado)} {quien(i)}</div>
            <form action={confirmarExterno} style={{ flex: 'none' }}><input type="hidden" name="curso" value={c.id} /><input type="hidden" name="id" value={i.id} />
              <button className="btn chico primario">Confirmar</button></form>
            <form action={cambiarExterno} className="fila" style={{ flex: 2 }}>
              <input type="hidden" name="curso" value={c.id} /><input type="hidden" name="id" value={i.id} /><input type="hidden" name="estado" value="RECHAZADA" />
              <input name="motivo" placeholder="Motivo del rechazo" required /><button className="btn chico" style={{ flex: 'none' }}>Rechazar</button>
            </form>
          </div>
        ))}
      </div>
      <div className="panel">
        <div className="sub-titulo">Resueltas ({resto.length})</div>
        {!resto.length && <p className="tenue">Todavía no hay solicitudes resueltas.</p>}
        {resto.map((i) => (
          <div key={i.id} className="fila" style={{ borderBottom: '1px solid var(--borde)', padding: '8px 0' }}>
            <div style={{ flex: 3 }}>{etiqueta(i.estado)} {quien(i)}{i.motivo && <div className="tenue">{i.motivo}</div>}
              {i.validado_por && <div className="tenue">por {i.validado_por} · {fechaHora(i.validado_at)}</div>}</div>
            {i.estado === 'CONFIRMADA' && (
              <form action={cambiarExterno} className="fila" style={{ flex: 2 }}>
                <input type="hidden" name="curso" value={c.id} /><input type="hidden" name="id" value={i.id} /><input type="hidden" name="estado" value="BAJA" />
                <input name="motivo" placeholder="Motivo de la baja" required /><button className="btn chico" style={{ flex: 'none' }}>Dar de baja</button>
              </form>
            )}
          </div>
        ))}
      </div>
    </>
  );
}

async function Designar({ c, q }: { c: any; q: Q }) {
  const modo = q.modo ?? (c.promociones || c.caracter === 'Obligatorio' ? 'promocion' : 'buscar');
  const anioTxt = (q.anio ?? c.promociones ?? '').toString();
  const ya = new Set((await inscriptosDe(c.id)).map((i) => i.legajo));
  let cand: any[] = [];
  if (modo === 'promocion') {
    const promos = [...new Set(anioTxt.match(/\d{4}/g) ?? [])];
    // Se trae toda la promoción (de a 1.000) para que «Seleccionar todos los aptos» no deje a nadie afuera
    for (let desde = 0; promos.length && desde < 10000; desde += 1000) {
      const { data: pag } = await db().from('personal').select('*').eq('activo', true).in('promocion', promos).order('apellido').order('legajo').range(desde, desde + 999);
      cand.push(...(pag ?? []));
      if ((pag ?? []).length < 1000) break;
    }
  } else if (modo === 'dependencia' && q.dep) {
    cand = (await db().from('personal').select('*').eq('activo', true).eq('dependencia', q.dep).order('apellido').limit(1000)).data ?? [];
  } else if (modo === 'buscar' && (q.q ?? '').trim().length >= 3) {
    const t = q.q!.trim().replace(/[%,()]/g, '');
    cand = (await db().from('personal').select('*').eq('activo', true)
      .or(`apellido.ilike.%${t}%,nombre.ilike.%${t}%,legajo.eq.${t},dni.eq.${t}`).order('apellido').limit(100)).data ?? [];
  }
  const grupos = new Set<string>(c.destinatarios ?? []);
  cand = cand.filter((p) => !ya.has(p.legajo));
  const { data: depsP } = modo === 'dependencia' ? await db().from('personal').select('dependencia').eq('activo', true).limit(20000) : { data: [] };
  const deps = [...new Set((depsP ?? []).map((d: any) => d.dependencia).filter(Boolean))].sort();
  const oc = (await ocupacion([c.id]))[c.id]?.ocupados ?? 0;
  const obligatorio = c.caracter === 'Obligatorio';
  const cfg = obligatorio ? await limiteNotificacion(c.id) : null;
  return (
    <div className="panel" style={obligatorio ? { borderColor: '#dc2626' } : undefined}>
      {obligatorio && <div className="sub-titulo">📣 Designar personal · notificación obligatoria</div>}
      <div className="pestanas">
        <Link href="?ver=designar&modo=promocion" className={modo === 'promocion' ? 'activa' : ''}>Por promoción</Link>
        <Link href="?ver=designar&modo=dnis" className={modo === 'dnis' ? 'activa' : ''}>📋 Pegar listado de DNIs</Link>
        <Link href="?ver=designar&modo=dependencia" className={modo === 'dependencia' ? 'activa' : ''}>Por dependencia</Link>
        <Link href="?ver=designar&modo=buscar" className={modo === 'buscar' ? 'activa' : ''}>Buscar</Link>
      </div>
      {modo === 'buscar' && <form className="fila"><input type="hidden" name="ver" value="designar" /><input type="hidden" name="modo" value="buscar" />
        <input name="q" defaultValue={q.q ?? ''} placeholder="Apellido, legajo o DNI (mínimo 3 caracteres)" /><button className="btn" style={{ flex: 'none' }}>Buscar</button></form>}
      {modo === 'dependencia' && <form className="fila"><input type="hidden" name="ver" value="designar" /><input type="hidden" name="modo" value="dependencia" />
        <select name="dep" defaultValue={q.dep ?? ''}><option value="">Elegí la dependencia…</option>{deps.map((d) => <option key={d}>{d}</option>)}</select>
        <button className="btn" style={{ flex: 'none' }}>Ver personal</button></form>}
      {modo === 'promocion' && (
        <>
          <form className="fila" style={{ alignItems: 'flex-end' }}>
            <input type="hidden" name="ver" value="designar" /><input type="hidden" name="modo" value="promocion" />
            <div className="campo"><label>Año(s) de promoción</label><input name="anio" defaultValue={anioTxt} placeholder="Ej.: 2020 o 2020, 2027" /></div>
            <button className="btn" style={{ flex: 'none' }}>Ver personal</button>
          </form>
          {!(anioTxt.match(/\d{4}/g) ?? []).length && <p className="tenue">Escribí uno o más años de promoción de 4 cifras.</p>}
          {(anioTxt.match(/\d{4}/g) ?? []).length > 0 && (
            <form action={designarPorPromocion} style={{ margin: '8px 0' }}>
              <input type="hidden" name="curso" value={c.id} /><input type="hidden" name="anios" value={anioTxt} />
              {obligatorio && <BloqueNotif cfg={cfg} />}
              <label className="tenue"><input type="checkbox" name="solo_destinatarios" value="1" defaultChecked /> Omitir a quienes no pertenezcan a los destinatarios del curso ({(c.destinatarios ?? []).join(', ') || 'todos'})</label>
              <div><button className="btn primario" style={{ marginTop: 8 }}>👥 Designar a TODA la promoción {[...new Set(anioTxt.match(/\d{4}/g) ?? [])].join(', ')}</button></div>
            </form>
          )}
        </>
      )}
      {modo === 'dnis' && (
        <form action={designarPorDnis}>
          <input type="hidden" name="curso" value={c.id} />
          <div className="campo">
            <label>Listado de DNIs (pegá la columna desde Excel o escribilos separados por renglón, coma o espacio)</label>
            <textarea name="dnis" rows={8} placeholder={'30123456\n28.456.789\n31234567'} required />
            <span className="tenue">Hasta 5.000 DNIs. Se aceptan con o sin puntos. Se avisa cuáles no figuran en el padrón activo.</span>
          </div>
          {obligatorio && <BloqueNotif cfg={cfg} />}
          <button className="btn primario">👥 Designar el listado</button>
        </form>
      )}
      <p className="tenue">Lugares libres: {Math.max(0, c.cupo - oc)}. Los que excedan el cupo quedan en lista de espera.</p>
      {cand.length > 0 ? (
        <form action={designar}>
          <input type="hidden" name="curso" value={c.id} />
          {obligatorio && <BloqueNotif cfg={cfg} />}
          <ListaDesignar
            key={`${modo}-${anioTxt}-${q.dep ?? ''}-${q.q ?? ''}`}
            preseleccionar={modo === 'promocion'}
            destinatarios={c.destinatarios ?? []}
            libres={Math.max(0, c.cupo - oc)}
            candidatos={cand.map((p) => {
              const gs = gruposDe(p.jerarquia);
              return {
                legajo: String(p.legajo), jerarquia: p.jerarquia ?? '', apellido: p.apellido ?? '', nombre: p.nombre ?? '',
                dependencia: p.dependencia ?? '', promocion: p.promocion ? String(p.promocion) : '', dni: p.dni ? String(p.dni) : '',
                fuera: grupos.size > 0 && gs.length > 0 && !gs.some((g) => grupos.has(g)),
              };
            })}
          />
        </form>
      ) : modo === 'dnis' || (modo === 'promocion' && (anioTxt.match(/\d{4}/g) ?? []).length === 0) ? null : <p className="tenue">Sin candidatos para agregar.</p>}
    </div>
  );
}

async function Notas({ id }: { id: string }) {
  const lista = (await inscriptosDe(id)).filter((i) => ['CONFIRMADA', 'APROBADO', 'DESAPROBADO', 'AUSENTE'].includes(i.estado));
  if (!lista.length) return <div className="panel vacio">No hay cursantes confirmados.</div>;
  return (
    <form action={guardarNotas} className="panel">
      <input type="hidden" name="curso" value={id} />
      <p className="tenue">Escala de 1 a 10. Aprueba con {NOTA_APROBACION} o más; menos de {NOTA_APROBACION} o ausente es aplazo (recuperatorio).</p>
      <div style={{ overflowX: 'auto' }}>
        <table className="tabla">
          <thead><tr><th>Cursante</th><th>Asistencia %</th><th>Nota</th><th>Ausente</th><th>Estado</th><th>Certificado</th></tr></thead>
          <tbody>{lista.map((i) => (
            <tr key={i.id}>
              <td><input type="hidden" name="insc" value={i.id} />{i.p.jerarquia} {i.p.apellido}, {i.p.nombre}<div className="tenue">leg. {i.legajo}</div></td>
              <td><input name={`asis_${i.id}`} type="number" min={0} max={100} defaultValue={i.asistencia ?? ''} style={{ width: 90 }} /></td>
              <td><input name={`nota_${i.id}`} type="number" min={1} max={10} step={0.5} defaultValue={i.nota ?? ''} style={{ width: 80 }} /></td>
              <td><input name={`aus_${i.id}`} type="checkbox" defaultChecked={i.estado === 'AUSENTE'} /></td>
              <td><EstadoInsc estado={i.estado} /></td>
              <td>{i.estado === 'APROBADO' ? <a className="btn chico" href={`/gestion/curso/${id}/certificado?legajo=${encodeURIComponent(i.legajo)}`} target="_blank" rel="noreferrer">🎓 PDF</a> : <span className="tenue">—</span>}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      <button className="btn primario" style={{ marginTop: 10 }}>💾 Guardar resultados</button>
      {lista.some((i) => i.estado === 'APROBADO') && (
        <a className="btn" style={{ marginTop: 10, marginLeft: 8 }} href={`/gestion/curso/${id}/certificado`} target="_blank" rel="noreferrer">🎓 Certificados de todos los aprobados (PDF con QR)</a>
      )}
    </form>
  );
}

async function Notificar({ c, tipo: t }: { c: any; tipo?: string }) {
  const tipo = t && PLANTILLAS[t] ? t : 'convocatoria';
  const lista = (await inscriptosDe(c.id)).filter((i) => PLANTILLAS[tipo].estados.includes(i.estado));
  const texto = (i: any) => (mensajes as any)[tipo](c, { ...i.p, estado: i.estado, nota: i.nota, motivo: i.motivo }) as string;
  const confirmados = (await inscriptosDe(c.id)).filter((i) => ['CONFIRMADA', 'AVALADA'].includes(i.estado));
  const deps = [...new Set(confirmados.map((i) => i.p.dependencia || 'Sin dependencia'))].sort();
  const limiteNotif = c.caracter === 'Obligatorio' ? await limiteNotificacion(c.id) : null;
  const oficial = oficialHabilitado(c);
  const { data: hist } = await db().from('notificaciones').select('*').eq('curso_id', c.id).order('fecha', { ascending: false }).limit(100);
  return (
    <>
      {c.caracter === 'Obligatorio' && (
        <div className="panel" style={{ borderColor: '#dc2626' }}>
          <div className="sub-titulo">📣 Notificación obligatoria por promoción</div>
          <FormLimite id={c.id} limite={limiteNotif} ver="notificar" />
          <p className="tenue" style={{ margin: '6px 0 0' }}>El seguimiento de quién ya se notificó está en la pestaña «Inscriptos».</p>
        </div>
      )}
      <div className="panel">
        <div className="pestanas">
          {Object.entries(PLANTILLAS).map(([k, v]) => <Link key={k} href={`?ver=notificar&tipo=${k}`} className={k === tipo ? 'activa' : ''}>{v.texto}</Link>)}
        </div>
        <p className="tenue">Destinatarios: personal en estado {PLANTILLAS[tipo].estados.map((e) => ESTADOS_INSC[e].texto.toLowerCase()).join(' o ')} ({lista.length}).</p>
        {lista[0] && <p className="tenue" style={{ whiteSpace: 'pre-wrap', borderLeft: '3px solid var(--acento)', paddingLeft: 10 }}>{texto(lista[0])}</p>}
        {lista.length > 0 && (
          <form action={registrarNotificaciones}>
            <input type="hidden" name="curso" value={c.id} /><input type="hidden" name="tipo" value={tipo} />
            <table className="tabla"><tbody>{lista.map((i) => (
              <tr key={i.id}>
                <td style={{ width: 30 }}><input type="checkbox" name="insc" value={i.id} defaultChecked /></td>
                <td>{i.p.jerarquia} {i.p.apellido}, {i.p.nombre}<div className="tenue">{i.p.celular || 'sin celular'} · {i.p.email || 'sin email'}</div></td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  {i.p.celular && <a className="btn chico" href={linkWhatsapp(i.p.celular, texto(i))} target="_blank" rel="noreferrer">WhatsApp</a>}{' '}
                  {i.p.email && <a className="btn chico" href={linkMail(i.p.email, c.nombre, texto(i))}>Email</a>}
                </td>
              </tr>
            ))}</tbody></table>
            <div className="fila" style={{ marginTop: 10 }}>
              <button name="canal" value="WhatsApp" className="btn" style={{ flex: 'none' }}>Registrar WhatsApp enviados</button>
              {emailConfigurado() && <button name="canal" value="Email" className="btn primario" style={{ flex: 'none' }}>✉️ Enviar emails a los marcados</button>}
            </div>
            {!emailConfigurado() && <p className="tenue">El email automático no está configurado: usá el botón «Email» de cada uno (abre tu correo).</p>}
          </form>
        )}
      </div>
      <div className="panel">
        <div className="sub-titulo">Acta de notificación para firma</div>
        {!confirmados.length ? <p className="tenue">No hay personal confirmado.</p> : !oficial ? (
          <p className="tenue">🔒 <b>{MSG_PENDIENTE}.</b> El acta se habilita cuando el curso está aprobado y D.G.I.I. registró su resolución (pestaña «Ficha»).</p>
        ) : (
          <div className="fila">
            <a className="btn chico primario" style={{ flex: 'none' }} href={`/gestion/curso/${c.id}/acta`} target="_blank" rel="noreferrer">📄 Todas en una sola acta</a>
            {deps.map((d) => <a key={d} className="btn chico" style={{ flex: 'none' }} href={`/gestion/curso/${c.id}/acta?dep=${encodeURIComponent(d)}`} target="_blank" rel="noreferrer">{d}</a>)}
          </div>
        )}
      </div>
      <div className="panel">
        <div className="sub-titulo">Historial de avisos</div>
        {!hist?.length && <p className="tenue">Todavía no hay avisos registrados.</p>}
        {(hist ?? []).map((h: any) => <div key={h.id} className="tenue">{fechaHora(h.fecha)} · {h.canal} · leg. {h.legajo} · {h.asunto} · {h.estado}</div>)}
      </div>
    </>
  );
}

