'use client';

import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import {
  AREAS, CARACTER, CARACTER_AYUDA, type Curso, type Docente, EVAL_SUGERIDA, GRUPOS, GRUPOS_POR_PUBLICO, HORAS_MINIMAS,
  MAX_HS_DIA_HABIL, MAX_HS_DIA_INTERNADO, MODALIDADES, PROMOCION, TIPO_MAX, TIPOS_CURSO, claveTipo, errorTipo, normalizarTipo,
} from '@/lib/catalogos';
import {
  cargaDiaria, cruces, diasCorridos, diasHabiles, fichaCompleta, pasoBasico, pasoContenidos, pasoDestinatarios, pasoDocentes, pasoFechas,
} from '@/lib/validar';

type Resultado = { ok: boolean; error?: string; id?: string };

/** Cada pantalla pide pocos datos; el botón «Siguiente» se habilita al completar lo mínimo de ese paso */
const PASOS = [
  { t: 'El curso', s: '¿De qué se trata?' },
  { t: 'Organización', s: '¿Quién lo organiza y cómo se cursa?' },
  { t: 'Destinatarios', s: '¿A quiénes va dirigido?' },
  { t: 'Fechas y horas', s: '¿Cuándo y cuánto dura?' },
  { t: 'Horario y lugar', s: '¿Dónde y en qué horario?' },
  { t: 'Docentes', s: '¿Quién lo dicta?' },
  { t: 'Contenidos', s: '¿Qué se enseña y cómo se evalúa?' },
  { t: 'Complementos', s: 'Datos opcionales que ayudan' },
];
const N = PASOS.length;
const DIAS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const HORARIOS = [
  { t: 'Mañana', d: '08:00', a: '12:00' }, { t: 'Tarde', d: '14:00', a: '18:00' }, { t: 'Jornada completa', d: '08:00', a: '17:00' },
];
const PUBLICOS = [
  { k: 'Oficiales', t: 'Oficiales', d: 'Superiores, Jefes y Subalternos', ico: '⭐' },
  { k: 'Suboficiales', t: 'Suboficiales y Agentes', d: 'Suboficiales y Agentes', ico: '🛡️' },
  { k: 'Ambos', t: 'Ambos', d: 'Oficiales y Suboficiales juntos', ico: '🤝' },
];
const GP = GRUPOS_POR_PUBLICO as unknown as Record<string, string[] | null>;
const gruposDe = (p: string) => (GP[p] ?? [...GRUPOS]) as string[];
const misma = (a: string[] = [], b: string[] = []) => a.length === b.length && [...a].sort().join('|') === [...b].sort().join('|');

const dmy = (v?: string | null) => (v ? v.slice(0, 10).split('-').reverse().join('/') : '—');

/** El horario se guarda como texto: «08:00 a 12:00 · Lun, Mar» (los días son opcionales) */
function leerHorario(h?: string | null) {
  const [hor, dias] = String(h ?? '').split(' · ');
  const [d, a] = (hor ?? '').split(' a ');
  return { d: d ?? '', a: a ?? '', dias: dias ? dias.split(', ').filter(Boolean) : [] };
}
const armarHorario = (d: string, a: string, dias: string[]) => `${d} a ${a}${dias.length ? ` · ${DIAS.filter((x) => dias.includes(x)).join(', ')}` : ''}`;

type Datos = Partial<Curso>;
type Props = {
  inicial: Datos;
  organizadores: string[];
  otros?: Partial<Curso>[];
  accion: (datos: Curso, enviar: boolean) => Promise<Resultado>;
  textoEnvio?: string;
  permitirBorrador?: boolean;
  alTerminar?: string;
  /** Si el link está dirigido a un público, solo se pueden elegir estos grupos */
  gruposPermitidos?: string[];
  /** A dónde llega la propuesta (aparece en la ficha): «la D.G.I.I.» o la escuela que avala */
  destinoEnvio?: string;
  /** Quién la presenta (aparece en la ficha) */
  solicitante?: string;
  /** Tipos de capacitación activos (vienen de la base); sin esto se usa el catálogo fijo */
  tipos?: string[];
};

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

function Alerta({ nivel, children }: { nivel: 'rojo' | 'ambar' | 'info' | 'ok'; children: React.ReactNode }) {
  const ico = { rojo: '⛔', ambar: '⚠️', info: 'ℹ️', ok: '✅' }[nivel];
  return <div className={`g-alerta ${nivel}`}><span>{ico}</span><div>{children}</div></div>;
}

