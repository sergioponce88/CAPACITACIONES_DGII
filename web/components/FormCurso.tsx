'use client';

import { useMemo, useState, useTransition } from 'react';
import { BarraPasos } from './Pasos';
import {
  AREAS, CARACTER, CARACTER_AYUDA, type Curso, type Docente, EVAL_SUGERIDA, GRUPOS, MODALIDADES, PROMOCION, TIPOS_CURSO,
} from '@/lib/catalogos';
import {
  cargaDiaria, cruces, diasCorridos, diasHabiles, fichaCompleta, pasoBasico, pasoContenidos, pasoDestinatarios, pasoDocentes, pasoFechas,
} from '@/lib/validar';

const PASOS = ['Datos básicos', 'Destinatarios', 'Fechas y carga', 'Docentes', 'Contenidos', 'Revisión'];
type Resultado = { ok: boolean; error?: string; id?: string };

export function FormCurso({ inicial, organizadores, otros = [], accion, textoEnvio = 'Enviar a D.G.I.I.', permitirBorrador = true, alTerminar }: {
  inicial: Partial<Curso>;
  organizadores: string[];
  otros?: Partial<Curso>[];
  accion: (datos: Curso, enviar: boolean) => Promise<Resultado>;
  textoEnvio?: string;
  permitirBorrador?: boolean;
  alTerminar?: string;
}) {
  const [c, setC] = useState<Partial<Curso>>({
    caracter: 'Voluntario', modalidad: 'Presencial', cupo: 30, horas: 20, internado: false, destinatarios: [],
    docentes: [{ nombre: '', titulo: '', organismo: '', contacto: '' }], evaluacion: EVAL_SUGERIDA, ...inicial,
  });
  const [paso, setPaso] = useState(inicial.id ? 5 : 0);
  const [errores, setErrores] = useState<string[]>([]);
  const [hecho, setHecho] = useState<Resultado | null>(null);
  const [pendiente, empezar] = useTransition();
  const otro = !!c.organiza && !organizadores.includes(c.organiza);
  const [orgOtro, setOrgOtro] = useState(otro);

  const poner = (k: keyof Curso, v: any) => setC((x) => ({ ...x, [k]: v }));
  const [h1, h2] = (c.horario ?? '08:00 a 12:00').split(' a ');

  const validarPaso = (n: number) => {
    if (n === 0) return pasoBasico(c);
    if (n === 1) return pasoDestinatarios(c);
    if (n === 2) return pasoFechas(c).errores;
    if (n === 3) return pasoDocentes(c);
    if (n === 4) return pasoContenidos(c);
    return [];
  };
  const ir = (n: number) => {
    if (n > paso) {
      for (let i = paso; i < n; i++) {
        const e = validarPaso(i);
        if (e.length) { setErrores(e); setPaso(i); return; }
      }
    }
    setErrores([]);
    setPaso(n);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const revision = useMemo(() => {
    const f = fichaCompleta(c);
    return { ...f, avisos: [...f.avisos, ...cruces(c, otros)] };
  }, [c, otros]);

  const guardar = (enviar: boolean) => empezar(async () => {
    const r = await accion(c as Curso, enviar);
    if (r.ok) {
      setHecho(r);
      if (alTerminar) window.location.href = alTerminar.replace('{id}', r.id ?? '');
    } else setErrores([r.error ?? 'No se pudo guardar.']);
  });

  if (hecho?.ok && !alTerminar) {
    return (
      <div className="panel">
        <div className="aviso ok">Propuesta enviada. ¡Gracias!</div>
        <button className="btn primario" onClick={() => { setHecho(null); setPaso(0); setC({ ...inicial, id: undefined, nombre: '', docentes: [{ nombre: '' }] }); }}>
          Cargar otro curso
        </button>
      </div>
    );
  }

  const fechas = pasoFechas(c);
  const hd = cargaDiaria(Number(c.horas), c.fecha_inicio, c.fecha_fin, !!c.internado);
  const dias = c.internado ? diasCorridos(c.fecha_inicio, c.fecha_fin) : diasHabiles(c.fecha_inicio, c.fecha_fin);

  return (
    <div>
      <BarraPasos pasos={PASOS} actual={paso} ir={ir} />
      {errores.length > 0 && <div className="aviso error">{errores.map((e) => <div key={e}>• {e}</div>)}</div>}

      <div className="panel">
        {paso === 0 && (
          <>
            <div className="campo"><label>Nombre del curso *</label>
              <input value={c.nombre ?? ''} onChange={(e) => poner('nombre', e.target.value)} placeholder="Ej.: Curso de actualización en Régimen Penal Juvenil" /></div>
            <div className="fila">
              <div className="campo"><label>Edición</label><input value={c.edicion ?? ''} onChange={(e) => poner('edicion', e.target.value)} placeholder="Ej.: III°" /></div>
              <div className="campo"><label>Ciclo lectivo *</label><input type="number" value={c.ciclo ?? ''} onChange={(e) => poner('ciclo', Number(e.target.value))} /></div>
            </div>
            <div className="campo"><label>Carácter *</label>
              <div className="opciones">
                {CARACTER.map((x) => <button type="button" key={x} className={`opcion ${c.caracter === x ? 'activa' : ''}`} onClick={() => poner('caracter', x)}>{x}</button>)}
              </div>
              {c.caracter && <p className="tenue">{CARACTER_AYUDA[c.caracter]}</p>}
            </div>
            <div className="campo"><label>Tipo de capacitación *</label>
              <div className="opciones">
                {TIPOS_CURSO.map((x) => <button type="button" key={x} className={`opcion ${c.tipo === x ? 'activa' : ''}`} onClick={() => poner('tipo', x)}>{x}</button>)}
              </div></div>
            <div className="fila">
              <div className="campo"><label>Área temática *</label>
                <select value={c.area ?? ''} onChange={(e) => poner('area', e.target.value)}>
                  <option value="">Elegí…</option>{AREAS.map((a) => <option key={a}>{a}</option>)}
                </select></div>
              <div className="campo"><label>Organiza / dicta *</label>
                <select value={orgOtro ? '__otro' : (c.organiza ?? '')} onChange={(e) => {
                  if (e.target.value === '__otro') { setOrgOtro(true); poner('organiza', ''); } else { setOrgOtro(false); poner('organiza', e.target.value); }
                }}>
                  <option value="">Elegí…</option>{organizadores.map((o) => <option key={o}>{o}</option>)}<option value="__otro">Otro (escribir)</option>
                </select>
                {orgOtro && <input style={{ marginTop: 6 }} value={c.organiza ?? ''} onChange={(e) => poner('organiza', e.target.value)} placeholder="¿Quién lo organiza?" />}
              </div>
            </div>
            <div className="campo"><label>Modalidad *</label>
              <div className="opciones">
                {MODALIDADES.map((x) => <button type="button" key={x} className={`opcion ${c.modalidad === x ? 'activa' : ''}`} onClick={() => poner('modalidad', x)}>{x}</button>)}
              </div></div>
          </>
        )}

        {paso === 1 && (
          <>
            <div className="campo"><label>Destinatarios * (podés elegir varios)</label>
              <div className="opciones">
                {GRUPOS.map((g) => {
                  const sel = c.destinatarios?.includes(g);
                  return <button type="button" key={g} className={`opcion ${sel ? 'activa' : ''}`}
                    onClick={() => poner('destinatarios', sel ? c.destinatarios!.filter((x) => x !== g) : [...(c.destinatarios ?? []), g])}>{sel ? '✓ ' : ''}{g}</button>;
                })}
              </div></div>
            {c.tipo === PROMOCION && (
              <div className="campo"><label>Promociones de egreso *</label>
                <input value={c.promociones ?? ''} onChange={(e) => poner('promociones', e.target.value)} placeholder="Ej.: 2017 o 2014, 2017" /></div>
            )}
            <div className="campo" style={{ maxWidth: 220 }}><label>Cupo de cursantes *</label>
              <input type="number" min={1} value={c.cupo ?? ''} onChange={(e) => poner('cupo', Number(e.target.value))} /></div>
            <div className="campo"><label>Requisitos para los cursantes</label>
              <textarea rows={3} value={c.requisitos ?? ''} onChange={(e) => poner('requisitos', e.target.value)}
                placeholder="Ej.: certificado de aptitud física; arma provista, 2 cargadores y 50 cartuchos." /></div>
          </>
        )}

        {paso === 2 && (
          <>
            <div className="fila">
              <div className="campo"><label>Inicio *</label><input type="date" value={c.fecha_inicio ?? ''} onChange={(e) => poner('fecha_inicio', e.target.value)} /></div>
              <div className="campo"><label>Fin *</label><input type="date" value={c.fecha_fin ?? ''} min={c.fecha_inicio ?? undefined} onChange={(e) => poner('fecha_fin', e.target.value)} /></div>
              <div className="campo"><label>Horas reloj *</label><input type="number" min={0} step={1} value={c.horas ?? ''} onChange={(e) => poner('horas', Number(e.target.value))} /></div>
            </div>
            <div className="fila">
              <div className="campo"><label>Horario desde *</label><input type="time" value={h1 ?? ''} onChange={(e) => poner('horario', `${e.target.value} a ${h2 ?? ''}`)} /></div>
              <div className="campo"><label>Hasta *</label><input type="time" value={h2 ?? ''} onChange={(e) => poner('horario', `${h1 ?? ''} a ${e.target.value}`)} /></div>
            </div>
            <label className="opcion" style={{ marginBottom: 12 }}>
              <input type="checkbox" checked={!!c.internado} onChange={(e) => poner('internado', e.target.checked)} />
              Régimen de internado (jornadas extendidas, incluye fines de semana)
            </label>
            {c.fecha_inicio && c.fecha_fin && <p className="tenue">📐 {dias} {c.internado ? 'días corridos' : 'días hábiles'} · {hd} hs por día</p>}
            <div className="campo"><label>{['Presencial', 'Semipresencial'].includes(c.modalidad ?? '') ? 'Lugar de realización *' : 'Plataforma o enlace'}</label>
              <input value={c.lugar ?? ''} onChange={(e) => poner('lugar', e.target.value)} placeholder="Ej.: Escuela Superior de Policía, Italia 2605" /></div>
            {c.caracter === 'Voluntario' && (
              <div className="fila">
                <div className="campo"><label>Inscripción desde *</label><input type="date" value={c.inscripcion_desde ?? ''} onChange={(e) => poner('inscripcion_desde', e.target.value)} /></div>
                <div className="campo"><label>Inscripción hasta *</label><input type="date" value={c.inscripcion_hasta ?? ''} max={c.fecha_inicio ?? undefined} onChange={(e) => poner('inscripcion_hasta', e.target.value)} /></div>
              </div>
            )}
            {fechas.avisos.map((a) => <div key={a} className="aviso" style={{ border: '1px solid var(--ambar)' }}>⚠️ {a}</div>)}
          </>
        )}

        {paso === 3 && (
          <>
            <p className="tenue">Una fila por docente o instructor. Indicá título u organismo de cada uno.</p>
            {(c.docentes ?? []).map((d, i) => {
              const cambiar = (k: keyof Docente, v: string) => poner('docentes', c.docentes!.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
              return (
                <div key={i} className="fila" style={{ marginBottom: 8 }}>
                  <input placeholder="Jerarquía y nombre *" value={d.nombre} onChange={(e) => cambiar('nombre', e.target.value)} />
                  <input placeholder="Título / función" value={d.titulo ?? ''} onChange={(e) => cambiar('titulo', e.target.value)} />
                  <input placeholder="Organismo" value={d.organismo ?? ''} onChange={(e) => cambiar('organismo', e.target.value)} />
                  <input placeholder="Celular o email" value={d.contacto ?? ''} onChange={(e) => cambiar('contacto', e.target.value)} />
                  <button type="button" className="btn chico" style={{ flex: 'none' }} onClick={() => poner('docentes', c.docentes!.filter((_, j) => j !== i))}>✕</button>
                </div>
              );
            })}
            <button type="button" className="btn chico" onClick={() => poner('docentes', [...(c.docentes ?? []), { nombre: '', titulo: '', organismo: '', contacto: '' }])}>➕ Agregar docente</button>
          </>
        )}

        {paso === 4 && (
          <>
            <div className="campo"><label>Objetivo *</label><textarea rows={3} value={c.objetivos ?? ''} onChange={(e) => poner('objetivos', e.target.value)} /></div>
            <div className="campo"><label>Contenidos mínimos *</label><textarea className="textarea-alta" value={c.contenidos ?? ''} onChange={(e) => poner('contenidos', e.target.value)} placeholder="Unidades o temas, separados por punto o por renglón." /></div>
            <div className="campo"><label>Normativa de referencia</label><textarea rows={2} value={c.normativa ?? ''} onChange={(e) => poner('normativa', e.target.value)} placeholder="Leyes, decretos y protocolos vigentes, con número y año." /></div>
            <div className="campo"><label>Evaluación y aprobación *</label><textarea rows={2} value={c.evaluacion ?? ''} onChange={(e) => poner('evaluacion', e.target.value)} /></div>
            <div className="campo"><label>Certificación que se entrega</label><input value={c.certifica ?? ''} onChange={(e) => poner('certifica', e.target.value)} placeholder="Ej.: certificado de aprobación con carga horaria" /></div>
            <div className="campo"><label>Texto breve para la cartelera</label><textarea rows={2} maxLength={400} value={c.difusion ?? ''} onChange={(e) => poner('difusion', e.target.value)} /></div>
          </>
        )}

        {paso === 5 && (
          <>
            <h2>{c.nombre}</h2>
            <p className="tenue">{c.caracter} · {c.tipo} · {c.modalidad} · {c.destinatarios?.join(', ')} · cupo {c.cupo} · {c.horas} hs · {c.fecha_inicio} al {c.fecha_fin} · {c.horario}</p>
            {revision.errores.length > 0 && <div className="aviso error"><b>Antes de enviar completá:</b>{revision.errores.map((e) => <div key={e}>• {e}</div>)}</div>}
            {revision.avisos.map((a) => <div key={a} className="aviso" style={{ border: '1px solid var(--ambar)' }}>⚠️ {a}</div>)}
            {!revision.errores.length && !revision.avisos.length && <div className="aviso ok">La ficha está completa.</div>}
            <div className="fila" style={{ marginTop: 10 }}>
              {permitirBorrador && <button type="button" className="btn" disabled={pendiente} onClick={() => guardar(false)}>💾 Guardar borrador</button>}
              <button type="button" className="btn primario" disabled={pendiente || revision.errores.length > 0} onClick={() => guardar(true)}>
                {pendiente ? 'Guardando…' : `📤 ${textoEnvio}`}
              </button>
            </div>
          </>
        )}
      </div>

      {paso < 5 && (
        <div className="fila" style={{ marginTop: 16, justifyContent: 'space-between' }}>
          {paso > 0 ? <button type="button" className="btn" style={{ flex: 'none' }} onClick={() => ir(paso - 1)}>← Volver</button> : <span />}
          <button type="button" className="btn primario" style={{ flex: 'none', minWidth: 150 }} onClick={() => ir(paso + 1)}>Siguiente →</button>
        </div>
      )}
    </div>
  );
}
