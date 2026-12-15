'use client';

import { useId, useState, useTransition } from 'react';
import { consultarEfectivo, inscribirseCompleto } from '../../acciones';

type Estado = { tipo: 'ok' | 'error' | 'info'; texto: string } | null;
const vacio = { jerarquia: '', apellido: '', nombre: '', dependencia: '', celular: '', email: '' };
const sinTildes = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

/** Inscripción pública: legajo + DNI (con consulta rápida) y datos completos de contacto y destino actual */
export function Inscribir({ cursoId, jerarquias, dependencias }: { cursoId: string; jerarquias: string[]; dependencias: string[] }) {
  const idDeps = useId();
  const [legajo, setLegajo] = useState('');
  const [dni, setDni] = useState('');
  const [d, setD] = useState(vacio);
  const [consulta, setConsulta] = useState<Estado>(null);
  const [resultado, setResultado] = useState<{ ok: boolean; mensaje: string; wa?: string } | null>(null);
  const [consultando, empezarConsulta] = useTransition();
  const [enviando, empezarEnvio] = useTransition();
  const poner = (k: keyof typeof vacio, v: string) => setD((x) => ({ ...x, [k]: v }));

  const depValida = dependencias.some((n) => sinTildes(n) === sinTildes(d.dependencia));
  const faltan = [
    !legajo.trim() && 'legajo', !dni.trim() && 'DNI', !d.jerarquia && 'jerarquía', d.apellido.trim().length < 2 && 'apellido',
    d.nombre.trim().length < 2 && 'nombre', !depValida && 'dependencia (elegila de la lista)',
    d.celular.replace(/\D/g, '').length < 8 && 'WhatsApp', !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(d.email.trim()) && 'email',
  ].filter(Boolean) as string[];

  const buscar = () => empezarConsulta(async () => {
    setResultado(null);
    const r = await consultarEfectivo(legajo, dni);
    if (r.estado === 'encontrado') {
      setD((x) => ({ ...x, ...r.datos }));
      setConsulta({ tipo: 'ok', texto: r.mensaje });
    } else setConsulta({ tipo: r.estado === 'nuevo' ? 'info' : 'error', texto: r.mensaje });
  });

  const enviar = () => empezarEnvio(async () => {
    const r = await inscribirseCompleto(cursoId, { legajo, dni, ...d });
    setResultado(r);
  });

  if (resultado?.ok) {
    return (
      <div className="panel" style={{ borderColor: '#16a34a' }}>
        <div className="sub-titulo">✅ Inscripción registrada</div>
        <p>{resultado.mensaje}</p>
        {resultado.wa && <a className="btn primario" href={resultado.wa} target="_blank" rel="noreferrer">📲 Avisar a mi jefe por WhatsApp</a>}
        <p className="tenue" style={{ marginTop: 10 }}>Podés seguir tu inscripción desde «Mis cursos» con tu legajo y DNI.</p>
      </div>
    );
  }

  const aviso = (e: NonNullable<Estado>) => (
    <p className={e.tipo === 'error' ? 'aviso error' : 'aviso'} role={e.tipo === 'error' ? 'alert' : 'status'} style={{ margin: '8px 0' }}>
      {e.tipo === 'ok' ? '✅' : e.tipo === 'error' ? '⛔' : 'ℹ️'} {e.texto}
    </p>
  );
  const campo = (etiqueta: string, hijo: React.ReactNode, ayuda?: string) => (
    <div style={{ marginBottom: 10 }}>
      <label style={{ display: 'block', fontWeight: 600, marginBottom: 4 }}>{etiqueta} <span style={{ color: '#dc2626' }} aria-hidden>*</span></label>
      {hijo}
      {ayuda && <p className="tenue" style={{ margin: '4px 0 0', fontSize: 12.5 }}>{ayuda}</p>}
    </div>
  );

  return (
    <form className="panel" onSubmit={(e) => { e.preventDefault(); if (!faltan.length) enviar(); }} noValidate>
      <div className="sub-titulo">✍️ Inscribirme</div>
      <p className="tenue" style={{ marginTop: 0 }}>Completá tus datos: la escuela y tu jefe los usan para confirmarte y avisarte por WhatsApp o email.</p>

      <div className="g-dos" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        {campo('Legajo', <input inputMode="numeric" autoComplete="off" value={legajo} onChange={(e) => { setLegajo(e.target.value); setConsulta(null); }} placeholder="Ej.: 12345" />)}
        {campo('DNI', <input inputMode="numeric" autoComplete="off" value={dni} onChange={(e) => { setDni(e.target.value); setConsulta(null); }} placeholder="Sin puntos" />)}
      </div>
      <button type="button" className="btn chico" disabled={consultando || !legajo.trim() || !dni.trim()} onClick={buscar}>
        {consultando ? 'Buscando…' : '🔎 Buscar mis datos'}
      </button>
      {consulta && aviso(consulta)}

      <hr style={{ border: 0, borderTop: '1px solid var(--borde, #e2e8f0)', margin: '14px 0' }} />

      {campo('Jerarquía',
        <select value={d.jerarquia} onChange={(e) => poner('jerarquia', e.target.value)}>
          <option value="">Elegí tu jerarquía…</option>
          {d.jerarquia && !jerarquias.includes(d.jerarquia) && <option>{d.jerarquia}</option>}
          {jerarquias.map((j) => <option key={j}>{j}</option>)}
        </select>)}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        {campo('Apellido', <input autoComplete="family-name" value={d.apellido} onChange={(e) => poner('apellido', e.target.value)} maxLength={80} />)}
        {campo('Nombre', <input autoComplete="given-name" value={d.nombre} onChange={(e) => poner('nombre', e.target.value)} maxLength={80} />)}
      </div>
      {campo('Dependencia donde prestás servicio actualmente',
        <>
          <input list={idDeps} value={d.dependencia} onChange={(e) => poner('dependencia', e.target.value)} placeholder="Escribí para buscar…" autoComplete="off" />
          <datalist id={idDeps}>{dependencias.map((n) => <option key={n} value={n} />)}</datalist>
        </>,
        d.dependencia && !depValida ? 'Elegí una de las opciones de la lista.' : 'Tu jefe de dependencia te verá en «Mi personal».')}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        {campo('WhatsApp (celular)', <input type="tel" inputMode="tel" autoComplete="tel" value={d.celular} onChange={(e) => poner('celular', e.target.value)} placeholder="3815123456" />,
          'Con código de área, sin 0 ni 15.')}
        {campo('Email', <input type="email" inputMode="email" autoComplete="email" value={d.email} onChange={(e) => poner('email', e.target.value)} placeholder="nombre@correo.com" />)}
      </div>

      {resultado && !resultado.ok && <p className="aviso error" role="alert">⛔ {resultado.mensaje}</p>}
      {faltan.length > 0 && (legajo || dni || d.apellido || d.nombre) && <p className="tenue" style={{ fontSize: 12.5 }}>Falta: {faltan.join(', ')}.</p>}
      <button className="btn primario" style={{ width: '100%', marginTop: 6 }} disabled={enviando || faltan.length > 0}>
        {enviando ? 'Enviando…' : '✍️ Confirmar inscripción'}
      </button>
      <p className="tenue" style={{ fontSize: 12, marginTop: 8 }}>Al confirmar, tus datos de contacto y dependencia quedan guardados o actualizados en el sistema.</p>
    </form>
  );
}
