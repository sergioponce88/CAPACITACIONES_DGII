'use client';

import { useState, useTransition } from 'react';
import { inscribirse } from '../../acciones';

export function Inscribir({ cursoId }: { cursoId: string }) {
  const [legajo, setLegajo] = useState('');
  const [dni, setDni] = useState('');
  const [res, setRes] = useState<{ ok: boolean; mensaje: string; wa?: string } | null>(null);
  const [pendiente, empezar] = useTransition();

  if (res?.ok) {
    return (
      <div className="aviso ok">
        {res.mensaje}
        {res.wa && <div style={{ marginTop: 10 }}><a className="btn primario chico" href={res.wa} target="_blank" rel="noreferrer">Avisar a mi jefe por WhatsApp</a></div>}
      </div>
    );
  }
  return (
    <form className="panel" onSubmit={(e) => { e.preventDefault(); empezar(async () => setRes(await inscribirse(cursoId, legajo, dni))); }}>
      <h2 style={{ marginBottom: 10 }}>Inscribirme</h2>
      {res && !res.ok && <div className="aviso error">{res.mensaje}</div>}
      <div className="fila">
        <div className="campo"><label>Legajo</label><input value={legajo} onChange={(e) => setLegajo(e.target.value)} required inputMode="numeric" /></div>
        <div className="campo"><label>DNI (sin puntos)</label><input value={dni} onChange={(e) => setDni(e.target.value)} required inputMode="numeric" /></div>
      </div>
      <p className="tenue">La inscripción queda pendiente hasta que tu dependencia dé el aval y la escuela la confirme según el cupo.</p>
      <button className="btn primario" disabled={pendiente} style={{ width: '100%' }}>{pendiente ? 'Registrando…' : 'Confirmar inscripción'}</button>
    </form>
  );
}
