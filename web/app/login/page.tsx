import Link from 'next/link';
import { ingresar } from './actions';

export default async function Login({ searchParams }: { searchParams: Promise<{ error?: string; volver?: string }> }) {
  const { error, volver } = await searchParams;
  return (
    <main className="login">
      <div className="panel">
        <div className="marca" style={{ paddingBottom: 22 }}>
          <img src="/logo.png" alt="Policía de Tucumán" className="escudo-img" />
          <div><b>Capacitaciones</b><small>D.G.I.I. · Policía de Tucumán</small></div>
        </div>
        {error && <div className="aviso error">{error}</div>}
        <form action={ingresar}>
          <input type="hidden" name="volver" value={volver ?? '/gestion'} />
          <div className="campo"><label htmlFor="legajo">Legajo o email</label>
            <input id="legajo" name="legajo" autoComplete="username" autoCapitalize="none" required autoFocus /></div>
          <div className="campo"><label htmlFor="clave">Contraseña</label>
            <input id="clave" name="clave" type="password" autoComplete="current-password" required /></div>
          <button className="btn primario" style={{ width: '100%', marginTop: 6 }}>Ingresar</button>
        </form>
        <p className="tenue" style={{ marginTop: 14 }}>
          Ingreso para escuelas, unidades, dependencias y D.G.I.I. Para inscribirte a un curso no necesitás usuario: <Link href="/" style={{ color: 'var(--acento)' }}>ir a los cursos disponibles</Link>.
        </p>
      </div>
    </main>
  );
}
