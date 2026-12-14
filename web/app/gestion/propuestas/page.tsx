import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Copiar } from '@/components/Copiar';
import { EstadoCurso } from '@/components/Etiqueta';
import { Mensajes } from '@/components/Mensajes';
import { TarjetaCurso } from '@/components/TarjetaCurso';
import { type Curso, EDITABLES, SISTEMA } from '@/lib/catalogos';
import { db, dependencias, sesion } from '@/lib/datos';
import { fecha, hoyISO, urlBase } from '@/lib/formato';
import { linkMail, linkWhatsapp } from '@/lib/notif';
import { anularInvitacion, borrarCurso, cambiarEstado, crearInvitacion } from '../acciones';

export const dynamic = 'force-dynamic';
type Q = { ver?: string; nuevo?: string; ok?: string; error?: string };

export default async function Propuestas({ searchParams }: { searchParams: Promise<Q> }) {
  const s = await sesion();
  if (s.rol === 'dependencia') redirect('/gestion/personal');
  const q = await searchParams;
  const ver = q.ver ?? 'mias';
  const { data } = await db().from('cursos').select('*').order('actualizado_at', { ascending: false });
  const todos = (data ?? []) as (Curso & { id: string; estado: string; actualizado_at: string })[];
  const mias = todos.filter((c) => c.propone === s.mia || (s.esGestion && c.propone === s.mia));
  const recibidos = todos.filter((c) => c.estado === 'RECIBIDO' && (c.escuela === s.mia || s.esGestion));
  const generaLinks = s.esGestion || s.rol === 'escuela';

  return (
    <>
      <div className="cabecera">
        <div><h1>Propuestas de cursos</h1><p>{s.mia}</p></div>
        <Link href="/gestion/nueva" className="btn primario">🆕 Nueva propuesta</Link>
      </div>
      <Mensajes ok={q.ok} error={q.error} />
      <div className="pestanas">
        <Link href="?ver=mias" className={ver === 'mias' ? 'activa' : ''}>Mis propuestas ({mias.length})</Link>
        {generaLinks && <Link href="?ver=recibidos" className={ver === 'recibidos' ? 'activa' : ''}>Recibidos de unidades ({recibidos.length})</Link>}
        {generaLinks && <Link href="?ver=links" className={ver === 'links' ? 'activa' : ''}>🔗 Links de carga</Link>}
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

      {ver === 'recibidos' && (
        <>
          <p className="tenue">Cursos cargados por Unidades Especiales u organismos con un link de tu escuela. Revisalos y envialos a D.G.I.I. o devolvelos con observaciones.</p>
          {!recibidos.length && <div className="panel vacio">No hay propuestas recibidas pendientes.</div>}
          {recibidos.map((c) => (
            <TarjetaCurso key={c.id} c={c} etiqueta={<EstadoCurso estado={c.estado} />} extra={<>Propone: {c.propone}</>}>
              <Link href={`/gestion/curso/${c.id}`} className="btn chico" style={{ flex: 'none' }}>Ver ficha</Link>
              <Link href={`/gestion/curso/${c.id}/editar`} className="btn chico" style={{ flex: 'none' }}>✏️ Corregir</Link>
              <form action={cambiarEstado} style={{ flex: 'none' }}>
                <input type="hidden" name="id" value={c.id} /><input type="hidden" name="estado" value="ENVIADO" />
                <input type="hidden" name="volver" value="/gestion/propuestas?ver=recibidos" />
                <button className="btn chico primario">📤 Enviar a D.G.I.I.</button>
              </form>
            </TarjetaCurso>
          ))}
        </>
      )}

      {ver === 'links' && generaLinks && <Links s={s} q={q} />}
    </>
  );
}

async function Links({ s, q }: { s: Awaited<ReturnType<typeof sesion>>; q: Q }) {
  const deps = (await dependencias(['unidad', 'externo', 'dependencia'])).map((d) => d.nombre);
  let lista = db().from('invitaciones').select('*').order('creado_at', { ascending: false });
  if (!s.esGestion) lista = lista.eq('escuela', s.mia);
  const { data: invs } = await lista;
  const nueva = q.nuevo ? (invs ?? []).find((i: any) => i.token === q.nuevo) : null;
  const link = (tok: string) => `${urlBase()}/carga/${tok}`;
  const texto = (i: any) => `*${SISTEMA}*\n\nSe solicita a ${i.destino} cargar sus propuestas de cursos para el Plan Anual de Capacitación ` +
    `(un formulario por curso), hasta el ${fecha(i.vence)}:\n${link(i.token)}`;
  return (
    <>
      <p className="tenue">Generá un link para que una Unidad Especial u organismo externo cargue sus cursos sin usuario. Lo que carguen llega a «Recibidos».</p>
      {nueva && (
        <div className="panel" style={{ borderColor: 'var(--acento)' }}>
          <b>Link para {nueva.destino}</b>
          <p style={{ wordBreak: 'break-all' }}>{link(nueva.token)}</p>
          <div className="fila">
            <Copiar texto={link(nueva.token)} etiqueta="Copiar link" />
            <a className="btn chico primario" style={{ flex: 'none' }} href={linkWhatsapp(nueva.whatsapp, texto(nueva))} target="_blank" rel="noreferrer">Enviar por WhatsApp</a>
            {nueva.email && <a className="btn chico" style={{ flex: 'none' }} href={linkMail(nueva.email, 'Carga de propuestas de cursos', texto(nueva))}>Enviar por email</a>}
          </div>
          {!urlBase() && <p className="tenue">Configurá NEXT_PUBLIC_URL_BASE en Vercel para que el link salga completo.</p>}
        </div>
      )}
      <form action={crearInvitacion} className="panel">
        <div className="fila">
          <div className="campo"><label>¿Para quién es el link?</label>
            <select name="destino"><option value="">Elegí…</option>{deps.map((d) => <option key={d}>{d}</option>)}</select></div>
          <div className="campo"><label>…o escribí otro organismo</label><input name="otro" placeholder="Ej.: Policía de Salta" /></div>
        </div>
        <div className="fila">
          <div className="campo"><label>WhatsApp (opcional)</label><input name="whatsapp" inputMode="tel" /></div>
          <div className="campo"><label>Email (opcional)</label><input name="email" type="email" /></div>
          <div className="campo" style={{ maxWidth: 140 }}><label>Vence en (días)</label><input name="dias" type="number" defaultValue={30} min={1} max={180} /></div>
        </div>
        <button className="btn primario">Generar link</button>
      </form>
      <div className="panel">
        <div className="sub-titulo">Links generados</div>
        {!invs?.length && <p className="tenue">Todavía no hay links.</p>}
        <table className="tabla">
          <tbody>
            {(invs ?? []).map((i: any) => {
              const vigente = i.activo && i.vence >= hoyISO();
              return (
                <tr key={i.token}>
                  <td><b>{i.destino}</b><br /><span className="tenue">→ {i.escuela}</span></td>
                  <td className="tenue">vence {fecha(i.vence)} · {i.usos} curso(s)</td>
                  <td>{vigente ? <span className="etiqueta ok">Activo</span> : <span className="etiqueta gris">Vencido o anulado</span>}</td>
                  <td>{vigente && <div className="fila" style={{ flexWrap: 'nowrap' }}>
                    <Copiar texto={link(i.token)} etiqueta="Link" />
                    <form action={anularInvitacion} style={{ flex: 'none' }}><input type="hidden" name="token" value={i.token} /><button className="btn chico">Anular</button></form>
                  </div>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
