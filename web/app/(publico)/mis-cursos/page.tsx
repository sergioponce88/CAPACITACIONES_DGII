'use client';

import Link from 'next/link';
import { useState, useTransition } from 'react';
import { EstadoInsc } from '@/components/Etiqueta';
import { recordarConsulta } from '@/components/FranjaCursante';
import { ESTADOS_AULA, esVirtual, guardarDniAula } from '@/lib/aula';
import { ESTADOS_EXT } from '@/lib/externos';
import { fecha, fechaHora } from '@/lib/formato';
import { fechaHoraAR, fueraDePlazo, LEYENDA_LEGAL, limiteDesdeInput, limiteVencido } from '@/lib/notificacion-oficial';
import { type ContactoNotificacion, confirmarNotificacion, inscribirseDirecto, misCursos, type PerfilNotificacion, type RespuestaMisCursos } from '../acciones';

type Canal = 'policia' | 'externo';

/** Instante límite (con hora) de un curso: usa la hora cargada (SQL 0013) o, si solo hay fecha, hasta las 23:59 de ese día */
const limiteDe = (c: any): string | null =>
  c?.fecha_limite_notificacion_at ?? (c?.fecha_limite_notificacion ? limiteDesdeInput(`${String(c.fecha_limite_notificacion).slice(0, 10)}T23:59`) : null);

const celularValido = (v: string) => { const d = v.replace(/\D/g, ''); return d.length >= 8 && d.length <= 15; };
const emailOk = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim());

