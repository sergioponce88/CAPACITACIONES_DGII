import Link from 'next/link';
import { EstadoInsc } from '@/components/Etiqueta';
import { Mensajes } from '@/components/Mensajes';
import { TarjetaCurso } from '@/components/TarjetaCurso';
import { type Curso, grupoDe } from '@/lib/catalogos';
import { db, sesion } from '@/lib/datos';
import { fecha } from '@/lib/formato';
import { avalar, designarPropio } from '../acciones';

export const dynamic = 'force-dynamic';

export default async function MiPersonal({ searchParams }: { searchParams: Promise<{ curso?: string; ok?: string; error?: string }> }) {
  const s = await sesion();
  const q = await searchParams;
  const { data: propio } = await db().from('personal').select('*').eq('dependencia', s.mia).eq('activo', true).order('apellido');
  const legajos = (propio ?? []).map((p: any) => p.legajo);
  const { data: insc } = legajos.length
    ? await db().from('inscripciones').select('*, curso:cursos(id, nombre, fecha_inicio, fecha_fin, escuela)').in('legajo', legajos).order('creado_at', { ascending: false })
    : { data: [] };
  const porLegajo = Object.fromEntries((propio ?? []).map((p: any) => [p.legajo, p]));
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
        <div className="kpi"><span>Efectivos en la dependencia</span><b>{propio?.length ?? 0}</b></div>
        <div className="kpi"><span>Pedidos de aval</span><b>{pedidos.length}</b></div>
        <div className="kpi"><span>Inscripciones activas</span><b>{lista.filter((i) => ['AVALADA', 'CONFIRMADA', 'ESPERA'].includes(i.estado)).length}</b></div>
      </div>
      {!propio?.length && <div className="aviso error">No hay personal cargado para «{s.mia}». La D.G.I.I. lo carga en Configuración (el nombre de la dependencia debe coincidir).</div>}

      <div className="panel">
        <div className="sub-titulo">Pedidos de aval ({pedidos.length})</div>
        {!pedidos.length && <p className="tenue">No hay pedidos pendientes.</p>}
        {pedidos.map((i) => (
          <div key={i.id} className="fila" style={{ borderBottom: '1px solid var(--borde)', padding: '8px 0' }}>
            <div style={{ flex: 3 }}><b>{i.p.jerarquia} {i.p.apellido}, {i.p.nombre}</b> pidió <b>{i.curso?.nombre}</b>
              <span className="tenue"> · inicia {fecha(i.curso?.fecha_inicio)} · {i.curso?.escuela}</span></div>
            <form action={avalar} style={{ flex: 'none' }}><input type="hidden" name="id" value={i.id} /><input type="hidden" name="decision" value="si" />
              <button className="btn chico primario">Avalar</button></form>
            <form action={avalar} className="fila" style={{ flex: 2 }}><input type="hidden" name="id" value={i.id} /><input type="hidden" name="decision" value="no" />
              <input name="motivo" placeholder="Motivo (ej.: razones de servicio)" /><button className="btn chico" style={{ flex: 'none' }}>No avalar</button></form>
          </div>
        ))}
      </div>

      <div className="panel">
        <div className="sub-titulo">Designar a un curso</div>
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

      <div className="panel">
        <div className="sub-titulo">Inscripciones del personal</div>
        {!lista.length && <p className="tenue">Sin inscripciones.</p>}
        {lista.map((i) => (
          <div key={i.id} style={{ marginBottom: 6 }}>
            <EstadoInsc estado={i.estado} /> <b>{i.p.apellido}, {i.p.nombre}</b> · <Link href={`/curso/${i.curso?.id}`}>{i.curso?.nombre}</Link>
            <span className="tenue"> · {fecha(i.curso?.fecha_inicio)}{i.motivo ? ` · ${i.motivo}` : ''}</span>
          </div>
        ))}
      </div>
    </>
  );
}
