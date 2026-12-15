import Link from 'next/link';
import { Mensajes } from '@/components/Mensajes';
import { JERARQUIAS, normalizarJerarquia, ROLES, TIPO_MAX, TIPOS_DEPENDENCIA } from '@/lib/catalogos';
import { db, sesion } from '@/lib/datos';
import { fechaHora } from '@/lib/formato';
import { crearUsuario, guardarDependencia, guardarTipo, modificarUsuario } from './acciones';
import { Importador } from './Importador';
import { ImportadorCsv } from './ImportadorCsv';

export const dynamic = 'force-dynamic';

export default async function Config({ searchParams }: { searchParams: Promise<{ ver?: string; ok?: string; error?: string }> }) {
  const s = await sesion();
  const q = await searchParams;
  if (!s.esGestion) return <div className="aviso error">Solo D.G.I.I. y administradores.</div>;
  const ver = q.ver ?? 'dependencias';
  const { data: deps } = await db().from('dependencias').select('*').order('tipo').order('nombre');
  const pest = [['dependencias', '🏢 Dependencias'], ['tipos', '🏷️ Tipos de capacitación'], ['personal', '👮 Base de personal'], ...(s.rol === 'admin' ? [['usuarios', '👤 Usuarios']] : []), ['auditoria', '🧾 Auditoría']];
  return (
    <>
      <div className="cabecera"><div><h1>Configuración</h1></div></div>
      <Mensajes ok={q.ok} error={q.error} />
      <div className="pestanas">{pest.map(([k, t]) => <Link key={k} href={`?ver=${k}`} className={ver === k ? 'activa' : ''}>{t}</Link>)}</div>

      {ver === 'dependencias' && (
        <div className="panel">
          <p className="tenue">El WhatsApp y el email de cada dependencia se usan para los pedidos de aval y la difusión. El nombre debe coincidir con la columna «dependencia» de la base de personal.</p>
          {[...(deps ?? []), { id: 0, nombre: '', sigla: '', tipo: 'dependencia', email: '', whatsapp: '', jefe: '', activa: true }].map((d: any) => (
            <form key={d.id} action={guardarDependencia} className="fila" style={{ borderBottom: '1px solid var(--borde)', padding: '6px 0' }}>
              <input type="hidden" name="id" value={d.id || ''} />
              <input name="nombre" defaultValue={d.nombre} placeholder={d.id ? '' : '➕ Nueva dependencia'} style={{ flex: 3 }} />
              <input name="sigla" defaultValue={d.sigla ?? ''} placeholder="Sigla" />
              <select name="tipo" defaultValue={d.tipo}>{TIPOS_DEPENDENCIA.map((x) => <option key={x}>{x}</option>)}</select>
              <input name="whatsapp" defaultValue={d.whatsapp ?? ''} placeholder="WhatsApp" />
              <input name="email" defaultValue={d.email ?? ''} placeholder="Email" />
              <button className="btn chico" style={{ flex: 'none' }}>{d.id ? 'Guardar' : 'Agregar'}</button>
            </form>
          ))}
        </div>
      )}

      {ver === 'tipos' && <Tipos />}

      {ver === 'personal' && <Personal />}

      {ver === 'usuarios' && s.rol === 'admin' && <Usuarios deps={deps ?? []} />}

      {ver === 'auditoria' && <Auditoria />}
    </>
  );
}

async function Tipos() {
  const { data, error } = await db().from('tipos_capacitacion').select('*').order('orden').order('nombre');
  if (error) {
    return (
      <div className="panel vacio">
        Falta crear la tabla de tipos de capacitación: corré <b>0005_tipos_capacitacion.sql</b> (carpeta supabase/migrations) en Supabase → SQL Editor.
        <p className="tenue">{error.message}</p>
      </div>
    );
  }
  const { data: cs } = await db().from('cursos').select('tipo');
  const usos: Record<string, number> = {};
  (cs ?? []).forEach((c: any) => { if (c.tipo) usos[c.tipo] = (usos[c.tipo] ?? 0) + 1; });
  const filas = [...(data ?? []), { id: 0, nombre: '', activo: true, bloqueado: false, creado_por: null }] as any[];
  return (
    <div className="panel">
      <p className="tenue">
        Estas son las tarjetas de «Tipo de capacitación» del formulario. Los referentes pueden sumar uno nuevo con «＋ Otro tipo» y queda acá solo.
        Si lo renombrás, los cursos ya cargados pasan a mostrar el nombre nuevo; si lo desactivás, deja de ofrecerse en los formularios nuevos pero los cursos existentes lo conservan.
      </p>
      {filas.map((t) => (
        <form key={t.id} action={guardarTipo} className="fila" style={{ borderBottom: '1px solid var(--borde)', padding: '6px 0' }}>
          <input type="hidden" name="id" value={t.id || ''} />
          <input name="nombre" defaultValue={t.nombre} placeholder={t.id ? '' : '➕ Nuevo tipo (ej.: Conversatorio)'} maxLength={TIPO_MAX} readOnly={t.bloqueado} style={{ flex: 3 }} />
          {t.id ? <span className="tenue" style={{ flex: 'none', minWidth: 0 }}>{usos[t.nombre] ?? 0} curso(s){t.creado_por && t.creado_por !== 'sistema' ? ` · lo agregó ${t.creado_por}` : ''}</span> : null}
          {t.bloqueado
            ? <><input type="hidden" name="activo" value="on" /><span className="etiqueta violeta" style={{ flex: 'none', minWidth: 0 }}>Fijo del sistema</span></>
            : t.id ? <label className="tenue" style={{ flex: 'none', minWidth: 0 }}><input type="checkbox" name="activo" defaultChecked={t.activo} /> Activo</label> : null}
          <button className="btn chico" style={{ flex: 'none' }}>{t.id ? 'Guardar' : 'Agregar'}</button>
        </form>
      ))}
    </div>
  );
}

