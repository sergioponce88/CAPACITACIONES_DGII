import Link from 'next/link';
import { FranjaCursante } from '@/components/FranjaCursante';
import { NavPublica } from '@/components/NavPublica';
import { sesion } from '@/lib/datos';

// Lee la sesión de gestión (cookie): el encabezado nunca debe quedar prerenderizado
export const dynamic = 'force-dynamic';

/** Sesión de gestión activa (personal de Escuela o D.G.I.I.). Para cualquier visitante sin sesión devuelve null. */
async function sesionGestion() {
  try {
    const s: any = await sesion();
    return s && (s.esGestion || s.mia) ? s : null;
  } catch {
    return null;
  }
}

export default async function PublicoLayout({ children }: { children: React.ReactNode }) {
  const s = await sesionGestion();
  // Bandeja del ciclo en preparación: de septiembre en adelante se arma el del año siguiente (se puede fijar con NEXT_PUBLIC_CICLO)
  const hoy = new Date();
  const ciclo = Number(process.env.NEXT_PUBLIC_CICLO) || (hoy.getMonth() >= 8 ? hoy.getFullYear() + 1 : hoy.getFullYear());
  const quien = s ? [s.grado, s.apellido].filter(Boolean).join(' ') : '';

  return (
    <div className="publico">
      <header className="publico-cab">
        <Link href="/" className="marca" style={{ padding: 0 }}>
          <img src="/logo.png" alt="Policía de Tucumán" className="escudo-img" />
          <div>
            <b>Capacitaciones</b>
            <small>D.G.I.I. · Policía de Tucumán</small>
          </div>
        </Link>
        <NavPublica />
      </header>

      {s ? (
        <div className="franja gestion" role="region" aria-label="Gestión">
          <span className="franja-txt">🔐 {quien && <b>{quien}</b>}{quien && ' · '}{s.mia || 'D.G.I.I.'}</span>
          <span className="franja-acciones">
            <Link href="/gestion" className="btn chico primario">Panel de Gestión</Link>
            <Link href="/gestion/propuestas" className="btn chico">Bandeja {ciclo}</Link>
            <Link href="/gestion/nueva" className="btn chico">＋ Cargar propuesta</Link>
          </span>
        </div>
      ) : (
        <FranjaCursante />
      )}

      {children}
    </div>
  );
}
