import { headers } from 'next/headers';
import { ESTADOS_AULA, OPCIONES_MAX } from '@/lib/aula';
import {
  alternarExamen, alternarModulo, borrarModulo, borrarPregunta, generarTokenAula, guardarModulo, guardarPregunta,
  habilitarRecuperatorio, moverModulo, revocarTokenAula,
} from '@/lib/aula-acciones';
import { NOTA_APROBACION } from '@/lib/catalogos';
import { db } from '@/lib/datos';
import { BotonCopiarLink } from './BotonCopiarLink';
import { CamposModulo } from './CamposModulo';
import './aula.css';

type Props = { c: { id: string; nombre: string }; modo: 'gestion' | 'docente'; token?: string };

/** Campos de una pregunta: enunciado + 4 opciones con botón para marcar la correcta */
function CamposPregunta({ p }: { p?: any }) {
  const ops: string[] = p?.opciones ?? [];
  return (
    <>
      <div className="campo">
        <label>Pregunta *</label>
        <textarea name="pregunta" rows={2} required minLength={3} maxLength={600} defaultValue={p?.pregunta ?? ''} placeholder="Escribí la pregunta" />
      </div>
      <p className="tenue" style={{ margin: '4px 0' }}>Escribí las opciones (mínimo 2) y tocá el círculo de la que es <b>correcta</b>.</p>
      {Array.from({ length: OPCIONES_MAX }, (_, i) => (
        <label key={i} className="aula-op">
          <input type="radio" name="correcta" value={i} defaultChecked={p ? p.respuesta_correcta === i : false} required={i === 0} />
          <span className="ok">✔ Correcta</span>
          <input type="text" name={`op${i}`} maxLength={200} defaultValue={ops[i] ?? ''} placeholder={`Opción ${i + 1}${i < 2 ? ' *' : ' (opcional)'}`} />
        </label>
      ))}
    </>
  );
}

type FilaSeg = { i: any; p: any; intentos: number; nota: number | null; hechos: number };

async function seguimiento(id: string, activos: Set<string>): Promise<{ error: string; filas: FilaSeg[] }> {
  const { data, error } = await db().from('inscripciones')
    .select('id, legajo, estado, nota, aula_intentos, aula_nota, aula_recuperatorio, personal(jerarquia, apellido, nombre, dependencia)')
    .eq('curso_id', id).in('estado', ESTADOS_AULA).order('creado_at');
  if (error) return { error: error.message, filas: [] };
  const lista = (data ?? []) as any[];
  const hechos = new Map<string, number>();
  for (let k = 0; k < lista.length; k += 150) {
    const ids = lista.slice(k, k + 150).map((x) => x.id);
    const { data: pr } = await db().from('aula_progreso').select('inscripcion_id, modulo_id').in('inscripcion_id', ids);
    ((pr ?? []) as any[]).forEach((r) => { if (activos.has(String(r.modulo_id))) hechos.set(r.inscripcion_id, (hechos.get(r.inscripcion_id) ?? 0) + 1); });
  }
  const filas: FilaSeg[] = lista.map((i) => {
    const p = Array.isArray(i.personal) ? i.personal[0] : i.personal;
    const intentos = Number(i.aula_intentos ?? 0);
    const nota = i.aula_nota != null ? Number(i.aula_nota) : intentos > 0 && i.nota != null ? Number(i.nota) : null;
    return { i, p: p ?? {}, intentos, nota, hechos: hechos.get(i.id) ?? 0 };
  });
  return { error: '', filas };
}

