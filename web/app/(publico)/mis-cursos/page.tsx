'use client';

import Link from 'next/link';
import { useState, useTransition } from 'react';
import { EstadoInsc } from '@/components/Etiqueta';
import { recordarConsulta } from '@/components/FranjaCursante';
import { ESTADOS_EXT } from '@/lib/externos';
import { fecha, fechaHora } from '@/lib/formato';
import { diaLocal, fueraDeTermino } from '@/lib/notificacion';
import { confirmarNotificacion, misCursos, type RespuestaMisCursos } from '../acciones';

type Canal = 'policia' | 'externo';

export default function MisCursos() {
  const [canal, setCanal] = useState<Canal>('policia');
  const [dni, setDni] = useState('');
  const [legajo, setLegajo] = useState('');
  const [res, setRes] = useState<RespuestaMisCursos | null>(null);
  const [pendiente, empezar] = useTransition();
  // Notificación obligatoria por promoción: se usan el DNI y legajo con los que se hizo la consulta
  const [consultado, setConsultado] = useState({ dni: '', legajo: '' });
  const [avisoNotif, setAvisoNotif] = useState<string | null>(null);
  const [notificando, empezarNotif] = useTransition();
  const notificarse = (id: string) => empezarNotif(async () => {
    const r = await confirmarNotificacion(id, consultado.dni, consultado.legajo);
    if (r.ok) {
      const cuando = r.notificado_at ?? new Date().toISOString();
      setRes((a) => (a && 'lista' in a ? ({ ...a, lista: a.lista.map((i: any) => (i.id === id ? { ...i, notificado_at: cuando } : i)) } as RespuestaMisCursos) : a));
    }
    setAvisoNotif(`${r.ok ? '✅' : '⛔'} ${r.mensaje}`);
  });
  const hoy = diaLocal(new Date().toISOString());
  const obligatorias = res && 'lista' in res && !res.externa
    ? res.lista.filter((i: any) => i.curso?.caracter === 'Obligatorio' && i.via !== 'AUTO' && ['CONFIRMADA', 'AVALADA'].includes(i.estado) && !i.notificado_at)
    : [];
  const cambiar = (c: Canal) => { setCanal(c); setRes(null); };
  return (
    <>
      <div className="cabecera"><div><h1>Mis cursos</h1>
        <p>{canal === 'policia'
          ? 'Consultá tus inscripciones, su estado y tus notas. Es solo para personal que figura en el padrón activo de la Policía de Tucumán.'
          : 'Consultá el estado de tu solicitud de inscripción como personal de otra fuerza.'}</p></div></div>
      <form className="panel" onSubmit={(e) => { e.preventDefault(); empezar(async () => {
          const r = await misCursos(dni, legajo, canal);
          setRes(r); setConsultado({ dni, legajo }); setAvisoNotif(null);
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
          {canal === 'policia' && <div className="campo"><label>Legajo</label><input value={legajo} onChange={(e) => setLegajo(e.target.value)} inputMode="numeric" autoComplete="off" required /></div>}
          <div className="campo"><label>DNI</label><input value={dni} onChange={(e) => setDni(e.target.value)} inputMode="numeric" autoComplete="off" required /></div>
          <button className="btn primario" style={{ flex: 'none', marginBottom: 14 }} disabled={pendiente}>{pendiente ? 'Consultando…' : 'Consultar'}</button>
        </div>
      </form>

      {res && 'error' in res && <div className="aviso error" style={{ marginTop: 14 }} role="alert">{res.error}</div>}

      {(obligatorias.length > 0 || avisoNotif) && (
        <div role="alert" style={{ margin: '14px 0', padding: 16, border: '3px solid #dc2626', borderRadius: 12, background: 'rgba(220,38,38,.08)' }}>
          <div style={{ fontWeight: 800, fontSize: 18, color: '#b91c1c' }}>📣 NOTIFICACIÓN OBLIGATORIA POR PROMOCIÓN</div>
          {avisoNotif && <p className="aviso" style={{ margin: '10px 0' }}>{avisoNotif}</p>}
          {obligatorias.map((i: any) => {
            const c = i.curso ?? {};
            const limite: string | null = c.fecha_limite_notificacion ?? null;
            const vencido = !!limite && hoy > String(limite).slice(0, 10);
            return (
              <div key={i.id} className="tarjeta" style={{ marginTop: 12 }}>
                <div className="arriba"><b>{c.nombre}</b></div>
                <div className="tenue">
                  {c.promociones ? `Promoción ${c.promociones} · ` : ''}{c.tipo ? `${c.tipo} · ` : ''}📅 {fecha(c.fecha_inicio)} al {fecha(c.fecha_fin)} · {c.horario} · 📍 {c.lugar || c.modalidad || 'A confirmar'} · 🏫 {c.escuela}
                </div>
                <p style={{ margin: '8px 0 0', fontWeight: 700, color: vencido ? '#b91c1c' : undefined }}>
                  {limite ? <>⏰ Fecha límite para notificarse: {fecha(limite)}{vencido ? ' · ¡VENCIDA! Notificáte ahora' : ''}</> : '⏰ Notificate lo antes posible (sin fecha límite fijada).'}
                </p>
                <button type="button" className="btn primario" disabled={notificando} onClick={() => notificarse(i.id)}
                  style={{ width: '100%', fontSize: 18, padding: '16px 12px', marginTop: 10 }}>
                  {notificando ? 'Registrando…' : '✅ Confirmar notificación / Me doy por notificado'}
                </button>
                <p className="tenue" style={{ fontSize: 12.5, margin: '6px 0 0' }}>Al confirmar queda registrada la fecha y hora de tu notificación.</p>
              </div>
            );
          })}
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
                {i.curso?.caracter === 'Obligatorio' && i.via !== 'AUTO' && ['CONFIRMADA', 'AVALADA'].includes(i.estado) && (
                  <div className="tenue" style={{ marginTop: 4 }}>
                    {i.notificado_at
                      ? `✅ Notificado el ${fechaHora(i.notificado_at)}${fueraDeTermino(i.notificado_at, i.curso?.fecha_limite_notificacion) ? ' (fuera de término)' : ''}`
                      : '⏳ Pendiente de notificación'}
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="panel">
            <div className="sub-titulo">✍️ Cursos abiertos para inscribirte</div>
            {!res.abiertos.length && <p className="tenue">{res.provisoria ? 'Podrás inscribirte a otros cursos cuando se verifique tu alta en el padrón.' : 'Por ahora no hay cursos con inscripción abierta disponibles para vos.'}</p>}
            {res.abiertos.map((c) => (
              <div key={c.id} className="tarjeta" style={{ marginTop: 10 }}>
                <div className="arriba"><b>{c.nombre}</b>
                  <Link className="btn chico primario" style={{ flex: 'none' }} href={`/curso/${c.id}#inscripcion`}>Inscribirme</Link></div>
                <div className="tenue">📅 {fecha(c.fecha_inicio)} al {fecha(c.fecha_fin)} · 📍 {c.lugar || c.modalidad || 'A confirmar'} · 🏫 {c.escuela}</div>
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}
