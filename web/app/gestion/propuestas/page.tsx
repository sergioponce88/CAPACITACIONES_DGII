import Link from 'next/link';
import { redirect } from 'next/navigation';
import { EnvioLink } from '@/components/EnvioLink';
import { Caracter, EstadoCurso } from '@/components/Etiqueta';
import { Mensajes } from '@/components/Mensajes';
import { TarjetaCurso } from '@/components/TarjetaCurso';
import { cicloActual, type Curso, DGII, EDITABLES, emisoraPorSigla, ESTADOS_CURSO, PUBLICOS } from '@/lib/catalogos';
import { db, dependencias, type Sesion, sesion, sigla } from '@/lib/datos';
import { fecha, fechaHora, hoyISO, sumarDias, urlBase } from '@/lib/formato';
import { estadoLink, type LinkCarga, mensajeLinkCarga, referente, TIPOS_DESTINO, urlLink } from '@/lib/links';
import { linkMail, linkWhatsapp } from '@/lib/notif';
import { quienCargo, repetidosDe } from '@/lib/revision';
import { estaAprobado, lineaResolucion, MSG_PENDIENTE, resolucionDe } from '@/lib/resolucion';
import { fichaCompleta } from '@/lib/validar';
import { borrarCurso, cambiarEstado, cerrarLinkCarga, crearLinkCarga, reabrirLinkCarga, registrarEnvioLink } from '../acciones';

export const dynamic = 'force-dynamic';
type Q = { ver?: string; nuevo?: string; ok?: string; error?: string; ciclo?: string; estado?: string; est?: string; org?: string; rep?: string; multi?: string; q?: string; res?: string };

export default async function Propuestas({ searchParams }: { searchParams: Promise<Q> }) {
  const s = await sesion();
  if (s.rol === 'dependencia') redirect('/gestion/personal');
  const q = await searchParams;
  // Quien revisa (D.G.I.I. y escuelas) abre directamente la Bandeja de revisión
  const ver = q.ver ?? (s.esGestion || s.rol === 'escuela' ? 'recibidos' : 'mias');
  const cicloBj = Number(q.ciclo) || cicloActual();
  // Solo se traen los cursos del ciclo en pantalla (la bandeja, las resoluciones y los repetidos son por ciclo)
  const { data } = await db().from('cursos').select('*').eq('ciclo', cicloBj).order('actualizado_at', { ascending: false });
  const todos = (data ?? []) as (Curso & { id: string; estado: string; actualizado_at: string })[];
  // «Mis propuestas» abarca todos los ciclos: la lista completa solo se pide en esa pestaña; en las otras alcanza el conteo
  const resMias = ver === 'mias'
    ? await db().from('cursos').select('*', { count: 'exact' }).eq('propone', s.mia).order('actualizado_at', { ascending: false })
    : await db().from('cursos').select('id', { count: 'exact', head: true }).eq('propone', s.mia);
  const mias = ((ver === 'mias' ? resMias.data : []) ?? []) as (Curso & { id: string; estado: string; actualizado_at: string })[];
  const nMias = resMias.count ?? mias.length;
  const pendientesBj = todos.filter((c) => c.ciclo === cicloBj && (s.esGestion ? c.estado === 'ENVIADO' : c.estado === 'RECIBIDO' && c.escuela === s.mia)).length;
  // Aprobados del ciclo que todavía no tienen su Resolución registrada: el papel oficial sigue bloqueado
  const pendResol = todos.filter((c) => c.ciclo === cicloBj && estaAprobado(c) && !resolucionDe(c)).length;
  // D.G.I.I. emite a Escuelas e Institutos; solo las escuelas emisoras emiten a Unidades Especiales
  const emisora = s.rol === 'escuela' ? emisoraPorSigla(s.dependencia?.sigla) : null;
  const generaLinks = s.esGestion || !!emisora;
  const revisa = s.esGestion || s.rol === 'escuela';

  return (
    <>
      <div className="cabecera">
        <div><h1>Propuestas de cursos</h1><p>{s.mia}</p></div>
        <Link href="/gestion/nueva" className="btn primario">🆕 Nueva propuesta</Link>
      </div>
      <Mensajes ok={q.ok} error={q.error} />
      <div className="pestanas">
        <Link href="?ver=mias" className={ver === 'mias' ? 'activa' : ''}>Mis propuestas ({nMias})</Link>
        {revisa && <Link href="?ver=recibidos" className={ver === 'recibidos' ? 'activa' : ''}>📥 Bandeja de revisión {cicloBj}{pendientesBj ? ` (${pendientesBj})` : ''}</Link>}
        {s.esGestion && <Link href="?ver=resolucion" className={ver === 'resolucion' ? 'activa' : ''}>📄 Aprobados · pendientes de resolución / papel{pendResol ? ` (${pendResol})` : ''}</Link>}
        {generaLinks && <Link href="?ver=links" className={ver === 'links' ? 'activa' : ''}>🔗 Links de carga {cicloActual()}</Link>}
      </div>

      {ver === 'mias' && (
        <>
          {!mias.length && <div className="panel vacio">Todavía no cargaste propuestas.</div>}
          {mias.map((c) => (
            <TarjetaCurso key={c.id} c={c} etiqueta={<EstadoCurso estado={c.estado} />}
              extra={c.estado === 'OBSERVADO' && c.observaciones ? <b>📝 Observación D.G.I.I.: {c.observaciones}</b> : null}>
              <Link href={`/gestion/curso/${c.id}`} className="btn chico" style={{ flex: 'none' }}>Abrir</Link>
              {EDITABLES.includes(c.estado) && <Link href={`/gestion/curso/${c.id}/editar`} className="btn chico primario" style={{ flex: 'none' }}>✏️ Editar</Link>}
              {c.estado === 'BORRADOR' && (
                <form action={borrarCurso} style={{ flex: 'none' }}><input type="hidden" name="id" value={c.id} /><button className="btn chico">🗑️ Borrar</button></form>
              )}
            </TarjetaCurso>
          ))}
        </>
      )}

      {ver === 'recibidos' && revisa && <Bandeja s={s} q={q} todos={todos} />}

      {ver === 'resolucion' && s.esGestion && <PendientesResolucion todos={todos} q={q} />}

      {ver === 'links' && generaLinks && <Links s={s} q={q} emisora={emisora} />}
    </>
  );
}

