'use client';

import { useState, useTransition } from 'react';
import { JERARQUIAS } from '@/lib/catalogos';
import { FUERZAS_EXTERNAS } from '@/lib/externos';
import { consultarEfectivo, dependenciasParaAlta, inscribirExterno, inscribirseCompleto, type PrevioAlta, solicitarAltaProvisoria } from '../../acciones';

type Aviso = { tipo: 'ok' | 'error' | 'info'; texto: string } | null;
type Resultado = { ok: boolean; mensaje: string; wa?: string } | null;
type Via = 'policia' | 'externo';
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const OTRA = '__otra__';
const oficialVacio = { jerarquia: '', apellido: '', nombre: '', dependencia: '' };
const altaVacia = { jerarquia: '', apellido: '', nombre: '', dependencia: '', otraDep: '' };
const externoVacio = { fuerza: '', detalle: '', dni: '', credencial: '', jerarquia: '', apellido: '', nombre: '', unidad: '', celular: '', email: '' };

/**
 * Inscripción pública con dos canales:
 *  - Policía de Tucumán: SOLO si figura en el padrón activo, validado únicamente por DNI. Datos oficiales bloqueados; edita WhatsApp, email
 *    y, opcionalmente, su legajo / N° de cargo actual (nunca bloquea la inscripción).
 *    Si todavía no está cargado, puede pedir un alta provisoria: queda pre-inscripto, pendiente de verificación de identidad.
 *  - Servicio Penitenciario / otras fuerzas: solicitud «Pendiente de validación (Otra fuerza)», habilitada solo si el curso la admite.
 */
