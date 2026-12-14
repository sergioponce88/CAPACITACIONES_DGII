'use client';

import { useState } from 'react';

/** Cambia entre tema oscuro y claro (se recuerda en este navegador) */
export function Tema({ inicial }: { inicial: 'oscuro' | 'claro' }) {
  const [tema, setTema] = useState(inicial);
  const poner = (t: 'oscuro' | 'claro') => {
    setTema(t);
    document.documentElement.dataset.tema = t;
    document.cookie = `tema=${t}; path=/; max-age=31536000; samesite=lax`;
  };
  return (
    <div className="tema">
      <button type="button" className={`btn chico ${tema === 'oscuro' ? 'primario' : ''}`} onClick={() => poner('oscuro')}>🌙 Oscuro</button>
      <button type="button" className={`btn chico ${tema === 'claro' ? 'primario' : ''}`} onClick={() => poner('claro')}>☀️ Claro</button>
    </div>
  );
}
