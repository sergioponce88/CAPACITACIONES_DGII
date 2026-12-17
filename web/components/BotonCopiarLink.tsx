'use client';

import { useState } from 'react';

/** Botón grande que copia un texto (por ejemplo el link directo del instructor) al portapapeles */
export function BotonCopiarLink({ texto, etiqueta = '🔗 Copiar link' }: { texto: string; etiqueta?: string }) {
  const [hecho, setHecho] = useState(false);
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(texto);
    } catch {
      // Navegadores sin portapapeles: se selecciona el texto en un campo temporal
      const t = document.createElement('textarea');
      t.value = texto; document.body.appendChild(t); t.select();
      try { document.execCommand('copy'); } catch { /* sin permiso */ }
      document.body.removeChild(t);
    }
    setHecho(true);
    setTimeout(() => setHecho(false), 2500);
  };
  return <button type="button" className="aula-btn azul" onClick={copiar}>{hecho ? '✅ Link copiado' : etiqueta}</button>;
}
