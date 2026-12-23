'use client';

import { useState, useTransition } from 'react';
import { marcarAsistencia } from './acciones';

export function Marcar({ cursoId, fecha, codigo }: { cursoId: string; fecha: string; codigo: string }) {
  const [dni, setDni] = useState('');
  const [res, setRes] = useState<{ ok: boolean; mensaje: string } | null>(null);
  const [pendiente, empezar] = useTransition();
  return (
    <form className="panel" onSubmit={(e) => { e.preventDefault(); empezar(async () => setRes(await marcarAsistencia(cursoId, fecha, codigo, dni))); }}>
      <div className="campo">
        <label htmlFor="dni-asis">Tu DNI (sin puntos)</label>
        <input id="dni-asis" value={dni} onChange={(e) => setDni(e.target.value)} inputMode="numeric" autoComplete="off" required style={{ fontSize: 20 }} />
      </div>
      <button className="btn primario" disabled={pendiente} style={{ width: '100%', fontSize: 18, padding: '14px 12px' }}>{pendiente ? 'Registrando…' : '✅ Marcar mi asistencia'}</button>
      {res && <div className={res.ok ? 'aviso' : 'aviso error'} role={res.ok ? 'status' : 'alert'} style={{ marginTop: 12 }}>{res.ok ? '✅' : '⛔'} {res.mensaje}</div>}
    </form>
  );
}
