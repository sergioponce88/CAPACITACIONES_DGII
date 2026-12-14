import Link from 'next/link';

export default function PublicoLayout({ children }: { children: React.ReactNode }) {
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
        <nav>
          <Link href="/">📢 Cursos</Link>
          <Link href="/calendario">📅 Calendario</Link>
          <Link href="/mis-cursos">👤 Mis cursos</Link>
          <Link href="/gestion">🔐 Ingresar</Link>
        </nav>
      </header>
      {children}
    </div>
  );
}
