import { sesion } from '@/lib/datos';
import { cambiarClave } from './actions';

export const dynamic = 'force-dynamic';

export default async function CambiarClave({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const s = await sesion();
  const { error } = await searchParams;
  return (
    <main className="login">
      <div className="panel">
        <div className="marca" style={{ paddingBottom: 18 }}>
          <img src="/logo.png" alt="Policía de Tucumán" className="escudo-img" />
          <div><b>Capacitaciones</b><small>D.G.I.I. · Policía de Tucumán</small></div>
        </div>
        <h1 style={{ fontSize: '1.25rem', margin: '0 0 6px' }}>🔐 Elegí tu contraseña</h1>
        <p className="tenue">
          {s.grado} {s.apellido}: ingresaste con una contraseña temporal. Por seguridad, creá una propia que solo conozcas vos.
        </p>
        {error && <div className="aviso error" role="alert">{error}</div>}
        <form action={cambiarClave}>
          <div className="campo"><label htmlFor="nueva">Contraseña nueva (mínimo 8, con letras y números)</label>
            <input id="nueva" name="nueva" type="password" autoComplete="new-password" minLength={8} required autoFocus /></div>
          <div className="campo"><label htmlFor="repetida">Repetila</label>
            <input id="repetida" name="repetida" type="password" autoComplete="new-password" minLength={8} required /></div>
          <button className="btn primario" style={{ width: '100%', marginTop: 6 }}>Guardar y entrar</button>
        </form>
      </div>
    </main>
  );
}