/** Cartel oficial de notificación obligatoria (fórmula reglamentaria de la Policía de Tucumán) */
function CartelNotificacion({ i, perfil, ocupado, onConfirmar }: { i: any; perfil?: PerfilNotificacion; ocupado: boolean; onConfirmar: (id: string, c: ContactoNotificacion) => void }) {
  const c = i.curso ?? {};
  const [celular, setCelular] = useState('');
  const [email, setEmail] = useState('');
  const [confirma, setConfirma] = useState(false);
  const [acepta, setAcepta] = useState(false);
  const limite = limiteDe(c);
  const vencido = limiteVencido(limite);
  const tieneRegistrado = !!(perfil?.celularRegistrado || perfil?.emailRegistrado);
  const celOk = celularValido(celular) || (confirma && !!perfil?.celularRegistrado && !celular.trim());
  const mailOk = emailOk(email) || (confirma && !!perfil?.emailRegistrado && !email.trim());
  const listo = acepta && celOk && mailOk;
  const fila = (k: string, v: any) => (v ? <div><span className="tenue">{k}: </span><b>{v}</b></div> : null);
  return (
    <div className="tarjeta" style={{ marginTop: 12 }}>
      <div style={{ fontWeight: 700 }}>1 · Datos del curso</div>
      <div style={{ margin: '6px 0 10px' }}>
        {fila('Curso', c.nombre)}
        {fila('Escuela organizadora', c.organiza || c.escuela)}
        {fila('Modalidad', c.modalidad)}
        {fila('Fechas', c.fecha_inicio ? `del ${fecha(c.fecha_inicio)} al ${fecha(c.fecha_fin)}` : '')}
        {fila('Horario', c.horario)}
        {fila('Lugar', c.lugar || (c.modalidad ? '' : 'A confirmar'))}
        {fila('Uniforme requerido', c.notif_uniforme)}
        {fila('Examen final / aula virtual', c.notif_examen)}
        {fila('Observaciones', c.notif_observaciones)}
        <p style={{ margin: '8px 0 0', fontWeight: 800, color: vencido ? '#b91c1c' : undefined }}>
          {limite ? <>⏰ PLAZO LÍMITE PARA NOTIFICARSE: {fechaHoraAR(limite)}{vencido ? ' · ¡VENCIDO! Notificáte ahora' : ''}</> : '⏰ Notificáte lo antes posible (sin plazo límite fijado).'}
        </p>
      </div>

      <div role="note" style={{ padding: 10, border: '2px solid #dc2626', borderRadius: 8, background: '#fff', color: '#7f1d1d', fontWeight: 600 }}>
        ⚠️ {LEYENDA_LEGAL}
      </div>

      <div style={{ fontWeight: 700, marginTop: 12 }}>2 · Tus datos del padrón</div>
      {perfil ? (
        <div style={{ margin: '6px 0 10px' }}>
          {fila('Apellido y Nombre', `${perfil.apellido}, ${perfil.nombre}`)}
          {fila('Jerarquía', perfil.jerarquia)}
          {fila('N.º Cargo / Legajo', perfil.legajo)}
          {fila('D.N.I.', perfil.dni)}
          {fila('Destino', perfil.dependencia)}
          <div className="tenue" style={{ fontSize: 12.5 }}>Si algún dato no es correcto, avisá a tu dependencia o a la D.G.I.I.</div>
        </div>
      ) : null}

      <div style={{ fontWeight: 700 }}>3 · Confirmá o completá tus datos de contacto</div>
      <p className="tenue" style={{ margin: '4px 0 8px' }}>Se usan para incorporarte al grupo de WhatsApp y al aula virtual del curso: deben ser tu celular y tu correo Gmail particulares.</p>
      <div className="fila">
        <div className="campo"><label>Celular particular (WhatsApp)</label>
          <input type="tel" inputMode="numeric" autoComplete="off" value={celular} onChange={(e) => setCelular(e.target.value)}
            placeholder={perfil?.celularRegistrado ? `Registrado: ${perfil.celularRegistrado}` : 'Ej.: 3811234567 (con código de área, sin 0 ni 15)'} /></div>
        <div className="campo"><label>Correo Gmail particular</label>
          <input type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)}
            placeholder={perfil?.emailRegistrado ? `Registrado: ${perfil.emailRegistrado}` : 'ejemplo@gmail.com'} /></div>
      </div>
      {tieneRegistrado && (
        <label style={{ display: 'block', margin: '4px 0' }}>
          <input type="checkbox" checked={confirma} onChange={(e) => setConfirma(e.target.checked)} /> Confirmo que mi celular y mi correo registrados (los que figuran en los casilleros) son correctos y están vigentes. Si dejás un casillero vacío, se conserva el registrado.
        </label>
      )}
      <label style={{ display: 'block', margin: '8px 0' }}>
        <input type="checkbox" checked={acepta} onChange={(e) => setAcepta(e.target.checked)} /> Leí la advertencia y quedo notificado/a del carácter OBLIGATORIO del curso.
      </label>
      <button type="button" className="btn primario" disabled={ocupado || !listo}
        onClick={() => onConfirmar(i.id, { celular, email, confirmaRegistrados: confirma, aceptaLeyenda: acepta })}
        style={{ width: '100%', fontSize: 18, padding: '16px 12px', marginTop: 4 }}>
        {ocupado ? 'Registrando…' : '✅ Confirmar notificación y datos'}
      </button>
      {!listo && <p className="tenue" style={{ fontSize: 12.5, margin: '6px 0 0' }}>Para habilitar el botón: completá o confirmá tu celular y tu correo, y tildá que leíste la advertencia.</p>}
      <p className="tenue" style={{ fontSize: 12.5, margin: '6px 0 0' }}>Al confirmar quedan registrados la fecha y la hora exactas de tu notificación.</p>
    </div>
  );
}

