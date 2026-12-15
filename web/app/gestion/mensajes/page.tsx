import Link from 'next/link';
import { AutoScroll, ChatCompositor, ChatRefresco } from '@/components/ChatCliente';
import { Mensajes } from '@/components/Mensajes';
import { esUuid, identidadChat, legajoChat, marcarLeido, parPermitido, puedeChatear, tipoChat, veMesa } from '@/lib/chat';
import { db, sesion } from '@/lib/datos';
import { crearConsulta } from './acciones';

export const dynamic = 'force-dynamic';

type Q = { hilo?: string; nuevo?: string; ok?: string; error?: string };
type Resumen = {
  hilo_id: string; tipo: 'MESA_GENERAL' | 'DIRECTO'; asunto: string | null; dep_a: string | null; dep_b: string | null; curso_id: string | null; fijo: boolean;
  ultimo_mensaje_at: string; ultimo_texto: string | null; ultimo_autor: string | null; no_leidos: number;
};

const TZ = 'America/Argentina/Tucuman';
const fDia = new Intl.DateTimeFormat('es-AR', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric' });
const fHora = new Intl.DateTimeFormat('es-AR', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false });
const dia = (iso: string) => fDia.format(new Date(iso));
const hora = (iso: string) => fHora.format(new Date(iso));

const ESTILOS = `
.chat-wrap{display:grid;grid-template-columns:minmax(260px,340px) 1fr;gap:12px;align-items:stretch}
.chat-lista,.chat-panel{border:1px solid var(--borde);border-radius:10px;max-height:calc(100vh - 210px);min-height:320px}
.chat-lista{overflow:auto}
.chat-lista-cab{padding:10px;border-bottom:1px solid var(--borde);position:sticky;top:0;background:inherit;z-index:1}
.chat-item{display:block;padding:10px 12px;border-bottom:1px solid var(--borde);text-decoration:none;color:inherit}
.chat-item.activo{background:rgba(59,130,246,.14)}
.chat-item-t{display:flex;justify-content:space-between;align-items:center;gap:8px}
.chat-item-sub,.chat-item-ult{font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.chat-panel{display:flex;flex-direction:column;min-width:0}
.chat-cab{padding:10px 14px;border-bottom:1px solid var(--borde)}
.chat-msgs{flex:1;overflow:auto;padding:12px;display:flex;flex-direction:column;gap:10px}
.chat-msg{max-width:78%;padding:8px 12px;border-radius:12px;border:1px solid var(--borde);align-self:flex-start;white-space:pre-wrap;overflow-wrap:anywhere}
.chat-msg.mio{align-self:flex-end;background:rgba(59,130,246,.16)}
.chat-meta{font-size:12px;opacity:.8;margin-bottom:3px}
.chat-dia{align-self:center;font-size:12px;opacity:.65}
.chat-compo{padding:10px;border-top:1px solid var(--borde)}
.chat-vacio{margin:auto;padding:24px;text-align:center;opacity:.75}
.chat-form{padding:14px}
.chat-volver{display:none}
@media (max-width:767px){
  .chat-wrap{display:block}
  .chat-wrap[data-vista="lista"] .chat-panel{display:none}
  .chat-wrap[data-vista="detalle"] .chat-lista{display:none}
  .chat-lista,.chat-panel{max-height:none}
  .chat-msgs{max-height:60vh;min-height:220px}
  .chat-msg{max-width:92%}
  .chat-volver{display:inline-block;margin-bottom:6px}
}
`;

