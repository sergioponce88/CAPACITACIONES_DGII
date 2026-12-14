import Link from 'next/link';
import { redirect } from 'next/navigation';
import { EnvioLink } from '@/components/EnvioLink';
import { EstadoCurso } from '@/components/Etiqueta';
import { Mensajes } from '@/components/Mensajes';
import { TarjetaCurso } from '@/components/TarjetaCurso';
import { cicloActual, type Curso, DGII, EDITABLES, emisoraPorSigla, PUBLICOS } from '@/lib/catalogos';
import { db, dependencias, type Sesion, sesion } from '@/lib/datos';
import { fecha, fechaHora, hoyISO, sumarDias, urlBase } from '@/lib/formato';
import { estadoLink, type LinkCarga, mensajeLinkCarga, referente, TIPOS_DESTINO, urlLink } from '@/lib/links';
import { linkMail, linkWhatsapp } from '@/lib/notif';
import { borrarCurso, cambiarEstado, cerrarLinkCarga, crearLinkCarga, reabrirLinkCarga, registrarEnvioLink } from '../acciones';

export const dynamic = 'force-dynamic';
type Q = { ver?: string; nuevo?: string; ok?: string; error?: string; ciclo?: string; estado?: string };

export default async function Propuestas({ searchParams }: { searchParams: Promise<Q> }) {
  const s = await sesion();
  if (s.rol === 'dependencia') redirect('/gestion/personal');
  const q = await searchParams;
  const ver = q.ver ?? 'mias';
  const { data } = await db().from('cursos').select('*').order('actualizado_at', { ascending: false });
  const todos = (data ?? []) as (Curso & { id: string; estado: string; actualizado_at: string })[];
  const mias = todos.filter((c) => c.propone === s.mia || (s.esGestion && c.propone === s.mia));
  const recibidos = todos.filter((c) => c.estado === 'RECIBIDO' && (c.escuela === s.mia || s.esGestion));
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
        <Link href="?ver=mias" className={ver === 'mias' ? 'activa' : ''}>Mis propuestas ({mias.length})</Link>
        {revisa && <Link href="?ver=recibidos" className={ver === 'recibidos' ? 'activa' : ''}>Recibidos de unidades ({recibidos.length})</Link>}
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

      {ver === 'recibidos' && revisa && (
        <>
          <p className="tenue">Cursos cargados por Unidades Especiales con un link de tu escuela. Dan su aval aquí antes de elevarse a D.G.I.I.: avalalos y elevalos, corregilos vos o devolvelos con una observación.</p>
          {!recibidos.length && <div className="panel vacio">No hay propuestas recibidas pendientes.</div>}
          {recibidos.map((c) => (
            <TarjetaCurso key={c.id} c={c} etiqueta={<EstadoCurso estado={c.estado} />} extra={<>Propone: {c.propone}{s.esGestion ? <> · Revisa: {c.escuela}</> : null}</>}>
              <Link href={`/gestion/curso/${c.id}`} className="btn chico" style={{ flex: 'none' }}>Ver ficha</Link>
              <Link href={`/gestion/curso/${c.id}/editar`} className="btn chico" style={{ flex: 'none' }}>✏️ Corregir</Link>
              <form action={cambiarEstado} style={{ flex: 'none' }}>
                <input type="hidden" name="id" value={c.id} /><input type="hidden" name="estado" value="ENVIADO" />
                <input type="hidden" name="volver" value="/gestion/propuestas?ver=recibidos" />
                <button className="btn chico primario">✅ Avalar y elevar a D.G.I.I.</button>
              </form>
              <form action={cambiarEstado} className="fila" style={{ flex: 'none', flexWrap: 'nowrap' }}>
                <input type="hidden" name="id" value={c.id} /><input type="hidden" name="estado" value="OBSERVADO" />
                <input type="hidden" name="volver" value="/gestion/propuestas?ver=recibidos" />
                <input name="comentario" placeholder="Observación para la unidad" required style={{ minWidth: 0 }} />
                <button className="btn chico" style={{ flex: 'none' }}>↩️ Devolver</button>
              </form>
            </TarjetaCurso>
          ))}
        </>
      )}

      {ver === 'links' && generaLinks && <Links s={s} q={q} emisora={emisora} />}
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
        <div className="panel" style={{ flex: 1 }}><div className="tenue">Links activos</div><b style={{ fontSize: 24 }}>{activos.length}</b></div>
        <div className="panel" style={{ flex: 1 }}><div className="tenue">Cursos cargados por link</div><b style={{ fontSize: 24 }}>{totalCursos}</b></div>
        <div className="panel" style={{ flex: 1 }}><div className="tenue">Activos sin cargas todavía</div><b style={{ fontSize: 24 }}>{sinCarga.length}</b></div>
        <div className="panel" style={{ flex: 1 }}><div className="tenue">Vencidos o cerrados</div><b style={{ fontSize: 24 }}>{todos.length - activos.length}</b></div>
      </div>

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
