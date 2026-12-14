'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import type { ResAcceso, ResConsulta } from '@/app/(publico)/carga/[token]/acciones';

type Props = {
  destino: string;
  grados: string[];
  acreditar: (datos: Record<string, string>) => Promise<ResAcceso>;
  ingresar: (legajo: string, clave: string) => Promise<ResAcceso>;
  /** Revisa legajo + DNI en «personal» para autocompletar. Si no se pasa, la acreditación sigue funcionando sin autocompletar. */
  consultar?: (legajo: string, dni: string) => Promise<ResConsulta>;
};

const VACIO = { legajo: '', dni: '', grado: '', apellido: '', nombre: '', whatsapp: '', email: '', clave: '' };
type Datos = typeof VACIO;
const PASOS_NUEVO = ['Tu legajo y DNI', 'Quién sos', 'Contacto y contraseña'];

function Campo({ etiqueta, ayuda, ejemplo, children }: { etiqueta: string; ayuda?: string; ejemplo?: string; children: React.ReactNode }) {
  return (
    <div className="g-campo">
      <label>{etiqueta}</label>
      {children}
      {ayuda && <p className="g-ayuda">{ayuda}</p>}
      {ejemplo && <p className="g-ejemplo">Ej.: {ejemplo}</p>}
    </div>
  );
}

