import { AccesoLink } from '@/components/AccesoLink';
import { EstadoCurso } from '@/components/Etiqueta';
import { FormCurso } from '@/components/FormCurso';
import { usuarioDelLink } from '@/lib/acreditacion';
import { destinatariosDe, JERARQUIAS } from '@/lib/catalogos';
import { auditar, db, dependencias } from '@/lib/datos';
import { fecha } from '@/lib/formato';
import { type LinkCarga, referente, refToken, tokenValido, vaDirectoADGII, vigente } from '@/lib/links';
import { tiposCurso } from '@/lib/tipos';
import { enviarPorLink } from '../../acciones';
import { acreditarse, consultarEfectivoLink, ingresarEnLink, salirDelLink } from './acciones';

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

const textoPublico = (p: LinkCarga['publico']) =>
  p === 'Oficiales' ? 'Oficiales' : p === 'Suboficiales' ? 'Suboficiales y Agentes' : p === 'Ambos' ? 'Oficiales y Suboficiales' : '';

/** Link de Carga: el referente de la Escuela, Instituto o Unidad se acredita y carga sus cursos, un formulario por curso */
export default async function CargaPorLink({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const l = await abrirLink(token);

  if (!l) {
    await auditar('link desconocido', 'link de carga · acceso inválido', `token ${refToken(token)}`, { entidad: 'link_carga', entidad_id: refToken(token) });
    return <div className="panel vacio">El link no es válido. Pedí uno nuevo a quien te lo envió.</div>;
  }
  if (!vigente(l)) {
    await auditar(`link: ${l.destino}`, 'link de carga · acceso a link cerrado', `${l.destino} · ciclo ${l.ciclo}`, { entidad: 'link_carga', entidad_id: refToken(l.token) });
    return (
      <div className="panel vacio">
        {l.estado === 'CERRADO'
          ? <>La carga de {l.destino} para el ciclo {l.ciclo} está cerrada{l.cerrado_at ? ` desde el ${fecha(l.cerrado_at)}` : ''}.</>
          : <>El link de {l.destino} para el ciclo {l.ciclo} venció el {fecha(l.vence)}.</>}
        {' '}Si necesitás cargar más cursos, pedí que lo reabran.
      </div>
    );
  }
  await auditar(`link: ${l.destino}`, 'link de carga · acceso', `${l.destino} · ciclo ${l.ciclo}`, { entidad: 'link_carga', entidad_id: refToken(l.token) });

  const { s, esMultidependencia } = await usuarioDelLink(l);
  const directo = vaDirectoADGII(l);
  const quien = referente(l);
  const publico = textoPublico(l.publico);

  const cabecera = (
    <>
      <div className="cabecera">
        <div>
          <h1>Plan Anual de Capacitación {l.ciclo} · Carga de propuestas</h1>
          <p>
            {l.destino}{publico ? ` · Capacitaciones para ${publico}` : ''}
            {quien ? ` · Referente: ${quien}${l.referente_cargo ? ` (${l.referente_cargo})` : ''}` : ''}
          </p>
        </div>
      </div>
      <div className="aviso ok guiado">
        <b>Fecha límite: {fecha(l.vence)}.</b> Completá un formulario por cada curso del ciclo {l.ciclo}; con este mismo link podés cargar todos los que necesites.
        {' '}Al enviar, la propuesta llega {directo ? 'a la D.G.I.I.' : `a ${l.escuela} para su aval y luego a la D.G.I.I.`}
      </div>
    </>
  );

  // 1) Sin sesión: acreditarse o ingresar
  if (!s) {
    return (
      <>
        {cabecera}
        <AccesoLink
          destino={l.destino}
          grados={Object.keys(JERARQUIAS)}
          acreditar={acreditarse.bind(null, token)}
          consultar={consultarEfectivoLink.bind(null, token)}
          ingresar={ingresarEnLink.bind(null, token)}
        />
      </>
    );
  }

  // 2) Con sesión de otra dependencia: se permite (personal con funciones en más de una dependencia).
  //    Carga bajo la dependencia destino del link y queda constancia en auditoría.
  const multidependencia = esMultidependencia;
  if (multidependencia) {
    await auditar(
      `legajo ${s.legajo}`, 'link de carga · acceso multidependencia',
      `${s.mia || 'otra dependencia'} → ${l.destino} · ciclo ${l.ciclo}`,
      {
        entidad: 'link_carga', entidad_id: refToken(l.token),
        datos: { legajo: s.legajo, dependencia_origen: s.mia || null, dependencia_destino: l.destino, referente_autorizado: true },
      },
    );
  }

  // 3) Usuario acreditado de la dependencia del link: formulario de cursos
  const { data: cargados } = await db().from('cursos').select('id, nombre, estado, creado_at')
    .eq('invitacion_token', l.token).order('creado_at', { ascending: false });
  const deps = await dependencias(['dgii', 'escuela', 'unidad', 'externo']);

  return (
    <>
      {cabecera}
      <div className="panel" style={{ marginBottom: 14 }}>
        <div className="fila" style={{ alignItems: 'center' }}>
          <span>✅ Acreditado como <b>{s.grado} {s.apellido}</b> ({s.legajo}) · {s.mia}{multidependencia ? ` · cargando para ${l.destino}` : ''}</span>
          <form action={salirDelLink.bind(null, token)} style={{ flex: 'none' }}><button className="btn chico">Salir</button></form>
        </div>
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
        inicial={{ ciclo: l.ciclo, organiza: l.destino, propone: l.destino, escuela: l.escuela, destinatarios: destinatariosDe(l.publico) }}
        organizadores={deps.map((d) => d.nombre)}
        tipos={await tiposCurso()}
        accion={enviarPorLink.bind(null, token)}
        textoEnvio={directo ? 'Enviar a D.G.I.I.' : `Enviar a ${l.escuela} para su aval`}
        permitirBorrador={false}
        gruposPermitidos={l.publico ? destinatariosDe(l.publico) : undefined}
        destinoEnvio={directo ? 'la D.G.I.I.' : l.escuela}
        solicitante={`${s.grado} ${s.apellido} (${s.legajo}) · ${s.mia}${multidependencia ? ` (referente autorizado en ${l.destino})` : ''}`}
      />
    </>
  );
}
