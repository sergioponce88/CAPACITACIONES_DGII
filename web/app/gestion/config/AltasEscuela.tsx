'use client';

import { useActionState, useState } from 'react';
import { altaResponsables, type Creado, type ResultadoAlta } from './acciones';

type Dep = { id: number; nombre: string; sigla: string | null; tipo: string };

const FILAS = 6;

/** Número para wa.me: 54 + 9 + área + número (acepta 381 4xx xxxx, 0381 15 4xx xxxx, +54 9 381…) */
function numeroWa(v: string) {
  let d = v.replace(/\D/g, '');
  if (!d) return '';
  if (d.startsWith('54')) return d.startsWith('549') ? d : `549${d.slice(2)}`;
  d = d.replace(/^0/, '');
  d = d.replace(/^(\d{2,4})15/, '$1');
  return `549${d}`;
}

function mensaje(c: Creado, url: string) {
  return (
    `*Sistema de Capacitaciones D.G.I.I.*\n\n${c.grado} ${c.apellido}: ya tenés tu usuario como *${c.funcion}* de ${c.escuela}.\n\n` +
    `🔗 Ingresá en: ${url}/login\n👤 Usuario (legajo): *${c.legajo}*\n🔑 Contraseña temporal: *${c.clave}*\n\n` +
    'La primera vez el sistema te va a pedir que elijas una contraseña propia. Desde el sistema vas a cargar las propuestas de cursos de tu escuela.'
  );
}

export function AltasEscuela({ deps, grados }: { deps: Dep[]; grados: string[] }) {
  const [res, accion, enviando] = useActionState<ResultadoAlta, FormData>(altaResponsables, null);
  const [copiado, setCopiado] = useState('');
  const url = typeof window !== 'undefined' ? window.location.origin : '';

  const copiar = async (clave: string, texto: string) => {
    try { await navigator.clipboard.writeText(texto); setCopiado(clave); setTimeout(() => setCopiado(''), 2000); } catch { setCopiado('error'); }
  };

  return (
    <>
      <form action={accion} className="panel tono-celeste altas">
        <div className="sub-titulo">👥 Alta rápida de responsables y técnicos</div>
        <p className="tenue">
          Elegí la escuela y completá los datos que te mandaron. El legajo se busca solo en el padrón por DNI. Se crea un usuario por persona con una
          contraseña temporal que podés enviar por WhatsApp desde acá mismo. Hasta {FILAS} personas por vez.
        </p>
        <div className="campo">
          <label htmlFor="alta-dep">Escuela, Instituto o Unidad *</label>
          <select id="alta-dep" name="dependencia" required defaultValue="">
            <option value="" disabled>Elegí…</option>
            {deps.map((d) => <option key={d.id} value={d.id}>{d.sigla && d.sigla !== d.nombre ? `${d.sigla} · ${d.nombre}` : d.nombre}</option>)}
          </select>
        </div>

        <div className="altas-filas">
          {Array.from({ length: FILAS }, (_, i) => (
            <fieldset key={i} className={`alta-fila ${i === 0 ? 'tono-violeta' : 'tono-azul'}`}>
              <legend>{i === 0 ? '⭐ Responsable del Área de Capacitaciones' : `🛠️ Técnico ${i}`}</legend>
              <input type="hidden" name={`funcion_${i}`} value={i === 0 ? 'Responsable' : 'Tecnico'} />
              <div className="alta-grid">
                <div className="campo"><label htmlFor={`g${i}`}>Jerarquía</label>
                  <select id={`g${i}`} name={`grado_${i}`} defaultValue=""><option value="">—</option>{grados.map((g) => <option key={g} value={g}>{g}</option>)}</select></div>
                <div className="campo"><label htmlFor={`a${i}`}>Apellido</label><input id={`a${i}`} name={`apellido_${i}`} autoComplete="off" /></div>
                <div className="campo"><label htmlFor={`n${i}`}>Nombre</label><input id={`n${i}`} name={`nombre_${i}`} autoComplete="off" /></div>
                <div className="campo"><label htmlFor={`d${i}`}>DNI</label><input id={`d${i}`} name={`dni_${i}`} inputMode="numeric" autoComplete="off" placeholder="Sin puntos" /></div>
                <div className="campo"><label htmlFor={`c${i}`}>Celular (WhatsApp)</label><input id={`c${i}`} name={`celular_${i}`} inputMode="tel" autoComplete="off" placeholder="381 4123456" /></div>
                <div className="campo"><label htmlFor={`e${i}`}>Correo</label><input id={`e${i}`} name={`email_${i}`} type="email" autoComplete="off" /></div>
              </div>
            </fieldset>
          ))}
        </div>
        <button className="btn primario" disabled={enviando}>{enviando ? 'Creando usuarios…' : '✅ Crear usuarios'}</button>
      </form>

      {res?.error && <div className="aviso error" role="alert">⛔ {res.error}</div>}

      {!!res?.fallas?.length && (
        <div className="aviso error" role="alert">
          <b>No se pudieron crear:</b>
          {res.fallas.map((f) => <div key={f}>• {f}</div>)}
        </div>
      )}

      {!!res?.creados?.length && (
        <div className="panel tono-ok">
          <div className="sub-titulo">🎉 Usuarios creados ({res.creados.length})</div>
          <p className="tenue">Las contraseñas se muestran <b>solo ahora</b>. Enviá cada una y pedile a la persona que la guarde.</p>
          {res.creados.map((c) => {
            const texto = mensaje(c, url);
            const wa = numeroWa(c.whatsapp);
            return (
              <div key={c.legajo} className="insc-fila tono-ok alta-creado">
                <div style={{ flex: 1, minWidth: 220 }}>
                  <b>{c.etiqueta}</b> <span className="etiqueta violeta">{c.funcion}</span>
                  <div className="tenue">Legajo: <b>{c.legajo}</b> · Contraseña temporal: <code className="clave">{c.clave}</code></div>
                </div>
                <div className="fila" style={{ flex: 'none' }}>
                  {wa
                    ? <a className="btn chico primario" href={`https://wa.me/${wa}?text=${encodeURIComponent(texto)}`} target="_blank" rel="noreferrer">📲 Enviar por WhatsApp</a>
                    : <span className="tenue">Sin celular</span>}
                  <button type="button" className="btn chico" onClick={() => copiar(c.legajo, texto)}>{copiado === c.legajo ? '✔ Copiado' : '📋 Copiar mensaje'}</button>
                </div>
              </div>
            );
          })}
          <button type="button" className="btn" style={{ marginTop: 8 }} onClick={() => copiar('todo', res.creados!.map((c) => `${c.etiqueta} · ${c.escuela}\nLegajo: ${c.legajo} · Contraseña: ${c.clave}`).join('\n\n'))}>
            {copiado === 'todo' ? '✔ Copiado' : '📋 Copiar todas las credenciales'}
          </button>
        </div>
      )}
    </>
  );
}