/** Acreditación en el link de carga, paso a paso: «Soy nuevo / Acreditarme» o «Ya tengo usuario» */
export function AccesoLink({ destino, grados, acreditar, ingresar, consultar }: Props) {
  const router = useRouter();
  const [modo, setModo] = useState<'nuevo' | 'ingreso'>('nuevo');
  const [paso, setPaso] = useState(0);
  const [f, setF] = useState<Datos>(VACIO);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [nota, setNota] = useState('');
  const [mirar, setMirar] = useState(false);
  const [pendiente, empezar] = useTransition();
  const listo = useRef(false);
  const poner = (k: keyof Datos) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));

  // Borrador local: se guarda lo que no es secreto (nunca el DNI ni la contraseña)
  const llave = () => `capdgii:acceso:${window.location.pathname}`;
  useEffect(() => {
    try {
      const g = JSON.parse(localStorage.getItem(llave()) ?? 'null');
      if (g?.f) setF((x) => ({ ...x, legajo: g.f.legajo ?? '', grado: g.f.grado ?? '', apellido: g.f.apellido ?? '', nombre: g.f.nombre ?? '', whatsapp: g.f.whatsapp ?? '', email: g.f.email ?? '' }));
      if (g?.modo === 'ingreso' || g?.modo === 'nuevo') setModo(g.modo);
    } catch { /* sin almacenamiento: sigue sin borrador */ }
    listo.current = true;
  }, []);
  useEffect(() => {
    if (!listo.current) return;
    try {
      const { dni, clave: _c, ...seguro } = f;
      localStorage.setItem(llave(), JSON.stringify({ f: seguro, modo }));
    } catch { /* ignorar */ }
  }, [f, modo]);

  const cambiar = (m: 'nuevo' | 'ingreso') => { setModo(m); setPaso(0); setError(''); setAviso(''); setNota(''); };

  const faltan = (n: number): string => {
    if (n === 0) return !f.legajo.trim() ? 'Escribí tu legajo.' : !/^\d{6,9}$/.test(f.dni.replace(/\D/g, '')) ? 'Escribí tu DNI (solo números).' : '';
    if (n === 1) return !f.grado ? 'Elegí tu jerarquía.' : f.apellido.trim().length < 2 ? 'Escribí tu apellido.' : f.nombre.trim().length < 2 ? 'Escribí tu nombre.' : '';
    if (f.whatsapp.replace(/\D/g, '').length < 8) return 'Escribí tu WhatsApp.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email)) return 'Escribí un email válido.';
    return f.clave.length < 8 ? 'La contraseña necesita al menos 8 caracteres.' : '';
  };

  const total = modo === 'nuevo' ? PASOS_NUEVO.length : 1;
  const falta = modo === 'nuevo' ? faltan(paso) : (!f.legajo.trim() ? 'Escribí tu legajo.' : !f.clave ? 'Escribí tu contraseña.' : '');
  const ultimo = paso === total - 1;

  const limpiarBorrador = () => { try { localStorage.removeItem(llave()); } catch { /* ignorar */ } };

  const siguiente = () => {
    setError(''); setNota('');
    if (paso === 0) {
      const f0 = { ...f, dni: f.dni.replace(/\D/g, '') };
      if (!consultar) { setPaso(1); return; }
      empezar(async () => {
        const r = await consultar(f0.legajo, f0.dni);
        if (!r.ok) { setError(r.error ?? 'No se pudo verificar.'); return; }
        if (r.conUsuario) { setModo('ingreso'); setPaso(0); setAviso('Ese legajo ya tiene usuario. Ingresá con tu contraseña.'); return; }
        if (r.encontrado) {
          setF((x) => ({
            ...x, dni: f0.dni,
            grado: grados.includes(r.grado ?? '') ? (r.grado as string) : x.grado,
            apellido: r.apellido?.toUpperCase() || x.apellido, nombre: r.nombre || x.nombre,
            email: r.email || x.email, whatsapp: r.whatsapp || x.whatsapp,
          }));
          setNota('Te encontramos en la base de personal. Revisá que tus datos estén bien.');
        } else {
          setNota('Todavía no figurás en la base: completá tus datos y quedarás registrado/a al acreditarte.');
        }
        setPaso(1);
      });
      return;
    }
    setPaso((p) => p + 1);
  };

  const enviar = (e: React.FormEvent) => {
    e.preventDefault();
    // Enter en un paso intermedio avanza; nunca envía la acreditación antes del último paso
    if (paso < total - 1) { if (!faltan(paso)) siguiente(); return; }
    if (falta) return;
    setError(''); setAviso('');
    empezar(async () => {
      const r = modo === 'nuevo' ? await acreditar({ ...f, dni: f.dni.replace(/\D/g, '') }) : await ingresar(f.legajo, f.clave);
      if (!r.ok) { setError(r.error ?? 'No se pudo completar.'); return; }
      limpiarBorrador();
      if (r.aviso) { setAviso(r.aviso); setModo('ingreso'); setPaso(0); setF((x) => ({ ...VACIO, legajo: x.legajo })); return; }
      router.refresh();
    });
  };


  return (
    <div className="guia">
      <div className="g-tarjeta">
        <div className="g-sobre">Acreditación · {destino}</div>
        <h2 className="g-titulo">¿Cómo querés ingresar?</h2>
        <div className="g-elegir">
          <button type="button" className={`g-op ${modo === 'nuevo' ? 'activa' : ''}`} onClick={() => cambiar('nuevo')}>
            <span className="g-ico">🆕</span><b>Soy nuevo / Acreditarme</b><small>Primera vez con este link</small>
          </button>
          <button type="button" className={`g-op ${modo === 'ingreso' ? 'activa' : ''}`} onClick={() => cambiar('ingreso')}>
            <span className="g-ico">🔑</span><b>Ya tengo usuario</b><small>Ingreso con legajo y contraseña</small>
          </button>
        </div>
      </div>

      <form className="g-tarjeta" onSubmit={enviar}>
        {modo === 'nuevo' && (
          <div className="g-progreso" aria-label={`Paso ${paso + 1} de ${total}`}>
            <div className="g-progreso-txt"><b>Paso {paso + 1} de {total}</b><span>{PASOS_NUEVO[paso]}</span></div>
            <div className="g-barra"><i style={{ width: `${((paso + 1) / total) * 100}%` }} /></div>
          </div>
        )}

        {error && <div className="g-alerta rojo">⛔ {error}</div>}
        {aviso && <div className="g-alerta ok">✅ {aviso}</div>}
        {nota && <div className="g-alerta info">ℹ️ {nota}</div>}

        {modo === 'ingreso' && (
          <>
            <Campo etiqueta="Legajo" ayuda="El mismo número con el que te acreditaste." ejemplo="12345">
              <input value={f.legajo} onChange={poner('legajo')} inputMode="numeric" autoComplete="username" maxLength={20} />
            </Campo>
            <Campo etiqueta="Contraseña">
              <input value={f.clave} onChange={poner('clave')} type={mirar ? 'text' : 'password'} autoComplete="current-password" />
            </Campo>
            <label className="g-check"><input type="checkbox" checked={mirar} onChange={(e) => setMirar(e.target.checked)} /> Mostrar contraseña</label>
          </>
        )}

        {modo === 'nuevo' && paso === 0 && (
          <>
            <p className="g-intro">Con tu legajo y DNI buscamos tus datos para que no tengas que escribirlos de nuevo. Si todavía no figurás en la base, no hay problema: te registramos al acreditarte.</p>
            <Campo etiqueta="Legajo" ayuda="Número de legajo personal, sin puntos." ejemplo="12345">
              <input value={f.legajo} onChange={poner('legajo')} inputMode="numeric" autoComplete="username" maxLength={20} autoFocus />
            </Campo>
            <Campo etiqueta="DNI" ayuda="Solo números, sin puntos ni espacios. No se guarda en este dispositivo." ejemplo="30123456">
              <input value={f.dni} onChange={poner('dni')} inputMode="numeric" autoComplete="off" maxLength={12} />
            </Campo>
          </>
        )}

        {modo === 'nuevo' && paso === 1 && (
          <>
            <Campo etiqueta="Jerarquía" ayuda="Tu grado actual, tal como figura en tu credencial.">
              <select value={f.grado} onChange={poner('grado')}>
                <option value="">Elegí tu jerarquía…</option>
                {grados.map((g) => <option key={g}>{g}</option>)}
              </select>
            </Campo>
            <Campo etiqueta="Apellido" ejemplo="GÓMEZ">
              <input value={f.apellido} onChange={poner('apellido')} maxLength={100} autoComplete="family-name" />
            </Campo>
            <Campo etiqueta="Nombre" ejemplo="María Laura">
              <input value={f.nombre} onChange={poner('nombre')} maxLength={100} autoComplete="given-name" />
            </Campo>
          </>
        )}

        {modo === 'nuevo' && paso === 2 && (
          <>
            <Campo etiqueta="WhatsApp" ayuda="Con característica, sin 0 ni 15. Te avisamos por acá de las observaciones." ejemplo="3815123456">
              <input value={f.whatsapp} onChange={poner('whatsapp')} inputMode="tel" maxLength={30} autoComplete="tel" />
            </Campo>
            <Campo etiqueta="Email" ejemplo="nombre.apellido@gmail.com">
              <input value={f.email} onChange={poner('email')} type="email" maxLength={200} autoComplete="email" />
            </Campo>
            <Campo etiqueta="Contraseña" ayuda="Mínimo 8 caracteres. Con ella ingresás después con tu legajo.">
              <input value={f.clave} onChange={poner('clave')} type={mirar ? 'text' : 'password'} autoComplete="new-password" minLength={8} />
            </Campo>
            <label className="g-check"><input type="checkbox" checked={mirar} onChange={(e) => setMirar(e.target.checked)} /> Mostrar contraseña</label>
            <p className="g-ayuda">Tu usuario queda vinculado a {destino} y a este link.</p>
          </>
        )}

        <div className="g-nav">
          {modo === 'nuevo' && paso > 0 ? (
            <button type="button" className="g-btn" onClick={() => { setPaso(paso - 1); setError(''); setNota(''); }}>← Volver</button>
          ) : <span />}
          {ultimo ? (
            <button className="g-btn primario" disabled={pendiente || !!falta}>
              {pendiente ? 'Procesando…' : modo === 'nuevo' ? 'Acreditarme y continuar' : 'Ingresar y continuar'}
            </button>
          ) : (
            <button type="button" className="g-btn primario" disabled={pendiente || !!falta} onClick={siguiente}>
              {pendiente ? 'Verificando…' : 'Siguiente →'}
            </button>
          )}
        </div>
        {falta && <p className="g-falta">Para continuar: {falta}</p>}
      </form>
    </div>
  );
}