/** Secciones de la ficha oficial: lo mismo que se ve, se descarga y se comparte */
function filasFicha(c: Datos, hd: number, dias: number) {
  const h = leerHorario(c.horario);
  return [
    { sec: 'El curso', filas: [
      ['Nombre', `${c.nombre ?? ''}${c.edicion ? ` (${c.edicion})` : ''}`], ['Tipo de capacitación', c.tipo], ['Carácter', c.caracter],
      ['Área temática', c.area], ['Organiza / dicta', c.organiza], ['Modalidad', `${c.modalidad ?? ''}${c.internado ? ' · régimen de internado' : ''}`],
    ], paso: 0 },
    { sec: 'Destinatarios', filas: [
      ['Dirigido a', c.destinatarios?.join(', ')], ...(c.tipo === PROMOCION ? [['Promociones', c.promociones]] : []), ['Cupo', `${c.cupo ?? ''} cursantes`],
    ], paso: 2 },
    { sec: 'Fechas y lugar', filas: [
      ['Inicio / fin', `${dmy(c.fecha_inicio)} al ${dmy(c.fecha_fin)}`],
      ['Carga horaria', `${c.horas ?? 0} hs reloj${hd ? ` · ${hd} hs por día (${dias} días ${c.internado ? 'corridos' : 'hábiles'})` : ''}`],
      ['Horario', h.d ? `${h.d} a ${h.a}${h.dias.length ? ` · ${h.dias.join(', ')}` : ''}` : ''], ['Lugar / plataforma', c.lugar],
      ...(c.caracter === 'Voluntario' ? [['Inscripción', `${dmy(c.inscripcion_desde)} al ${dmy(c.inscripcion_hasta)}`]] : []),
    ], paso: 3 },
    { sec: 'Docentes', filas: (c.docentes ?? []).filter((d) => d.nombre?.trim()).map((d, i) => [
      `Docente ${i + 1}`, [d.nombre, d.titulo, d.organismo, d.contacto].filter(Boolean).join(' · '),
    ]), paso: 5 },
    { sec: 'Contenidos', filas: [
      ['Objetivo', c.objetivos], ['Contenidos mínimos', c.contenidos], ['Evaluación', c.evaluacion],
      ...(c.normativa ? [['Normativa', c.normativa]] : []), ...(c.certifica ? [['Certificación', c.certifica]] : []),
      ...(c.requisitos ? [['Requisitos', c.requisitos]] : []),
    ], paso: 6 },
  ] as { sec: string; filas: (string | undefined | null)[][]; paso: number }[];
}

function textoWhatsApp(c: Datos, hd: number, para: string, quien: string) {
  const h = leerHorario(c.horario);
  return [
    `*Propuesta de capacitación ${c.ciclo ?? ''}*`, `*${c.nombre ?? ''}*`,
    `${c.tipo ?? ''} · ${c.caracter ?? ''} · ${c.modalidad ?? ''}`,
    `Fechas: ${dmy(c.fecha_inicio)} al ${dmy(c.fecha_fin)}${h.d ? ` · ${h.d} a ${h.a}` : ''}`,
    `Carga: ${c.horas ?? 0} hs${hd ? ` (${hd} hs/día)` : ''} · Cupo: ${c.cupo ?? ''}`,
    `Dirigido a: ${c.destinatarios?.join(', ') ?? ''}`, `Lugar: ${c.lugar || '—'}`,
    ...(quien ? [`Presenta: ${quien}`] : []), ...(para ? [`Destino: ${para}`] : []),
  ].join('\n');
}

