'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

/** Barra superior compacta para celular (< 768 px): el menú lateral pasa a un desplegable y el contenido usa todo el ancho */
export function MenuMovil({ titulo, pendientes = 0, children }: { titulo: string; pendientes?: number; children: React.ReactNode }) {
  const [abierto, setAbierto] = useState(false);
  const ruta = usePathname();

  useEffect(() => { setAbierto(false); }, [ruta]);
  useEffect(() => {
    if (!abierto) return;
    const alTeclear = (e: KeyboardEvent) => { if (e.key === 'Escape') setAbierto(false); };
    document.addEventListener('keydown', alTeclear);
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', alTeclear); document.body.style.overflow = ''; };
  }, [abierto]);

  return (
    <header className="barra-superior">
      <div className="barra-superior-fila">
        <img src="/logo.png" alt="" className="barra-superior-logo" />
        <b className="barra-superior-titulo">{titulo}</b>
        <button type="button" className="barra-superior-boton" aria-expanded={abierto} aria-controls="menu-movil-panel" onClick={() => setAbierto(!abierto)}>
          <span aria-hidden="true">{abierto ? '✕' : '☰'}</span> {abierto ? 'Cerrar' : 'Menú'}
          {!abierto && pendientes > 0 && <span className="globo">{pendientes}</span>}
        </button>
      </div>
      {abierto && (
        <>
          <div className="menu-movil-velo" onClick={() => setAbierto(false)} />
          <div id="menu-movil-panel" className="menu-movil-panel" onClick={(e) => { if ((e.target as HTMLElement).closest('a')) setAbierto(false); }}>
            {children}
          </div>
        </>
      )}
    </header>
  );
}
