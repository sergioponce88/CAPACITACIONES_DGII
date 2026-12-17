import Link from 'next/link';
import { redirect } from 'next/navigation';
import { EstadoCurso } from '@/components/Etiqueta';
import { Mensajes } from '@/components/Mensajes';
import { TarjetaCurso } from '@/components/TarjetaCurso';
import { type Curso, ESTADOS_CURSO } from '@/lib/catalogos';
import { db, ocupacion, sesion } from '@/lib/datos';
import './panel.css';

export const dynamic = 'force-dynamic';

type Accion = { ico: string; titulo: string; texto: string; boton: string; href: string; tono: string; cuenta?: number; alerta?: boolean };

function TarjetaAccion({ a }: { a: Accion }) {
  const tono = a.alerta ? 'rojo' : a.tono;
  return (
    <div className={`panel accion tono-${tono}${a.alerta ? ' urgente' : ''}`}>
      <div className="burbuja-ico">{a.ico}</div>
      <b>
        {a.titulo}
        {a.cuenta !== undefined && a.cuenta > 0 && <span className="globo">{a.cuenta}</span>}
      </b>
      <span className="texto">{a.texto}</span>
      <Link href={a.href} className="btn">{a.boton} →</Link>
    </div>
  );
}

/** Recorrido de una propuesta: cada paso muestra cuántas hay y filtra la lista al tocarlo */
const PASOS_CIRCUITO: { estado: string; nombre: string; tono: string }[] = [
  { estado: 'RECIBIDO', nombre: 'Aval de la escuela', tono: 'celeste' },
  { estado: 'ENVIADO', nombre: 'Revisión D.G.I.I.', tono: 'azul' },
  { estado: 'APROBADO', nombre: 'Aprobado con Resolución', tono: 'ok' },
  { estado: 'PUBLICADO', nombre: 'Publicado: abierto a inscripción', tono: 'ok' },
  { estado: 'EN_CURSO', nombre: 'En curso', tono: 'violeta' },
];

