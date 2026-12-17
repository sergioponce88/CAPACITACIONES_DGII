import Link from 'next/link';
import { EstadoCurso } from '@/components/Etiqueta';
import { Mensajes } from '@/components/Mensajes';
import { cicloActual, type Curso, ESTADOS_CURSO } from '@/lib/catalogos';
import { db, dependencias, sesion, sigla } from '@/lib/datos';
import { nombreArchivo } from '@/lib/fichaDatos';
import { fecha, MESES_CORTOS } from '@/lib/formato';
import { decideDGII, etiquetaDestino, planAprobado } from '@/lib/proyectos';
import { similitud } from '@/lib/validar';

export const dynamic = 'force-dynamic';

export default async function Plan({ searchParams }: { searchParams: Promise<{ ciclo?: string; ok?: string; error?: string }> }) {
  const s = await sesion();
  const q = await searchParams;
  const ciclo = Number(q.ciclo) || cicloActual();
  const deps = await dependencias();
  const { data } = await db().from('cursos').select('*').eq('ciclo', ciclo).not('estado', 'in', '(BORRADOR,RECHAZADO)').order('fecha_inicio');
  const visible = (c: any) => s.esGestion || [c.escuela, c.propone].includes(s.mia);
  // Cursos que empiezan este ciclo (los números de horas y plazas se cuentan solo en el año de inicio)
  const cursos = ((data ?? []) as (Curso & { id: string; estado: string })[]).filter(visible);
  const filas = (await planAprobado(ciclo)).filter((f) => visible(f.c));
  const porId = new Map(filas.map((f) => [f.c.id as string, f]));
  // Carreras plurianuales de ciclos anteriores que siguen cursándose este año («Año 2 de 3»…)
  const heredadas = filas.filter((f) => f.cursada?.continuacion);
  const cronograma = [...cursos, ...heredadas.map((f) => f.c as Curso & { id: string; estado: string })];
  const decide = decideDGII(s);
  const retorno = `/gestion/plan?ciclo=${ciclo}`;
  const qPlan = `ciclo=${ciclo}`;

  const horas = cursos.reduce((a, c) => a + Number(c.horas || 0), 0);
  const cupo = cursos.reduce((a, c) => a + Number(c.cupo || 0), 0);
  const oblig = cursos.filter((c) => c.caracter === 'Obligatorio').length;
  const enCartelera = filas.filter((f) => f.enCartelera).length;
  const reservados = filas.filter((f) => f.reservado).length;
  const conDoc = filas.filter((f) => f.tieneDoc).length;
  const ini = new Date(ciclo, 0, 1).getTime(), largo = new Date(ciclo + 1, 0, 1).getTime() - ini;
  const pos = (f?: string | null) => (f ? Math.min(100, Math.max(0, ((new Date(f + 'T12:00:00').getTime() - ini) / largo) * 100)) : 0);
  const porEscuela = [...new Set(cursos.map((c) => c.escuela))].sort().map((e) => {
    const l = cursos.filter((c) => c.escuela === e);
    return { e, n: l.length, horas: l.reduce((a, c) => a + Number(c.horas || 0), 0), pub: l.filter((c) => ['PUBLICADO', 'EN_CURSO', 'FINALIZADO'].includes(c.estado)).length };
  });
  const pares: [Curso, Curso, number][] = [];
  cursos.forEach((a, i) => cursos.slice(i + 1).forEach((b) => { const x = similitud(a.nombre, b.nombre); if (x >= 0.45) pares.push([a, b, x]); }));

  return (
    <>
      <div className="cabecera">
        <div><h1>Plan Anual de Capacitación {ciclo}</h1><p>Se arma solo con las propuestas cargadas{s.esGestion ? ' por todas las escuelas' : ''}; las carreras de varios años figuran en cada año que abarcan.</p></div>
        <div className="fila" style={{ flex: 'none' }}>
          <Link className="btn chico" href={`?ciclo=${ciclo - 1}`}>← {ciclo - 1}</Link>
          <Link className="btn chico" href={`?ciclo=${ciclo + 1}`}>{ciclo + 1} →</Link>
          <a className="btn chico" href={`/gestion/plan/indice?${qPlan}`}>📑 Índice consolidado</a>
          <a className="btn chico primario" href={`/gestion/plan/csv?${qPlan}`}>⬇️ Excel (CSV)</a>
        </div>
      </div>
      <Mensajes ok={q.ok} error={q.error} />
      <div className="grilla g4" style={{ marginBottom: 14 }}>
        <div className="kpi kpi-color tono-azul"><span>📚 Cursos que empiezan en {ciclo}</span><b>{cursos.length}</b></div>
        <div className="kpi kpi-color tono-violeta"><span>🟣 Obligatorios / 🔵 voluntarios</span><b>{oblig} / {cursos.length - oblig}</b></div>
        <div className="kpi kpi-color tono-celeste"><span>⏱️ Horas reloj</span><b>{horas.toLocaleString('es-AR')}</b></div>
        <div className="kpi kpi-color tono-ok"><span>👥 Plazas ofrecidas</span><b>{cupo.toLocaleString('es-AR')}</b></div>
      </div>
      <div className="grilla g4" style={{ marginBottom: 14 }}>
        <div className="kpi kpi-color tono-ok"><span>✅ Aprobados en el plan</span><b>{filas.length}</b></div>
        <div className="kpi kpi-color tono-celeste"><span>📢 En cursos disponibles</span><b>{enCartelera}</b></div>
        <div className="kpi kpi-color tono-ambar"><span>🗓️ Reservados en calendario</span><b>{reservados}</b></div>
        <div className={`kpi kpi-color tono-${conDoc < filas.length ? 'ambar' : 'ok'}`}><span>📎 Con documento listo</span><b>{conDoc} / {filas.length}</b><small>{conDoc < filas.length ? `Faltan ${filas.length - conDoc} documento(s)` : 'Todos listos para anexar'}</small></div>
        <div className="kpi kpi-color tono-violeta"><span>🎓 Carreras de años anteriores en curso</span><b>{heredadas.length}</b></div>
      </div>

      <div className="panel">
        <div className="sub-titulo">Gran Propuesta del Plan Anual de Capacitaciones {ciclo}</div>
        {!filas.length ? <p className="tenue">Todavía no hay cursos aprobados en este ciclo.</p> : (
          <div style={{ overflowX: 'auto' }}>
            <table className="tabla">
              <thead><tr><th>N°</th><th>Escuela / Unidad</th><th>Curso</th><th>Fechas</th><th>Estado</th><th>Destino</th><th>Descargar</th></tr></thead>
              <tbody>{filas.map((f) => (
                <tr key={f.c.id} className={`fila-estado tono-${ESTADOS_CURSO[f.c.estado]?.clase ?? 'gris'}`}>
                  <td>{String(f.n).padStart(2, '0')}</td>
                  <td>{f.escuela}</td>
                  <td>
                    <Link href={`/gestion/curso/${f.c.id}`}>{f.cursada ? '🎓 ' : ''}{f.c.nombre}{f.c.edicion ? ` · ${f.c.edicion}` : ''}</Link>
                    {!!f.cursada && (
                      <div><span className="etiqueta celeste">{f.cursada.etiqueta}</span>
                        {!!f.cursada.continuacion && <span className="tenue"> · {f.cursada.activos > 0 ? `${f.cursada.activos} cursantes activos` : 'cohorte programada'}</span>}</div>
                    )}
                  </td>
                  <td className="tenue" style={{ whiteSpace: 'nowrap' }}>{fecha(f.c.fecha_inicio)} al {fecha(f.c.fecha_fin)}</td>
                  <td><EstadoCurso estado={f.c.estado} /></td>
                  <td>{f.enCartelera
                    ? <span className="etiqueta">📢 En cursos disponibles{f.enCalendario ? ' + 🗓️ calendario' : ''}</span>
                    : <span className="etiqueta ambar">🗓️ Reservado · programado {f.c.ciclo}</span>}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <div style={{ display: 'flex', gap: 4 }}>
                      <a className="btn chico" href={`/gestion/plan/propuesta/${f.c.id}?f=pdf&${qPlan}`}
                        download={nombreArchivo(f.n, sigla(deps, f.escuela), f.c.nombre, ciclo, 'pdf')} title={nombreArchivo(f.n, sigla(deps, f.escuela), f.c.nombre, ciclo, 'pdf')}>PDF</a>
                      <a className="btn chico" href={`/gestion/plan/propuesta/${f.c.id}?f=doc&${qPlan}`}
                        download={nombreArchivo(f.n, sigla(deps, f.escuela), f.c.nombre, ciclo, 'doc')} title={nombreArchivo(f.n, sigla(deps, f.escuela), f.c.nombre, ciclo, 'doc')}>Word</a>
                    </div>
                  </td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
        <p className="tenue">«En cursos disponibles»: publicado con inscripción abierta. «Reservado»: aprobado y programado en el calendario anual, todavía sin publicar. 🎓: carrera de varios años; figura en cada año que abarca mientras tenga cursantes activos.</p>
      </div>

      <div className="panel">
        <div className="fila" style={{ justifyContent: 'space-between' }}>
          <div className="sub-titulo" style={{ flex: 'none' }}>Documentos de los proyectos aprobados ({conDoc} de {filas.length} listos para anexar)</div>
          <div className="fila" style={{ flex: 'none', justifyContent: 'flex-end' }}>
            <a className="btn chico" style={{ flex: 'none' }} href={`/gestion/plan/indice?${qPlan}`}>📑 Descargar índice consolidado</a>
            <a className="btn chico primario" style={{ flex: 'none' }} href={`/gestion/plan/pdf?${qPlan}`} download={`Plan_Anual_Capacitacion_${ciclo}.pdf`}>📘 Plan Anual Completo (PDF)</a>
            <a className="btn chico primario" style={{ flex: 'none' }} href={`/gestion/plan/word?${qPlan}`} download={`Plan_Anual_Capacitacion_${ciclo}.doc`}>📝 Plan Anual Completo (Word)</a>
          </div>
        </div>
        {!filas.length ? <p className="tenue">No hay proyectos aprobados.</p> : (
          <div style={{ overflowX: 'auto' }}>
            <table className="tabla">
              <thead><tr><th>N°</th><th>Curso</th><th>Documento</th><th>Estado</th><th>Acciones</th></tr></thead>
              <tbody>{filas.map((f) => (
                <tr key={f.c.id} className={`fila-estado tono-${f.tieneDoc ? 'ok' : 'ambar'}`}>
                  <td>{String(f.n).padStart(2, '0')}</td>
                  <td>{f.escuela} · {f.c.nombre}<div className="tenue">{etiquetaDestino(f)}{f.cursada ? ` · ${f.cursada.etiqueta}` : ''}</div></td>
                  <td style={{ overflowWrap: 'anywhere' }}>{f.tieneDoc ? <>📎 {f.descarga}<div className="tenue">Original: {f.docNombre}{f.c.proyecto_version ? ` · v${f.c.proyecto_version}` : ''}</div></> : <span className="tenue">—</span>}</td>
                  <td>{f.tieneDoc ? <span className="etiqueta">✅ Listo para anexar{f.visado ? ' · visado' : ''}</span> : <span className="etiqueta ambar">⚠️ Sin documento</span>}</td>
                  <td>
                    {!!f.tieneDoc && <div className="fila" style={{ marginBottom: 4 }}>
                      {!!f.pdf && <a className="btn chico" style={{ flex: 'none' }} href={`/gestion/curso/${f.c.id}/proyecto?modo=ver&${qPlan}`} target="_blank" rel="noreferrer">👁️ Ver</a>}
                      <a className="btn chico" style={{ flex: 'none' }} href={`/gestion/curso/${f.c.id}/proyecto?${qPlan}`}>⬇️ Descargar</a>
                    </div>}
                    {!!decide && (
                      <details>
                        <summary className="tenue" style={{ cursor: 'pointer' }}>{f.tieneDoc ? '📤 Subir versión corregida / visada' : '📤 Subir documento'}</summary>
                        <form method="post" action={`/gestion/curso/${f.c.id}/proyecto`} encType="multipart/form-data" className="fila" style={{ marginTop: 6 }}>
                          <input type="hidden" name="volver" value={retorno} />
                          <input type="file" name="archivo" accept=".pdf,.doc,.docx" required />
                          <button className="btn chico primario" style={{ flex: 'none' }}>Subir</button>
                        </form>
                      </details>
                    )}
                  </td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
        <p className="tenue">Nombre de descarga: N°_Escuela_NombreCurso_{ciclo}. PDF o Word hasta 10 MB; los Word se descargan sin vista previa.</p>
      </div>

      <div className="panel">
        <div className="sub-titulo">Cronograma</div>
        <div className="leyenda-plan"><span className="tono-celeste">Voluntario</span><span className="tono-violeta">Obligatorio</span><span className="tono-ambar">Reservado, sin publicar</span></div>
        {!cronograma.length ? <p className="tenue">No hay cursos en este ciclo.</p> : (
          <div className="gantt">
            <span />
            <div className="meses">{MESES_CORTOS.map((m) => <span key={m}>{m}</span>)}</div>
            {cronograma.map((c) => {
              const f = porId.get(c.id);
              const reservado = !!f?.reservado;
              const rotulo = f?.cursada ? `🎓 ${f.cursada.etiqueta}` : '';
              return (
                <div key={c.id} style={{ display: 'contents' }}>
                  <Link href={`/gestion/curso/${c.id}`} title={rotulo ? `${c.nombre} · ${rotulo}` : c.nombre} style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    <span className="tenue">{sigla(deps, c.escuela)}</span> · {reservado ? '🗓️ ' : ''}{f?.cursada ? `🎓 ` : ''}{c.nombre}{f?.cursada ? <span className="tenue"> · año {f.cursada.k}/{f.cursada.n}</span> : null}
                  </Link>
                  <div className="barra-fondo" title={`${c.fecha_inicio} al ${c.fecha_fin} · ${ESTADOS_CURSO[c.estado].texto}${reservado ? ' · reservado en calendario anual' : ''}${rotulo ? ` · ${rotulo}` : ''}`}>
                    <div className={`barra ${c.caracter === 'Obligatorio' ? 'obligatorio' : ''}`}
                      style={{ left: `${pos(c.fecha_inicio)}%`, width: `${Math.max(0.6, pos(c.fecha_fin) - pos(c.fecha_inicio))}%`, ...(reservado ? { opacity: 0.55, outline: '1px dashed #64748b' } : {}) }} />
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <p className="tenue">Celeste: voluntario · violeta: obligatorio · 🗓️ barra tenue con borde punteado: reservado en el calendario anual, aún sin publicar · 🎓 carrera de varios años (la barra ocupa el tramo que cae en {ciclo}).</p>
      </div>

      <div className="grilla g2">
        <div className="panel">
          <div className="sub-titulo">Por escuela</div>
          <table className="tabla"><thead><tr><th>Escuela</th><th>Cursos</th><th>Publicados</th><th>Horas</th></tr></thead>
            <tbody>{porEscuela.map((r) => <tr key={r.e}><td>{sigla(deps, r.e)}</td><td>{r.n}</td><td>{r.pub}</td><td>{r.horas}</td></tr>)}</tbody></table>
        </div>
        <div className="panel">
          <div className="sub-titulo">Temas repetidos (candidatos a unificar)</div>
          {!pares.length ? <p className="tenue">No se detectaron temas repetidos.</p> : pares.map(([a, b, x]) => (
            <div key={`${a.id}${b.id}`} style={{ marginBottom: 8 }}>
              <b>{a.nombre}</b> <span className="tenue">({sigla(deps, a.escuela)})</span><br />
              ↔ <b>{b.nombre}</b> <span className="tenue">({sigla(deps, b.escuela)}) · {Math.round(x * 100)}%</span>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