export default async function MensajesPage({ searchParams }: { searchParams: Promise<Q> }) {
  const s = await sesion();
  const q = await searchParams;
  if (!puedeChatear(s)) return <div className="aviso error">La mensajería interna es para D.G.I.I., Escuelas / Institutos y Unidades Especiales.</div>;

  const yo = identidadChat(s), miTipo = tipoChat(s), mesa = veMesa(s), legajo = legajoChat(s);
  const { data: lista, error } = await db().rpc('chat_resumen', { p_legajo: legajo, p_dep: yo, p_mesa: mesa });
  if (error) {
    return (
      <>
        <div className="cabecera"><div><h1>💬 Mensajes</h1></div></div>
        <div className="aviso error">La mensajería todavía no está habilitada: falta ejecutar <b>supabase/0011_chat_interno.sql</b> en Supabase (SQL Editor).</div>
      </>
    );
  }
  const hilos = (lista ?? []) as Resumen[];
  const { data: depsData } = await db().from('dependencias').select('nombre, sigla, tipo, activa').order('nombre');
  const deps = (depsData ?? []) as { nombre: string; sigla: string | null; tipo: string; activa: boolean }[];
  const sig = (n: string | null) => (n ? deps.find((d) => d.nombre === n)?.sigla || n : '');
  const titulo = (h: Resumen) => (h.tipo === 'MESA_GENERAL'
    ? `💬 ${h.asunto || 'Mesa General'}`
    : `${sig(h.dep_a === yo ? h.dep_b : h.dep_a)}${h.asunto ? ` · ${h.asunto}` : ''}`);

  const hiloId = esUuid(q.hilo) ? String(q.hilo) : '';
  const sel = q.nuevo ? undefined : hilos.find((h) => h.hilo_id === hiloId);
  const vista = q.nuevo || sel ? 'detalle' : 'lista';

  // ── Conversación abierta ──
  let mensajes: any[] = [];
  let cursoRef: { id: string; nombre: string; edicion: string | null } | null = null;
  if (sel) {
    const { data: msgs } = await db().from('chat_mensajes')
      .select('id, autor_legajo, autor_grado, autor_apellido, dependencia, texto, creado_at').eq('hilo_id', sel.hilo_id).order('id', { ascending: false }).limit(200);
    mensajes = ((msgs ?? []) as any[]).reverse();
    const ultimo = mensajes.length ? Number(mensajes[mensajes.length - 1].id) : 0;
    if (ultimo) await marcarLeido(sel.hilo_id, legajo, ultimo);
    if (sel.curso_id) {
      const { data: c } = await db().from('cursos').select('id, nombre, edicion').eq('id', sel.curso_id).maybeSingle();
      cursoRef = (c as any) ?? null;
    }
  }

  // ── Datos del formulario «Nueva consulta» ──
  let destinos: typeof deps = [];
  let cursos: { id: string; nombre: string; ciclo: number }[] = [];
  if (q.nuevo) {
    destinos = deps.filter((d) => d.activa && ['dgii', 'escuela', 'unidad'].includes(d.tipo) && d.nombre !== yo && parPermitido(miTipo, d.tipo));
    const cols = 'id, nombre, ciclo, creado_at';
    if ((s as any).esGestion) {
      cursos = ((await db().from('cursos').select(cols).order('creado_at', { ascending: false }).limit(150)).data ?? []) as any[];
    } else {
      const [a, b] = await Promise.all([
        db().from('cursos').select(cols).eq('propone', yo).order('creado_at', { ascending: false }).limit(100),
        db().from('cursos').select(cols).eq('escuela', yo).order('creado_at', { ascending: false }).limit(100),
      ]);
      cursos = [...new Map([...((a.data ?? []) as any[]), ...((b.data ?? []) as any[])].map((c) => [c.id, c])).values()];
    }
  }

  const hoy = dia(new Date().toISOString());
  let diaPrevio = '';

  return (
    <>
      <style>{ESTILOS}</style>
      {/* Refresco cada 15 s solo con la pestaña visible; no se activa mientras se redacta una consulta nueva */}
      {!q.nuevo && <ChatRefresco cada={15000} />}
      <div className="cabecera"><div><h1>💬 Mensajes</h1><p>Mesa General de Escuelas y D.G.I.I., y mensajes directos entre dependencias · {sig(yo) || yo}</p></div></div>
      <Mensajes ok={q.ok} error={q.error} />

      <div className="chat-wrap" data-vista={vista}>
        {/* Columna izquierda: conversaciones */}
        <aside className="chat-lista" aria-label="Conversaciones">
          <div className="chat-lista-cab"><Link className="btn primario" style={{ width: '100%', textAlign: 'center' }} href="/gestion/mensajes?nuevo=1">+ Nueva consulta</Link></div>
          {!hilos.length && <p className="tenue" style={{ padding: 12 }}>Todavía no hay conversaciones.</p>}
          {hilos.map((h) => {
            const activo = sel?.hilo_id === h.hilo_id;
            const n = activo ? 0 : h.no_leidos;
            return (
              <Link key={h.hilo_id} href={`/gestion/mensajes?hilo=${h.hilo_id}`} className={`chat-item${activo ? ' activo' : ''}`}>
                <div className="chat-item-t"><b style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{titulo(h)}</b>
                  {n > 0 && <span className="globo" aria-label={`${n} sin leer`}>{n > 99 ? '99+' : n}</span>}</div>
                <div className="tenue chat-item-sub">{h.tipo === 'MESA_GENERAL' ? 'Canal compartido · D.G.I.I. y Escuelas' : `${sig(h.dep_a)} ↔ ${sig(h.dep_b)} · privado`}</div>
                {h.ultimo_texto && <div className="tenue chat-item-ult">{h.ultimo_autor ? `${h.ultimo_autor}: ` : ''}{h.ultimo_texto}</div>}
              </Link>
            );
          })}
        </aside>

        {/* Columna derecha: chat o formulario */}
        <section className="chat-panel" aria-live="polite">
          <div className="chat-cab">
            <Link href="/gestion/mensajes" className="btn chico chat-volver">← Conversaciones</Link>
            {q.nuevo ? <b>Nueva consulta</b> : sel ? (
              <>
                <b>{titulo(sel)}</b>
                <div className="tenue" style={{ fontSize: 12.5 }}>
                  {sel.tipo === 'MESA_GENERAL' ? 'Mesa General · la ven D.G.I.I. y las Escuelas / Institutos' : `${sig(sel.dep_a)} ↔ ${sig(sel.dep_b)} · solo las dos dependencias`}
                  {cursoRef && <> · Curso: <Link href={`/gestion/curso/${cursoRef.id}`}>{cursoRef.nombre}{cursoRef.edicion ? ` · ${cursoRef.edicion}` : ''}</Link></>}
                </div>
              </>
            ) : <b>Conversación</b>}
          </div>

          {q.nuevo ? (
            <form action={crearConsulta} className="chat-form">
              <div className="campo"><label>¿Dónde querés escribir?</label>
                <select name="modalidad" defaultValue={mesa ? 'MESA' : 'DIRECTO'}>
                  {mesa && <option value="MESA">Mesa General Escuelas y D.G.I.I. (canal compartido)</option>}
                  <option value="DIRECTO">Mensaje directo a una dependencia (privado)</option>
                </select></div>
              <div className="campo"><label>Dependencia destinataria <span className="tenue">(solo mensaje directo)</span></label>
                <select name="destino" defaultValue="">
                  <option value="">Elegí una dependencia…</option>
                  {destinos.map((d) => <option key={d.nombre} value={d.nombre}>{d.sigla ? `${d.sigla} · ${d.nombre}` : d.nombre}</option>)}
                </select></div>
              <div className="campo"><label>Asunto</label><input name="asunto" maxLength={120} required placeholder="Ej.: Consulta sobre fechas del Plan Anual 2027" /></div>
              <div className="campo"><label>Curso de referencia <span className="tenue">(opcional)</span></label>
                <select name="curso" defaultValue="">
                  <option value="">Sin curso</option>
                  {cursos.map((c) => <option key={c.id} value={c.id}>{c.nombre} · {c.ciclo}</option>)}
                </select></div>
              <div className="campo"><label>Mensaje</label><textarea name="texto" rows={5} maxLength={2000} required /></div>
              <div className="fila"><button className="btn primario" style={{ flex: 'none' }}>Enviar</button>
                <Link className="btn" style={{ flex: 'none' }} href="/gestion/mensajes">Cancelar</Link></div>
            </form>
          ) : sel ? (
            <>
              <div className="chat-msgs" id="chat-msgs">
                {!mensajes.length && <div className="chat-vacio">Todavía no hay mensajes. Escribí el primero.</div>}
                {mensajes.map((m) => {
                  const d = dia(m.creado_at);
                  const separador = d !== diaPrevio;
                  diaPrevio = d;
                  const mio = legajo !== '' && m.autor_legajo === legajo;
                  return (
                    <div key={m.id} style={{ display: 'contents' }}>
                      {separador && <div className="chat-dia">{d === hoy ? 'Hoy' : d}</div>}
                      <div className={`chat-msg${mio ? ' mio' : ''}`}>
                        <div className="chat-meta"><b>{m.autor_grado} {m.autor_apellido}</b> · {sig(m.dependencia)} · {hora(m.creado_at)}</div>
                        {m.texto}
                      </div>
                    </div>
                  );
                })}
              </div>
              <AutoScroll key={sel.hilo_id} id="chat-msgs" n={mensajes.length} />
              <ChatCompositor hiloId={sel.hilo_id} />
            </>
          ) : (
            <div className="chat-vacio">Elegí una conversación de la izquierda o iniciá una con <b>+ Nueva consulta</b>.</div>
          )}
        </section>
      </div>
    </>
  );
}
