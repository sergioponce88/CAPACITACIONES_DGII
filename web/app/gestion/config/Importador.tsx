'use client';

import { useState, useTransition } from 'react';
import { importarPersonal } from './acciones';

const CAMPOS: { k: string; t: string; alias: string[] }[] = [
  { k: 'legajo', t: 'Legajo *', alias: ['legajo', 'leg', 'n legajo', 'nro legajo', 'legajo n'] },
  { k: 'dni', t: 'DNI *', alias: ['dni', 'documento', 'nro documento', 'd n i'] },
  { k: 'apellido', t: 'Apellido', alias: ['apellido', 'apellidos'] },
  { k: 'nombre', t: 'Nombre', alias: ['nombre', 'nombres'] },
  { k: 'jerarquia', t: 'Jerarquía', alias: ['jerarquia', 'grado', 'cargo'] },
  { k: 'escalafon', t: 'Escalafón', alias: ['escalafon'] },
  { k: 'dependencia', t: 'Dependencia', alias: ['dependencia', 'destino', 'unidad', 'reparticion'] },
  { k: 'promocion', t: 'Promoción', alias: ['promocion', 'promo', 'egreso', 'promocion de egreso'] },
  { k: 'email', t: 'Email', alias: ['email', 'mail', 'correo', 'e mail'] },
  { k: 'celular', t: 'Celular', alias: ['celular', 'telefono', 'whatsapp', 'tel'] },
];
const normal = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

function partir(texto: string) {
  const lineas = texto.replace(/\r/g, '').split('\n').filter((l) => l.trim());
  if (!lineas.length) return [];
  const sep = lineas[0].includes('\t') ? '\t' : lineas[0].split(';').length > lineas[0].split(',').length ? ';' : ',';
  return lineas.map((l) => {
    const celdas: string[] = []; let actual = ''; let comillas = false;
    for (const ch of l) {
      if (ch === '"') comillas = !comillas;
      else if (ch === sep && !comillas) { celdas.push(actual); actual = ''; } else actual += ch;
    }
    celdas.push(actual);
    return celdas.map((c) => c.trim());
  });
}

export function Importador() {
  const [filas, setFilas] = useState<string[][]>([]);
  const [mapa, setMapa] = useState<Record<number, string>>({});
  const [bajas, setBajas] = useState(false);
  const [res, setRes] = useState<any>(null);
  const [pendiente, empezar] = useTransition();

  const leer = (texto: string) => {
    const f = partir(texto);
    setFilas(f);
    const m: Record<number, string> = {};
    (f[0] ?? []).forEach((h, i) => { const c = CAMPOS.find((x) => x.alias.includes(normal(h))); if (c && !Object.values(m).includes(c.k)) m[i] = c.k; });
    setMapa(m);
    setRes(null);
  };
  const faltan = ['legajo', 'dni'].filter((k) => !Object.values(mapa).includes(k));
  const datos = filas.slice(1).map((f) => Object.fromEntries(Object.entries(mapa).map(([i, k]) => [k, f[Number(i)] ?? ''])));

  return (
    <div>
      <p className="tenue">Copiá las columnas desde Excel y pegalas acá (con la fila de títulos), o subí un CSV. Se necesitan al menos legajo y DNI.</p>
      <div className="fila">
        <input type="file" accept=".csv,.txt" onChange={async (e) => { const a = e.target.files?.[0]; if (a) leer(await a.text()); }} />
      </div>
      <textarea className="textarea-alta" placeholder="Pegá aquí desde Excel…" onChange={(e) => leer(e.target.value)} style={{ marginTop: 8 }} />
      {filas.length > 0 && (
        <>
          <div className="sub-titulo" style={{ marginTop: 12 }}>Columnas ({filas.length - 1} filas)</div>
          <div className="fila">
            {(filas[0] ?? []).map((h, i) => (
              <label key={i} className="campo" style={{ minWidth: 140 }}><span className="tenue">{h || `Col. ${i + 1}`}</span>
                <select value={mapa[i] ?? ''} onChange={(e) => setMapa({ ...mapa, [i]: e.target.value })}>
                  <option value="">— no usar —</option>{CAMPOS.map((c) => <option key={c.k} value={c.k}>{c.t}</option>)}
                </select></label>
            ))}
          </div>
          {faltan.length > 0 && <div className="aviso error">Falta indicar la columna de: {faltan.join(' y ')}.</div>}
          <label className="opcion" style={{ margin: '8px 0' }}>
            <input type="checkbox" checked={bajas} onChange={(e) => setBajas(e.target.checked)} />
            Es el listado completo de la fuerza: marcar como inactivo a quien no figure
          </label>
          <button className="btn primario" disabled={pendiente || faltan.length > 0}
            onClick={() => empezar(async () => setRes(await importarPersonal(datos, bajas)))}>
            {pendiente ? 'Importando…' : `Importar ${datos.length} registros`}
          </button>
        </>
      )}
      {res && (res.ok
        ? <div className="aviso ok" style={{ marginTop: 10 }}>{res.cargados} cargados o actualizados{res.descartados ? `, ${res.descartados} descartados sin legajo o DNI` : ''}{res.bajas ? `, ${res.bajas} marcados inactivos` : ''}.</div>
        : <div className="aviso error" style={{ marginTop: 10 }}>{res.error}</div>)}
    </div>
  );
}
