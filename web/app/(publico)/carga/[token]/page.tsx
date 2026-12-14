import { EstadoCurso } from '@/components/Etiqueta';
import { FormCurso } from '@/components/FormCurso';
import { auditar, db, dependencias } from '@/lib/datos';
import { fecha } from '@/lib/formato';
import { type LinkCarga, referente, refToken, tokenValido, vaDirectoADGII, vigente } from '@/lib/links';
import { enviarPorLink } from '../../acciones';

export const dynamic = 'force-dynamic';

/** Abre el link desde el servidor y deja constancia del acceso (contador en la base + auditoría) */
async function abrirLink(token: string): Promise<LinkCarga | null> {
  if (!tokenValido(token)) return null;
  const { data, error } = await db().rpc('link_carga_acceso', { p_token: token });
  if (!error) return ((Array.isArray(data) ? data[0] : data) ?? null) as LinkCarga | null;
  // Sin la migración 0003 todavía: lectura simple
  const r = await db().from('invitaciones').select('*').eq('token', token).maybeSingle();
  return (r.data ?? null) as LinkCarga | null;
}

/** Link de Carga: la Escuela, Instituto o Unidad carga sus cursos sin usuario, un formulario por curso */
export default async function CargaPorLink({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const l = await abrirLink(token);

  if (!l) {
    await auditar('link desconocido', 'link de carga · acceso inválido', `token ${refToken(token)}`, { entidad: 'link_carga', entidad_id: refToken(token) });
    return <div className="panel vacio">El link no es válido. Pedí uno nuevo a la D.G.I.I.</div>;
  }
  if (!vigente(l)) {
    await auditar(`link: ${l.destino}`, 'link de carga · acceso a link cerrado', `${l.destino} · ciclo ${l.ciclo}`, { entidad: 'link_carga', entidad_id: refToken(l.token) });
    return (
      <div className="panel vacio">
        {l.estado === 'CERRADO'
          ? <>La carga de {l.destino} para el ciclo {l.ciclo} está cerrada{l.cerrado_at ? ` desde el ${fecha(l.cerrado_at)}` : ''}.</>
          : <>El link de {l.destino} para el ciclo {l.ciclo} venció el {fecha(l.vence)}.</>}
        {' '}Si necesitás cargar más cursos, pedí a la D.G.I.I. que lo reabra.
      </div>
    );
  }
  await auditar(`link: ${l.destino}`, 'link de carga · acceso', `${l.destino} · ciclo ${l.ciclo}`, { entidad: 'link_carga', entidad_id: refToken(l.token) });

  const { data: cargados } = await db().from('cursos').select('id, nombre, estado, creado_at')
    .eq('invitacion_token', l.token).order('creado_at', { ascending: false });
  const deps = await dependencias(['dgii', 'escuela', 'unidad', 'externo']);
  const directo = vaDirectoADGII(l);
  const quien = referente(l);

  return (
    <>
      <div className="cabecera">
        <div>
          <h1>Plan Anual de Capacitación {l.ciclo} · Carga de propuestas</h1>
          <p>{l.destino}{quien ? ` · Referente: ${quien}${l.referente_cargo ? ` (${l.referente_cargo})` : ''}` : ''}</p>
        </div>
      </div>
      <div className="aviso ok">
        <b>Fecha límite: {fecha(l.vence)}.</b> Completá un formulario por cada curso del ciclo {l.ciclo}; con este mismo link podés cargar todos los que necesites.
        {' '}Al enviar, la propuesta llega {directo ? 'a la D.G.I.I.' : `a ${l.escuela} para su revisión y luego a la D.G.I.I.`}
      </div>
      {!!cargados?.length && (
        <details className="panel" style={{ marginBottom: 14 }} open>
          <summary>Cursos ya cargados con este link ({cargados.length})</summary>
          <ul>
            {cargados.map((c: any) => (
              <li key={c.id}>{c.nombre} <EstadoCurso estado={c.estado} /> <span className="tenue">· {fecha(c.creado_at)}</span></li>
            ))}
          </ul>
        </details>
      )}
      <FormCurso
        inicial={{ ciclo: l.ciclo, organiza: l.destino, propone: l.destino, escuela: l.escuela }}
        organizadores={deps.map((d) => d.nombre)}
        accion={enviarPorLink.bind(null, token)}
        textoEnvio={directo ? 'Enviar a D.G.I.I.' : 'Enviar a la escuela'}
        permitirBorrador={false}
      />
    </>
  );
}
