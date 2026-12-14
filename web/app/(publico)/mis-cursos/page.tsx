'use client';

import { useState, useTransition } from 'react';
import { EstadoInsc } from '@/components/Etiqueta';
import { fecha } from '@/lib/formato';
import { misCursos } from '../acciones';

export default function MisCursos() {
  const [legajo, setLegajo] = useState('');
  const [dni, setDni] = useState('');
  const [res, setRes] = useState<Awaited<ReturnType<typeof misCursos>> | null>(null);
  const [pendiente, empezar] = useTransition();
  return (
    <>
      <div className="cabecera"><div><h1>Mis cursos</h1><p>Consultá tus inscripciones y su estado con legajo y DNI.</p></div></div>
      <form className="panel" onSubmit={(e) => { e.preventDefault(); empezar(async () => setRes(await misCursos(legajo, dni))); }}>
        <div className="fila">
          <div className="campo"><label>Legajo</label><input value={legajo} onChange={(e) => setLegajo(e.target.value)} required /></div>
          <div className="campo"><label>DNI</label><input value={dni} onChange={(e) => setDni(e.target.value)} required /></div>
          <button className="btn primario" style={{ flex: 'none', marginBottom: 14 }} disabled={pendiente}>Consultar</button>
        </div>
      </form>
      {res && 'error' in res && res.error && <div className="aviso error" style={{ marginTop: 14 }}>{res.error}</div>}
      {res && 'lista' in res && (
        <div className="panel">
          <b>{res.persona}</b> <span className="tenue">· {res.dependencia}</span>
          {!res.lista.length && <div className="vacio">No tenés inscripciones registradas.</div>}
          {res.lista.map((i: any) => (
            <div key={i.id} className="tarjeta" style={{ marginTop: 10 }}>
              <div className="arriba"><b>{i.curso?.nombre}</b><EstadoInsc estado={i.estado} /></div>
              <div className="tenue">
                📅 {fecha(i.curso?.fecha_inicio)} al {fecha(i.curso?.fecha_fin)} · {i.curso?.horario} · 📍 {i.curso?.lugar || i.curso?.modalidad} · 🏫 {i.curso?.escuela}
                {i.nota ? ` · Nota ${i.nota}` : ''}{i.motivo ? ` · ${i.motivo}` : ''}
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