export function Inscribir({ cursoId, aceptaExternos }: { cursoId: string; aceptaExternos: boolean }) {
  const [via, setVia] = useState<Via>('policia');
  const [resultado, setResultado] = useState<Resultado>(null);

  // ── Policía de Tucumán ──
  const [legajo, setLegajo] = useState(''); // legajo registrado en el padrón, editable y opcional
  const [dni, setDni] = useState('');
  const [celularReg, setCelularReg] = useState(''); // contacto ya registrado (enmascarado): vacío en el campo = se conserva
  const [emailReg, setEmailReg] = useState('');
  const [oficial, setOficial] = useState(oficialVacio);
  const [validado, setValidado] = useState(false);
  const [celular, setCelular] = useState('');
  const [email, setEmail] = useState('');
  const [consulta, setConsulta] = useState<Aviso>(null);
  const [consultando, empezarConsulta] = useTransition();
  const [enviando, empezarEnvio] = useTransition();

  // ── Alta provisoria (no figura en el padrón) ──
  const [permiteAlta, setPermiteAlta] = useState(false);
  const [previo, setPrevio] = useState<PrevioAlta | null>(null);
  const [modoAlta, setModoAlta] = useState(false);
  const [alta, setAlta] = useState(altaVacia);
  const [deps, setDeps] = useState<string[]>([]);
  const ponerAlta = (k: keyof typeof altaVacia, v: string) => setAlta((a) => ({ ...a, [k]: v }));
  const depAlta = alta.dependencia === OTRA ? alta.otraDep.trim() : alta.dependencia;

  // ── Otras fuerzas ──
  const [x, setX] = useState(externoVacio);
  const ponerX = (k: keyof typeof externoVacio, v: string) => setX((a) => ({ ...a, [k]: v }));
  const fuerza = FUERZAS_EXTERNAS.find((f) => f.valor === x.fuerza);

  const cambiarVia = (v: Via) => { setVia(v); setResultado(null); };
  const reiniciarValidacion = () => {
    setValidado(false); setOficial(oficialVacio); setConsulta(null); setResultado(null);
    setLegajo(''); setCelularReg(''); setEmailReg('');
    setPermiteAlta(false); setPrevio(null); setModoAlta(false); setAlta(altaVacia);
  };

  const validar = () => empezarConsulta(async () => {
    setResultado(null); setModoAlta(false);
    const r = await consultarEfectivo(dni);
    if (r.estado === 'encontrado') {
      setOficial({ jerarquia: r.datos.jerarquia, apellido: r.datos.apellido, nombre: r.datos.nombre, dependencia: r.datos.dependencia });
      setLegajo(r.datos.legajo); setCelular(''); setEmail(''); setCelularReg(r.datos.celularRegistrado); setEmailReg(r.datos.emailRegistrado);
      setPermiteAlta(false); setPrevio(null);
      setValidado(true); setConsulta({ tipo: 'ok', texto: r.mensaje });
    } else {
      setValidado(false); setOficial(oficialVacio); setLegajo(''); setCelularReg(''); setEmailReg('');
      setPermiteAlta(r.estado === 'noPadron'); setPrevio(r.estado === 'noPadron' ? r.previo ?? null : null);
      setConsulta({ tipo: 'error', texto: r.mensaje });
    }
  });

  const abrirAlta = () => {
    setModoAlta(true); setResultado(null);
    if (previo) setAlta({ ...altaVacia, ...previo });
    if (!deps.length) dependenciasParaAlta().then(setDeps).catch(() => setDeps([]));
  };

  // Contacto: si ya hay uno registrado en el padrón, dejar el campo vacío lo conserva; si escribe algo, tiene que ser válido
  const celularOk = celular.trim() ? celular.replace(/\D/g, '').length >= 8 : !!celularReg;
  const emailOk = email.trim() ? EMAIL.test(email.trim()) : !!emailReg;

  const faltanPolicia = [
    !validado && 'validar tu DNI con el padrón',
    !celularOk && 'WhatsApp',
    !emailOk && 'email',
  ].filter(Boolean) as string[];

  const faltanAlta = [
    !alta.jerarquia && 'jerarquía', alta.apellido.trim().length < 2 && 'apellido', alta.nombre.trim().length < 2 && 'nombre',
    !depAlta && 'dependencia actual', !celularOk && 'WhatsApp', !emailOk && 'email',
  ].filter(Boolean) as string[];

  const faltanExterno = [
    !x.fuerza && 'fuerza de pertenencia', fuerza?.pideDetalle && x.detalle.trim().length < 3 && (x.fuerza === 'Fuerza Federal' ? 'cuál fuerza federal' : 'de qué provincia'),
    x.dni.replace(/\D/g, '').length < 6 && 'DNI', !x.credencial.trim() && 'credencial / legajo institucional', !x.jerarquia.trim() && 'jerarquía',
    x.apellido.trim().length < 2 && 'apellido', x.nombre.trim().length < 2 && 'nombre', !x.unidad.trim() && 'unidad / destino',
    x.celular.replace(/\D/g, '').length < 8 && 'WhatsApp', !EMAIL.test(x.email.trim()) && 'email',
  ].filter(Boolean) as string[];

  const enviarPolicia = () => empezarEnvio(async () => setResultado(await inscribirseCompleto(cursoId, { legajo, dni, celular, email })));
  const enviarAlta = () => empezarEnvio(async () => setResultado(await solicitarAltaProvisoria(cursoId, {
    legajo, dni, jerarquia: alta.jerarquia, apellido: alta.apellido, nombre: alta.nombre, dependencia: depAlta, celular, email,
  })));
  const enviarExterno = () => empezarEnvio(async () => setResultado(await inscribirExterno(cursoId, x)));

  const provisoria = via === 'policia' && modoAlta;

  if (resultado?.ok) {
    return (
      <div className="panel" style={{ borderColor: via === 'externo' || provisoria ? '#d97706' : '#16a34a' }}>
        <div className="sub-titulo">{provisoria ? '🕒 Pre-inscripción provisoria registrada' : via === 'externo' ? '🕒 Solicitud recibida' : '✅ Inscripción registrada'}</div>
        <p>{resultado.mensaje}</p>
        {resultado.wa && <a className="btn primario" href={resultado.wa} target="_blank" rel="noreferrer">📲 Avisar a mi jefe por WhatsApp</a>}
        <p className="tenue" style={{ marginTop: 10 }}>
          {via === 'externo' ? 'Consultá el estado desde «Mis cursos» → «Otra fuerza» con tu DNI.'
            : provisoria ? 'Podés ver el estado desde «Mis cursos» con tu DNI: aparece como «Pendiente de verificación de padrón».'
            : 'Podés seguir tu inscripción desde «Mis cursos» con tu DNI.'}
        </p>
      </div>
    );
  }

  const aviso = (e: NonNullable<Aviso>) => (
    <p className={e.tipo === 'error' ? 'aviso error' : 'aviso'} role={e.tipo === 'error' ? 'alert' : 'status'} style={{ margin: '8px 0' }}>
      {e.tipo === 'ok' ? '✅' : e.tipo === 'error' ? '⛔' : 'ℹ️'} {e.texto}
    </p>
  );
  const campo = (etiqueta: string, hijo: React.ReactNode, ayuda?: string, obligatorio = true) => (
    <div style={{ marginBottom: 10 }}>
      <label style={{ display: 'block', fontWeight: 600, marginBottom: 4 }}>{etiqueta} {obligatorio && <span style={{ color: '#dc2626' }} aria-hidden>*</span>}</label>
      {hijo}
      {ayuda && <p className="tenue" style={{ margin: '4px 0 0', fontSize: 12.5 }}>{ayuda}</p>}
    </div>
  );
  const bloqueado = (valor: string) => <input className="bloqueado" value={valor} readOnly aria-readonly="true" tabIndex={-1} />;
  const opcion = (v: Via, titulo: string, deshabilitada = false) => (
    <button type="button" role="radio" aria-checked={via === v} disabled={deshabilitada} onClick={() => cambiarVia(v)}
      className={`btn ${via === v ? 'primario' : ''}`} style={{ flex: 1, opacity: deshabilitada ? 0.5 : 1 }}>
      {via === v ? '● ' : '○ '}{titulo}
    </button>
  );
  const contacto = (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
      {campo('WhatsApp (celular)', <input type="tel" inputMode="tel" autoComplete="tel" value={celular} onChange={(e) => setCelular(e.target.value)} placeholder={celularReg ? `Registrado: ${celularReg}` : '3815123456'} />,
        celularReg ? 'Dejálo vacío para conservar el registrado, o escribí uno nuevo (con código de área, sin 0 ni 15).' : 'Con código de área, sin 0 ni 15.', !celularReg)}
      {campo('Email', <input type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={emailReg ? `Registrado: ${emailReg}` : 'nombre@correo.com'} />,
        emailReg ? 'Dejálo vacío para conservar el registrado, o escribí uno nuevo.' : undefined, !emailReg)}
    </div>
  );
  const campoLegajo = (ayuda: string) => campo('Legajo / N° de cargo actual — actualizalo si ascendiste',
    <input inputMode="numeric" autoComplete="off" value={legajo} onChange={(e) => setLegajo(e.target.value)} placeholder="Opcional" />, ayuda, false);

  return (
    <form className="panel" noValidate onSubmit={(e) => {
      e.preventDefault();
      if (via === 'policia') {
        if (modoAlta) { if (!faltanAlta.length) enviarAlta(); } else if (!faltanPolicia.length) enviarPolicia();
      } else if (!faltanExterno.length) enviarExterno();
    }}>
      <div className="sub-titulo">✍️ Inscribirme</div>
      <div role="radiogroup" aria-label="¿A qué fuerza pertenecés?" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
        {opcion('policia', 'Policía de Tucumán')}
        {opcion('externo', 'Servicio Penitenciario / Otra Fuerza Provincial o Nacional', !aceptaExternos)}
      </div>
      {!aceptaExternos && <p className="tenue" style={{ fontSize: 12.5, margin: '0 0 8px' }}>Este curso no está habilitado para personal de otras fuerzas.</p>}

      {via === 'policia' ? (
        <>
          <p className="tenue" style={{ marginTop: 6 }}>Solo puede inscribirse personal que figure en el padrón activo de la Policía de Tucumán. Validá tu DNI para continuar.</p>
          {campo('DNI', <input inputMode="numeric" autoComplete="off" value={dni} onChange={(e) => { setDni(e.target.value); reiniciarValidacion(); }} placeholder="Sin puntos" />)}
          <button type="button" className="btn chico" disabled={consultando || !dni.trim()} onClick={validar}>
            {consultando ? 'Validando…' : '🔎 Validar con el padrón'}
          </button>
          {consulta && aviso(consulta)}

          {permiteAlta && !modoAlta && (
            <div className="aviso" style={{ margin: '8px 0', border: '1px solid #d97706' }}>
              <p style={{ margin: '0 0 8px' }}>
                {previo
                  ? '🕒 Ya pediste tu alta y está pendiente de verificación. Podés inscribirte a este curso de forma provisoria.'
                  : 'Si sos personal de la Policía de Tucumán y todavía no estás cargado en el padrón, podés pedir tu alta y quedar pre-inscripto de forma provisoria. Un responsable verificará tu identidad antes de confirmar tu cupo.'}
              </p>
              <button type="button" className="btn chico primario" onClick={abrirAlta}>📝 Solicitar alta en padrón e inscripción provisoria</button>
            </div>
          )}

          {modoAlta && (
            <>
              <hr style={{ border: 0, borderTop: '1px solid var(--borde, #e2e8f0)', margin: '14px 0' }} />
              <p className="aviso" style={{ margin: '0 0 10px' }}>
                🕒 <b>Inscripción provisoria.</b> Tus datos quedan pendientes de verificación y <b>no ocupan cupo</b> hasta que la D.G.I.I., tu escuela o tu jefe confirmen tu identidad. Cargá tus datos tal como figuran en tu legajo.
              </p>
              {previo && <p className="tenue" style={{ margin: '0 0 8px' }}>🔒 Tus datos de alta ya están registrados; solo podés actualizar tu contacto.</p>}
              {campo('Jerarquía', previo ? bloqueado(alta.jerarquia) : (
                <select value={alta.jerarquia} onChange={(e) => ponerAlta('jerarquia', e.target.value)}>
                  <option value="">Elegí tu jerarquía…</option>
                  {Object.keys(JERARQUIAS).filter((j) => !['Cadete', 'Aspirante', 'Civil'].includes(j)).map((j) => <option key={j}>{j}</option>)}
                </select>))}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                {campo('Apellido', previo ? bloqueado(alta.apellido) : <input autoComplete="family-name" value={alta.apellido} onChange={(e) => ponerAlta('apellido', e.target.value)} maxLength={80} />)}
                {campo('Nombre', previo ? bloqueado(alta.nombre) : <input autoComplete="given-name" value={alta.nombre} onChange={(e) => ponerAlta('nombre', e.target.value)} maxLength={80} />)}
              </div>
              {campo('Dependencia actual', previo ? bloqueado(alta.dependencia) : (
                <>
                  <select value={alta.dependencia} onChange={(e) => ponerAlta('dependencia', e.target.value)}>
                    <option value="">Elegí tu dependencia…</option>
                    {deps.map((d) => <option key={d} value={d}>{d}</option>)}
                    <option value={OTRA}>Otra (no figura en la lista)</option>
                  </select>
                  {alta.dependencia === OTRA && <input style={{ marginTop: 6 }} value={alta.otraDep} onChange={(e) => ponerAlta('otraDep', e.target.value)} maxLength={120} placeholder="Escribí el nombre de tu dependencia" />}
                </>))}
              {!previo && campoLegajo('Opcional: si no lo tenés a mano, tu DNI queda como identificador y después lo podés actualizar.')}
              {contacto}
            </>
          )}

          {validado && !modoAlta && (
            <>
              <hr style={{ border: 0, borderTop: '1px solid var(--borde, #e2e8f0)', margin: '14px 0' }} />
              {oficial.apellido && (
                <>
                  <div role="group" aria-label="Datos oficiales validados con el padrón" style={{ background: 'var(--panel-2)', border: '1px solid var(--borde)', borderLeft: '4px solid var(--ok)', borderRadius: 10, padding: '12px 14px', marginBottom: 12 }}>
                    <div style={{ fontSize: '.78rem', color: 'var(--tenue)', fontWeight: 600, marginBottom: 4 }}>✅ VALIDADO CON EL PADRÓN</div>
                    <div style={{ fontSize: '1.05rem', fontWeight: 700, color: 'var(--texto)' }}>
                      {oficial.jerarquia} {oficial.apellido.toUpperCase()}, {oficial.nombre}
                    </div>
                    <div style={{ color: 'var(--texto)', marginTop: 2 }}>📍 {oficial.dependencia || 'Sin dependencia registrada'}</div>
                    <p className="tenue" style={{ margin: '8px 0 0', fontSize: 12.5 }}>🔒 Estos datos no se modifican desde acá; si hay un error, pedí la corrección a tu dependencia o a la D.G.I.I.</p>
                  </div>
                </>
              )}
              {campoLegajo('Opcional: tu legajo cambia con cada ascenso. Si el registrado está desactualizado, escribí el actual. Nunca bloquea tu inscripción.')}
              {contacto}
            </>
          )}

          {resultado && !resultado.ok && <p className="aviso error" role="alert">⛔ {resultado.mensaje}</p>}
          {modoAlta
            ? faltanAlta.length > 0 && <p className="tenue" style={{ fontSize: 12.5 }}>Falta: {faltanAlta.join(', ')}.</p>
            : validado && faltanPolicia.length > 0 && <p className="tenue" style={{ fontSize: 12.5 }}>Falta: {faltanPolicia.join(', ')}.</p>}
          <button className="btn primario" style={{ width: '100%', marginTop: 6 }} disabled={enviando || (modoAlta ? faltanAlta.length > 0 : faltanPolicia.length > 0)}>
            {enviando ? 'Enviando…' : modoAlta ? '📝 Solicitar alta e inscripción provisoria' : '✍️ Confirmar inscripción'}
          </button>
          {!modoAlta && <p className="tenue" style={{ fontSize: 12, marginTop: 8 }}>Al confirmar solo se actualizan tu WhatsApp y email (y tu legajo, si lo modificaste).</p>}
        </>
      ) : (
        <>
          <p className="aviso" style={{ margin: '8px 0' }}>ℹ️ Tu solicitud queda <b>pendiente de validación</b>: la Escuela o la D.G.I.I. la revisa y recién entonces se confirma tu cupo.</p>
          {campo('Fuerza de pertenencia',
            <select value={x.fuerza} onChange={(e) => { ponerX('fuerza', e.target.value); ponerX('detalle', ''); }}>
              <option value="">Elegí tu fuerza…</option>
              {FUERZAS_EXTERNAS.map((f) => <option key={f.valor}>{f.valor}</option>)}
            </select>)}
          {fuerza?.pideDetalle && campo(x.fuerza === 'Fuerza Federal' ? '¿Cuál fuerza federal?' : '¿De qué provincia?',
            <input value={x.detalle} onChange={(e) => ponerX('detalle', e.target.value)} maxLength={80} placeholder={x.fuerza === 'Fuerza Federal' ? 'Ej.: Gendarmería Nacional' : 'Ej.: Policía de Salta'} />, fuerza.ayuda)}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            {campo('DNI', <input inputMode="numeric" autoComplete="off" value={x.dni} onChange={(e) => ponerX('dni', e.target.value)} placeholder="Sin puntos" />)}
            {campo('Credencial / Legajo institucional', <input autoComplete="off" value={x.credencial} onChange={(e) => ponerX('credencial', e.target.value)} maxLength={40} />)}
          </div>
          {campo('Jerarquía', <input value={x.jerarquia} onChange={(e) => ponerX('jerarquia', e.target.value)} maxLength={60} placeholder="Tal como figura en tu fuerza" />)}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            {campo('Apellido', <input autoComplete="family-name" value={x.apellido} onChange={(e) => ponerX('apellido', e.target.value)} maxLength={80} />)}
            {campo('Nombre', <input autoComplete="given-name" value={x.nombre} onChange={(e) => ponerX('nombre', e.target.value)} maxLength={80} />)}
          </div>
          {campo('Unidad / Destino', <input value={x.unidad} onChange={(e) => ponerX('unidad', e.target.value)} maxLength={120} />)}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            {campo('WhatsApp (celular)', <input type="tel" inputMode="tel" autoComplete="tel" value={x.celular} onChange={(e) => ponerX('celular', e.target.value)} placeholder="3815123456" />, 'Con código de área, sin 0 ni 15.')}
            {campo('Email', <input type="email" inputMode="email" autoComplete="email" value={x.email} onChange={(e) => ponerX('email', e.target.value)} placeholder="nombre@correo.com" />)}
          </div>

          {resultado && !resultado.ok && <p className="aviso error" role="alert">⛔ {resultado.mensaje}</p>}
          {faltanExterno.length > 0 && (x.dni || x.apellido || x.nombre || x.fuerza) && <p className="tenue" style={{ fontSize: 12.5 }}>Falta: {faltanExterno.join(', ')}.</p>}
          <button className="btn primario" style={{ width: '100%', marginTop: 6 }} disabled={enviando || faltanExterno.length > 0}>
            {enviando ? 'Enviando…' : '📨 Enviar solicitud'}
          </button>
          <p className="tenue" style={{ fontSize: 12, marginTop: 8 }}>Tus datos no se incorporan al padrón de la Policía de Tucumán: se usan solo para validar tu solicitud.</p>
        </>
      )}
    </form>
  );
}
