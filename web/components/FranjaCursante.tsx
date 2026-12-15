'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

const CLAVE = 'cz_ultima_consulta';
const VIGENCIA_MS = 4 * 60 * 60 * 1000; // 4 horas: en computadoras compartidas no queda el nombre de nadie por mucho tiempo

/** Se llama al consultar «Mis cursos» con éxito. Guarda SOLO el nombre para saludar (nunca DNI ni legajo). */
export function recordarConsulta(nombre: string) {
  try { localStorage.setItem(CLAVE, JSON.stringify({ n: nombre, t: Date.now() })); } catch { /* sin almacenamiento: no pasa nada */ }
}

/** Franja contextual para el público: acceso amigable a «Mis cursos» o, si consultó hace poco, su nombre y un botón directo */
export function FranjaCursante() {
  const ruta = usePathname() ?? '/';
  const [nombre, setNombre] = useState<string | null>(null);

  useEffect(() => {
    try {
      const g = JSON.parse(localStorage.getItem(CLAVE) ?? 'null') as { n?: string; t?: number } | null;
      if (g?.n && g.t && Date.now() - g.t < VIGENCIA_MS) setNombre(g.n);
      else if (g) localStorage.removeItem(CLAVE);
    } catch { /* ignorar */ }
  }, [ruta]);

  if (ruta.startsWith('/mis-cursos')) return null; // ya está ahí

  const olvidar = () => { try { localStorage.removeItem(CLAVE); } catch { /* ignorar */ } setNombre(null); };

  return (
    <div className="franja" role="region" aria-label="Acceso rápido">
      {nombre ? (
        <>
          <span className="franja-txt">👋 <b>{nombre}</b></span>
          <span className="franja-acciones">
            <Link href="/mis-cursos" className="btn chico primario">Ver mis cursos →</Link>
            <button type="button" className="btn chico" onClick={olvidar} title="Dejar de mostrar mi nombre en este equipo">No soy yo</button>
          </span>
        </>
      ) : (
        <>
          <span className="franja-txt">🪪 Consultá tus inscripciones o anotate rápido con tu DNI.</span>
          <span className="franja-acciones"><Link href="/mis-cursos" className="btn chico primario">Mis cursos →</Link></span>
        </>
      )}
    </div>
  );
}