async function Personal() {
  const { count } = await db().from('personal').select('legajo', { count: 'exact', head: true }).eq('activo', true);
  return (
    <div className="panel">
      <div className="kpi" style={{ marginBottom: 12, maxWidth: 280 }}><span>Efectivos en actividad cargados</span><b>{count ?? 0}</b></div>
      <ImportadorCsv />
      <hr style={{ margin: '18px 0', border: 0, borderTop: '1px solid var(--borde)' }} />
      <div className="sub-titulo">Carga chica (pegar desde Excel)</div>
      <Importador />
    </div>
  );
}

/** Jerarquías oficiales de la Policía de Tucumán; si el usuario tenía un texto que no está en la lista, se conserva como opción para no perderlo */
function OpcionesGrado({ actual = '' }: { actual?: string }) {
  return (
    <>
      <option value="">—</option>
      {Object.keys(JERARQUIAS).map((j) => <option key={j} value={j}>{j}</option>)}
      {actual && !(actual in JERARQUIAS) && <option value={actual}>{actual} (revisar)</option>}
    </>
  );
}

async function Usuarios({ deps }: { deps: any[] }) {
  const { data: us } = await db().from('perfiles').select('*, dependencia:dependencias(nombre, sigla)').order('rol').order('apellido');
  const opcDeps = deps.map((d) => <option key={d.id} value={d.id}>{d.sigla || d.nombre}</option>);
  return (
    <>
      <form action={crearUsuario} className="panel">
        <div className="sub-titulo">Nuevo usuario</div>
        <div className="fila">
          <div className="campo"><label>Legajo *</label><input name="legajo" required /></div>
          <div className="campo"><label>Jerarquía</label><select name="grado" defaultValue=""><OpcionesGrado /></select></div>
          <div className="campo"><label>Apellido *</label><input name="apellido" required /></div>
          <div className="campo"><label>Nombre</label><input name="nombre" /></div>
        </div>
        <div className="fila">
          <div className="campo"><label>Rol *</label><select name="rol">{Object.entries(ROLES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
          <div className="campo"><label>Dependencia *</label><select name="dependencia" required>{opcDeps}</select></div>
          <div className="campo"><label>Contraseña inicial *</label><input name="clave" type="password" minLength={8} required /></div>
        </div>
        <button className="btn primario">Crear usuario</button>
      </form>
      <div className="panel">
        {(us ?? []).map((u: any) => (
          <form key={u.id} action={modificarUsuario} className="fila" style={{ borderBottom: '1px solid var(--borde)', padding: '6px 0' }}>
            <input type="hidden" name="id" value={u.id} />
            <div style={{ flex: 2 }}><b>{u.grado} {u.apellido}</b> <span className="tenue">· leg. {u.legajo}</span></div>
            <select name="grado" defaultValue={normalizarJerarquia(u.grado)} aria-label="Jerarquía"><OpcionesGrado actual={normalizarJerarquia(u.grado)} /></select>
            <select name="rol" defaultValue={u.rol}>{Object.entries(ROLES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            <select name="dependencia" defaultValue={u.dependencia_id ?? ''}>{opcDeps}</select>
            <input name="clave" type="password" placeholder="Nueva contraseña" />
            <label className="tenue" style={{ flex: 'none' }}><input type="checkbox" name="activo" defaultChecked={u.activo} /> Activo</label>
            <button className="btn chico" style={{ flex: 'none' }}>Guardar</button>
          </form>
        ))}
      </div>
    </>
  );
}

async function Auditoria() {
  const { data } = await db().from('auditoria').select('*').order('fecha', { ascending: false }).limit(300);
  return (
    <div className="panel">
      <table className="tabla"><thead><tr><th>Fecha</th><th>Usuario</th><th>Acción</th><th>Detalle</th></tr></thead>
        <tbody>{(data ?? []).map((a: any) => <tr key={a.id}><td className="tenue">{fechaHora(a.fecha)}</td><td>{a.usuario}</td><td>{a.accion}</td><td className="tenue">{a.detalle}</td></tr>)}</tbody></table>
    </div>
  );
}