export default function MisCursos() {
  const [canal, setCanal] = useState<Canal>('policia');
  const [dni, setDni] = useState('');
  const [res, setRes] = useState<RespuestaMisCursos | null>(null);
  const [pendiente, empezar] = useTransition();
  // Notificación obligatoria e inscripción directa: se usa el DNI con el que se hizo la consulta (el legajo ya no interviene)
  const [consultado, setConsultado] = useState({ dni: '' });
  const [avisoNotif, setAvisoNotif] = useState<string | null>(null);
  const [notificando, empezarNotif] = useTransition();
  const [avisoInsc, setAvisoInsc] = useState<{ ok: boolean; mensaje: string; wa?: string } | null>(null);
  const [inscribiendo, empezarInsc] = useTransition();
  const inscribirme = (cursoId: string) => empezarInsc(async () => {
    const r = await inscribirseDirecto(cursoId, consultado.dni);
    setAvisoInsc(r);
    if (r.ok) setRes(await misCursos(consultado.dni, '', 'policia')); // la inscripción pasa a la lista y el curso sale de los abiertos
  });
  const notificarse = (id: string, contacto: ContactoNotificacion) => empezarNotif(async () => {
    const r = await confirmarNotificacion(id, consultado.dni, '', contacto);
    if (r.ok) {
      const cuando = r.notificado_at ?? new Date().toISOString();
      setRes((a) => (a && 'lista' in a ? ({ ...a, lista: a.lista.map((i: any) => (i.id === id ? { ...i, notificado_at: cuando } : i)) } as RespuestaMisCursos) : a));
    }
    setAvisoNotif(`${r.ok ? '✅' : '⛔'} ${r.mensaje}`);
  });
  const obligatorias = res && 'lista' in res && !res.externa
    ? res.lista.filter((i: any) => i.curso?.caracter === 'Obligatorio' && i.via !== 'AUTO' && ['CONFIRMADA', 'AVALADA'].includes(i.estado) && !i.notificado_at)
    : [];
  const cambiar = (c: Canal) => { setCanal(c); setRes(null); setAvisoInsc(null); };
  return (
    <>
      <div className="cabecera"><div><h1>Mis cursos</h1>
        <p>{canal === 'policia'
          ? 'Consultá tus inscripciones, su estado y tus notas. Es solo para personal que figura en el padrón activo de la Policía de Tucumán.'
          : 'Consultá el estado de tu solicitud de inscripción como personal de otra fuerza.'}</p></div></div>
      <form className="panel" onSubmit={(e) => { e.preventDefault(); empezar(async () => {
          const r = await misCursos(dni, '', canal);
          setRes(r); setConsultado({ dni }); setAvisoNotif(null); setAvisoInsc(null);
          if ('persona' in r && !r.externa && !r.provisoria) recordarConsulta(r.persona); // la franja superior saluda por el nombre un rato
        }); }}>
        <div role="radiogroup" aria-label="¿A qué fuerza pertenecés?" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
          <button type="button" role="radio" aria-checked={canal === 'policia'} className={`btn ${canal === 'policia' ? 'primario' : ''}`} style={{ flex: 1 }} onClick={() => cambiar('policia')}>
            {canal === 'policia' ? '● ' : '○ '}Policía de Tucumán
          </button>
          <button type="button" role="radio" aria-checked={canal === 'externo'} className={`btn ${canal === 'externo' ? 'primario' : ''}`} style={{ flex: 1 }} onClick={() => cambiar('externo')}>
            {canal === 'externo' ? '● ' : '○ '}Servicio Penitenciario / Otra Fuerza
          </button>
        </div>
        <div className="fila">
          <div className="campo"><label>DNI</label><input value={dni} onChange={(e) => setDni(e.target.value)} inputMode="numeric" autoComplete="off" required /></div>
          <button className="btn primario" style={{ flex: 'none', marginBottom: 14 }} disabled={pendiente}>{pendiente ? 'Consultando…' : 'Consultar'}</button>
        </div>
      </form>

      {res && 'error' in res && <div className="aviso error" style={{ marginTop: 14 }} role="alert">{res.error}</div>}

      {(obligatorias.length > 0 || avisoNotif) && (
        <div role="alert" style={{ margin: '14px 0', padding: 16, border: '3px solid #dc2626', borderRadius: 12, background: 'rgba(220,38,38,.08)' }}>
          <div style={{ fontWeight: 800, fontSize: 18, color: '#b91c1c' }}>📣 NOTIFICACIÓN OBLIGATORIA</div>
          <div className="tenue">Policía de Tucumán · D.G.I.I. · Leé con atención y confirmá tus datos para quedar notificado/a.</div>
          {avisoNotif && <p className="aviso" style={{ margin: '10px 0' }}>{avisoNotif}</p>}
          {obligatorias.map((i: any) => (
            <CartelNotificacion key={i.id} i={i} perfil={res && 'perfil' in res ? res.perfil : undefined} ocupado={notificando} onConfirmar={notificarse} />
          ))}
        </div>
      )}

      {res && 'lista' in res && res.externa && (
        <div className="panel">
          <b>{res.persona}</b>
          {res.lista.map((i: any) => {
            const est = ESTADOS_EXT[i.estado] ?? { texto: i.estado, clase: 'gris' };
            return (
              <div key={i.id} className="tarjeta" style={{ marginTop: 10 }}>
                <div className="arriba"><b>{i.curso?.nombre}</b><span className={`etiqueta ${est.clase}`}>{est.texto}</span></div>
                <div className="tenue">
                  📅 {fecha(i.curso?.fecha_inicio)} al {fecha(i.curso?.fecha_fin)} · {i.curso?.horario} · 📍 {i.curso?.lugar || i.curso?.modalidad} · 🏫 {i.curso?.escuela}
                  {i.motivo ? ` · ${i.motivo}` : ''}
                </div>
                {i.estado === 'PENDIENTE_VALIDACION' && <div className="tenue">La Escuela o la D.G.I.I. está revisando tu solicitud: todavía no tenés cupo asegurado.</div>}
              </div>
            );
          })}
        </div>
      )}

      {res && 'lista' in res && !res.externa && (
        <>
          <div className="panel">
            <b>{res.persona}</b> <span className="tenue">· {res.dependencia}</span>
            {res.provisoria && (
              <div className="aviso" style={{ margin: '8px 0', border: '1px solid #d97706' }} role="status">
                🕒 <b>Tu alta en el padrón está pendiente de verificación.</b> Tus pre-inscripciones figuran como «Pendiente de verificación de padrón» y todavía no ocupan cupo: la D.G.I.I. o tu escuela confirmará tu identidad.
              </div>
            )}
            {!res.lista.length && <div className="vacio">No tenés inscripciones registradas.</div>}
            {res.lista.map((i: any) => (
              <div key={i.id} className="tarjeta" style={{ marginTop: 10 }}>
                <div className="arriba"><b>{i.curso?.nombre}</b><EstadoInsc estado={i.estado} /></div>
                <div className="tenue">
                  📅 {fecha(i.curso?.fecha_inicio)} al {fecha(i.curso?.fecha_fin)} · {i.curso?.horario} · 📍 {i.curso?.lugar || i.curso?.modalidad} · 🏫 {i.curso?.escuela}
                  {i.nota ? ` · Nota ${i.nota}` : ''}{i.motivo ? ` · ${i.motivo}` : ''}
                </div>
                {esVirtual(i.curso?.modalidad) && ESTADOS_AULA.includes(i.estado) && (
                  <div style={{ marginTop: 10 }}>
                    <Link href={`/aula/${i.id}`} className="btn primario" onClick={() => guardarDniAula(consultado.dni)}
                      style={{ display: 'block', textAlign: 'center', fontSize: 18, padding: '14px 12px', fontWeight: 700 }}>
                      🎓 Entrar al Aula Virtual
                    </Link>
                  </div>
                )}
                {i.curso?.caracter === 'Obligatorio' && i.via !== 'AUTO' && ['CONFIRMADA', 'AVALADA'].includes(i.estado) && (
                  <div className="tenue" style={{ marginTop: 4 }}>
                    {i.notificado_at
                      ? `✅ Notificado el ${fechaHora(i.notificado_at)}${fueraDePlazo(i.notificado_at, limiteDe(i.curso)) ? ' (fuera de término)' : ''}`
                      : '⏳ Pendiente de notificación'}
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="panel">
            <div className="sub-titulo">✍️ Cursos abiertos para inscribirte</div>
            {avisoInsc && (
              <div className={avisoInsc.ok ? 'aviso' : 'aviso error'} role={avisoInsc.ok ? 'status' : 'alert'} style={{ margin: '8px 0' }}>
                {avisoInsc.ok ? '✅' : '⛔'} {avisoInsc.mensaje}
                {avisoInsc.wa && <div style={{ marginTop: 8 }}><a className="btn primario chico" href={avisoInsc.wa} target="_blank" rel="noreferrer">📲 Avisar a mi jefe por WhatsApp</a></div>}
              </div>
            )}
            {!res.abiertos.length && <p className="tenue">{res.provisoria ? 'Podrás inscribirte a otros cursos cuando se verifique tu alta en el padrón.' : 'Por ahora no hay cursos con inscripción abierta disponibles para vos.'}</p>}
            {res.abiertos.map((c) => (
              <div key={c.id} className="tarjeta" style={{ marginTop: 10 }}>
                <div className="arriba"><b>{c.nombre}</b>
                  <span style={{ display: 'flex', gap: 6, flex: 'none' }}>
                    <Link className="btn chico" href={`/curso/${c.id}`}>Ver curso</Link>
                    <button type="button" className="btn chico primario" disabled={inscribiendo} onClick={() => inscribirme(c.id)}>{inscribiendo ? 'Inscribiendo…' : 'Inscribirme'}</button>
                  </span></div>
                <div className="tenue">📅 {fecha(c.fecha_inicio)} al {fecha(c.fecha_fin)} · 📍 {c.lugar || c.modalidad || 'A confirmar'} · 🏫 {c.escuela}</div>
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}
