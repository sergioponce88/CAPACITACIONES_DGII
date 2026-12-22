import Link from 'next/link';
import { EstadoInsc } from '@/components/Etiqueta';
import { Mensajes } from '@/components/Mensajes';
import { TarjetaCurso } from '@/components/TarjetaCurso';
import { type Curso, ESTADOS_INSC, grupoDe } from '@/lib/catalogos';
import { db, sesion } from '@/lib/datos';
import { fecha } from '@/lib/formato';
import { BadgeVerificar } from '@/components/BadgeVerificar';
import { avalar, designarPropio } from '../acciones';
import { rechazarAltaProvisoria, verificarIdentidad } from '../padron';

export const dynamic = 'force-dynamic';

const entre = (v: string) => `"${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
/** Filtro de dependencia tolerante: coincide por nombre o por sigla, sin importar mayúsculas (el padrón suele traerlas distinto) */
const deMiDependencia = (nombre: string, sigla?: string | null) =>
  [nombre, sigla].filter((v): v is string => !!v).map((v) => `dependencia.ilike.${entre(v)}`).join(',');

export default async function MiPersonal({ searchParams }: { searchParams: Promise<{ curso?: string; ok?: string; error?: string }> }) {
  const s = await sesion();
  const q = await searchParams;
  const filtroDep = deMiDependencia(s.mia, s.dependencia?.sigla);
  const { data: propio } = await db().from('personal').select('*').or(filtroDep).eq('activo', true).order('apellido');
  // Altas provisorias: efectivos que no figuraban en el padrón (verificado = false). D.G.I.I. ve todas; cada jefe, las de su dependencia.
  const baseSV = db().from('personal').select('*').eq('verificado', false).neq('origen', 'autoinscripcion_rechazada');
  const { data: svData } = await (s.esGestion ? baseSV : baseSV.or(filtroDep)).order('apellido');
  const sinVerificar = (svData ?? []) as any[];
  const legajos = [...new Set([...(propio ?? []).map((p: any) => p.legajo), ...sinVerificar.map((p) => p.legajo)])];
  const { data: insc } = legajos.length
    ? await db().from('inscripciones').select('*, curso:cursos(id, nombre, fecha_inicio, fecha_fin, escuela)').in('legajo', legajos).order('creado_at', { ascending: false })
    : { data: [] };
  const porLegajo = Object.fromEntries([...(propio ?? []), ...sinVerificar].map((p: any) => [p.legajo, p]));
  const lista = ((insc ?? []) as any[]).map((i) => ({ ...i, p: porLegajo[i.legajo] ?? {} }));
  const pedidos = lista.filter((i) => i.estado === 'SOLICITADA');
  const { data: publicados } = await db().from('cursos').select('*').eq('estado', 'PUBLICADO').order('fecha_inicio');
  const elegido = (publicados ?? []).find((c: any) => c.id === q.curso) as (Curso & { id: string }) | undefined;
  const ya = new Set(lista.filter((i) => i.curso_id === q.curso).map((i) => i.legajo));
  const aptos = elegido ? (propio ?? []).filter((p: any) => !ya.has(p.legajo) && (!elegido.destinatarios.length || !grupoDe(p.jerarquia) || elegido.destinatarios.includes(grupoDe(p.jerarquia)!))) : [];

  return (
    <>
      <div className="cabecera"><div><h1>Mi personal</h1><p>{s.mia} · avales y designaciones a cursos</p></div></div>
      <Mensajes ok={q.ok} error={q.error} />
      <div className="grilla g3" style={{ marginBottom: 14 }}>
        <div className="kpi kpi-color tono-azul"><span>👮 Efectivos en la dependencia</span><b>{propio?.length ?? 0}</b></div>
        <div className={`kpi kpi-color tono-${pedidos.length ? 'ambar' : 'ok'}`}><span>✋ Pedidos de aval</span><b>{pedidos.length}</b><small>{pedidos.length ? 'Esperan tu respuesta' : 'Todo al día'}</small></div>
        <div className="kpi kpi-color tono-ok"><span>🎓 Inscripciones activas</span><b>{lista.filter((i) => ['AVALADA', 'CONFIRMADA', 'ESPERA'].includes(i.estado)).length}</b></div>
      </div>
      {!propio?.length && (
        <div className="aviso error">
          No encontramos personal cargado para «{s.mia}». Puede que el padrón escriba la dependencia de otra forma: la D.G.I.I. puede revisarlo en Configuración → Base de personal → «Revisar vínculo de dependencias».
        </div>
      )}

      {sinVerificar.length > 0 && (
        <div className="panel" style={{ borderColor: '#d97706', borderWidth: 2 }}>
          <div className="sub-titulo">⚠️ Verificar identidad — no figuraban en padrón ({sinVerificar.length})</div>
          <p className="tenue">Se anotaron solos a un curso sin figurar en el padrón. Compará sus datos con su legajo: al verificarlos pasan al padrón activo y sus pedidos siguen el circuito normal (aval del jefe y confirmación de la escuela).</p>
          {sinVerificar.map((p) => (
            <div key={p.legajo} className="fila" style={{ borderBottom: '1px solid var(--borde)', padding: '8px 0', alignItems: 'flex-start' }}>
              <div style={{ flex: 3 }}>
                <BadgeVerificar corto /> <b>{p.jerarquia} {p.apellido}, {p.nombre}</b>
                <div className="tenue">leg. {p.legajo} · DNI {p.dni} · {p.dependencia || 'sin dependencia'} · {p.celular} · {p.email}</div>
                {lista.filter((i) => i.legajo === p.legajo && ['PENDIENTE_PADRON', 'SOLICITADA', 'AVALADA', 'ESPERA'].includes(i.estado)).map((i) => (
                  <div key={i.id} className="tenue">↳ <EstadoInsc estado={i.estado} /> {i.curso?.nombre} · inicia {fecha(i.curso?.fecha_inicio)}</div>
                ))}
              </div>
              <form action={verificarIdentidad} style={{ flex: 'none' }}>
                <input type="hidden" name="legajo" value={p.legajo} /><input type="hidden" name="volver" value="/gestion/personal" />
                <button className="btn chico primario">✅ Verificar identidad</button>
              </form>
              <form action={rechazarAltaProvisoria} className="fila" style={{ flex: 2 }}>
                <input type="hidden" name="legajo" value={p.legajo} /><input type="hidden" name="volver" value="/gestion/personal" />
                <input name="motivo" placeholder="Motivo del rechazo" required /><button className="btn chico" style={{ flex: 'none' }}>Rechazar</button>
              </form>
            </div>
          ))}
        </div>
      )}

      <div className="panel tono-ambar">
        <div className="sub-titulo">✋ Pedidos de aval ({pedidos.length})</div>
        {!pedidos.length && <p className="tenue">No hay pedidos pendientes.</p>}
        {pedidos.map((i) => (
          <div key={i.id} className="fila insc-fila tono-ambar">
            <div style={{ flex: 3 }}><b>{i.p.jerarquia} {i.p.apellido}, {i.p.nombre}</b> pidió <b>{i.curso?.nombre}</b>
              <span className="tenue"> · inicia {fecha(i.curso?.fecha_inicio)} · {i.curso?.escuela}</span></div>
            <form action={avalar} style={{ flex: 'none' }}><input type="hidden" name="id" value={i.id} /><input type="hidden" name="decision" value="si" />
              <button className="btn chico primario">Avalar</button></form>
            <form action={avalar} className="fila" style={{ flex: 2 }}><input type="hidden" name="id" value={i.id} /><input type="hidden" name="decision" value="no" />
              <input name="motivo" placeholder="Motivo (ej.: razones de servicio)" /><button className="btn chico" style={{ flex: 'none' }}>No avalar</button></form>
          </div>
        ))}
      </div>

      <div className="panel tono-celeste">
        <div className="sub-titulo">🎯 Designar a un curso</div>
        <form className="fila">
          <select name="curso" defaultValue={q.curso ?? ''}>
            <option value="">Elegí un curso publicado…</option>
            {(publicados ?? []).map((c: any) => <option key={c.id} value={c.id}>{c.nombre} · {c.caracter} · {fecha(c.fecha_inicio)}</option>)}
          </select>
          <button className="btn" style={{ flex: 'none' }}>Ver</button>
        </form>
        {elegido && (
          <div style={{ marginTop: 12 }}>
            <TarjetaCurso c={elegido} />
            {!aptos.length ? <p className="tenue">No hay personal que cumpla con los destinatarios o ya están todos inscriptos.</p> : (
              <form action={designarPropio} style={{ marginTop: 10 }}>
                <input type="hidden" name="curso" value={elegido.id} />
                <table className="tabla"><tbody>{aptos.map((p: any) => (
                  <tr key={p.legajo}><td style={{ width: 30 }}><input type="checkbox" name="legajo" value={p.legajo} /></td>
                    <td>{p.jerarquia} {p.apellido}, {p.nombre} <span className="tenue">· leg. {p.legajo}</span></td></tr>
                ))}</tbody></table>
                <button className="btn primario" style={{ marginTop: 10 }}>Designar seleccionados</button>
              </form>
            )}
          </div>
        )}
      </div>

      <div className="panel tono-violeta">
        <div className="sub-titulo">📋 Inscripciones del personal</div>
        {!lista.length && <p className="tenue">Sin inscripciones.</p>}
        {lista.map((i) => (
          <div key={i.id} className={`insc-fila tono-${ESTADOS_INSC[i.estado]?.clase ?? 'gris'}`}>
            <EstadoInsc estado={i.estado} /> <b>{i.p.apellido}, {i.p.nombre}</b> {i.p.verificado === false && <BadgeVerificar corto />} · <Link href={`/curso/${i.curso?.id}`}>{i.curso?.nombre}</Link>
            <span className="tenue"> · {fecha(i.curso?.fecha_inicio)}{i.motivo ? ` · ${i.motivo}` : ''}</span>
          </div>
        ))}
      </div>
    </>
  );
}
