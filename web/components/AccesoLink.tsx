'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import type { ResAcceso } from '@/app/(publico)/carga/[token]/acciones';

type Props = {
  destino: string;
  grados: string[];
  acreditar: (datos: Record<string, string>) => Promise<ResAcceso>;
  ingresar: (legajo: string, clave: string) => Promise<ResAcceso>;
};

const VACIO = { legajo: '', dni: '', grado: '', apellido: '', nombre: '', whatsapp: '', email: '', clave: '' };

/** Acreditación en el link de carga: «Soy nuevo / Acreditarme» o «Ya tengo usuario» */
export function AccesoLink({ destino, grados, acreditar, ingresar }: Props) {
  const router = useRouter();
  const [modo, setModo] = useState<'nuevo' | 'ingreso'>('nuevo');
  const [f, setF] = useState(VACIO);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [mirar, setMirar] = useState(false);
  const [pendiente, empezar] = useTransition();
  const poner = (k: keyof typeof VACIO) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));

  const cambiar = (m: 'nuevo' | 'ingreso') => { setModo(m); setError(''); setAviso(''); };
  const enviar = (e: React.FormEvent) => {
    e.preventDefault();
    setError(''); setAviso('');
    empezar(async () => {
      const r = modo === 'nuevo' ? await acreditar(f) : await ingresar(f.legajo, f.clave);
      if (!r.ok) { setError(r.error ?? 'No se pudo completar.'); return; }
      if (r.aviso) { setAviso(r.aviso); setModo('ingreso'); setF((x) => ({ ...VACIO, legajo: x.legajo })); return; }
      router.refresh();
    });
  };

  return (
    <div className="panel">
      <div className="sub-titulo">Acreditación · {destino}</div>
      <p className="tenue">Para cargar propuestas tenés que acreditarte. Se valida tu legajo y DNI contra el personal en actividad.</p>
      <div className="pestanas">
        <button type="button" className={modo === 'nuevo' ? 'activa' : ''} onClick={() => cambiar('nuevo')}>🆕 Soy nuevo / Acreditarme</button>
        <button type="button" className={modo === 'ingreso' ? 'activa' : ''} onClick={() => cambiar('ingreso')}>🔑 Ya tengo usuario</button>
      </div>
      {error && <div className="aviso error">{error}</div>}
      {aviso && <div className="aviso ok">{aviso}</div>}

      <form onSubmit={enviar}>
        <div className="fila">
          <div className="campo"><label>Legajo *</label>
            <input value={f.legajo} onChange={poner('legajo')} inputMode="numeric" autoComplete="username" required maxLength={20} /></div>
          {modo === 'nuevo' && (
            <div className="campo"><label>DNI * <span className="tenue">(sin puntos)</span></label>
              <input value={f.dni} onChange={poner('dni')} inputMode="numeric" autoComplete="off" required maxLength={12} /></div>
          )}
        </div>

        {modo === 'nuevo' && (
          <>
            <div className="fila">
              <div className="campo"><label>Jerarquía *</label>
                <select value={f.grado} onChange={poner('grado')} required>
                  <option value="">Elegí…</option>
                  {grados.map((g) => <option key={g}>{g}</option>)}
                </select></div>
              <div className="campo"><label>Apellido *</label><input value={f.apellido} onChange={poner('apellido')} required maxLength={100} autoComplete="family-name" /></div>
              <div className="campo"><label>Nombre *</label><input value={f.nombre} onChange={poner('nombre')} required maxLength={100} autoComplete="given-name" /></div>
            </div>
            <div className="fila">
              <div className="campo"><label>WhatsApp *</label>
                <input value={f.whatsapp} onChange={poner('whatsapp')} inputMode="tel" required placeholder="Ej.: 3815123456" maxLength={30} autoComplete="tel" /></div>
              <div className="campo"><label>Email *</label>
                <input value={f.email} onChange={poner('email')} type="email" required maxLength={200} autoComplete="email" /></div>
            </div>
          </>
        )}

        <div className="fila">
          <div className="campo"><label>Contraseña * {modo === 'nuevo' && <span className="tenue">(mínimo 8 caracteres)</span>}</label>
            <input value={f.clave} onChange={poner('clave')} type={mirar ? 'text' : 'password'} required minLength={modo === 'nuevo' ? 8 : 1}
              autoComplete={modo === 'nuevo' ? 'new-password' : 'current-password'} /></div>
          <label className="tenue" style={{ alignSelf: 'end', flex: 'none', paddingBottom: 10 }}>
            <input type="checkbox" checked={mirar} onChange={(e) => setMirar(e.target.checked)} /> Mostrar
          </label>
        </div>

        {modo === 'nuevo' && <p className="tenue">Tu usuario queda vinculado a {destino} y a este link. Con él ingresás después con tu legajo y contraseña.</p>}
        <button className="btn primario" disabled={pendiente}>
          {pendiente ? 'Procesando…' : modo === 'nuevo' ? 'Acreditarme y continuar' : 'Ingresar y continuar'}
        </button>
      </form>
    </div>
  );
}