function Circuito({ conteo, estado }: { conteo: Record<string, number>; estado: string }) {
  return (
    <section className="circuito" aria-label="Camino de cada propuesta">
      <h2>Camino de cada propuesta</h2>
      <ol>
        {PASOS_CIRCUITO.map((p, i) => (
          <li key={p.estado}>
            <Link href={`/gestion?estado=${p.estado}`} className={`tono-${p.tono}${conteo[p.estado] ? ' con-datos' : ''}${p.estado === estado ? ' activo' : ''}`}>
              <span className="paso-num">Paso {i + 1}</span>
              <span className="paso-nom">{p.nombre}</span>
              <span className="paso-cuenta">{conteo[p.estado] ?? 0}</span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}

export default async function Inicio({ searchParams }: { searchParams: Promise<{ estado?: string; ok?: string; error?: string }> }) {
  const s = await sesion();
  if (s.rol === 'dependencia') redirect('/gestion/personal');
  const q = await searchParams;
  const estado = q.estado && ESTADOS_CURSO[q.estado] ? q.estado : s.esGestion ? 'ENVIADO' : 'PUBLICADO';
  const { data } = await db().from('cursos').select('*').order('fecha_inicio');
  const todos = ((data ?? []) as (Curso & { id: string; estado: string })[])
    .filter((c) => (s.esGestion && (c.estado !== 'BORRADOR' || c.propone === s.mia)) || [c.escuela, c.propone, c.organiza].includes(s.mia));
  const conteo = Object.fromEntries(Object.keys(ESTADOS_CURSO).map((e) => [e, todos.filter((c) => c.estado === e).length]));
  const lista = todos.filter((c) => c.estado === estado);
  const ocup = await ocupacion(lista.map((c) => c.id));

  const nPorAvalar = conteo.RECIBIDO;
  const acciones: Accion[] = s.esGestion ? [
    { ico: '📥', titulo: 'Revisar propuestas pendientes', texto: 'Propuestas enviadas por las escuelas que esperan su revisión.', boton: 'Revisar ahora', href: '/gestion?estado=ENVIADO', tono: 'azul', cuenta: conteo.ENVIADO },
    { ico: '📢', titulo: 'Publicar cursos aprobados', texto: 'Cursos ya aprobados que todavía no están visibles para inscribirse.', boton: 'Publicar', href: '/gestion?estado=APROBADO', tono: 'ok', cuenta: conteo.APROBADO },
    { ico: '🗓️', titulo: 'Abrir el Plan Anual 2027', texto: 'Ver, armar y descargar el plan de capacitación del año.', boton: 'Abrir Plan Anual', href: '/gestion/plan', tono: 'violeta' },
  ] : s.rol === 'escuela' ? [
    { ico: '➕', titulo: 'Cargar una capacitación nueva', texto: 'Un curso, una carrera o una charla breve de su escuela.', boton: 'Cargar capacitación', href: '/gestion/nueva', tono: 'ok' },
    { ico: '📥', titulo: 'Revisar propuestas de Unidades Especiales', texto: nPorAvalar ? `${nPorAvalar} propuesta${nPorAvalar === 1 ? '' : 's'} esperando su aval para elevarlas a la D.G.I.I.` : 'Por ahora no hay propuestas esperando su aval.', boton: 'Ver propuestas', href: '/gestion?estado=RECIBIDO', tono: 'celeste', cuenta: nPorAvalar },
    { ico: '🔗', titulo: 'Enviar Link de Carga 2027 a Unidades', texto: 'Genere el link y envíeselo a las Unidades para que carguen sus propuestas.', boton: 'Generar link', href: '/gestion/propuestas', tono: 'violeta' },
  ] : s.rol === 'unidad' ? [
    { ico: '➕', titulo: 'Cargar una propuesta', texto: 'Proponga un curso, una carrera o una charla breve.', boton: 'Cargar propuesta', href: '/gestion/nueva', tono: 'ok' },
    { ico: '⚠️', titulo: 'Ver y corregir observados', texto: conteo.OBSERVADO ? `${conteo.OBSERVADO} propuesta${conteo.OBSERVADO === 1 ? '' : 's'} con observaciones para corregir.` : 'No tiene propuestas observadas. ¡Todo en orden!', boton: conteo.OBSERVADO ? 'Corregir ahora' : 'Ver observados', href: '/gestion?estado=OBSERVADO', tono: 'ambar', cuenta: conteo.OBSERVADO, alerta: conteo.OBSERVADO > 0 },
    { ico: '📤', titulo: 'Ver el estado de mis envíos', texto: 'Siga por dónde va cada propuesta que envió.', boton: 'Ver envíos', href: '/gestion?estado=ENVIADO', tono: 'azul', cuenta: conteo.ENVIADO + conteo.RECIBIDO },
  ] : [];
  // Estado vacío: primera pestaña con cursos (para ofrecer el salto)
  const conDatos = Object.keys(ESTADOS_CURSO).find((e) => e !== estado && conteo[e] > 0 && (e !== 'BORRADOR' || !s.esGestion));

  return (
    <>
      <div className="cabecera">
        <div>
          <h1>{s.esGestion ? 'Bandeja D.G.I.I.' : `Hola, ${s.grado} ${s.apellido}`}</h1>
          <p>{s.esGestion ? 'Revisión, aprobación y publicación de las propuestas de todas las escuelas.' : `Cursos de ${s.mia}.`}</p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Link href="/gestion/ayuda" className="btn primario">💡 ¿Cómo hago...?</Link>
          {!s.esGestion && <Link href="/gestion/nueva" className="btn">🆕 Nueva propuesta</Link>}
        </div>
      </div>
      <Mensajes ok={q.ok} error={q.error} />
      {acciones.length > 0 && (
        <section style={{ marginBottom: 18 }}>
          <h2 style={{ margin: '0 0 10px' }}>¿Qué querés hacer hoy?</h2>
          <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' }}>{acciones.map((a) => <TarjetaAccion key={a.titulo} a={a} />)}</div>
        </section>
      )}
      <div className="grilla g4" style={{ marginBottom: 14 }}>
        <Link href={`/gestion?estado=${s.esGestion ? 'ENVIADO' : 'RECIBIDO'}`} className={`kpi kpi-link tono-azul${['ENVIADO', 'RECIBIDO'].includes(estado) ? ' activo' : ''}`}><span>Para revisar</span><b>{conteo.ENVIADO + conteo.RECIBIDO}</b><small>Tocá para ver</small></Link>
        <Link href="/gestion?estado=OBSERVADO" className={`kpi kpi-link tono-ambar${estado === 'OBSERVADO' ? ' activo' : ''}`}><span>Observados</span><b>{conteo.OBSERVADO}</b><small>Hay que corregirlos</small></Link>
        <Link href="/gestion?estado=APROBADO" className={`kpi kpi-link tono-ok${estado === 'APROBADO' ? ' activo' : ''}`}><span>Aprobados sin publicar</span><b>{conteo.APROBADO}</b><small>Listos para publicar</small></Link>
        <Link href="/gestion?estado=PUBLICADO" className={`kpi kpi-link tono-celeste${['PUBLICADO', 'EN_CURSO'].includes(estado) ? ' activo' : ''}`}><span>Cursos disponibles</span><b>{conteo.PUBLICADO + conteo.EN_CURSO}</b><small>Abiertos a inscripción</small></Link>
      </div>
      <Circuito conteo={conteo} estado={estado} />
      <div className="pestanas">
        {Object.entries(ESTADOS_CURSO).filter(([e]) => e !== 'BORRADOR' || !s.esGestion).map(([e, v]) => (
          <Link key={e} href={`/gestion?estado=${e}`} className={`tono-${v.clase}${e === estado ? ' activa' : ''}`} style={conteo[e] ? undefined : { opacity: 0.55 }}>{v.texto} ({conteo[e]})</Link>
        ))}
      </div>
      {!lista.length && (
        <div className="panel vacio" style={{ display: 'grid', gap: 10, justifyItems: 'center', padding: 24 }}>
          <div>No hay cursos en «{ESTADOS_CURSO[estado]?.texto ?? estado}».</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
            {conDatos && <Link href={`/gestion?estado=${conDatos}`} className="btn primario">Ver {ESTADOS_CURSO[conDatos].texto} ({conteo[conDatos]}) →</Link>}
            {!s.esGestion && <Link href="/gestion/nueva" className={`btn ${conDatos ? '' : 'primario'}`}>{todos.length ? '➕ Cargar una propuesta' : '➕ Cargar mi primera propuesta'}</Link>}
            <Link href="/gestion/ayuda" className="btn">💡 ¿Cómo hago...?</Link>
          </div>
        </div>
      )}
      {lista.map((c) => (
        <TarjetaCurso key={c.id} c={c} tono={ESTADOS_CURSO[c.estado]?.clase} etiqueta={<EstadoCurso estado={c.estado} />}
          extra={<>Propone: {c.propone}{['PUBLICADO', 'EN_CURSO'].includes(c.estado) ? ` · ${ocup[c.id]?.ocupados ?? 0}/${c.cupo} confirmados · ${ocup[c.id]?.pendientes ?? 0} pendientes` : ''}</>}>
          <Link href={`/gestion/curso/${c.id}`} className="btn chico primario" style={{ flex: 'none' }}>Abrir</Link>
        </TarjetaCurso>
      ))}
    </>
  );
}