/** Comprobante oficial en PDF real (A4): se arma en el navegador con pdf-lib y se descarga directo, también desde el celular */
async function descargarComprobantePdf(c: Datos, hd: number, dias: number, para: string, quien: string, codigo?: string) {
  const { pdfComprobante } = await import('@/lib/pdf'); // carga diferida: pdf-lib solo se baja al tocar el botón
  const texto = (v: unknown) => String(v ?? '');
  const bytes = await pdfComprobante({
    ciclo: c.ciclo ?? '',
    recepcion: [
      ['Código de recepción', codigo === undefined ? 'Se asigna al enviar la propuesta' : codigo ? `CAP-${c.ciclo ?? ''}-${codigo.replace(/-/g, '').slice(0, 8).toUpperCase()}` : 'Registrada'],
      ['Estado', codigo === undefined ? 'Vista previa – la propuesta aún no fue enviada' : 'Recibida – pendiente de revisión y aprobación'],
      ['Dependencia que propone', texto(c.propone || quien)],
      ['Escuela emisora / destino', texto(para || c.escuela)],
      ['Referente que cargó', texto(quien)],
      ['Curso', `${texto(c.nombre)}${c.edicion ? ` (${c.edicion})` : ''}`],
      ['Modalidad', texto(c.modalidad)],
      ['Público destinatario', (c.destinatarios ?? []).join(', ')],
      ['Fechas', `${dmy(c.fecha_inicio)} al ${dmy(c.fecha_fin)}`],
      ['Carga horaria', `${c.horas ?? 0} hs reloj${hd ? ` · ${hd} hs por día (${dias} días ${c.internado ? 'corridos' : 'hábiles'})` : ''}`],
    ],
    secciones: filasFicha(c, hd, dias).map((s) => ({ sec: s.sec, filas: s.filas.map(([k, v]) => [texto(k), texto(v)]) })),
  });
  const blob = new Blob([new Uint8Array(bytes)], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Comprobante-propuesta-${(c.nombre ?? 'curso').normalize('NFD').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-').slice(0, 50) || 'curso'}.pdf`;
  a.rel = 'noopener';
  document.body.appendChild(a);
  if (!('download' in a)) window.open(url, '_blank'); // navegadores móviles viejos sin atributo download
  else a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function FichaOficial({ c, hd, dias, para, quien, codigo, alEditar }: { c: Datos; hd: number; dias: number; para: string; quien: string; codigo?: string; alEditar?: (n: number) => void }) {
  const [generando, setGenerando] = useState(false);
  const [falla, setFalla] = useState('');
  const descargar = async () => {
    setGenerando(true); setFalla('');
    try { await descargarComprobantePdf(c, hd, dias, para, quien, codigo); } catch { setFalla('No se pudo generar el PDF. Probá de nuevo.'); } finally { setGenerando(false); }
  };
  const compartir = () => window.open(`https://wa.me/?text=${encodeURIComponent(textoWhatsApp(c, hd, para, quien))}`, '_blank', 'noopener');
  return (
    <div>
      <article className="g-ficha">
        <header className="g-ficha-cab">
          <small>Policía de Tucumán · D.G.I.I. · Plan Anual de Capacitación {c.ciclo}</small>
          <h2>{c.nombre}</h2>
          {(quien || para) && <p>{quien && <>Presenta: <b>{quien}</b></>}{quien && para && ' · '}{para && <>Destino: <b>{para}</b></>}</p>}
        </header>
        {filasFicha(c, hd, dias).map((s) => s.filas.length > 0 && (
          <section key={s.sec} className="g-ficha-sec">
            <div className="g-ficha-tit"><b>{s.sec}</b>{alEditar && <button type="button" className="g-link" onClick={() => alEditar(s.paso)}>✏️ Editar</button>}</div>
            <dl>{s.filas.map(([k, v]) => <div key={`${s.sec}${k}`}><dt>{k}</dt><dd>{v || '—'}</dd></div>)}</dl>
          </section>
        ))}
      </article>
      <div className="g-acciones">
        <button type="button" className="g-btn" disabled={generando} onClick={descargar}>{generando ? 'Generando PDF…' : '⬇️ Descargar comprobante (PDF)'}</button>
        <button type="button" className="g-btn" onClick={compartir}>📲 Compartir por WhatsApp</button>
      </div>
      {falla && <Alerta nivel="rojo">{falla}</Alerta>}
    </div>
  );
}

export function FormCurso({
  inicial, organizadores, otros = [], accion, textoEnvio = 'Enviar a D.G.I.I.', permitirBorrador = true, alTerminar,
  gruposPermitidos, destinoEnvio = '', solicitante = '', tipos,
}: Props) {
  const base = useMemo<Datos>(() => ({
    caracter: 'Voluntario', modalidad: 'Presencial', cupo: 30, horas: 20, internado: false, destinatarios: [],
    docentes: [{ nombre: '', titulo: '', organismo: '', contacto: '' }], evaluacion: EVAL_SUGERIDA, ...inicial,
  }), []); // eslint-disable-line react-hooks/exhaustive-deps
  const [c, setC] = useState<Datos>(base);
  const [paso, setPaso] = useState(inicial.id ? N : 0);
  const [errores, setErrores] = useState<string[]>([]);
  const [hecho, setHecho] = useState<{ r: Resultado; c: Datos } | null>(null);
  const [pendiente, empezar] = useTransition();
  const [orgOtro, setOrgOtro] = useState(!!inicial.organiza && !organizadores.includes(inicial.organiza));
  const [confirmo, setConfirmo] = useState(false);
  const [verCiclo, setVerCiclo] = useState(!inicial.ciclo);
  const [afinar, setAfinar] = useState(false);
  const [listaTipos, setListaTipos] = useState<string[]>(() => (tipos?.length ? tipos : [...TIPOS_CURSO]));
  const [otroTipo, setOtroTipo] = useState(false);
  const [borrador, setBorrador] = useState<{ c: Datos; paso: number; orgOtro: boolean; ts: number } | null>(null);
  const [guardado, setGuardado] = useState('');
  const listo = useRef(false);

  const poner = (k: keyof Curso, v: any) => setC((x) => ({ ...x, [k]: v }));
  const llave = () => `capdgii:curso:${window.location.pathname}:${inicial.id ?? 'nuevo'}`;

  // ── Borrador local: se guarda solo y se ofrece recuperarlo si se cerró la ventana o se perdió la señal
  useEffect(() => {
    try {
      const g = JSON.parse(localStorage.getItem(llave()) ?? 'null');
      if (g?.c && (g.c.nombre || g.c.fecha_inicio || g.c.objetivos)) setBorrador(g);
    } catch { /* sin almacenamiento: sigue sin borrador */ }
    listo.current = true;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!listo.current || hecho || borrador) return;
    const t = setTimeout(() => {
      try {
        localStorage.setItem(llave(), JSON.stringify({ c, paso, orgOtro, ts: Date.now() }));
        setGuardado(new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }));
      } catch { /* ignorar */ }
    }, 500);
    return () => clearTimeout(t);
  }, [c, paso, orgOtro, hecho, borrador]); // eslint-disable-line react-hooks/exhaustive-deps

  const borrarBorrador = () => { try { localStorage.removeItem(llave()); } catch { /* ignorar */ } };
  const recuperar = () => {
    if (!borrador) return;
    setC({ ...base, ...borrador.c, id: inicial.id });
    setOrgOtro(borrador.orgOtro);
    setOtroTipo(!!borrador.c.tipo && !listaTipos.some((t) => claveTipo(t) === claveTipo(borrador.c.tipo ?? '')));
    setPaso(Math.min(borrador.paso, N));
    setBorrador(null);
  };
  const descartar = () => { borrarBorrador(); setBorrador(null); };

  // ── Cálculos y alertas en tiempo real
  const fechas = pasoFechas(c);
  const hd = cargaDiaria(Number(c.horas), c.fecha_inicio, c.fecha_fin, !!c.internado);
  const dias = c.internado ? diasCorridos(c.fecha_inicio, c.fecha_fin) : diasHabiles(c.fecha_inicio, c.fecha_fin);
  const tope = c.internado ? MAX_HS_DIA_INTERNADO : MAX_HS_DIA_HABIL;
  const choques = useMemo(() => cruces(c, otros), [c, otros]);
  const revision = useMemo(() => { const f = fichaCompleta(c); return { ...f, avisos: [...f.avisos, ...choques] }; }, [c, choques]);
  const h = leerHorario(c.horario);
  const ponerHorario = (d: string, a: string, ds: string[]) => poner('horario', armarHorario(d, a, ds));

  const faltan = (n: number): string[] => {
    switch (n) {
      case 0: return pasoBasico({ ...c, area: 'x', organiza: 'x', modalidad: 'x' } as Datos);
      case 1: return pasoBasico({ ...c, nombre: 'x'.repeat(8), caracter: 'Voluntario', tipo: 'x' } as Datos);
      case 2: return pasoDestinatarios(c);
      case 3: return pasoFechas({ ...c, horario: 'x', lugar: 'x', caracter: 'Obligatorio' }).errores;
      case 4: return pasoFechas(c).errores.filter((e) => /horario|lugar|inscripci/i.test(e));
      case 5: return pasoDocentes(c);
      case 6: return pasoContenidos(c);
      default: return [];
    }
  };
  // Tipo nuevo escrito a mano: avisa antes de seguir si el nombre no sirve
  const nuevoTipo = otroTipo ? normalizarTipo(c.tipo ?? '') : '';
  const tipoExistente = nuevoTipo ? listaTipos.find((t) => claveTipo(t) === claveTipo(nuevoTipo)) : undefined;
  const errorOtro = otroTipo && nuevoTipo && !tipoExistente ? errorTipo(nuevoTipo) : null;
  const extraTipo = paso === 0 ? [...(errorOtro ? [errorOtro] : []), ...(tipoExistente ? [`Tocá «Elegir ${tipoExistente}»: ese tipo ya existe.`] : [])] : [];
  const pendientes = paso < N ? [...faltan(paso), ...extraTipo] : [];

  const ir = (n: number) => {
    setErrores([]);
    setPaso(n);
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const guardar = (enviar: boolean) => empezar(async () => {
    const r = await accion(c as Curso, enviar);
    if (r.ok) {
      borrarBorrador();
      // Si era un tipo nuevo, ya queda en las tarjetas para el próximo curso que cargue en esta misma pantalla
      if (otroTipo && c.tipo) {
        const n = normalizarTipo(c.tipo);
        setListaTipos((l) => (l.some((t) => claveTipo(t) === claveTipo(n)) ? l : [...l, n]));
      }
      setHecho({ r, c });
      if (alTerminar) window.location.href = alTerminar.replace('{id}', r.id ?? '');
    } else setErrores([r.error ?? 'No se pudo guardar.']);
  });

  // ── Envío hecho: comprobante
  if (hecho?.r.ok && !alTerminar) {
    return (
      <div className="guia">
        <div className="g-tarjeta">
          <Alerta nivel="ok"><b>¡Propuesta enviada!</b> Quedó registrada{destinoEnvio ? ` y llegó a ${destinoEnvio}` : ''}. Guardá el comprobante.</Alerta>
          <FichaOficial c={hecho.c} hd={hd} dias={dias} para={destinoEnvio} quien={solicitante} codigo={hecho.r.id ?? ''} />
          <div className="g-nav">
            <span />
            <button type="button" className="g-btn primario" onClick={() => {
              setHecho(null); setPaso(0); setConfirmo(false); setOrgOtro(false); setOtroTipo(false);
              setC({ ...base, id: undefined, nombre: '', edicion: '', fecha_inicio: '', fecha_fin: '', horario: '', lugar: '', objetivos: '', contenidos: '', docentes: [{ nombre: '', titulo: '', organismo: '', contacto: '' }] });
              window.scrollTo({ top: 0 });
            }}>➕ Cargar otro curso</button>
          </div>
        </div>
      </div>
    );
  }

  const publicoActual = PUBLICOS.find((p) => misma(c.destinatarios, gruposDe(p.k)))?.k;
  const permitido = (g: string) => !gruposPermitidos?.length || gruposPermitidos.includes(g);
  const publicoPermitido = (k: string) => gruposDe(k).every(permitido);
  const gruposVisibles = (GRUPOS as readonly string[]).filter(permitido);

  const esFinal = paso >= N;
  const info = !esFinal ? PASOS[paso] : { t: 'Vista previa', s: 'Revisá la ficha antes de enviar' };
  const parecidos = choques.filter((x) => x.startsWith('Tema parecido'));
  const superpuestos = choques.filter((x) => !x.startsWith('Tema parecido'));

  return (
    <div className="guia">
      {borrador && (
        <div className="g-tarjeta g-borrador">
          <Alerta nivel="info">
            <b>Tenés una carga sin terminar</b>{borrador.c.nombre ? `: «${borrador.c.nombre}»` : ''} (guardada el {new Date(borrador.ts).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}).
          </Alerta>
          <div className="g-acciones">
            <button type="button" className="g-btn primario" onClick={recuperar}>Continuar donde quedé</button>
            <button type="button" className="g-btn" onClick={descartar}>Empezar de cero</button>
          </div>
        </div>
      )}

      <div className="g-progreso">
        <div className="g-progreso-txt">
          <b>{esFinal ? 'Revisión final' : `Paso ${paso + 1} de ${N}`}</b><span>{info.t}</span>
        </div>
        <div className="g-barra"><i style={{ width: `${esFinal ? 100 : ((paso + 1) / (N + 1)) * 100}%` }} /></div>
      </div>

      <div className="g-tarjeta">
        <h2 className="g-titulo">{info.s}</h2>
        {errores.length > 0 && <Alerta nivel="rojo">{errores.map((e) => <div key={e}>{e}</div>)}</Alerta>}

        {/* 1 · El curso */}
        {paso === 0 && (
          <>
            <Campo etiqueta="Nombre del curso" ayuda="El nombre completo, como figurará en el certificado." ejemplo="Curso Básico de Tiro Táctico — mínimo 15 hs totales">
              <input value={c.nombre ?? ''} onChange={(e) => poner('nombre', e.target.value)} maxLength={200} autoFocus />
            </Campo>
            {parecidos.map((a) => <Alerta key={a} nivel="ambar">{a}</Alerta>)}
            <Campo etiqueta="Edición (opcional)" ayuda="Solo si el curso ya se dictó antes." ejemplo="III°">
              <input value={c.edicion ?? ''} onChange={(e) => poner('edicion', e.target.value)} maxLength={20} />
            </Campo>
            <Campo etiqueta="Tipo de capacitación" ayuda="Tocá la opción que mejor lo describe.">
              <div className="g-opciones">
                {listaTipos.map((x) => (
                  <button type="button" key={x} className={`g-op chica ${!otroTipo && c.tipo === x ? 'activa' : ''}`}
                    onClick={() => { setOtroTipo(false); poner('tipo', x); }}>{x}</button>
                ))}
                <button type="button" className={`g-op chica g-op-nuevo ${otroTipo ? 'activa' : ''}`}
                  onClick={() => { if (!otroTipo) { setOtroTipo(true); poner('tipo', ''); } }} aria-expanded={otroTipo}>
                  ＋ Otro tipo (agregar nuevo)
                </button>
              </div>
            </Campo>
            {otroTipo && (
              <div className="g-nuevo-tipo">
                <Campo etiqueta="Nombre del nuevo tipo" ayuda="Escribilo como querés que figure. Si lo cargan en mayúsculas o minúsculas, el sistema lo deja prolijo. Si ya existe, usa el que está." ejemplo="Jornada, Conversatorio, Diplomatura...">
                  <input value={c.tipo ?? ''} onChange={(e) => poner('tipo', e.target.value)} maxLength={TIPO_MAX} autoFocus placeholder="Ej.: Conversatorio" />
                </Campo>
                {errorOtro && <Alerta nivel="rojo">{errorOtro}</Alerta>}
                {tipoExistente && (
                  <Alerta nivel="info">
                    Ya existe el tipo <b>«{tipoExistente}»</b>: se va a usar ese, no se crea uno repetido.{' '}
                    <button type="button" className="g-link" onClick={() => { setOtroTipo(false); poner('tipo', tipoExistente); }}>Elegir «{tipoExistente}»</button>
                  </Alerta>
                )}
                {nuevoTipo && !tipoExistente && !errorOtro && (
                  <Alerta nivel="ok">Se agregará como <b>«{nuevoTipo}»</b> al enviar la propuesta y quedará disponible para todos los próximos formularios.</Alerta>
                )}
              </div>
            )}
            <Campo etiqueta="Carácter">
              <div className="g-opciones">
                {CARACTER.map((x) => (
                  <button type="button" key={x} className={`g-op ${c.caracter === x ? 'activa' : ''}`} onClick={() => poner('caracter', x)}>
                    <b>{x}</b><small>{CARACTER_AYUDA[x]}</small>
                  </button>
                ))}
              </div>
            </Campo>
            <div className="g-ciclo">
              Ciclo lectivo <b>{c.ciclo ?? '—'}</b>
              <button type="button" className="g-link" onClick={() => setVerCiclo(!verCiclo)}>{verCiclo ? 'Listo' : 'Cambiar'}</button>
              {verCiclo && <input type="number" style={{ maxWidth: 110 }} value={c.ciclo ?? ''} onChange={(e) => poner('ciclo', Number(e.target.value))} />}
            </div>
          </>
        )}

        {/* 2 · Organización */}
        {paso === 1 && (
          <>
            <Campo etiqueta="Área temática" ayuda="El campo de conocimiento al que pertenece el curso.">
              <select value={c.area ?? ''} onChange={(e) => poner('area', e.target.value)}>
                <option value="">Elegí un área…</option>{AREAS.map((a) => <option key={a}>{a}</option>)}
              </select>
            </Campo>
            <Campo etiqueta="Organiza / dicta" ayuda="La escuela, unidad u organismo responsable. Si no está en la lista, elegí «Otro».">
              <select value={orgOtro ? '__otro' : (c.organiza ?? '')} onChange={(e) => {
                if (e.target.value === '__otro') { setOrgOtro(true); poner('organiza', ''); } else { setOrgOtro(false); poner('organiza', e.target.value); }
              }}>
                <option value="">Elegí quién lo organiza…</option>{organizadores.map((o) => <option key={o}>{o}</option>)}<option value="__otro">Otro (escribir)</option>
              </select>
              {orgOtro && <input style={{ marginTop: 8 }} value={c.organiza ?? ''} onChange={(e) => poner('organiza', e.target.value)} placeholder="¿Quién lo organiza?" />}
            </Campo>
            <Campo etiqueta="Modalidad" ayuda="Cómo se cursa.">
              <div className="g-opciones">
                {MODALIDADES.map((x) => <button type="button" key={x} className={`g-op chica ${c.modalidad === x ? 'activa' : ''}`} onClick={() => poner('modalidad', x)}>{x}</button>)}
              </div>
            </Campo>
          </>
        )}

        {/* 3 · Destinatarios */}
        {paso === 2 && (
          <>
            <Campo etiqueta="Público" ayuda="Tocá una opción; después podés afinar los grupos.">
              <div className="g-opciones">
                {PUBLICOS.map((p) => {
                  const ok = publicoPermitido(p.k);
                  return (
                    <button type="button" key={p.k} disabled={!ok} className={`g-op ${publicoActual === p.k ? 'activa' : ''}`}
                      onClick={() => poner('destinatarios', gruposDe(p.k))}>
                      <span className="g-ico">{p.ico}</span><b>{p.t}</b><small>{ok ? p.d : 'No habilitado en este link'}</small>
                    </button>
                  );
                })}
              </div>
              <button type="button" className="g-link" onClick={() => setAfinar(!afinar)}>{afinar ? 'Ocultar grupos' : 'Afinar por grupos (opcional)'}</button>
              {afinar && (
                <div className="g-opciones" style={{ marginTop: 8 }}>
                  {gruposVisibles.map((g) => {
                    const sel = c.destinatarios?.includes(g);
                    return <button type="button" key={g} className={`g-op chica ${sel ? 'activa' : ''}`}
                      onClick={() => poner('destinatarios', sel ? c.destinatarios!.filter((x) => x !== g) : [...(c.destinatarios ?? []), g])}>{sel ? '✓ ' : ''}{g}</button>;
                  })}
                </div>
              )}
              {!!c.destinatarios?.length && <p className="g-ayuda">Elegidos: {c.destinatarios.join(', ')}.</p>}
            </Campo>
            <Campo etiqueta="Cupo de cursantes" ayuda="Cuántas personas pueden cursar como máximo." ejemplo="30">
              <div className="g-opciones">
                {[15, 20, 30, 40, 60].map((n) => <button type="button" key={n} className={`g-op chica ${Number(c.cupo) === n ? 'activa' : ''}`} onClick={() => poner('cupo', n)}>{n}</button>)}
                <input type="number" min={1} style={{ maxWidth: 110 }} value={c.cupo ?? ''} onChange={(e) => poner('cupo', Number(e.target.value))} aria-label="Cupo" />
              </div>
            </Campo>
            {c.tipo === PROMOCION && (
              <Campo etiqueta="Promociones de egreso" ayuda="Año o años de egreso a quienes va dirigido (anteriores al ciclo)." ejemplo="2017 o 2014, 2017">
                <input value={c.promociones ?? ''} onChange={(e) => poner('promociones', e.target.value)} />
              </Campo>
            )}
          </>
        )}

        {/* 4 · Fechas y horas */}
        {paso === 3 && (
          <>
            <div className="g-dos">
              <Campo etiqueta="Inicio" ayuda="Primer día de clase."><input type="date" value={c.fecha_inicio ?? ''} onChange={(e) => poner('fecha_inicio', e.target.value)} /></Campo>
              <Campo etiqueta="Fin" ayuda="Último día."><input type="date" value={c.fecha_fin ?? ''} min={c.fecha_inicio ?? undefined} onChange={(e) => poner('fecha_fin', e.target.value)} /></Campo>
            </div>
            <Campo etiqueta="Horas reloj en total" ayuda={`Suma de todas las clases. El reglamento fija un mínimo de ${HORAS_MINIMAS} hs.`} ejemplo="20">
              <div className="g-opciones">
                {[15, 20, 30, 40, 60].map((n) => <button type="button" key={n} className={`g-op chica ${Number(c.horas) === n ? 'activa' : ''}`} onClick={() => poner('horas', n)}>{n} hs</button>)}
                <input type="number" min={0} step={1} style={{ maxWidth: 110 }} value={c.horas ?? ''} onChange={(e) => poner('horas', Number(e.target.value))} aria-label="Horas reloj" />
              </div>
            </Campo>
            <Campo etiqueta="Régimen" ayuda="El internado permite jornadas más largas e incluye fines de semana.">
              <div className="g-opciones">
                <button type="button" className={`g-op ${!c.internado ? 'activa' : ''}`} onClick={() => poner('internado', false)}><b>Cursada normal</b><small>Días hábiles · máx. {MAX_HS_DIA_HABIL} hs por día</small></button>
                <button type="button" className={`g-op ${c.internado ? 'activa' : ''}`} onClick={() => poner('internado', true)}><b>Internado</b><small>Días corridos · máx. {MAX_HS_DIA_INTERNADO} hs por día</small></button>
              </div>
            </Campo>
            {c.fecha_inicio && c.fecha_fin && Number(c.horas) > 0 && dias > 0 && (
              <p className="g-calculo">📐 {dias} {c.internado ? 'días corridos' : 'días hábiles'} · <b>{hd} hs por día</b></p>
            )}
            {fechas.errores.filter((e) => /hs por|no hay días hábiles/.test(e)).map((e) => <Alerta key={e} nivel="rojo">{e}</Alerta>)}
            {hd > 0 && hd <= tope && <Alerta nivel="ok">La carga diaria ({hd} hs) está dentro del máximo reglamentario: {MAX_HS_DIA_HABIL} hs en días hábiles / {MAX_HS_DIA_INTERNADO} hs en internado.</Alerta>}
            {fechas.avisos.map((a) => <Alerta key={a} nivel="ambar">{a}</Alerta>)}
            {superpuestos.map((a) => <Alerta key={a} nivel="ambar">{a}</Alerta>)}
            {parecidos.map((a) => <Alerta key={a} nivel="ambar">{a}</Alerta>)}
          </>
        )}

        {/* 5 · Horario y lugar */}
        {paso === 4 && (
          <>
            <Campo etiqueta="Horario de cursada" ayuda="Tocá un horario típico o elegí la hora exacta." ejemplo="de 08:00 a 12:00">
              <div className="g-opciones">
                {HORARIOS.map((x) => <button type="button" key={x.t} className={`g-op chica ${h.d === x.d && h.a === x.a ? 'activa' : ''}`} onClick={() => ponerHorario(x.d, x.a, h.dias)}>{x.t} <small>{x.d}–{x.a}</small></button>)}
              </div>
              <div className="g-dos" style={{ marginTop: 8 }}>
                <input type="time" value={h.d} onChange={(e) => ponerHorario(e.target.value, h.a, h.dias)} aria-label="Hora de inicio" />
                <input type="time" value={h.a} onChange={(e) => ponerHorario(h.d, e.target.value, h.dias)} aria-label="Hora de fin" />
              </div>
            </Campo>
            <Campo etiqueta="Días de cursada (opcional)" ayuda="Tocá los días en que hay clase.">
              <div className="g-opciones">
                {DIAS.map((d) => {
                  const sel = h.dias.includes(d);
                  return <button type="button" key={d} className={`g-op chica dia ${sel ? 'activa' : ''}`} disabled={!h.d || !h.a}
                    onClick={() => ponerHorario(h.d, h.a, sel ? h.dias.filter((x) => x !== d) : [...h.dias, d])}>{d}</button>;
                })}
              </div>
              <div className="g-opciones" style={{ marginTop: 8 }}>
                <button type="button" className="g-link" disabled={!h.d || !h.a} onClick={() => ponerHorario(h.d, h.a, DIAS.slice(0, 5))}>Lunes a viernes</button>
                <button type="button" className="g-link" disabled={!h.d || !h.a} onClick={() => ponerHorario(h.d, h.a, DIAS.slice(5))}>Fines de semana</button>
                <button type="button" className="g-link" disabled={!h.d || !h.a} onClick={() => ponerHorario(h.d, h.a, [...DIAS])}>Todos los días</button>
              </div>
            </Campo>
            <Campo etiqueta={['Presencial', 'Semipresencial'].includes(c.modalidad ?? '') ? 'Lugar de realización' : 'Plataforma o enlace (opcional)'}
              ayuda="Dirección o sala donde se cursa." ejemplo="Escuela Superior de Policía, Italia 2605">
              <input value={c.lugar ?? ''} onChange={(e) => poner('lugar', e.target.value)} maxLength={200} />
              {c.escuela && c.lugar !== c.escuela && <button type="button" className="g-link" onClick={() => poner('lugar', c.escuela)}>Usar «{c.escuela}»</button>}
            </Campo>
            {c.caracter === 'Voluntario' && (
              <Campo etiqueta="Período de inscripción" ayuda="El curso es voluntario: indicá cuándo abre y cierra la inscripción (antes del inicio)." ejemplo="del 01/02 al 28/02">
                <div className="g-dos">
                  <input type="date" value={c.inscripcion_desde ?? ''} onChange={(e) => poner('inscripcion_desde', e.target.value)} aria-label="Inscripción desde" />
                  <input type="date" value={c.inscripcion_hasta ?? ''} max={c.fecha_inicio ?? undefined} onChange={(e) => poner('inscripcion_hasta', e.target.value)} aria-label="Inscripción hasta" />
                </div>
              </Campo>
            )}
          </>
        )}

        {/* 6 · Docentes */}
        {paso === 5 && (
          <>
            <p className="g-intro">Cargá al menos un docente o instructor responsable. Indicá su título <i>o</i> el organismo del que depende.</p>
            {(c.docentes ?? []).map((d, i) => {
              const cambiar = (k: keyof Docente, v: string) => poner('docentes', c.docentes!.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
              return (
                <div key={i} className="g-docente">
                  <div className="g-ficha-tit"><b>Docente {i + 1}</b>
                    {(c.docentes?.length ?? 0) > 1 && <button type="button" className="g-link" onClick={() => poner('docentes', c.docentes!.filter((_, j) => j !== i))}>✕ Quitar</button>}
                  </div>
                  <Campo etiqueta="Jerarquía y nombre" ejemplo="Crio. Insp. Raúl Lobo"><input value={d.nombre} onChange={(e) => cambiar('nombre', e.target.value)} /></Campo>
                  <Campo etiqueta="Título o función" ejemplo="Instructor de tiro, Lic. en Seguridad"><input value={d.titulo ?? ''} onChange={(e) => cambiar('titulo', e.target.value)} /></Campo>
                  <div className="g-dos">
                    <Campo etiqueta="Organismo" ejemplo="C.I.T.T.U."><input value={d.organismo ?? ''} onChange={(e) => cambiar('organismo', e.target.value)} /></Campo>
                    <Campo etiqueta="Celular o email" ejemplo="3815123456"><input value={d.contacto ?? ''} onChange={(e) => cambiar('contacto', e.target.value)} /></Campo>
                  </div>
                </div>
              );
            })}
            <button type="button" className="g-btn" onClick={() => poner('docentes', [...(c.docentes ?? []), { nombre: '', titulo: '', organismo: '', contacto: '' }])}>➕ Agregar otro docente</button>
          </>
        )}

        {/* 7 · Contenidos */}
        {paso === 6 && (
          <>
            <Campo etiqueta="Objetivo" ayuda={`¿Para qué sirve el curso? Mínimo 30 letras (llevás ${(c.objetivos ?? '').trim().length}).`} ejemplo="Que el cursante pueda actuar con seguridad en intervenciones con arma de fuego en vía pública.">
              <textarea rows={3} value={c.objetivos ?? ''} onChange={(e) => poner('objetivos', e.target.value)} />
            </Campo>
            <Campo etiqueta="Contenidos mínimos" ayuda={`Los temas o unidades, uno por renglón. Mínimo 60 letras (llevás ${(c.contenidos ?? '').trim().length}).`} ejemplo="1. Normas de seguridad con el arma · 2. Posiciones de tiro · 3. Práctica en pista">
              <textarea rows={6} value={c.contenidos ?? ''} onChange={(e) => poner('contenidos', e.target.value)} />
            </Campo>
            <Campo etiqueta="Evaluación y aprobación" ayuda="Cómo se evalúa y qué hay que cumplir para aprobar. Ya tiene un texto sugerido: editalo si hace falta.">
              <textarea rows={3} value={c.evaluacion ?? ''} onChange={(e) => poner('evaluacion', e.target.value)} />
            </Campo>
          </>
        )}

        {/* 8 · Complementos (opcional) */}
        {paso === 7 && (
          <>
            <p className="g-intro">Todo esto es opcional, pero ayuda a que la propuesta se apruebe más rápido. Podés dejarlo vacío y continuar.</p>
            <Campo etiqueta="Requisitos para los cursantes" ejemplo="Certificado de aptitud física; arma provista, 2 cargadores y 50 cartuchos.">
              <textarea rows={2} value={c.requisitos ?? ''} onChange={(e) => poner('requisitos', e.target.value)} />
            </Campo>
            <Campo etiqueta="Normativa de referencia" ayuda="Leyes, decretos o protocolos, con número y año." ejemplo="Ley 24.449 de Tránsito">
              <textarea rows={2} value={c.normativa ?? ''} onChange={(e) => poner('normativa', e.target.value)} />
            </Campo>
            <Campo etiqueta="Certificación que se entrega" ejemplo="Certificado de aprobación con carga horaria">
              <input value={c.certifica ?? ''} onChange={(e) => poner('certifica', e.target.value)} />
            </Campo>
            <Campo etiqueta="Texto breve para la cartelera" ayuda="Dos frases para invitar a anotarse (máx. 400 letras).">
              <textarea rows={2} maxLength={400} value={c.difusion ?? ''} onChange={(e) => poner('difusion', e.target.value)} />
            </Campo>
          </>
        )}

        {/* Vista previa tipo ficha oficial */}
        {esFinal && (
          <>
            {revision.errores.length > 0 && (
              <Alerta nivel="rojo"><b>Antes de enviar completá:</b>{revision.errores.map((e) => <div key={e}>• {e}</div>)}</Alerta>
            )}
            {revision.avisos.map((a) => <Alerta key={a} nivel="ambar">{a}</Alerta>)}
            {!revision.errores.length && !revision.avisos.length && <Alerta nivel="ok">La ficha está completa y sin observaciones.</Alerta>}
            <FichaOficial c={c} hd={hd} dias={dias} para={destinoEnvio} quien={solicitante} alEditar={ir} />
            <label className="g-check g-confirmo">
              <input type="checkbox" checked={confirmo} onChange={(e) => setConfirmo(e.target.checked)} />
              Revisé los datos de la ficha y son correctos.
            </label>
          </>
        )}

        {/* Navegación */}
        <div className="g-nav">
          {paso > 0 ? <button type="button" className="g-btn" onClick={() => ir(paso - 1)}>← Volver</button> : <span />}
          {!esFinal ? (
            <button type="button" className="g-btn primario" disabled={pendientes.length > 0} onClick={() => ir(paso + 1)}>
              {paso === N - 1 ? 'Ver ficha final →' : 'Siguiente →'}
            </button>
          ) : (
            <div className="g-envio">
              {permitirBorrador && <button type="button" className="g-btn" disabled={pendiente} onClick={() => guardar(false)}>💾 Guardar borrador</button>}
              <button type="button" className="g-btn primario" disabled={pendiente || revision.errores.length > 0 || !confirmo} onClick={() => guardar(true)}>
                {pendiente ? 'Enviando…' : `📤 ${textoEnvio}`}
              </button>
            </div>
          )}
        </div>
        {!esFinal && pendientes.length > 0 && (
          <div className="g-falta">Para seguir, falta: {pendientes.map((e) => <span key={e}>{e} </span>)}</div>
        )}
        {esFinal && !confirmo && revision.errores.length === 0 && <p className="g-falta">Marcá la casilla de confirmación para habilitar el envío.</p>}
        <p className="g-guardado">{guardado ? `💾 Avance guardado en este dispositivo a las ${guardado}.` : 'Tu avance se guarda solo en este dispositivo.'}</p>
      </div>
    </div>
  );
}
