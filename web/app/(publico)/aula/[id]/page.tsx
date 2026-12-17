'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState, useTransition } from 'react';
import '@/components/aula.css';
import { borrarDniAula, guardarDniAula, leerDniAula } from '@/lib/aula';
import { NOTA_APROBACION } from '@/lib/catalogos';
import { abrirAula, marcarClase, type ModuloVista, rendirExamen, type RespuestaAula, type ResultadoExamen } from '../acciones';

type Datos = Exclude<RespuestaAula, { error: string }>;
const EXAMEN = -1;

/** Aula Virtual del cursante: clases en orden, progreso arriba, examen final y nota oficial al instante. Pensada para el celular. */
export default function AulaCursante() {
  const { id } = useParams<{ id: string }>();
  const [dni, setDni] = useState('');
  const [dniOk, setDniOk] = useState('');
  const [d, setD] = useState<Datos | null>(null);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [paso, setPaso] = useState<number>(0);
  const [resp, setResp] = useState<Record<string, number>>({});
  const [res, setRes] = useState<ResultadoExamen | null>(null);
  const [pend, run] = useTransition();

  const cargar = useCallback((dn: string, mantener = false) => run(async () => {
    const r = await abrirAula(id, dn);
    if ('error' in r) { setError(r.error); setD(null); return; }
    setError(''); setD(r); setDniOk(dn); guardarDniAula(dn);
    if (!mantener) { const k = r.modulos.findIndex((m) => !m.visto); setPaso(k >= 0 ? k : 0); }
  }), [id]);

  // Si venís de «Mis cursos», el DNI ya está en la pestaña y el aula abre directo
  useEffect(() => { const g = leerDniAula(); if (g) { setDni(g); cargar(g); } }, [cargar]);

  const salir = () => { borrarDniAula(); setD(null); setDni(''); setDniOk(''); setRes(null); setResp({}); setAviso(''); };

  const marcar = (m: ModuloVista) => run(async () => {
    const r = await marcarClase(id, dniOk, m.id, true);
    if (!r.ok) { setAviso(`⛔ ${r.mensaje}`); return; }
    setAviso('');
    setD((a) => (a ? { ...a, modulos: a.modulos.map((x) => (x.id === m.id ? { ...x, visto: true } : x)), hechos: a.modulos.filter((x) => x.visto || x.id === m.id).length } : a));
  });

  const enviar = () => {
    if (!d) return;
    if (!window.confirm('Una vez enviado el examen no vas a poder cambiar tus respuestas. ¿Lo enviás?')) return;
    run(async () => {
      const r = await rendirExamen(id, dniOk, resp);
      setRes(r);
      if (r.ok) { setResp({}); await cargarSilencioso(); }
    });
  };
  const cargarSilencioso = async () => {
    const r = await abrirAula(id, dniOk);
    if (!('error' in r)) setD(r);
  };

  // ── Pantalla de ingreso: pide el DNI (una sola vez) ──
  if (!d) {
    return (
      <div className="aula-wrap">
        <div className="cabecera"><div><h1>🎓 Aula Virtual</h1><p>Ingresá tu DNI para entrar a tu aula.</p></div></div>
        <form className="panel" onSubmit={(e) => { e.preventDefault(); setError(''); cargar(dni); }}>
          <div className="campo"><label>DNI</label>
            <input value={dni} onChange={(e) => setDni(e.target.value)} inputMode="numeric" autoComplete="off" required style={{ fontSize: 20 }} /></div>
          <button className="aula-btn azul ancho" disabled={pend}>{pend ? 'Entrando…' : 'Entrar al aula'}</button>
          {error && <div className="aviso error" role="alert" style={{ marginTop: 10 }}>{error}</div>}
        </form>
        <p><Link href="/mis-cursos" className="tenue">← Volver a Mis cursos</Link></p>
      </div>
    );
  }

  const total = d.modulos.length;
  const pct = total ? Math.round((d.hechos / total) * 100) : 0;
  const m = paso >= 0 ? d.modulos[paso] : null;
  const ex = d.examen;
  const todasContestadas = ex.preguntas.length > 0 && ex.preguntas.every((q) => resp[q.id] !== undefined);

  return (
    <div className="aula-wrap">
      <p style={{ margin: '4px 0' }}><Link href="/mis-cursos" className="tenue">← Mis cursos</Link>{' · '}<button type="button" className="tenue" style={{ background: 'none', border: 0, cursor: 'pointer', textDecoration: 'underline' }} onClick={salir}>Salir</button></p>
      <h1 style={{ margin: '4px 0' }}>{d.curso.nombre}</h1>
      <p className="tenue" style={{ margin: '0 0 8px' }}>{d.persona} · 🏫 {d.curso.escuela} · {d.curso.modalidad}</p>

      <div className="panel" style={{ padding: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
          <b>{total ? `Completaste ${d.hechos} de ${total} ${total === 1 ? 'clase' : 'clases'}` : 'Todavía no hay clases cargadas'}</b>
          <b>{pct}%</b>
        </div>
        <div className="aula-barra" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${pct}%` }} /></div>
      </div>

      <div className="aula-nav" role="tablist" aria-label="Clases y examen">
        {d.modulos.map((x, k) => (
          <button key={x.id} type="button" role="tab" aria-selected={paso === k} className={`${paso === k ? 'act' : ''} ${x.visto ? 'visto' : ''}`} onClick={() => { setPaso(k); setAviso(''); }}>
            {x.visto ? '✓ ' : ''}Clase {k + 1}
          </button>
        ))}
        <button type="button" role="tab" aria-selected={paso === EXAMEN} className={paso === EXAMEN ? 'act' : ''} onClick={() => { setPaso(EXAMEN); setAviso(''); }}>
          📝 Examen final
        </button>
      </div>

      {aviso && <div className="aviso error" role="alert">{aviso}</div>}

      {/* ── Una clase ── */}
      {m && (
        <div className="panel">
          <div className="tenue">Clase {paso + 1} de {total}</div>
          <h2 style={{ margin: '2px 0 8px' }}>{m.titulo}</h2>
          {m.descripcion && <p style={{ whiteSpace: 'pre-wrap', fontSize: 16 }}>{m.descripcion}</p>}
          {m.video && <div className="aula-video"><iframe key={m.id} src={m.video.src} title={`Video: ${m.titulo}`} loading="lazy" allowFullScreen /></div>}
          {m.video && m.videoOriginal && <p className="tenue" style={{ margin: '6px 0' }}>¿No carga el video? <a href={m.videoOriginal} target="_blank" rel="noreferrer">Abrilo en otra pestaña</a>.</p>}
          {!m.video && !m.material && !m.descripcion && <p className="tenue">Esta clase todavía no tiene contenido.</p>}
          {m.material && (
            <div style={{ display: 'grid', gap: 8, margin: '10px 0' }}>
              <a className="aula-btn azul ancho" href={m.material.descargar} target="_blank" rel="noreferrer">⬇️ Descargar material (PDF)</a>
              <a className="aula-btn ancho" href={m.material.ver} target="_blank" rel="noreferrer">👁️ Ver el material en pantalla</a>
            </div>
          )}
          {m.visto
            ? <div className="aula-btn ancho" style={{ borderColor: '#16a34a', color: '#15803d' }}>✓ Clase vista</div>
            : <button type="button" className="aula-btn verde ancho" disabled={pend} onClick={() => marcar(m)}>{pend ? 'Guardando…' : '✓ Marcar clase como vista'}</button>}
          <div className="aula-pie">
            <button type="button" className="aula-btn" disabled={paso === 0} onClick={() => setPaso(paso - 1)}>← Clase anterior</button>
            <button type="button" className="aula-btn azul" onClick={() => setPaso(paso < total - 1 ? paso + 1 : EXAMEN)}>{paso < total - 1 ? 'Siguiente clase →' : '📝 Ir al examen final'}</button>
          </div>
        </div>
      )}

      {/* ── Examen final ── */}
      {paso === EXAMEN && (
        <div className="panel">
          <h2 style={{ margin: '0 0 6px' }}>📝 Examen final</h2>
          <p className="tenue" style={{ marginTop: 0 }}>Escala de 1 a 10. Se aprueba con {NOTA_APROBACION} o más.</p>

          {ex.nota != null && (
            <div className={`aula-resultado ${ex.aprobado ? 'ok' : 'mal'}`} role="status">
              <div className="tenue">Tu nota oficial</div>
              <div className="nota">{ex.nota}</div>
              <div style={{ fontSize: 20, fontWeight: 800, marginTop: 6 }}>{ex.aprobado ? '✅ Aprobado' : '❌ Desaprobado'}</div>
              {res?.ok && res.total != null && <div className="tenue" style={{ marginTop: 4 }}>{res.aciertos} respuestas correctas de {res.total}</div>}
              {res?.mensaje && <p style={{ margin: '8px 0 0', fontWeight: 600 }}>{res.mensaje}</p>}
            </div>
          )}
          {res && !res.ok && <div className="aviso error" role="alert">{res.mensaje}</div>}

          {!ex.puedeRendir && ex.motivo && ex.nota == null && <div className="aviso" role="status">{ex.motivo}</div>}
          {!ex.puedeRendir && ex.nota != null && !ex.aprobado && <p className="tenue">{ex.motivo}</p>}
          {ex.recuperatorio && ex.puedeRendir && ex.nota != null && <div className="aviso" role="status">🔁 La Escuela te habilitó un recuperatorio: podés volver a rendir.</div>}

          {ex.puedeRendir && (
            <>
              {d.hechos < total && <div className="aviso" role="status">Te faltan {total - d.hechos} {total - d.hechos === 1 ? 'clase' : 'clases'} por marcar como {total - d.hechos === 1 ? 'vista' : 'vistas'}. Podés rendir igual.</div>}
              {ex.preguntas.map((q, k) => (
                <fieldset key={q.id} className="aula-pregunta" style={{ margin: '10px 0' }}>
                  <legend style={{ fontWeight: 700, padding: '0 4px' }}>{k + 1}. {q.pregunta}</legend>
                  {q.opciones.map((o, j) => (
                    <label key={j} className={`aula-opcion ${resp[q.id] === j ? 'elegida' : ''}`}>
                      <input type="radio" name={`q_${q.id}`} checked={resp[q.id] === j} onChange={() => setResp((a) => ({ ...a, [q.id]: j }))} />
                      <span>{o}</span>
                    </label>
                  ))}
                </fieldset>
              ))}
              <button type="button" className="aula-btn verde ancho" disabled={pend || !todasContestadas} onClick={enviar}>{pend ? 'Enviando…' : '📨 Enviar examen'}</button>
              {!todasContestadas && <p className="tenue" style={{ textAlign: 'center' }}>Contestá todas las preguntas para poder enviar.</p>}
            </>
          )}
        </div>
      )}

      {!total && paso !== EXAMEN && <div className="panel vacio">El instructor todavía no cargó las clases. Volvé más tarde.</div>}
    </div>
  );
}