type FilaCurso = Curso & { id: string; estado: string; actualizado_at: string; creado_at?: string; creado_por?: string | null; invitacion_token?: string | null };

/**
 * Bandeja de revisión del ciclo: las propuestas agrupadas por Escuela / Unidad que las cargó, con quién las cargó (y si fue un referente
 * con funciones en más de una dependencia), alertas de cursos repetidos y los botones de la decisión que le toca a cada rol:
 * escuela → avalar y elevar / devolver; D.G.I.I. → aprobar / observar / rechazar.
 */
async function Bandeja({ s, q, todos }: { s: Sesion; q: Q; todos: FilaCurso[] }) {
  const ciclo = Number(q.ciclo) || cicloActual();
  const gestion = s.esGestion;
  const deps = await dependencias();
  const texto = (q.q ?? '').trim();
  const org = q.org ?? '';
  const soloRep = q.rep === '1';
  const soloMulti = q.multi === '1';
  const norm = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

  // Lo que esta persona revisa en el ciclo (una escuela solo ve lo que le cargaron sus unidades)
  const universo = todos.filter((c) => c.ciclo === ciclo && ['RECIBIDO', 'ENVIADO', 'OBSERVADO'].includes(c.estado) && (gestion || (c.escuela === s.mia && c.propone !== s.mia)));

  // Referente designado en cada link (distinto de quien terminó cargando el curso)
  const tokens = [...new Set(universo.map((c) => c.invitacion_token).filter(Boolean))] as string[];
  const refs: Record<string, string> = {};
  if (tokens.length) {
    const { data } = await db().from('invitaciones').select('token, referente_grado, referente_nombre, referente_cargo').in('token', tokens);
    (data ?? []).forEach((l: any) => { const r = referente(l); if (r) refs[l.token] = `${r}${l.referente_cargo ? ` (${l.referente_cargo})` : ''}`; });
  }

  const filas = universo.map((c) => ({ c, cargo: quienCargo(c), rep: repetidosDe(c, todos), falta: fichaCompleta(c).errores, ref: refs[c.invitacion_token ?? ''] ?? '' }));
  const base = filas.filter((f) =>
    (!org || f.c.propone === org) && (!soloRep || f.rep.length > 0) && (!soloMulti || f.cargo.multidependencia) &&
    (!texto || norm([f.c.nombre, f.c.propone, f.c.escuela, f.cargo.persona, f.cargo.origen ?? '', f.ref].join(' ')).includes(norm(texto))));

  const PEND = gestion ? 'ENVIADO' : 'RECIBIDO';
  const OTRA = gestion ? 'RECIBIDO' : 'ENVIADO';
  const chips: { k: string; t: string; tono: string; f: (e: string) => boolean }[] = [
    { k: 'pend', t: gestion ? 'Para decidir' : 'Para avalar', tono: 'azul', f: (e) => e === PEND },
    { k: 'aval', t: gestion ? 'En aval de la escuela' : 'Elevadas a D.G.I.I.', tono: 'celeste', f: (e) => e === OTRA },
    { k: 'obs', t: 'Observadas', tono: 'ambar', f: (e) => e === 'OBSERVADO' },
    { k: 'todas', t: 'Todas', tono: 'gris', f: () => true },
  ];
  const est = chips.some((x) => x.k === q.est) ? q.est! : 'pend';
  const lista = base.filter((f) => chips.find((x) => x.k === est)!.f(f.c.estado));

  const href = (extra: Record<string, string>) => {
    const p = new URLSearchParams({
      ver: 'recibidos', ciclo: String(ciclo), est, ...(org ? { org } : {}), ...(texto ? { q: texto } : {}),
      ...(soloRep ? { rep: '1' } : {}), ...(soloMulti ? { multi: '1' } : {}), ...extra,
    });
    [...p.keys()].forEach((k) => { if (!p.get(k)) p.delete(k); });
    return `?${p}`;
  };
  const volver = `/gestion/propuestas${href({})}`;

  const orgs = [...new Set(filas.map((f) => f.c.propone))].sort((a, b) => sigla(deps, a).localeCompare(sigla(deps, b), 'es'));
  const grupos = new Map<string, typeof lista>();
  lista.forEach((f) => grupos.set(f.c.propone, [...(grupos.get(f.c.propone) ?? []), f]));
  const ordenados = [...grupos.entries()].sort((a, b) => sigla(deps, a[0]).localeCompare(sigla(deps, b[0]), 'es'));

  const nPend = filas.filter((f) => f.c.estado === PEND).length;
  const nObs = filas.filter((f) => f.c.estado === 'OBSERVADO').length;
  const nRep = filas.filter((f) => f.rep.length > 0).length;
  const nMulti = filas.filter((f) => f.cargo.multidependencia).length;

  const Cambio = ({ id, estado, titulo, clase, desactivado }: { id: string; estado: string; titulo: string; clase: string; desactivado?: boolean }) => (
    <form action={cambiarEstado}>
      <input type="hidden" name="id" value={id} /><input type="hidden" name="estado" value={estado} /><input type="hidden" name="volver" value={volver} />
      <button className={`btn ${clase}`} disabled={desactivado} title={desactivado ? 'La ficha tiene datos incompletos: observala para que la corrijan.' : undefined}>{titulo}</button>
    </form>
  );
  const ConMotivo = ({ id, estado, titulo, boton, ayuda, clase }: { id: string; estado: string; titulo: string; boton: string; ayuda: string; clase: string }) => (
    <details className="accion">
      <summary>{titulo}</summary>
      <form action={cambiarEstado}>
        <input type="hidden" name="id" value={id} /><input type="hidden" name="estado" value={estado} /><input type="hidden" name="volver" value={volver} />
        <textarea name="comentario" required placeholder={ayuda} />
        <button className={`btn ${clase}`}>{boton}</button>
      </form>
    </details>
  );

  return (
    <>
      <p className="tenue">
        {gestion
          ? <>Propuestas del ciclo {ciclo} que llegan a D.G.I.I., agrupadas por la Escuela, Instituto o Unidad que las cargó. Las de Unidades Especiales pasan primero por el aval de su escuela.</>
          : <>Cursos cargados por Unidades Especiales con un link de {s.mia}. Avalalos y elevalos a D.G.I.I., corregilos vos o devolvelos con una observación.</>}
      </p>

      <div className="grilla g4" style={{ marginBottom: 14 }}>
        <Link href={href({ est: 'pend', rep: '', multi: '' })} className={`kpi kpi-link tono-azul${est === 'pend' && !soloRep && !soloMulti ? ' activo' : ''}`}><span>📥 {gestion ? 'Para decidir' : 'Para avalar'}</span><b>{nPend}</b><small>Tocá para ver</small></Link>
        <Link href={href({ est: 'obs' })} className={`kpi kpi-link tono-ambar${est === 'obs' ? ' activo' : ''}`}><span>📝 Observadas</span><b>{nObs}</b><small>Esperan corrección</small></Link>
        <Link href={href({ rep: soloRep ? '' : '1' })} className={`kpi kpi-link tono-rojo${soloRep ? ' activo' : ''}`}><span>🔁 Con alerta de repetido</span><b>{nRep}</b><small>Evaluar unificar</small></Link>
        <Link href={href({ multi: soloMulti ? '' : '1' })} className={`kpi kpi-link tono-violeta${soloMulti ? ' activo' : ''}`}><span>🔀 Carga multidependencia</span><b>{nMulti}</b><small>Cargadas desde otra dependencia</small></Link>
      </div>

      <div className="panel bj-filtros">
        <form className="bj-buscar" method="get">
          <input type="hidden" name="ver" value="recibidos" /><input type="hidden" name="ciclo" value={ciclo} /><input type="hidden" name="est" value={est} />
          {soloRep && <input type="hidden" name="rep" value="1" />}{soloMulti && <input type="hidden" name="multi" value="1" />}
          <div className="campo" style={{ marginBottom: 0 }}><label>Buscar</label><input name="q" defaultValue={texto} placeholder="Curso, unidad o referente…" /></div>
          <div className="campo" style={{ marginBottom: 0 }}><label>Escuela / Unidad</label>
            <select name="org" defaultValue={org}>
              <option value="">Todas ({orgs.length})</option>
              {orgs.map((o) => <option key={o} value={o}>{sigla(deps, o)}</option>)}
            </select></div>
          <button className="btn primario" style={{ flex: 'none' }}>Filtrar</button>
        </form>
        <div className="cz-chips">
          {chips.map((x) => (
            <Link key={x.k} href={href({ est: x.k })} className={`cz-chip tono-${x.tono} ${est === x.k ? 'activo' : ''}`}>{x.t} <small>{base.filter((f) => x.f(f.c.estado)).length}</small></Link>
          ))}
          <Link href={href({ rep: soloRep ? '' : '1' })} className={`cz-chip tono-rojo ${soloRep ? 'activo' : ''}`}>🔁 Repetidos <small>{nRep}</small></Link>
          <Link href={href({ multi: soloMulti ? '' : '1' })} className={`cz-chip tono-violeta ${soloMulti ? 'activo' : ''}`}>🔀 Multidependencia <small>{nMulti}</small></Link>
          {(org || texto || soloRep || soloMulti) && <Link href={`?ver=recibidos&ciclo=${ciclo}&est=${est}`} className="cz-chip">✕ Limpiar filtros</Link>}
        </div>
      </div>

      {!filas.length && <div className="panel vacio">No hay propuestas en revisión para el ciclo {ciclo}.</div>}
      {!!filas.length && !lista.length && (
        <div className="panel vacio">No hay propuestas con esos filtros.<br /><Link href={`?ver=recibidos&ciclo=${ciclo}&est=todas`} className="btn chico" style={{ marginTop: 10 }}>Ver todas</Link></div>
      )}

      {ordenados.map(([nombre, items]) => {
        const dep = deps.find((d) => d.nombre === nombre);
        const revisa = items[0].c.escuela;
        return (
          <section key={nombre} className="bj-grupo">
            <div className="bj-grupo-cab">
              <h2>{sigla(deps, nombre)}</h2>
              <span className="etiqueta celeste">{TIPOS_DESTINO[dep?.tipo ?? 'externo'] ?? 'Dependencia'}</span>
              {revisa && revisa !== nombre && <span className="etiqueta gris">Avala: {sigla(deps, revisa)}</span>}
              <span className="tenue">{items.length} propuesta(s) · {items.filter((f) => f.c.estado === PEND).length} pendiente(s)</span>
            </div>
            {items.map(({ c, cargo, rep, falta, ref }) => {
              const identico = rep.some((r) => r.identico);
              const pendiente = c.estado === PEND;
              const escuelaAvala = !gestion && c.estado === 'RECIBIDO' && c.escuela === s.mia;
              const dgiiDecide = gestion && c.estado === 'ENVIADO';
              return (
                <article key={c.id} className={`bj-card tono-${ESTADOS_CURSO[c.estado]?.clase ?? 'gris'} ${identico ? 'repetido' : rep.length ? 'alerta' : pendiente ? 'listo' : ''}`}>
                  <div className="cz-badges">
                    <Caracter valor={c.caracter} />
                    <EstadoCurso estado={c.estado} />
                    {c.tipo && <span className="etiqueta celeste">{c.tipo}</span>}
                    {cargo.multidependencia && <span className="etiqueta violeta" title="El referente cargo desde otra dependencia">🔀 Carga multidependencia</span>}
                    {identico && <span className="etiqueta rojo">🔁 Posible repetido</span>}
                  </div>
                  <h3>{c.nombre}{c.edicion ? ` · ${c.edicion}` : ''}</h3>
                  <div className="bj-meta">
                    <span>📅 {fecha(c.fecha_inicio)} al {fecha(c.fecha_fin)} · {Number(c.horas)} hs · {c.modalidad}</span>
                    <span>👥 {c.destinatarios.join(', ')} · cupo {c.cupo}</span>
                  </div>
                  <div className="bj-quien">
                    <span>👤 <b>Cargó:</b> {cargo.persona}</span>
                    {cargo.origen && <span className="tenue">· de {cargo.origen}</span>}
                    {c.creado_at && <span className="tenue">· {fechaHora(c.creado_at)}</span>}
                    {ref && ref !== cargo.persona && <span className="tenue">· referente del link: {ref}</span>}
                  </div>
                  {cargo.multidependencia && (
                    <div className="bj-alerta info"><span>🔀</span><div>Lo cargó un referente de <b>{cargo.origen}</b> con funciones en {cargo.destino || nombre}. Confirmalo con la unidad si hace falta.</div></div>
                  )}
                  {rep.map((r) => (
                    <div key={r.id} className={`bj-alerta ${r.identico ? 'rojo' : ''}`}>
                      <span>{r.identico ? '🔁' : r.parecido >= 0.45 ? '⚠️' : '📆'}</span>
                      <div>
                        {r.identico ? <b>Posible curso repetido: </b> : r.parecido >= 0.45 ? <b>Tema parecido ({Math.round(r.parecido * 100)}%): </b> : <b>Mismo organizador en fechas superpuestas: </b>}
                        <Link href={`/gestion/curso/${r.id}`} style={{ textDecoration: 'underline' }}>«{r.nombre}»</Link> · {sigla(deps, r.quien)} · {r.estado} · {r.fechas}.
                        {r.parecido >= 0.45 && r.superpone ? ' Además se pisan las fechas.' : ''} {r.parecido >= 0.45 ? 'Evaluá unificarlos.' : 'Revisá los instructores.'}
                      </div>
                    </div>
                  ))}
                  {falta.length > 0 && (pendiente || c.estado === 'OBSERVADO') && (
                    <div className="bj-alerta rojo"><span>⛔</span><div><b>Ficha incompleta:</b> {falta.slice(0, 3).join(' ')}{falta.length > 3 ? ` (y ${falta.length - 3} más)` : ''}</div></div>
                  )}
                  {c.estado === 'OBSERVADO' && c.observaciones && <div className="bj-alerta info"><span>📝</span><div><b>Observación:</b> {c.observaciones}</div></div>}
                  {gestion && c.estado === 'RECIBIDO' && <div className="bj-alerta info"><span>⏳</span><div>Esperando el aval de <b>{sigla(deps, c.escuela)}</b> antes de llegar a D.G.I.I.</div></div>}
                  {!gestion && c.estado === 'ENVIADO' && <div className="bj-alerta info"><span>📤</span><div>Ya fue elevada: la decide D.G.I.I.</div></div>}

                  <div className="bj-acciones">
                    <Link href={`/gestion/curso/${c.id}`} className="btn">Ver ficha</Link>
                    {(escuelaAvala || dgiiDecide || c.estado === 'OBSERVADO') && <Link href={`/gestion/curso/${c.id}/editar`} className="btn">✏️ Corregir</Link>}
                    {escuelaAvala && (
                      <>
                        <Cambio id={c.id} estado="ENVIADO" titulo="✅ Avalar y elevar a D.G.I.I." clase="ok" />
                        <ConMotivo id={c.id} estado="OBSERVADO" titulo="↩️ Devolver con observación" boton="Devolver a la unidad" ayuda="¿Qué tiene que corregir la unidad?" clase="primario" />
                      </>
                    )}
                    {dgiiDecide && (
                      <>
                        <Cambio id={c.id} estado="APROBADO" titulo="✅ Aprobar" clase="ok" desactivado={falta.length > 0} />
                        <ConMotivo id={c.id} estado="OBSERVADO" titulo="📝 Observar" boton="Devolver con observación" ayuda="¿Qué hay que corregir o aclarar?" clase="primario" />
                        <ConMotivo id={c.id} estado="RECHAZADO" titulo="⛔ Rechazar" boton="Rechazar propuesta" ayuda="Motivo del rechazo (queda en el historial)" clase="peligro" />
                      </>
                    )}
                  </div>
                </article>
              );
            })}
          </section>
        );
      })}
    </>
  );
}

