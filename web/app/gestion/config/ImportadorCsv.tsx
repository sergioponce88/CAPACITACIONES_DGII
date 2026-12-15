'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { cerrarCargaPersonal, importarPersonal, iniciarCargaPersonal } from './acciones';

/** Lote de filas por llamada: ~250 KB de JSON, muy por debajo del 1 MB de las Server Actions, y 2 upserts de 500 que entran en los 10 s de Vercel */
const LOTE = 1000;
type Fila = Record<string, string>;
const CAMPOS = ['legajo', 'dni', 'apellido', 'nombre', 'jerarquia', 'escalafon', 'dependencia', 'promocion', 'email', 'celular'];

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** Encabezados aceptados para cada campo (el CSV de preparar_padron.py ya trae los nombres exactos) */
const ALIAS: Record<string, string[]> = {
  legajo: ['legajo', 'n cargo', 'nro cargo', 'n legajo'],
  dni: ['dni', 'documento', 'n documento', 'n documento dni'],
  apellido: ['apellido', 'apellidos'],
  nombre: ['nombre', 'nombres'],
  jerarquia: ['jerarquia', 'grado'],
  escalafon: ['escalafon'],
  dependencia: ['dependencia', 'destino', 'destino actual'],
  promocion: ['promocion', 'anio promocion'],
  email: ['email', 'mail', 'correo'],
  celular: ['celular', 'telefono', 'telef', 'telef celular'],
};

/** CSV (RFC 4180): comillas, comillas dobles escapadas, saltos de línea dentro de un campo; separador «,» «;» o tab según el encabezado */
function parsearCsv(texto: string): string[][] {
  if (texto.charCodeAt(0) === 0xfeff) texto = texto.slice(1);
  const corte = texto.search(/\r?\n/);
  const cab = corte >= 0 ? texto.slice(0, corte) : texto;
  const cuenta = (c: string) => cab.split(c).length - 1;
  const sep = [',', ';', '\t'].reduce((mejor, c) => (cuenta(c) > cuenta(mejor) ? c : mejor), ',');
  const filas: string[][] = [];
  let fila: string[] = [];
  let campo = '';
  let comillas = false;
  const cerrarFila = () => {
    fila.push(campo);
    campo = '';
    if (fila.some((x) => x.trim())) filas.push(fila);
    fila = [];
  };
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (comillas) {
      if (c === '"') { if (texto[i + 1] === '"') { campo += '"'; i++; } else comillas = false; }
      else campo += c;
    } else if (c === '"') comillas = true;
    else if (c === sep) { fila.push(campo); campo = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && texto[i + 1] === '\n') i++; cerrarFila(); }
    else campo += c;
  }
  if (campo !== '' || fila.length) cerrarFila();
  return filas;
}

async function leerTexto(f: File) {
  const buf = await f.arrayBuffer();
  const utf8 = new TextDecoder('utf-8').decode(buf);
  return utf8.includes('�') ? new TextDecoder('windows-1252').decode(buf) : utf8; // CSV guardado por Excel en ANSI
}

function aFilas(matriz: string[][]) {
  const cab = matriz[0].map(norm);
  const col: Record<string, number> = {};
  for (const campo of CAMPOS) col[campo] = cab.findIndex((h) => ALIAS[campo].includes(h));
  const faltan = ['legajo', 'dni'].filter((c) => col[c] < 0);
  const vistos = new Set<string>();
  let sinClave = 0, repetidas = 0;
  const filas: Fila[] = [];
  for (const r of matriz.slice(1)) {
    const f: Fila = {};
    for (const campo of CAMPOS) f[campo] = col[campo] >= 0 ? (r[col[campo]] ?? '').trim() : '';
    const legajo = f.legajo.replace(/\D/g, ''), dni = f.dni.replace(/\D/g, '');
    if (!legajo || !dni) { sinClave++; continue; }
    // Dos filas con el mismo legajo en un mismo lote harían fallar el upsert: se conserva la primera
    if (vistos.has(legajo)) { repetidas++; continue; }
    vistos.add(legajo);
    filas.push(f);
  }
  return { filas, faltan, sinClave, repetidas };
}

