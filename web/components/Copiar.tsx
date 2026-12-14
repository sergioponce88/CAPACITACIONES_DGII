'use client';

import { useState } from 'react';

/** Botón que copia un texto al portapapeles (difusión por WhatsApp, links de carga) */
export function Copiar({ texto, etiqueta = 'Copiar texto' }: { texto: string; etiqueta?: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button type="button" className="btn chico" style={{ flex: 'none' }}
      onClick={async () => { await navigator.clipboard.writeText(texto); setOk(true); setTimeout(() => setOk(false), 2000); }}>
      {ok ? '✓ Copiado' : `📋 ${etiqueta}`}
    </button>
  );
}