/**
 * Filtro rápido «Aprobados, pendientes de resolución / papel»: cursos aprobados del ciclo aún sin su Resolución de Jefatura / Subjefatura
 * registrada (el papel oficial está bloqueado), más los que ya la tienen pero sin escaneo firmado.
 */
function PendientesResolucion({ todos, q }: { todos: FilaCurso[]; q: Q }) {
  const ciclo = Number(q.ciclo) || cicloActual();
  const aprobados = todos.filter((c) => c.ciclo === ciclo && estaAprobado(c))
    .sort((a, b) => String(a.fecha_inicio ?? '9999').localeCompare(String(b.fecha_inicio ?? '9999')) || String(a.nombre).localeCompare(String(b.nombre), 'es'));
  const sinRes = aprobados.filter((c) => !resolucionDe(c));
  const conRes = aprobados.filter((c) => !!resolucionDe(c));
  const sinArchivo = conRes.filter((c) => !resolucionDe(c)!.archivo);
  const filtro = ['pend', 'arch', 'ok', 'todos'].includes(q.res ?? '') ? q.res! : 'pend';
  const lista = filtro === 'pend' ? sinRes : filtro === 'arch' ? sinArchivo : filtro === 'ok' ? conRes : aprobados;
  const href = (extra: Record<string, string | number>) =>
    `?${new URLSearchParams({ ver: 'resolucion', ciclo: String(ciclo), res: filtro, ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, String(v)])) })}`;
  const chips: [string, string, number][] = [
    ['pend', '🔒 Pendientes de resolución / papel', sinRes.length],
    ['arch', '⚠️ Con resolución, sin escaneo firmado', sinArchivo.length],
    ['ok', '🔓 Con resolución (papel habilitado)', conRes.length],
    ['todos', 'Todos los aprobados', aprobados.length],
  ];
  return (
    <>
      <p className="tenue">
        Cursos del ciclo {ciclo} ya aprobados por D.G.I.I. Mientras no tengan su <b>Resolución de Jefatura / Subjefatura</b> registrada en el sistema, la ficha oficial PDF, el acta y la planilla de notificados quedan bloqueados: <b>{MSG_PENDIENTE}</b>.
      </p>
      <div className="fila" style={{ alignItems: 'center' }}>
        <div className="pestanas" style={{ margin: 0 }}>
          {[ciclo - 1, ciclo, ciclo + 1].map((c) => <Link key={c} href={href({ ciclo: c })} className={c === ciclo ? 'activa' : ''}>Ciclo {c}</Link>)}
        </div>
      </div>
      <div className="grilla g4" style={{ margin: '10px 0 14px' }}>
        <Link href={href({ res: 'pend' })} className={`kpi kpi-link tono-${sinRes.length ? 'ambar' : 'ok'}${filtro === 'pend' ? ' activo' : ''}`}><span>🔒 Pendientes de resolución</span><b>{sinRes.length}</b><small>Papel bloqueado</small></Link>
        <Link href={href({ res: 'ok' })} className={`kpi kpi-link tono-ok${filtro === 'ok' ? ' activo' : ''}`}><span>🔓 Con resolución</span><b>{conRes.length}</b><small>Papel habilitado</small></Link>
        <Link href={href({ res: 'arch' })} className={`kpi kpi-link tono-${sinArchivo.length ? 'rojo' : 'ok'}${filtro === 'arch' ? ' activo' : ''}`}><span>⚠️ Sin escaneo firmado</span><b>{sinArchivo.length}</b><small>Falta subir el escaneo</small></Link>
        <Link href={href({ res: 'todos' })} className={`kpi kpi-link tono-azul${filtro === 'todos' ? ' activo' : ''}`}><span>📋 Aprobados del ciclo</span><b>{aprobados.length}</b><small>Ver todos</small></Link>
      </div>
      <div className="cz-chips" style={{ marginBottom: 12 }}>
        {chips.map(([k, t, n]) => <Link key={k} href={href({ res: k })} className={`cz-chip ${filtro === k ? 'activo' : ''}`}>{t} <small>{n}</small></Link>)}
      </div>
      {!lista.length && <div className="panel vacio">{filtro === 'pend' ? `No hay cursos aprobados pendientes de resolución en el ciclo ${ciclo}. 🎉` : 'No hay cursos con ese filtro.'}</div>}
      {lista.map((c) => {
        const r = resolucionDe(c);
        return (
          <TarjetaCurso key={c.id} c={c} etiqueta={<EstadoCurso estado={c.estado} />}
            extra={r
              ? <b>{r.archivo ? '🔓' : '⚠️'} {lineaResolucion(r)}{r.archivo ? '' : ' · sin escaneo firmado'}</b>
              : <b>🔒 {MSG_PENDIENTE}</b>}>
            <Link href={`/gestion/curso/${c.id}?ver=ficha#resolucion`} className={`btn chico ${r ? '' : 'primario'}`} style={{ flex: 'none' }}>
              {r ? 'Ver resolución' : '✅ Registrar resolución'}
            </Link>
          </TarjetaCurso>
        );
      })}
    </>
  );
}