export function ImportadorCsv() {
  const router = useRouter();
  const entrada = useRef<HTMLInputElement>(null);
  const [lectura, setLectura] = useState<{ nombre: string; filas: Fila[]; faltan: string[]; sinClave: number; repetidas: number } | null>(null);
  const [marcar, setMarcar] = useState(false);
  const [corriendo, setCorriendo] = useState(false);
  const [avance, setAvance] = useState({ lote: 0, lotes: 0 });
  const [error, setError] = useState('');
  const [resultado, setResultado] = useState('');

  async function elegir(f: File | undefined) {
    setError(''); setResultado(''); setLectura(null);
    if (!f) return;
    try {
      const m = parsearCsv(await leerTexto(f));
      if (m.length < 2) { setError('El archivo no tiene filas de datos.'); return; }
      setLectura({ nombre: f.name, ...aFilas(m) });
    } catch (e: any) {
      setError(`No se pudo leer el archivo: ${e?.message ?? e}`);
    }
  }

  async function lote(filas: Fila[]) {
    // Un reintento: el upsert es idempotente, repetirlo no duplica nada
    for (let intento = 0; intento < 2; intento++) {
      try {
        const r = await importarPersonal(filas, false);
        if (r.ok || intento === 1) return r;
      } catch (e: any) {
        if (intento === 1) return { ok: false as const, error: e?.message ?? 'Se cortó la conexión con el servidor.' };
      }
    }
    return { ok: false as const, error: 'Error desconocido.' };
  }

  async function subir() {
    if (!lectura || corriendo) return;
    const { filas } = lectura;
    if (marcar && !confirm(`Se darán de baja (inactivos) los efectivos cargados que NO figuren en este archivo de ${filas.length} registros. ¿Continuar?`)) return;
    setCorriendo(true); setError(''); setResultado('');
    const lotes = Math.ceil(filas.length / LOTE);
    let cargados = 0;
    try {
      let inicio = '';
      if (marcar) {
        const i = await iniciarCargaPersonal();
        if (!i.ok) throw new Error(i.error);
        inicio = i.inicio;
      }
      for (let n = 0; n < lotes; n++) {
        setAvance({ lote: n, lotes });
        const r = await lote(filas.slice(n * LOTE, (n + 1) * LOTE));
        if (!r.ok) throw new Error(`Lote ${n + 1} de ${lotes}: ${r.error}. Ya se guardaron ${cargados} registros; podés volver a subir el mismo archivo (no duplica).`);
        cargados += r.cargados ?? 0;
      }
      setAvance({ lote: lotes, lotes });
      let msg = `Se cargaron ${cargados} efectivos en ${lotes} lote(s).`;
      if (marcar) {
        const c = await cerrarCargaPersonal(inicio, filas.length);
        if (!c.ok) throw new Error(`Se cargaron ${cargados} registros, pero no se dieron bajas: ${c.error}`);
        msg += ` Se dieron de baja ${c.bajas} que no figuraban en el archivo.`;
      }
      setResultado(msg);
      setLectura(null);
      if (entrada.current) entrada.current.value = '';
      router.refresh();
    } catch (e: any) {
      setError(e?.message ?? 'Falló la carga.');
      router.refresh();
    } finally {
      setCorriendo(false);
    }
  }

  const pct = avance.lotes ? Math.round((avance.lote / avance.lotes) * 100) : 0;
  return (
    <div>
      <div className="sub-titulo">Subir archivo .csv grande (hasta decenas de miles de filas)</div>
      <p className="tenue">
        Columnas: <b>legajo, dni, apellido, nombre, jerarquia, escalafon, dependencia, promocion, email, celular</b> (el archivo que genera <code>preparar_padron.py</code> ya viene así).
        Se sube de a {LOTE} registros; si algo falla se puede repetir sin duplicar. Los que ya existen se actualizan por legajo.
      </p>
      <div className="fila">
        <input ref={entrada} type="file" accept=".csv,text/csv" disabled={corriendo} onChange={(e) => elegir(e.target.files?.[0])} />
      </div>
      {lectura && (
        <div style={{ marginTop: 10 }}>
          <p>
            <b>{lectura.nombre}</b>: {lectura.filas.length} efectivos listos para cargar en {Math.ceil(lectura.filas.length / LOTE)} lote(s).
            {lectura.sinClave > 0 && <span className="tenue"> · {lectura.sinClave} sin legajo o DNI (se omiten)</span>}
            {lectura.repetidas > 0 && <span className="tenue"> · {lectura.repetidas} con legajo repetido (se omiten)</span>}
          </p>
          {lectura.faltan.length > 0 && <div className="aviso error">Faltan columnas obligatorias: {lectura.faltan.join(', ')}.</div>}
          <label className="tenue" style={{ display: 'block', margin: '8px 0' }}>
            <input type="checkbox" checked={marcar} disabled={corriendo} onChange={(e) => setMarcar(e.target.checked)} /> Dar de baja (inactivos) a quienes no figuren en el archivo
          </label>
          <button type="button" className="btn primario" disabled={corriendo || lectura.faltan.length > 0 || lectura.filas.length === 0} onClick={subir}>
            {corriendo ? `Cargando… lote ${Math.min(avance.lote + 1, avance.lotes)} de ${avance.lotes}` : `Cargar ${lectura.filas.length} efectivos`}
          </button>
        </div>
      )}
      {corriendo && (
        <div style={{ marginTop: 10, height: 10, background: 'var(--borde, #ddd)', borderRadius: 5, overflow: 'hidden' }} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
          <div style={{ width: `${pct}%`, height: '100%', background: 'currentColor', transition: 'width .3s' }} />
        </div>
      )}
      {error && <div className="aviso error" style={{ marginTop: 10 }}>{error}</div>}
      {resultado && <div className="aviso" style={{ marginTop: 10 }}>{resultado}</div>}
    </div>
  );
}