/** Armado del Aula en 3 pasos: clases → evaluación final → seguimiento. Lo usan la Escuela (gestión) y el Instructor (link directo) */
export async function AulaArmado({ c, modo, token }: Props) {
  const id = c.id;
  const gestion = modo === 'gestion';
  const [rm, rp, rc] = await Promise.all([
    db().from('aula_modulos').select('*').eq('curso_id', id).order('orden').order('creado_at'),
    db().from('aula_preguntas').select('*').eq('curso_id', id).order('orden').order('creado_at'),
    db().from('cursos').select('aula_token, aula_examen_habilitado').eq('id', id).maybeSingle(),
  ]);
  if (rm.error || rp.error || rc.error) {
    return <div className="aviso error">No se pudo leer el aula virtual. ¿Ejecutaste en Supabase el SQL 0015 (supabase/0015_aula_virtual.sql)? <span className="tenue">({(rm.error ?? rp.error ?? rc.error)!.message})</span></div>;
  }
  const modulos = (rm.data ?? []) as any[];
  const preguntas = (rp.data ?? []) as any[];
  const cfg = (rc.data ?? {}) as { aula_token?: string | null; aula_examen_habilitado?: boolean };
  const examenOn = !!cfg.aula_examen_habilitado;
  const activos = new Set(modulos.filter((m) => m.activo).map((m) => String(m.id)));
  const seg = gestion ? await seguimiento(id, activos) : null;

  let link = '';
  if (gestion && cfg.aula_token) {
    const h = await headers();
    link = `${h.get('x-forwarded-proto') ?? 'https'}://${h.get('x-forwarded-host') ?? h.get('host') ?? ''}/docente/${cfg.aula_token}`;
  }
  const ocultos = (
    <>
      <input type="hidden" name="curso" value={id} />
      {token && <input type="hidden" name="token" value={token} />}
    </>
  );

  return (
    <div>
      <div className="aula-ayuda">
        <b>🎓 Aula Virtual · {c.nombre}</b>
        <div>Armala en {gestion ? '3' : '2'} pasos. Los alumnos confirmados la ven en «Mis cursos» → «Entrar al Aula Virtual». No se suben archivos pesados: los videos se incrustan desde YouTube o Drive y el material es un link a un PDF.</div>
      </div>

      {gestion && (
        <div className="panel">
          <div className="sub-titulo">🔗 Link directo para el Instructor</div>
          <p className="tenue" style={{ margin: '0 0 8px' }}>El instructor entra con este link, sin usuario, y carga <b>sus clases y preguntas</b> en esta misma pantalla. No ve a los alumnos ni sus notas.</p>
          {link ? (
            <>
              <p style={{ margin: '0 0 8px', overflowWrap: 'anywhere' }}><code>{link}</code></p>
              <div className="aula-acciones">
                <BotonCopiarLink texto={link} etiqueta="🔗 Copiar link para el Instructor" />
                <form action={generarTokenAula}>{ocultos}<button className="aula-btn" title="El link anterior deja de funcionar">🔄 Generar uno nuevo</button></form>
                <form action={revocarTokenAula}>{ocultos}<button className="aula-btn rojo">⛔ Anular el link</button></form>
              </div>
            </>
          ) : (
            <form action={generarTokenAula}>{ocultos}<button className="aula-btn azul">🔗 Crear link para el Instructor</button></form>
          )}
        </div>
      )}

      <nav className="aula-pasos" aria-label="Pasos para armar el aula">
        <a href="#paso1"><span className="aula-num">1</span><span><b>Clases</b><small>{modulos.length} cargada{modulos.length === 1 ? '' : 's'}</small></span></a>
        <a href="#paso2"><span className="aula-num">2</span><span><b>Evaluación final</b><small>{preguntas.length} pregunta{preguntas.length === 1 ? '' : 's'} · {examenOn ? 'habilitada' : 'sin habilitar'}</small></span></a>
        {gestion && <a href="#paso3"><span className="aula-num">3</span><span><b>Seguimiento</b><small>{seg?.filas.length ?? 0} cursante{(seg?.filas.length ?? 0) === 1 ? '' : 's'}</small></span></a>}
      </nav>

      {/* ── Paso 1 ── */}
      <section className="panel" id="paso1" style={{ scrollMarginTop: 12 }}>
        <h2 className="aula-titulo-paso"><span className="aula-num">1</span> Agregar clases / módulos</h2>
        <p className="tenue" style={{ marginTop: 0 }}>Cada clase tiene un título, una consigna, un video y un material. Los alumnos las ven en este orden y marcan cada una como vista.</p>

        {!modulos.length && <p className="vacio">Todavía no hay clases. Agregá la primera acá abajo 👇</p>}
        {modulos.map((m, i) => (
          <div key={m.id} className={`aula-clase ${m.activo ? '' : 'oculta'}`}>
            <div className="aula-clase-cab">
              <span className="aula-num" style={{ width: 32, height: 32, fontSize: 15 }}>{i + 1}</span>
              <div className="t">
                <b>{m.titulo}</b> {!m.activo && <span className="etiqueta gris">Oculta para los alumnos</span>}
                <div className="tenue">{m.video_url ? '🎬 Video' : 'Sin video'} · {m.material_url ? '📄 Material' : 'Sin material'}</div>
              </div>
              <div className="aula-acciones">
                <form action={moverModulo}>{ocultos}<input type="hidden" name="modulo" value={m.id} /><input type="hidden" name="dir" value="sube" /><button className="btn chico" disabled={i === 0} title="Subir">▲</button></form>
                <form action={moverModulo}>{ocultos}<input type="hidden" name="modulo" value={m.id} /><input type="hidden" name="dir" value="baja" /><button className="btn chico" disabled={i === modulos.length - 1} title="Bajar">▼</button></form>
                <form action={alternarModulo}>{ocultos}<input type="hidden" name="modulo" value={m.id} /><input type="hidden" name="activo" value={m.activo ? 'no' : 'si'} />
                  <button className="btn chico">{m.activo ? '🙈 Ocultar' : '👁️ Mostrar'}</button></form>
              </div>
            </div>
            <details style={{ marginTop: 8 }}>
              <summary className="btn chico">✏️ Editar esta clase</summary>
              <form action={guardarModulo} style={{ marginTop: 8 }}>
                {ocultos}<input type="hidden" name="modulo" value={m.id} />
                <CamposModulo inicial={m} />
                <button className="aula-btn verde ancho" style={{ marginTop: 10 }}>💾 Guardar cambios</button>
              </form>
            </details>
            <details style={{ marginTop: 6 }}>
              <summary className="btn chico">🗑️ Borrar</summary>
              <form action={borrarModulo} style={{ marginTop: 6 }}>
                {ocultos}<input type="hidden" name="modulo" value={m.id} />
                <p className="tenue" style={{ margin: '0 0 6px' }}>Se borra la clase y el progreso que los alumnos tenían en ella. No se puede deshacer.</p>
                <button className="aula-btn rojo">Sí, borrar la clase</button>
              </form>
            </details>
          </div>
        ))}

        <form action={guardarModulo} style={{ marginTop: 14, padding: 12, border: '2px solid var(--acento, #0b5ed7)', borderRadius: 12 }}>
          {ocultos}
          <div className="sub-titulo">＋ Nueva clase</div>
          <CamposModulo />
          <button className="aula-btn verde ancho" style={{ marginTop: 10 }}>＋ Agregar la clase</button>
        </form>
      </section>

      {/* ── Paso 2 ── */}
      <section className="panel" id="paso2" style={{ scrollMarginTop: 12 }}>
        <h2 className="aula-titulo-paso"><span className="aula-num">2</span> Armar la evaluación final</h2>
        <p className="tenue" style={{ marginTop: 0 }}>Preguntas de opción múltiple. Se corrige sola y la nota va de 1 a 10: <b>aprueba con {NOTA_APROBACION}</b> o más (60 % de aciertos).</p>

        <form action={alternarExamen} className={`aula-switch ${examenOn ? 'on' : ''}`}>
          {ocultos}<input type="hidden" name="habilitar" value={examenOn ? 'no' : 'si'} />
          <div style={{ flex: '1 1 220px' }}>
            <b style={{ fontSize: 18 }}>{examenOn ? '🟢 Examen HABILITADO para rendir' : '⚪ Examen todavía NO habilitado'}</b>
            <div className="tenue">{examenOn ? 'Los alumnos ya lo ven en su aula.' : 'Cuando termines de cargar las preguntas, activalo para que los alumnos puedan rendir.'}</div>
          </div>
          <button className={`aula-btn ${examenOn ? 'rojo' : 'verde'}`}>{examenOn ? 'Deshabilitar examen' : 'Habilitar examen para rendir'}</button>
        </form>

        {!preguntas.length && <p className="vacio">Todavía no hay preguntas. Cargá la primera acá abajo 👇</p>}
        {preguntas.map((p, i) => (
          <div key={p.id} className="aula-clase">
            <div className="aula-clase-cab">
              <span className="aula-num" style={{ width: 32, height: 32, fontSize: 15 }}>{i + 1}</span>
              <div className="t"><b>{p.pregunta}</b>
                <div className="tenue">{(p.opciones as string[]).length} opciones · correcta: {(p.opciones as string[])[p.respuesta_correcta]}</div></div>
            </div>
            <details style={{ marginTop: 8 }}>
              <summary className="btn chico">✏️ Editar esta pregunta</summary>
              <form action={guardarPregunta} style={{ marginTop: 8 }}>
                {ocultos}<input type="hidden" name="pregunta_id" value={p.id} />
                <CamposPregunta p={p} />
                <button className="aula-btn verde ancho" style={{ marginTop: 10 }}>💾 Guardar cambios</button>
              </form>
            </details>
            <details style={{ marginTop: 6 }}>
              <summary className="btn chico">🗑️ Borrar</summary>
              <form action={borrarPregunta} style={{ marginTop: 6 }}>
                {ocultos}<input type="hidden" name="pregunta_id" value={p.id} />
                <button className="aula-btn rojo">Sí, borrar la pregunta</button>
              </form>
            </details>
          </div>
        ))}

        <form action={guardarPregunta} style={{ marginTop: 14, padding: 12, border: '2px solid var(--acento, #0b5ed7)', borderRadius: 12 }}>
          {ocultos}
          <div className="sub-titulo">＋ Nueva pregunta</div>
          <CamposPregunta />
          <button className="aula-btn verde ancho" style={{ marginTop: 10 }}>＋ Agregar la pregunta</button>
        </form>
      </section>

      {/* ── Paso 3 (solo Escuela / D.G.I.I.) ── */}
      {gestion && seg && (
        <section className="panel" id="paso3" style={{ scrollMarginTop: 12 }}>
          <h2 className="aula-titulo-paso"><span className="aula-num">3</span> Seguimiento de alumnos</h2>
          {seg.error ? <div className="aviso error">No se pudo leer el seguimiento. ¿Ejecutaste el SQL 0015? <span className="tenue">({seg.error})</span></div> : !seg.filas.length ? (
            <p className="vacio">Todavía no hay cursantes confirmados.</p>
          ) : (
            <>
              <div className="aula-kpis">
                <span>👥 {seg.filas.length} cursantes</span>
                <span>✅ {seg.filas.filter((f) => f.nota != null && f.nota >= NOTA_APROBACION).length} aprobaron</span>
                <span>⚠️ {seg.filas.filter((f) => f.nota != null && f.nota < NOTA_APROBACION).length} desaprobaron</span>
                <span>⏳ {seg.filas.filter((f) => f.intentos === 0).length} sin rendir</span>
              </div>
              <div style={{ overflowX: 'auto' }}>
                <table className="tabla">
                  <thead><tr><th>Cursante</th><th>Clases vistas</th><th>Nota</th><th>Intentos</th><th></th></tr></thead>
                  <tbody>{seg.filas.map(({ i, p, intentos, nota, hechos }) => {
                    const total = activos.size;
                    const pct = total ? Math.round((hechos / total) * 100) : 0;
                    const aprobo = nota != null && nota >= NOTA_APROBACION;
                    return (
                      <tr key={i.id}>
                        <td>{p.jerarquia} {p.apellido}, {p.nombre}<div className="tenue">leg. {i.legajo} · {p.dependencia}</div></td>
                        <td style={{ minWidth: 140 }}><b>{hechos} de {total}</b><div className="aula-barra"><i style={{ width: `${pct}%` }} /></div></td>
                        <td>{nota == null ? <span className="etiqueta gris">Sin rendir</span> : <span className={`etiqueta ${aprobo ? 'ok' : 'rojo'}`}>{nota} · {aprobo ? 'Aprobó' : 'Desaprobó'}</span>}</td>
                        <td>{intentos}</td>
                        <td>{i.aula_recuperatorio
                          ? <span className="etiqueta ambar">⏳ Recuperatorio habilitado</span>
                          : intentos > 0 && !aprobo && (
                            <form action={habilitarRecuperatorio}>{ocultos}<input type="hidden" name="inscripcion" value={i.id} />
                              <button className="btn chico primario">🔁 Habilitar recuperatorio</button></form>
                          )}</td>
                      </tr>
                    );
                  })}</tbody>
                </table>
              </div>
              <p className="tenue">La nota del examen se guarda como nota oficial del curso (pestaña «Asistencia y notas»).</p>
            </>
          )}
        </section>
      )}
    </div>
  );
}
