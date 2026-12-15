'use client';

import { useState, useTransition } from 'react';
import { FUERZAS_EXTERNAS } from '@/lib/externos';
import { consultarEfectivo, inscribirExterno, inscribirseCompleto } from '../../acciones';

type Aviso = { tipo: 'ok' | 'error' | 'info'; texto: string } | null;
type Resultado = { ok: boolean; mensaje: string; wa?: string } | null;
type Via = 'policia' | 'externo';
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const oficialVacio = { jerarquia: '', apellido: '', nombre: '', dependencia: '' };
const externoVacio = { fuerza: '', detalle: '', dni: '', credencial: '', jerarquia: '', apellido: '', nombre: '', unidad: '', celular: '', email: '' };

/**
 * Inscripción pública con dos canales:
 *  - Policía de Tucumán: SOLO si figura en el padrón activo (DNI + legajo). Datos oficiales bloqueados; edita WhatsApp y email.
 *  - Servicio Penitenciario / otras fuerzas: solicitud «Pendiente de validación (Otra fuerza)», habilitada solo si el curso la admite.
 */
export function Inscribir({ cursoId, aceptaExternos }: { cursoId: string; aceptaExternos: boolean }) {
  const [via, setVia] = useState<Via>('policia');
  const [resultado, setResultado] = useState<Resultado>(null);

  // ── Policía de Tucumán ──
  const [legajo, setLegajo] = useState('');
  const [dni, setDni] = useState('');
  const [oficial, setOficial] = useState(oficialVacio);
  const [validado, setValidado] = useState(false);
  const [celular, setCelular] = useState('');
  const [email, setEmail] = useState('');
  const [consulta, setConsulta] = useState<Aviso>(null);
  const [consultando, empezarConsulta] = useTransition();
  const [enviando, empezarEnvio] = useTransition();

  // ── Otras fuerzas ──
  const [x, setX] = useState(externoVacio);
  const ponerX = (k: keyof typeof externoVacio, v: string) => setX((a) => ({ ...a, [k]: v }));
  const fuerza = FUERZAS_EXTERNAS.find((f) => f.valor === x.fuerza);

  const cambiarVia = (v: Via) => { setVia(v); setResultado(null); };
  const reiniciarValidacion = () => { setValidado(false); setOficial(oficialVacio); setConsulta(null); setResultado(null); };

  const validar = () => empezarConsulta(async () => {
    setResultado(null);
    const r = await consultarEfectivo(legajo, dni);
    if (r.estado === 'encontrado') {
      setOficial({ jerarquia: r.datos.jerarquia, apellido: r.datos.apellido, nombre: r.datos.nombre, dependencia: r.datos.dependencia });
      setCelular(r.datos.celular); setEmail(r.datos.email);
      setValidado(true); setConsulta({ tipo: 'ok', texto: r.mensaje });
    } else if (r.estado === 'ascenso') {
      setOficial(oficialVacio); setValidado(true); setConsulta({ tipo: 'info', texto: r.mensaje });
    } else {
      setValidado(false); setOficial(oficialVacio); setConsulta({ tipo: 'error', texto: r.mensaje });
    }
  });

  const faltanPolicia = [
    !validado && 'validar tus datos con el padrón',
    celular.replace(/\D/g, '').length < 8 && 'WhatsApp',
    !EMAIL.test(email.trim()) && 'email',
  ].filter(Boolean) as string[];

  const faltanExterno = [
    !x.fuerza && 'fuerza de pertenencia', fuerza?.pideDetalle && x.detalle.trim().length < 3 && (x.fuerza === 'Fuerza Federal' ? 'cuál fuerza federal' : 'de qué provincia'),
    x.dni.replace(/\D/g, '').length < 6 && 'DNI', !x.credencial.trim() && 'credencial / legajo institucional', !x.jerarquia.trim() && 'jerarquía',
    x.apellido.trim().length < 2 && 'apellido', x.nombre.trim().length < 2 && 'nombre', !x.unidad.trim() && 'unidad / destino',
    x.celular.replace(/\D/g, '').length < 8 && 'WhatsApp', !EMAIL.test(x.email.trim()) && 'email',
  ].filter(Boolean) as string[];

  const enviarPolicia = () => empezarEnvio(async () => setResultado(await inscribirseCompleto(cursoId, { legajo, dni, celular, email })));
  const enviarExterno = () => empezarEnvio(async () => setResultado(await inscribirExterno(cursoId, x)));

  if (resultado?.ok) {
    return (
      <div className="panel" style={{ borderColor: via === 'externo' ? '#d97706' : '#16a34a' }}>
        <div className="sub-titulo">{via === 'externo' ? '🕒 Solicitud recibida' : '✅ Inscripción registrada'}</div>
        <p>{resultado.mensaje}</p>
        {resultado.wa && <a className="btn primario" href={resultado.wa} target="_blank" rel="noreferrer">📲 Avisar a mi jefe por WhatsApp</a>}
        <p className="tenue" style={{ marginTop: 10 }}>
          {via === 'externo' ? 'Consultá el estado desde «Mis cursos» → «Otra fuerza» con tu DNI.' : 'Podés seguir tu inscripción desde «Mis cursos» con tu legajo y DNI.'}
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
  const bloqueado = (valor: string) => <input value={valor} readOnly disabled style={{ background: 'var(--fondo-suave, #f1f5f9)', cursor: 'not-allowed' }} />;
  const opcion = (v: Via, titulo: string, deshabilitada = false) => (
    <button type="button" role="radio" aria-checked={via === v} disabled={deshabilitada} onClick={() => cambiarVia(v)}
      className={`btn ${via === v ? 'primario' : ''}`} style={{ flex: 1, opacity: deshabilitada ? 0.5 : 1 }}>
      {via === v ? '● ' : '○ '}{titulo}
    </button>
  );

  return (
    <form className="panel" noValidate onSubmit={(e) => { e.preventDefault(); if (via === 'policia' ? !faltanPolicia.length : !faltanExterno.length) (via === 'policia' ? enviarPolicia : enviarExterno)(); }}>
      <div className="sub-titulo">✍️ Inscribirme</div>
      <div role="radiogroup" aria-label="¿A qué fuerza pertenecés?" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
        {opcion('policia', 'Policía de Tucumán')}
        {opcion('externo', 'Servicio Penitenciario / Otra Fuerza Provincial o Nacional', !aceptaExternos)}
      </div>
      {!aceptaExternos && <p className="tenue" style={{ fontSize: 12.5, margin: '0 0 8px' }}>Este curso no está habilitado para personal de otras fuerzas.</p>}

      {via === 'policia' ? (
        <>
          <p className="tenue" style={{ marginTop: 6 }}>Solo puede inscribirse personal que figure en el padrón activo de la Policía de Tucumán. Validá tu legajo y DNI para continuar.</p>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            {campo('Legajo', <input inputMode="numeric" autoComplete="off" value={legajo} onChange={(e) => { setLegajo(e.target.value); reiniciarValidacion(); }} placeholder="Ej.: 12345" />)}
            {campo('DNI', <input inputMode="numeric" autoComplete="off" value={dni} onChange={(e) => { setDni(e.target.value); reiniciarValidacion(); }} placeholder="Sin puntos" />)}
          </div>
          <button type="button" className="btn chico" disabled={consultando || !legajo.trim() || !dni.trim()} onClick={validar}>
            {consultando ? 'Validando…' : '🔎 Validar con el padrón'}
          </button>
          {consulta && aviso(consulta)}

          {validado && (
            <>
              <hr style={{ border: 0, borderTop: '1px solid var(--borde, #e2e8f0)', margin: '14px 0' }} />
              {oficial.apellido && (
                <>
                  <p className="tenue" style={{ margin: '0 0 8px' }}>🔒 Datos oficiales del padrón (no se pueden modificar desde acá; si hay un error, pedí la corrección a tu dependencia o a la D.G.I.I.).</p>
                  {campo('Jerarquía', bloqueado(oficial.jerarquia), undefined, false)}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    {campo('Apellido', bloqueado(oficial.apellido), undefined, false)}
                    {campo('Nombre', bloqueado(oficial.nombre), undefined, false)}
                  </div>
                  {campo('Dependencia', bloqueado(oficial.dependencia), undefined, false)}
                </>
              )}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                {campo('WhatsApp (celular)', <input type="tel" inputMode="tel" autoComplete="tel" value={celular} onChange={(e) => setCelular(e.target.value)} placeholder="3815123456" />, 'Con código de área, sin 0 ni 15.')}
                {campo('Email', <input type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="nombre@correo.com" />)}
              </div>
            </>
          )}

          {resultado && !resultado.ok && <p className="aviso error" role="alert">⛔ {resultado.mensaje}</p>}
          {validado && faltanPolicia.length > 0 && <p className="tenue" style={{ fontSize: 12.5 }}>Falta: {faltanPolicia.join(', ')}.</p>}
          <button className="btn primario" style={{ width: '100%', marginTop: 6 }} disabled={enviando || faltanPolicia.length > 0}>
            {enviando ? 'Enviando…' : '✍️ Confirmar inscripción'}
          </button>
          <p className="tenue" style={{ fontSize: 12, marginTop: 8 }}>Al confirmar solo se actualizan tu WhatsApp y email (y tu legajo si ascendiste).</p>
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
