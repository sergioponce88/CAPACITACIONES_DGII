'use client';

import { useActionState, useState } from 'react';
import { restablecerClave, type ResultadoClave } from './acciones';

/** Número para wa.me: 54 + 9 + área + número (acepta 381 4xx xxxx, 0381 15 4xx xxxx, +54 9 381…) */
function numeroWa(v: string) {
  let d = v.replace(/\D/g, '');
  if (!d) return '';
  if (d.startsWith('54')) return d.startsWith('549') ? d : `549${d.slice(2)}`;
  d = d.replace(/^0/, '');
  d = d.replace(/^(\d{2,4})15/, '$1');
  return `549${d}`;
}

/** Botón «Restablecer contraseña» por usuario: genera una clave temporal, la muestra una vez y ofrece enviarla por WhatsApp */
export function RestablecerClave({ id, legajo, nombre, whatsapp }: { id: string; legajo: string; nombre: string; whatsapp: string }) {
  const [res, accion, enviando] = useActionState<ResultadoClave, FormData>(restablecerClave, null);
  const [copiado, setCopiado] = useState(false);
  const url = typeof window !== 'undefined' ? window.location.origin : '';

  const texto = res?.clave
    ? `*Sistema de Capacitaciones D.G.I.I.*\n\n${nombre}: se restableció tu contraseña.\n\n🔗 Ingresá en: ${url}/login\n👤 Usuario (legajo): *${legajo}*\n🔑 Contraseña temporal: *${res.clave}*\n\nAl ingresar, el sistema te va a pedir que elijas una contraseña propia.`
    : '';
  const wa = numeroWa(whatsapp);

  const copiar = async () => {
    try { await navigator.clipboard.writeText(texto); setCopiado(true); setTimeout(() => setCopiado(false), 2000); } catch { setCopiado(false); }
  };

  return (
    <div style={{ padding: '4px 0 8px' }}>
      <form
        action={accion}
        onSubmit={(e) => { if (!window.confirm(`¿Restablecer la contraseña de ${nombre}? La contraseña actual dejará de funcionar.`)) e.preventDefault(); }}
      >
        <input type="hidden" name="id" value={id} />
        <button className="btn chico" disabled={enviando}>{enviando ? 'Generando…' : '🔑 Restablecer contraseña'}</button>
      </form>
      {res?.error && <div className="aviso error" role="alert" style={{ marginTop: 6 }}>⛔ {res.error}</div>}
      {res?.clave && (
        <div className="insc-fila tono-ok alta-creado" style={{ marginTop: 6 }}>
          <div style={{ flex: 1, minWidth: 220 }}>
            <b>Contraseña temporal:</b> <code className="clave">{res.clave}</code>
            <div className="tenue">Se muestra <b>solo ahora</b>. La persona deberá elegir una propia al ingresar.</div>
          </div>
          <div className="fila" style={{ flex: 'none' }}>
            {wa
              ? <a className="btn chico primario" href={`https://wa.me/${wa}?text=${encodeURIComponent(texto)}`} target="_blank" rel="noreferrer">📲 Enviar por WhatsApp</a>
              : <span className="tenue">Sin celular cargado</span>}
            <button type="button" className="btn chico" onClick={copiar}>{copiado ? '✔ Copiado' : '📋 Copiar mensaje'}</button>
          </div>
        </div>
      )}
    </div>
  );
}
