'use client';

import { useEffect, useState } from 'react';

type Paso = { ico: string; titulo: string; texto: string };

/** Guía de bienvenida para el primer ingreso. Se muestra una vez por navegador y se puede reabrir con «Ver guía». */
export function Bienvenida({ pasos, clave }: { pasos: Paso[]; clave: string }) {
  const [abierta, setAbierta] = useState(false);
  const [i, setI] = useState(0);

  useEffect(() => {
    try { if (!localStorage.getItem(clave)) setAbierta(true); } catch { setAbierta(false); }
  }, [clave]);

  const cerrar = () => {
    try { localStorage.setItem(clave, '1'); } catch { /* sin almacenamiento: se muestra de nuevo la próxima vez */ }
    setAbierta(false);
    setI(0);
  };

  if (!abierta) {
    return (
      <button type="button" className="btn chico" onClick={() => setAbierta(true)} style={{ marginBottom: 10 }}>
        🧭 Ver guía de inicio
      </button>
    );
  }

  const p = pasos[i];
  const ultimo = i === pasos.length - 1;
  return (
    <div className="panel tono-celeste bienvenida" role="dialog" aria-label="Guía de bienvenida">
      <div className="sub-titulo">👋 Bienvenido al Sistema de Capacitaciones · paso {i + 1} de {pasos.length}</div>
      <div className="bienvenida-cuerpo">
        <span className="bienvenida-ico" aria-hidden>{p.ico}</span>
        <div><h3 style={{ margin: '0 0 4px' }}>{p.titulo}</h3><p style={{ margin: 0 }}>{p.texto}</p></div>
      </div>
      <div className="bienvenida-puntos" aria-hidden>
        {pasos.map((_, k) => <i key={k} className={k === i ? 'on' : k < i ? 'hecho' : ''} />)}
      </div>
      <div className="fila" style={{ marginTop: 10 }}>
        <button type="button" className="btn chico" onClick={cerrar}>Saltar guía</button>
        {i > 0 && <button type="button" className="btn chico" onClick={() => setI(i - 1)}>← Anterior</button>}
        <button type="button" className="btn chico primario" onClick={() => (ultimo ? cerrar() : setI(i + 1))}>{ultimo ? '¡Entendido!' : 'Siguiente →'}</button>
      </div>
    </div>
  );
}