const ESTADOS_FILTRO = [['todos', 'Todos'], ['activo', 'Activos'], ['vencido', 'Vencidos'], ['cerrado', 'Cerrados']] as const;

async function Links({ s, q, emisora }: { s: Sesion; q: Q; emisora: ReturnType<typeof emisoraPorSigla> }) {
  const ciclo = Number(q.ciclo) || cicloActual();
  const filtro = ESTADOS_FILTRO.some(([k]) => k === q.estado) ? q.estado! : 'todos';
  const hoy = hoyISO();

  // D.G.I.I. emite solo a Escuelas e Institutos; una escuela emisora, solo a Unidades Especiales
  const destinos = await dependencias([s.esGestion ? 'escuela' : 'unidad']);

  let consulta = db().from('v_links_carga').select('*').eq('ciclo', ciclo).order('creado_at', { ascending: false });
  if (!s.esGestion) consulta = consulta.eq('escuela_emisora', s.mia);
  const { data, error } = await consulta;
  const todos = (data ?? []) as LinkCarga[];
  const lista = todos.filter((l) => filtro === 'todos' || estadoLink(l).clave === filtro);
  const nueva = q.nuevo ? todos.find((l) => l.token === q.nuevo) : null;

  const activos = todos.filter((l) => estadoLink(l).clave === 'activo');
  const totalCursos = todos.reduce((n, l) => n + Number(l.cursos_cargados ?? 0), 0);
  const sinCarga = activos.filter((l) => !Number(l.cursos_cargados ?? 0));
  const href = (extra: Record<string, string | number>) =>
    `?${new URLSearchParams({ ver: 'links', ciclo: String(ciclo), estado: filtro, ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, String(v)])) })}`;

  const envio = (l: LinkCarga, compacto = false) => {
    const texto = mensajeLinkCarga(l);
    return (
      <EnvioLink texto={texto} link={urlLink(l.token)} wa={linkWhatsapp(l.whatsapp, texto)}
        mail={l.email ? linkMail(l.email, `Plan Anual de Capacitación ${l.ciclo}: carga de propuestas`, texto) : null}
        registrar={registrarEnvioLink.bind(null, l.token)} compacto={compacto} />
    );
  };

  if (error) {
    return (
      <div className="panel vacio">
        Falta actualizar la base de datos para los Links de Carga {ciclo}: corré <b>0003_links_carga_2027.sql</b> y <b>0004_circuito_jerarquico_links.sql</b> (carpeta supabase/migrations) en Supabase → SQL Editor.
        <p className="tenue">{error.message}</p>
      </div>
    );
  }

  return (
    <>
      <p className="tenue">
        {s.esGestion
          ? <>La D.G.I.I. genera links <b>solo para Escuelas e Institutos</b>; sus cursos del ciclo {ciclo} llegan directo a D.G.I.I. Las Unidades Especiales reciben su link de la escuela que corresponda (E.S.P., E.Sy.A., C.I.T.T.U. o Pollitos Azules), que avala sus propuestas antes de elevarlas.</>
          : <>Generá links para las <b>Unidades Especiales</b> del ciclo {ciclo}. Lo que carguen llega a <b>Recibidos</b> de {s.mia} para tu aval, y recién después se eleva a la D.G.I.I.</>}
      </p>

      <div className="fila" style={{ alignItems: 'center' }}>
        <div className="pestanas" style={{ margin: 0 }}>
          {[ciclo - 1, ciclo, ciclo + 1].map((c) => (
            <Link key={c} href={href({ ciclo: c })} className={c === ciclo ? 'activa' : ''}>Ciclo {c}</Link>
          ))}
        </div>
        <div className="pestanas" style={{ margin: 0 }}>
          {ESTADOS_FILTRO.map(([k, txt]) => (
            <Link key={k} href={href({ estado: k })} className={k === filtro ? 'activa' : ''}>{txt}</Link>
          ))}
        </div>
      </div>

      <div className="fila">
        <div className="kpi kpi-color tono-ok"><span>🟢 Links activos</span><b>{activos.length}</b></div>
        <div className="kpi kpi-color tono-azul"><span>📚 Cursos cargados por link</span><b>{totalCursos}</b></div>
        <div className={`kpi kpi-color tono-${sinCarga.length ? 'ambar' : 'ok'}`}><span>⏳ Activos sin cargas todavía</span><b>{sinCarga.length}</b><small>{sinCarga.length ? 'Conviene recordarles' : 'Todos cargaron'}</small></div>
        <div className="kpi kpi-color tono-gris"><span>🔒 Vencidos o cerrados</span><b>{todos.length - activos.length}</b></div>
      </div>

      {!!sinCarga.length && (
        <div className="panel tono-ambar">
          <div className="sub-titulo">⏳ Recordatorios — links activos que todavía no cargaron ningún curso ({sinCarga.length})</div>
          <p className="tenue">Se abre WhatsApp con el aviso ya escrito (con los días que quedan). Los más urgentes aparecen primero.</p>
          {[...sinCarga].sort((a, b) => String(a.vence).localeCompare(String(b.vence))).map((l) => {
            const dias = Math.ceil((new Date(l.vence).getTime() - Date.now()) / 86400000);
            const tono = dias <= 3 ? 'rojo' : dias <= 10 ? 'ambar' : 'celeste';
            const aviso = `*Plan Anual de Capacitación ${l.ciclo}*\n\n${referente(l) ? `${referente(l)}: ` : ''}te recordamos que el link de carga de propuestas de ${l.destino} sigue activo y todavía no se cargó ningún curso. ` +
              `${dias <= 0 ? 'El plazo vence hoy.' : `Quedan ${dias} ${dias === 1 ? 'día' : 'días'} (hasta el ${fecha(l.vence)}).`}\n\n🔗 ${urlLink(l.token)}\n\nCualquier duda, escribinos.`;
            const wa = linkWhatsapp(l.whatsapp, aviso);
            return (
              <div key={l.token} className={`insc-fila tono-${tono}`} style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                <div style={{ flex: 1, minWidth: 220 }}>
                  <b>{l.destino}</b> <span className={`etiqueta ${tono}`}>{dias <= 0 ? 'Vence hoy' : `${dias} día(s)`}</span>
                  <div className="tenue">{referente(l) || 'Sin referente'}{l.whatsapp ? ` · 📱 ${l.whatsapp}` : ''}{l.ultimo_acceso_at ? ` · abrió el link ${fechaHora(l.ultimo_acceso_at)}` : ' · todavía no abrió el link'}</div>
                </div>
                {wa ? <a className="btn chico primario" href={wa} target="_blank" rel="noreferrer" style={{ flex: 'none' }}>📲 Recordar por WhatsApp</a> : <span className="tenue">Sin WhatsApp cargado</span>}
              </div>
            );
          })}
        </div>
      )}

      {nueva && (
        <div className="panel" style={{ borderColor: 'var(--acento)' }}>
          <div className="sub-titulo">Link para {nueva.destino} · ciclo {nueva.ciclo}</div>
          <p style={{ wordBreak: 'break-all' }}>{urlLink(nueva.token)}</p>
          <pre style={{ whiteSpace: 'pre-wrap', fontFamily: 'inherit', fontSize: 13, margin: '8px 0' }} className="tenue">{mensajeLinkCarga(nueva)}</pre>
          {envio(nueva)}
          {!urlBase() && <p className="tenue">Configurá NEXT_PUBLIC_URL_BASE en Vercel para que el link salga completo.</p>}
        </div>
      )}

      <form action={crearLinkCarga} className="panel">
        <div className="sub-titulo">Generar link de carga</div>
        <div className="fila">
          <div className="campo"><label>{s.esGestion ? 'Escuela o Instituto *' : 'Unidad Especial *'}</label>
            <select name="destino" defaultValue="" required>
              <option value="">Elegí…</option>
              {destinos.map((d) => <option key={d.id} value={d.id}>{d.sigla && d.sigla !== d.nombre ? `${d.sigla} · ${d.nombre}` : d.nombre}</option>)}
            </select>
            {!destinos.length && <small className="tenue">No hay {s.esGestion ? 'escuelas' : 'unidades'} cargadas: agregalas en Configuración → Dependencias.</small>}</div>
          {emisora && (
            <div className="campo"><label>Capacitación para *</label>
              {emisora.publico
                ? <input value={emisora.publico === 'Oficiales' ? 'Oficiales' : 'Suboficiales y Agentes'} readOnly disabled />
                : (
                  <select name="publico" defaultValue="" required>
                    <option value="">Elegí…</option>
                    {PUBLICOS.map((p) => <option key={p} value={p}>{p === 'Ambos' ? 'Ambos (Oficiales y Suboficiales)' : p}</option>)}
                  </select>
                )}
              <small className="tenue">{emisora.publico ? `${s.mia} emite siempre para ${emisora.publico === 'Oficiales' ? 'Oficiales' : 'Suboficiales y Agentes'}.` : 'Define a quiénes puede dirigir cursos la Unidad con este link.'}</small></div>
          )}
        </div>
        <div className="fila">
          <div className="campo" style={{ maxWidth: 120 }}><label>Ciclo *</label><input name="ciclo" type="number" defaultValue={ciclo} min={Number(hoy.slice(0, 4))} max={Number(hoy.slice(0, 4)) + 2} /></div>
          <div className="campo" style={{ maxWidth: 190 }}><label>Fecha límite de carga *</label><input name="vence" type="date" defaultValue={sumarDias(hoy, 30)} min={hoy} max={sumarDias(hoy, 365)} required /></div>
        </div>
        <div className="sub-titulo" style={{ marginTop: 6 }}>Encargado / referente de la carga</div>
        <div className="fila">
          <div className="campo" style={{ maxWidth: 200 }}><label>Grado</label><input name="referente_grado" placeholder="Ej.: Comisario" maxLength={80} /></div>
          <div className="campo"><label>Apellido y nombre *</label><input name="referente_nombre" required minLength={3} maxLength={200} /></div>
          <div className="campo"><label>Cargo / función</label><input name="referente_cargo" placeholder="Ej.: Jefe de Instrucción" maxLength={120} /></div>
        </div>
        <div className="fila">
          <div className="campo"><label>WhatsApp del referente</label><input name="whatsapp" inputMode="tel" placeholder="Si queda vacío, se usa el de la dependencia" /></div>
          <div className="campo"><label>Email del referente</label><input name="email" type="email" /></div>
        </div>
        <button className="btn primario">🔗 Generar link</button>
      </form>

      <div className="panel">
        <div className="sub-titulo">Links del ciclo {ciclo} ({lista.length})</div>
        {!lista.length && <p className="tenue">No hay links {filtro === 'todos' ? '' : `${ESTADOS_FILTRO.find(([k]) => k === filtro)?.[1].toLowerCase()} `}para este ciclo.</p>}
        {!!lista.length && (
          <table className="tabla">
            <thead>
              <tr><th>Destino</th><th>Referente</th><th>Vence</th><th>Estado</th><th>Trazabilidad</th><th>Acciones</th></tr>
            </thead>
            <tbody>
              {lista.map((l) => {
                const e = estadoLink(l);
                const n = Number(l.cursos_cargados ?? 0);
                return (
                  <tr key={l.token}>
                    <td>
                      <b>{l.destino}</b><br />
                      <span className="tenue">{TIPOS_DESTINO[l.tipo_destino ?? 'externo']} · {l.tipo_destino === 'escuela' || l.escuela === DGII ? '→ D.G.I.I.' : `→ avala ${l.escuela}`}</span>
                      <br /><span className="tenue">Emitió: {l.escuela_emisora === DGII ? 'D.G.I.I.' : l.escuela_emisora ?? '—'}</span>
                      {l.publico && <><br /><span className="etiqueta celeste">{l.publico === 'Suboficiales' ? 'Suboficiales y Agentes' : l.publico}</span></>}
                    </td>
                    <td>
                      {referente(l) || <span className="tenue">—</span>}
                      {l.referente_cargo && <><br /><span className="tenue">{l.referente_cargo}</span></>}
                      {l.whatsapp && <><br /><span className="tenue">📱 {l.whatsapp}</span></>}
                    </td>
                    <td>{fecha(l.vence)}</td>
                    <td>
                      <span className={`etiqueta ${e.clase}`}>{e.texto}</span>
                      {l.estado === 'CERRADO' && l.motivo_cierre && <><br /><span className="tenue">{l.motivo_cierre}</span></>}
                    </td>
                    <td className="tenue">
                      <b>{n}</b> curso(s) cargado(s) · {l.usuarios_acreditados ?? 0} usuario(s) acreditado(s)
                      {n > 0 && <><br />{l.en_revision ?? 0} en revisión · {l.aprobados ?? 0} aprobados · {l.observados ?? 0} observados · {l.rechazados ?? 0} rechazados</>}
                      <br />{l.accesos ?? 0} apertura(s){l.ultimo_acceso_at ? ` · última ${fechaHora(l.ultimo_acceso_at)}` : ''}
                      {l.ultimo_curso_at && <><br />Última carga: {fechaHora(l.ultimo_curso_at)}</>}
                      <br />Generó: {l.creado_por ?? '—'} · {fecha(l.creado_at)}
                    </td>
                    <td>
                      {e.clave === 'activo' && (
                        <>
                          {envio(l, true)}
                          <form action={cerrarLinkCarga} className="fila" style={{ flexWrap: 'nowrap', marginTop: 6 }}>
                            <input type="hidden" name="token" value={l.token} />
                            <input name="motivo" placeholder="Motivo (opcional)" maxLength={300} style={{ minWidth: 0 }} />
                            <button className="btn chico" style={{ flex: 'none' }}>🔒 Cerrar</button>
                          </form>
                        </>
                      )}
                      <form action={reabrirLinkCarga} className="fila" style={{ flexWrap: 'nowrap', marginTop: 6 }}>
                        <input type="hidden" name="token" value={l.token} />
                        <input name="vence" type="date" defaultValue={sumarDias(l.vence > hoy ? l.vence : hoy, 15)} min={hoy} max={sumarDias(hoy, 365)} style={{ minWidth: 0 }} />
                        <button className="btn chico" style={{ flex: 'none' }}>{e.clave === 'activo' ? '📅 Prorrogar' : '🔓 Reabrir'}</button>
                      </form>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
