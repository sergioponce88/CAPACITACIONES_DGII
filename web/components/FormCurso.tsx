'use client';

import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import './form-color.css';
import {
  AREAS, CARACTER, CARACTER_AYUDA, type Curso, type Docente, EVAL_SUGERIDA, GRUPOS, GRUPOS_POR_PUBLICO,
  MAX_HS_DIA_HABIL, MAX_HS_DIA_INTERNADO, MODALIDADES, PROMOCION, TIPO_MAX, TIPOS_CURSO, claveTipo, errorTipo, normalizarTipo,
} from '@/lib/catalogos';
import {
  cargaDiaria, cruces, diasCorridos, diasHabiles, fichaCompleta, notaActividadBreve, pasoBasico, pasoContenidos, pasoDestinatarios, pasoDocentes, pasoFechas,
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

/** Carreras plurianuales: el ciclo es el año de inicio y el último año sale de la fecha de fin (o de la duración en años elegida) */
const anioDe = (v?: string | null) => (v ? Number(v.slice(0, 4)) : NaN);
const esCarreraTipo = (t?: string | null) => /carrera/.test(sinTildes(String(t ?? '')));
/** inicio + n años − 1 día, sin pasar del 31/12 del último año del plan (así una carrera de 3 años que empieza en marzo de 2027 figura en 2027, 2028 y 2029) */
const finPorAnios = (inicio: string, ciclo: number, n: number) => {
  const [y, m, d] = inicio.split('-').map(Number);
  const iso = new Date(Date.UTC(y + n, m - 1, d - 1)).toISOString().slice(0, 10);
  const tope = `${ciclo + n - 1}-12-31`;
  return iso > tope ? tope : iso;
};

/** El horario se guarda como texto: «08:00 a 12:00 · Lun, Mar» (los días son opcionales) */
function leerHorario(h?: string | null) {
  const [hor, dias] = String(h ?? '').split(' · ');
  const [d, a] = (hor ?? '').split(' a ');
  return { d: d ?? '', a: a ?? '', dias: dias ? dias.split(', ').filter(Boolean) : [] };
}
const armarHorario = (d: string, a: string, dias: string[]) => `${d} a ${a}${dias.length ? ` · ${DIAS.filter((x) => dias.includes(x)).join(', ')}` : ''}`;

/** Campos que la ficha ya trae de la base y que el formulario usa (observación del circuito y proyecto adjunto) */
type Extra = {
  estado?: string | null; observaciones?: string | null; historial?: any[] | null;
  proyecto_archivo_url?: string | null; proyecto_archivo_nombre?: string | null;
  /** Flyer / banner promocional (URL pública en Storage) */
  banner_url?: string | null;
};
type Datos = Partial<Curso> & Extra;

/** Proyecto / Programa oficial adjunto: PDF o Word, hasta 10 MB */
const MAX_ADJUNTO = 10 * 1024 * 1024;
const EXT_ADJUNTO = ['pdf', 'doc', 'docx'];
const mb = (n: number) => `${(n / 1048576).toFixed(1).replace('.', ',')} MB`;

/** Banner / flyer promocional: JPG, PNG o WebP, hasta 5 MB */
const MAX_BANNER = 5 * 1024 * 1024;
const EXT_BANNER = ['jpg', 'jpeg', 'png', 'webp'];

/** Palabras de la observación → campo y paso del formulario a corregir (se busca sin tildes y en minúsculas) */
const OBS_CAMPOS: { k: string; paso: number; re: RegExp }[] = [
  { k: 'nombre', paso: 0, re: /\b(nombre|denominacion|titulo del curso)\b/ },
  { k: 'tipo', paso: 0, re: /\btipo( de capacitacion)?\b/ },
  { k: 'caracter', paso: 0, re: /\bcaracter\b|\bobligatori[oa]\b|\bvoluntari[oa]\b/ },
  { k: 'area', paso: 1, re: /\barea( tematica)?\b/ },
  { k: 'organiza', paso: 1, re: /\borganiza(dor|cion)?\b|\bdicta\b/ },
  { k: 'modalidad', paso: 1, re: /\bmodalidad\b|\bpresencial\b|\bvirtual\b|\bsemipresencial\b/ },
  { k: 'destinatarios', paso: 2, re: /\bdestinatari[oa]s?\b|\bpublico\b|\bdirigido\b|\boficiales\b|\bsuboficiales\b/ },
  { k: 'cupo', paso: 2, re: /\bcupos?\b|\bvacantes?\b/ },
  { k: 'promociones', paso: 2, re: /\bpromocion(es)?\b/ },
  { k: 'fechas', paso: 3, re: /\bfechas?\b|\binicio\b|\bfinalizacion\b|\bcomienzo\b|\bduracion\b|\bcalendario\b/ },
  { k: 'horas', paso: 3, re: /\bcarga( horaria)?\b|\bhoras?\b|\bhs\b/ },
  { k: 'regimen', paso: 3, re: /\binternado\b|\bregimen\b/ },
  { k: 'horario', paso: 4, re: /\bhorarios?\b|\bdias de cursada\b|\bturno\b|\bhora de (inicio|fin)\b/ },
  { k: 'lugar', paso: 4, re: /\blugar\b|\bsede\b|\baula\b|\bplataforma\b|\bdireccion\b|\bubicacion\b/ },
  { k: 'inscripcion', paso: 4, re: /\binscripcion\b/ },
  { k: 'docentes', paso: 5, re: /\bdocentes?\b|\binstructor(es)?\b|\bprofesor(es)?\b|\bdisertantes?\b/ },
  { k: 'objetivos', paso: 6, re: /\bobjetivos?\b/ },
  { k: 'contenidos', paso: 6, re: /\bcontenidos?\b|\btemario\b|\bunidades\b|\bprograma\b|\btemas\b/ },
  { k: 'evaluacion', paso: 6, re: /\bevaluacion\b|\bexamen\b|\baprobacion\b/ },
  { k: 'requisitos', paso: 7, re: /\brequisitos?\b/ },
  { k: 'normativa', paso: 7, re: /\bnormativa\b|\bley\b|\bdecreto\b/ },
  { k: 'certifica', paso: 7, re: /\bcertificacion\b|\bcertificado\b/ },
  { k: 'difusion', paso: 7, re: /\bcartelera\b|\bcursos disponibles\b|\bdifusion\b/ },
  { k: 'adjunto', paso: 7, re: /\bproyecto adjunto\b|\barchivo\b|\badjunt[oa]\b|\bpdf\b|\bword\b/ },
];
const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Si el curso está OBSERVADO: texto exacto, campos y pasos que menciona (en el orden en que aparecen en el texto) */
function analizarObs(d: Datos) {
  const texto = String(d.estado ?? '').toUpperCase() === 'OBSERVADO' ? String(d.observaciones ?? '').trim() : '';
  const t = sinTildes(texto);
  const hits = texto ? OBS_CAMPOS.map((o) => ({ k: o.k, paso: o.paso, pos: t.search(o.re) })).filter((o) => o.pos >= 0).sort((a, b) => a.pos - b.pos) : [];
  return { texto, campos: new Set(hits.map((h) => h.k)), pasos: [...new Set(hits.map((h) => h.paso))] };
}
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

function Campo({ etiqueta, ayuda, ejemplo, obs, children }: { etiqueta: string; ayuda?: string; ejemplo?: string; obs?: boolean; children: React.ReactNode }) {
  return (
    <div className={`g-campo${obs ? ' obs' : ''}`}>
      <label>{etiqueta}{obs && <span className="g-obs-tag">⚠ Corregir</span>}</label>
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
      ...(Number.isFinite(anioDe(c.fecha_fin)) && Number(c.ciclo) && anioDe(c.fecha_fin) > Number(c.ciclo)
        ? [['Duración', `${anioDe(c.fecha_fin) - Number(c.ciclo) + 1} años · cohorte ${c.ciclo}–${anioDe(c.fecha_fin)}`]] : []),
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

function FichaOficial({ c, hd, dias, para, quien, codigo, alEditar, marcados = [] }: { c: Datos; hd: number; dias: number; para: string; quien: string; codigo?: string; alEditar?: (n: number) => void; marcados?: number[] }) {
  const [generando, setGenerando] = useState(false);
  const [falla, setFalla] = useState('');
  /** Una sección de la ficha está observada si la observación menciona alguno de sus pasos */
  const marca = (p: number) => marcados.includes(p) || (p === 0 && marcados.includes(1)) || (p === 3 && marcados.includes(4)) || (p === 6 && marcados.includes(7));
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
          <section key={s.sec} className={`g-ficha-sec${marca(s.paso) ? ' obs' : ''}`}>
            <div className="g-ficha-tit"><b>{s.sec}</b>{marca(s.paso) && <span className="g-obs-tag">⚠ Observado</span>}{alEditar && <button type="button" className="g-link" onClick={() => alEditar(marcados.includes(s.paso) ? s.paso : (marcados.find((p) => marca(s.paso) && ((s.paso === 0 && p === 1) || (s.paso === 3 && p === 4) || (s.paso === 6 && p === 7))) ?? s.paso))}>✏️ Editar</button>}</div>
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
  // Observación del circuito (curso OBSERVADO): texto exacto + campos y pasos que menciona
  const obs = useMemo(() => analizarObs(inicial), []); // eslint-disable-line react-hooks/exhaustive-deps
  const [c, setC] = useState<Datos>(base);
  // Al editar un curso observado se abre directo en el primer paso que la observación menciona; si no, en la ficha final
  const [paso, setPaso] = useState(() => (inicial.id ? (obs.pasos[0] ?? N) : 0));
  const [errores, setErrores] = useState<string[]>([]);
  const [hecho, setHecho] = useState<{ r: Resultado; c: Datos } | null>(null);
  const [pendiente, empezar] = useTransition();
  const [orgOtro, setOrgOtro] = useState(!!inicial.organiza && !organizadores.includes(inicial.organiza));
  const [confirmo, setConfirmo] = useState(false);
  const [verCiclo, setVerCiclo] = useState(!inicial.ciclo);
  const [afinar, setAfinar] = useState(false);
  const [multi, setMulti] = useState(false);
  const [listaTipos, setListaTipos] = useState<string[]>(() => (tipos?.length ? tipos : [...TIPOS_CURSO]));
  const [otroTipo, setOtroTipo] = useState(false);
  const [borrador, setBorrador] = useState<{ c: Datos; paso: number; orgOtro: boolean; ts: number } | null>(null);
  const [guardado, setGuardado] = useState('');
  const listo = useRef(false);

  // Proyecto / Programa oficial adjunto (se sube a Storage al guardar o enviar)
  const [archivo, setArchivo] = useState<File | null>(null);
  const [quitar, setQuitar] = useState(false);
  const [errArchivo, setErrArchivo] = useState('');
  const [falloAdjunto, setFalloAdjunto] = useState('');
  const inputArchivo = useRef<HTMLInputElement>(null);

  // Banner / flyer promocional (se sube a Storage al guardar o enviar)
  const [banner, setBanner] = useState<File | null>(null);
  const [bannerPrevia, setBannerPrevia] = useState('');
  const [bannerActual, setBannerActual] = useState<string | null>(inicial.banner_url ?? null);
  const [quitarBanner, setQuitarBanner] = useState(false);
  const [errBanner, setErrBanner] = useState('');
  const [avisoBanner, setAvisoBanner] = useState('');
  const inputBanner = useRef<HTMLInputElement>(null);
  const m = (k: string) => obs.campos.has(k);
  const autorObs = useMemo(() => {
    const h = [...(inicial.historial ?? [])].reverse().find((x: any) => /observ/i.test(String(x?.accion ?? '')));
    return h ? { usuario: String((h as any).usuario ?? ''), fecha: String((h as any).fecha ?? '') } : null;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const elegirArchivo = (f: File | null) => {
    setErrArchivo('');
    const limpiar = () => { setArchivo(null); if (inputArchivo.current) inputArchivo.current.value = ''; };
    if (!f) { limpiar(); return; }
    const ext = f.name.split('.').pop()?.toLowerCase() ?? '';
    if (!EXT_ADJUNTO.includes(ext)) { limpiar(); setErrArchivo('Solo se admite PDF o Word (.pdf, .doc, .docx).'); return; }
    if (f.size === 0) { limpiar(); setErrArchivo('El archivo está vacío.'); return; }
    if (f.size > MAX_ADJUNTO) { limpiar(); setErrArchivo(`El archivo pesa ${mb(f.size)}: el máximo permitido es 10 MB.`); return; }
    setArchivo(f); setQuitar(false);
  };

  const elegirBanner = (f: File | null) => {
    setErrBanner(''); setAvisoBanner('');
    const limpiar = () => { setBanner(null); if (inputBanner.current) inputBanner.current.value = ''; };
    if (!f) { limpiar(); return; }
    const ext = f.name.split('.').pop()?.toLowerCase() ?? '';
    if (!EXT_BANNER.includes(ext) || !/^image\/(jpeg|png|webp)$/.test(f.type || `image/${ext === 'jpg' ? 'jpeg' : ext}`)) { limpiar(); setErrBanner('Solo se admiten imágenes JPG, PNG o WebP.'); return; }
    if (f.size === 0) { limpiar(); setErrBanner('La imagen está vacía.'); return; }
    if (f.size > MAX_BANNER) { limpiar(); setErrBanner(`La imagen pesa ${mb(f.size)}: el máximo permitido es 5 MB.`); return; }
    setBanner(f); setQuitarBanner(false);
  };

  // Vista previa inmediata del flyer elegido (y aviso si el formato no es el recomendado)
  useEffect(() => {
    if (!banner) { setBannerPrevia(''); return; }
    const url = URL.createObjectURL(banner);
    setBannerPrevia(url);
    const im = new Image();
    im.onload = () => {
      const r = im.naturalWidth / im.naturalHeight;
      const avisos: string[] = [];
      if (im.naturalWidth < 800) avisos.push(`La imagen es chica (${im.naturalWidth}×${im.naturalHeight} px) y puede verse borrosa: lo ideal son 1280×720 px o más.`);
      if (!(r >= 1.6 && r <= 1.95) && !(r >= 0.9 && r <= 1.1)) avisos.push('El formato no es el recomendado (16:9 o cuadrado): se mostrará completo, con bordes difuminados a los costados.');
      setAvisoBanner(avisos.join(' '));
    };
    im.src = url;
    return () => URL.revokeObjectURL(url);
  }, [banner]);

  // Al editar un curso, trae el banner actual (la pantalla de edición puede no enviarlo)
  useEffect(() => {
    if (!inicial.id || inicial.banner_url !== undefined) return;
    fetch(`/api/banner-curso?curso=${inicial.id}`).then((r) => (r.ok ? r.json() : null)).then((j) => { if (j?.url) setBannerActual(j.url); }).catch(() => { /* sin banner actual */ });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Observación: al llegar a un paso observado, lleva la vista al primer campo marcado en rojo
  useEffect(() => {
    if (!obs.texto) return;
    const t = setTimeout(() => document.querySelector('.guia .g-campo.obs, .guia .g-docente.obs')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 250);
    return () => clearTimeout(t);
  }, [paso]); // eslint-disable-line react-hooks/exhaustive-deps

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
  // Duración plurianual: años calendario que abarca la cursada, desde el ciclo hasta el año de la fecha de fin
  const cicloIni = Number(c.ciclo) || anioDe(c.fecha_inicio) || new Date().getFullYear();
  const cicloFin = Number.isFinite(anioDe(c.fecha_fin)) ? Math.max(cicloIni, anioDe(c.fecha_fin)) : cicloIni;
  const aniosCursada = cicloFin - cicloIni + 1;
  const verDuracion = multi || esCarreraTipo(c.tipo) || aniosCursada > 1;
  const ponerAnios = (n: number) => { if (c.fecha_inicio) poner('fecha_fin', finPorAnios(c.fecha_inicio, cicloIni, n)); };
  const hd = cargaDiaria(Number(c.horas), c.fecha_inicio, c.fecha_fin, !!c.internado);
  const dias = c.internado ? diasCorridos(c.fecha_inicio, c.fecha_fin) : diasHabiles(c.fecha_inicio, c.fecha_fin);
  const tope = c.internado ? MAX_HS_DIA_INTERNADO : MAX_HS_DIA_HABIL;
  const choques = useMemo(() => cruces(c, otros), [c, otros]);
  // La imagen representativa (flyer) es obligatoria para enviar: debe haber una recién elegida o una ya guardada que no se esté quitando
  const falta_banner = !banner && !(bannerActual && !quitarBanner);
  const MSG_BANNER = 'Falta la imagen representativa del curso (paso «Complementos»): es obligatoria para enviar la propuesta. Subí una foto JPG, PNG o WebP de hasta 5 MB.';
  const revision = useMemo(() => {
    const f = fichaCompleta(c);
    return { ...f, errores: falta_banner ? [...f.errores, MSG_BANNER] : f.errores, avisos: [...f.avisos, ...choques] };
  }, [c, choques, falta_banner]);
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

  /** Sube, reemplaza o quita el adjunto del curso ya guardado. Devuelve el motivo si falla (el curso queda guardado igual) */
  const sincronizarAdjunto = async (id: string): Promise<string> => {
    const llamar = async (cuerpo: Record<string, unknown>) => {
      const res = await fetch('/api/proyecto-adjunto', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ curso: id, ...cuerpo }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'No se pudo procesar el archivo.');
      return j;
    };
    try {
      if (archivo) {
        const firma = await llamar({ accion: 'firmar', nombre: archivo.name, size: archivo.size });
        const fd = new FormData();
        fd.append('cacheControl', '3600');
        fd.append('', archivo);
        const subida = await fetch(firma.signedUrl, { method: 'PUT', body: fd });
        if (!subida.ok) throw new Error('Falló la subida del archivo. Revisá la conexión y volvé a adjuntarlo desde «Editar».');
        await llamar({ accion: 'confirmar', path: firma.path, nombre: archivo.name });
      } else if (quitar && inicial.proyecto_archivo_url) {
        await llamar({ accion: 'quitar' });
      }
      return '';
    } catch (e: any) { return e?.message ?? 'Error al subir el archivo.'; }
  };

  /** Sube, reemplaza o quita el banner del curso ya guardado. Devuelve el motivo si falla (el curso queda guardado igual) */
  const sincronizarBanner = async (id: string): Promise<string> => {
    const llamar = async (cuerpo: Record<string, unknown>) => {
      const res = await fetch('/api/banner-curso', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ curso: id, ...cuerpo }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'No se pudo procesar la imagen.');
      return j;
    };
    try {
      if (banner) {
        const firma = await llamar({ accion: 'firmar', nombre: banner.name, size: banner.size });
        const fd = new FormData();
        fd.append('cacheControl', '3600');
        fd.append('', banner);
        const subida = await fetch(firma.signedUrl, { method: 'PUT', body: fd });
        if (!subida.ok) throw new Error('Falló la subida del flyer. Revisá la conexión y volvé a subirlo desde «Editar».');
        await llamar({ accion: 'confirmar', path: firma.path });
      } else if (quitarBanner && bannerActual) {
        await llamar({ accion: 'quitar' });
      }
      return '';
    } catch (e: any) { return `Flyer: ${e?.message ?? 'error al subir la imagen.'}`; }
  };

  const guardar = (enviar: boolean) => empezar(async () => {
    if (enviar && falta_banner) { setErrores([MSG_BANNER]); setPaso(7); window.scrollTo({ top: 0 }); return; }
    // El adjunto se maneja aparte: no viaja con los datos del curso
    const limpio: any = { ...c };
    delete limpio.proyecto_archivo_url; delete limpio.proyecto_archivo_nombre; delete limpio.banner_url;
    const r = await accion(limpio as Curso, enviar);
    if (r.ok) {
      borrarBorrador();
      const idCurso = r.id ?? inicial.id ?? '';
      const fallaAdj = idCurso && (archivo || quitar) ? await sincronizarAdjunto(idCurso) : '';
      const fallaBan = idCurso && (banner || quitarBanner) ? await sincronizarBanner(idCurso) : '';
      const falla = [fallaAdj, fallaBan].filter(Boolean).join(' · ');
      setFalloAdjunto(falla);
      // Si era un tipo nuevo, ya queda en las tarjetas para el próximo curso que cargue en esta misma pantalla
      if (otroTipo && c.tipo) {
        const n = normalizarTipo(c.tipo);
        setListaTipos((l) => (l.some((t) => claveTipo(t) === claveTipo(n)) ? l : [...l, n]));
      }
      setHecho({ r, c });
      if (alTerminar) {
        const destino = alTerminar.replace('{id}', r.id ?? '');
        window.location.href = falla
          ? `${destino}${destino.includes('?') ? '&' : '?'}error=${encodeURIComponent(`La propuesta se guardó, pero el archivo no se pudo adjuntar: ${falla}`)}`
          : destino;
      }
    } else setErrores([r.error ?? 'No se pudo guardar.']);
  });

  // ── Envío hecho: comprobante
  if (hecho?.r.ok && !alTerminar) {
    return (
      <div className="guia">
        <div className="g-tarjeta">
          <Alerta nivel="ok"><b>¡Propuesta enviada!</b> Quedó registrada{destinoEnvio ? ` y llegó a ${destinoEnvio}` : ''}. Guardá el comprobante.</Alerta>
          {falloAdjunto && <Alerta nivel="rojo"><b>La propuesta se guardó, pero el archivo adjunto no se pudo subir:</b> {falloAdjunto}</Alerta>}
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

      {obs.texto && (
        <>
          <div className="obs-banner" role="alert">
            <div className="obs-banner-t">⛔ Observación realizada por la Escuela o la D.G.I.I.
              {autorObs && <small>{autorObs.usuario ? ` · ${autorObs.usuario}` : ''}{autorObs.fecha ? ` · ${dmy(autorObs.fecha)}` : ''}</small>}</div>
            <p className="obs-banner-texto">{obs.texto}</p>
            {obs.pasos.length > 0
              ? <p className="obs-banner-guia">Te llevamos directo a lo observado: <b>{obs.pasos.map((p) => PASOS[p].t).join(', ')}</b>. Los pasos en rojo son los que hay que corregir; podés recorrer el resto cuando quieras.</p>
              : <p className="obs-banner-guia">Revisá la ficha y corregí lo que indica la observación. Podés ir a cualquier paso con la barra de abajo.</p>}
          </div>
          <nav className="g-pasos-nav" aria-label="Ir a un paso del formulario">
            {PASOS.map((p, i) => (
              <button type="button" key={p.t} className={`g-paso-chip${paso === i ? ' activo' : ''}${obs.pasos.includes(i) ? ' obs' : ''}`} onClick={() => ir(i)}>
                {obs.pasos.includes(i) ? '⚠ ' : ''}{i + 1}. {p.t}
              </button>
            ))}
            <button type="button" className={`g-paso-chip${paso >= N ? ' activo' : ''}`} onClick={() => ir(N)}>✔ Ficha final</button>
          </nav>
        </>
      )}

      <div className={`g-progreso g-p${Math.min(paso, N)}`}>
        <div className="g-progreso-txt">
          <b>{esFinal ? 'Revisión final' : `Paso ${paso + 1} de ${N}`}</b><span>{info.t}</span>
        </div>
        <div className="g-barra"><i style={{ width: `${esFinal ? 100 : ((paso + 1) / (N + 1)) * 100}%` }} /></div>
        <ol className="g-ruta" aria-label="Pasos del formulario">
          {[...PASOS.map((p) => p.t), 'Ficha final'].map((t, i) => (
            <li key={t} className={`g-p${i}${i < paso ? ' hecho' : i === paso ? ' actual' : ''}${obs.pasos.includes(i) ? ' obs' : ''}`}>
              <button type="button" disabled={i > paso && !obs.texto} aria-current={i === paso ? 'step' : undefined} onClick={() => ir(i)}>
                <span className="num">{i < paso ? '✓' : i + 1}</span>{t}
              </button>
            </li>
          ))}
        </ol>
      </div>

      <div className={`g-tarjeta g-p${Math.min(paso, N)}${obs.pasos.includes(paso) ? ' g-obs-paso' : ''}`}>
        <h2 className="g-titulo">{info.s}</h2>
        {obs.pasos.includes(paso) && (
          <Alerta nivel="rojo"><div><b>Este paso tiene una observación.</b> Corregí lo marcado en rojo:<div className="g-obs-cita">“{obs.texto}”</div></div></Alerta>
        )}
        {errores.length > 0 && <Alerta nivel="rojo">{errores.map((e) => <div key={e}>{e}</div>)}</Alerta>}

        {/* 1 · El curso */}
        {paso === 0 && (
          <>
            <Campo obs={m('nombre')} etiqueta="Nombre del curso" ayuda="El nombre completo, como figurará en el certificado." ejemplo="Curso Básico de Tiro Táctico — mínimo 15 hs totales">
              <input value={c.nombre ?? ''} onChange={(e) => poner('nombre', e.target.value)} maxLength={200} autoFocus />
            </Campo>
            {parecidos.map((a) => <Alerta key={a} nivel="ambar">{a}</Alerta>)}
            <Campo etiqueta="Edición (opcional)" ayuda="Solo si el curso ya se dictó antes." ejemplo="III°">
              <input value={c.edicion ?? ''} onChange={(e) => poner('edicion', e.target.value)} maxLength={20} />
            </Campo>
            <Campo obs={m('tipo')} etiqueta="Tipo de capacitación" ayuda="Tocá la opción que mejor lo describe.">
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
            <Campo obs={m('caracter')} etiqueta="Carácter">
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
            <Campo obs={m('area')} etiqueta="Área temática" ayuda="El campo de conocimiento al que pertenece el curso.">
              <select value={c.area ?? ''} onChange={(e) => poner('area', e.target.value)}>
                <option value="">Elegí un área…</option>{AREAS.map((a) => <option key={a}>{a}</option>)}
              </select>
            </Campo>
            <Campo obs={m('organiza')} etiqueta="Organiza / dicta" ayuda="La escuela, unidad u organismo responsable. Si no está en la lista, elegí «Otro».">
              <select value={orgOtro ? '__otro' : (c.organiza ?? '')} onChange={(e) => {
                if (e.target.value === '__otro') { setOrgOtro(true); poner('organiza', ''); } else { setOrgOtro(false); poner('organiza', e.target.value); }
              }}>
                <option value="">Elegí quién lo organiza…</option>{organizadores.map((o) => <option key={o}>{o}</option>)}<option value="__otro">Otro (escribir)</option>
              </select>
              {orgOtro && <input style={{ marginTop: 8 }} value={c.organiza ?? ''} onChange={(e) => poner('organiza', e.target.value)} placeholder="¿Quién lo organiza?" />}
            </Campo>
            <Campo obs={m('modalidad')} etiqueta="Modalidad" ayuda="Cómo se cursa.">
              <div className="g-opciones">
                {MODALIDADES.map((x) => <button type="button" key={x} className={`g-op chica ${c.modalidad === x ? 'activa' : ''}`} onClick={() => poner('modalidad', x)}>{x}</button>)}
              </div>
            </Campo>
          </>
        )}

        {/* 3 · Destinatarios */}
        {paso === 2 && (
          <>
            <Campo obs={m('destinatarios')} etiqueta="Público" ayuda="Tocá una opción; después podés afinar los grupos.">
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
            <Campo obs={m('cupo')} etiqueta="Cupo de cursantes" ayuda="Cuántas personas pueden cursar como máximo." ejemplo="30">
              <div className="g-opciones">
                {[15, 20, 30, 40, 60].map((n) => <button type="button" key={n} className={`g-op chica ${Number(c.cupo) === n ? 'activa' : ''}`} onClick={() => poner('cupo', n)}>{n}</button>)}
                <input type="number" min={1} style={{ maxWidth: 110 }} value={c.cupo ?? ''} onChange={(e) => poner('cupo', Number(e.target.value))} aria-label="Cupo" />
              </div>
            </Campo>
            {c.tipo === PROMOCION && (
              <Campo obs={m('promociones')} etiqueta="Promociones de egreso" ayuda="Año o años de egreso a quienes va dirigido (anteriores al ciclo)." ejemplo="2017 o 2014, 2017">
                <input value={c.promociones ?? ''} onChange={(e) => poner('promociones', e.target.value)} />
              </Campo>
            )}
          </>
        )}

        {/* 4 · Fechas y horas */}
        {paso === 3 && (
          <>
            <div className="g-dos">
              <Campo obs={m('fechas')} etiqueta="Inicio" ayuda="Primer día de clase."><input type="date" value={c.fecha_inicio ?? ''} onChange={(e) => poner('fecha_inicio', e.target.value)} /></Campo>
              <Campo obs={m('fechas')} etiqueta="Fin" ayuda="Último día."><input type="date" value={c.fecha_fin ?? ''} min={c.fecha_inicio ?? undefined} onChange={(e) => poner('fecha_fin', e.target.value)} /></Campo>
            </div>
            {verDuracion ? (
              <Campo etiqueta="Duración de la carrera (en años)"
                ayuda="Elegí cuántos años dura y la fecha de fin se calcula sola, o cargá la fecha de fin a mano: el sistema toma el rango entre inicio y fin. La carrera figura en el Plan Anual de cada año que abarca.">
                <div className="g-opciones">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button type="button" key={n} disabled={!c.fecha_inicio} className={`g-op chica ${c.fecha_inicio && c.fecha_fin && aniosCursada === n ? 'activa' : ''}`} onClick={() => ponerAnios(n)}>
                      {n} {n === 1 ? 'año' : 'años'}
                    </button>
                  ))}
                </div>
                {!c.fecha_inicio
                  ? <p className="g-ayuda">Cargá primero la fecha de inicio.</p>
                  : aniosCursada > 1 && c.fecha_fin
                    ? <Alerta nivel="info">🎓 <b>Cohorte {cicloIni}–{cicloFin}</b> · {aniosCursada} años: figurará en el Plan Anual {Array.from({ length: aniosCursada }, (_, i) => cicloIni + i).join(', ')} («Año 1 de {aniosCursada}», «Año 2 de {aniosCursada}»…) mientras tenga cursantes activos.</Alerta>
                    : null}
              </Campo>
            ) : (
              <button type="button" className="g-link" onClick={() => setMulti(true)}>🎓 Es una carrera de varios años</button>
            )}
            <Campo obs={m('horas')} etiqueta="Horas reloj en total" ayuda="Suma de todas las clases. Desde 1 hora: sirve para cursos, charlas, talleres y jornadas." ejemplo="20">
              <div className="g-opciones">
                {[3, 8, 15, 20, 30, 40, 60].map((n) => <button type="button" key={n} className={`g-op chica ${Number(c.horas) === n ? 'activa' : ''}`} onClick={() => poner('horas', n)}>{n} hs</button>)}
                <input type="number" min={1} step={0.5} style={{ maxWidth: 110 }} value={c.horas ?? ''} onChange={(e) => poner('horas', Number(e.target.value))} aria-label="Horas reloj" />
              </div>
            </Campo>
            <Campo obs={m('regimen')} etiqueta="Régimen" ayuda="El internado permite jornadas más largas e incluye fines de semana.">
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
            {notaActividadBreve(c) && <Alerta nivel="info">{notaActividadBreve(c)}</Alerta>}
            {fechas.avisos.map((a) => <Alerta key={a} nivel="ambar">{a}</Alerta>)}
            {superpuestos.map((a) => <Alerta key={a} nivel="ambar">{a}</Alerta>)}
            {parecidos.map((a) => <Alerta key={a} nivel="ambar">{a}</Alerta>)}
          </>
        )}

        {/* 5 · Horario y lugar */}
        {paso === 4 && (
          <>
            <Campo obs={m('horario')} etiqueta="Horario de cursada" ayuda="Tocá un horario típico o elegí la hora exacta." ejemplo="de 08:00 a 12:00">
              <div className="g-opciones">
                {HORARIOS.map((x) => <button type="button" key={x.t} className={`g-op chica ${h.d === x.d && h.a === x.a ? 'activa' : ''}`} onClick={() => ponerHorario(x.d, x.a, h.dias)}>{x.t} <small>{x.d}–{x.a}</small></button>)}
              </div>
              <div className="g-dos" style={{ marginTop: 8 }}>
                <input type="time" value={h.d} onChange={(e) => ponerHorario(e.target.value, h.a, h.dias)} aria-label="Hora de inicio" />
                <input type="time" value={h.a} onChange={(e) => ponerHorario(h.d, e.target.value, h.dias)} aria-label="Hora de fin" />
              </div>
            </Campo>
            <Campo obs={m('horario')} etiqueta="Días de cursada (opcional)" ayuda="Tocá los días en que hay clase.">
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
            <Campo obs={m('lugar')} etiqueta={['Presencial', 'Semipresencial'].includes(c.modalidad ?? '') ? 'Lugar de realización' : 'Plataforma o enlace (opcional)'}
              ayuda="Dirección o sala donde se cursa." ejemplo="Escuela Superior de Policía, Italia 2605">
              <input value={c.lugar ?? ''} onChange={(e) => poner('lugar', e.target.value)} maxLength={200} />
              {c.escuela && c.lugar !== c.escuela && <button type="button" className="g-link" onClick={() => poner('lugar', c.escuela)}>Usar «{c.escuela}»</button>}
            </Campo>
            {c.caracter === 'Voluntario' && (
              <Campo obs={m('inscripcion')} etiqueta="Período de inscripción" ayuda="El curso es voluntario: indicá cuándo abre y cierra la inscripción (antes del inicio)." ejemplo="del 01/02 al 28/02">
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
                <div key={i} className={`g-docente${m('docentes') ? ' obs' : ''}`}>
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
            <Campo obs={m('objetivos')} etiqueta="Objetivo" ayuda={`¿Para qué sirve el curso? Mínimo 30 letras (llevás ${(c.objetivos ?? '').trim().length}).`} ejemplo="Que el cursante pueda actuar con seguridad en intervenciones con arma de fuego en vía pública.">
              <textarea rows={3} value={c.objetivos ?? ''} onChange={(e) => poner('objetivos', e.target.value)} />
            </Campo>
            <Campo obs={m('contenidos')} etiqueta="Contenidos mínimos" ayuda={`Los temas o unidades, uno por renglón. Mínimo 60 letras (llevás ${(c.contenidos ?? '').trim().length}).`} ejemplo="1. Normas de seguridad con el arma · 2. Posiciones de tiro · 3. Práctica en pista">
              <textarea rows={6} value={c.contenidos ?? ''} onChange={(e) => poner('contenidos', e.target.value)} />
            </Campo>
            <Campo obs={m('evaluacion')} etiqueta="Evaluación y aprobación" ayuda="Cómo se evalúa y qué hay que cumplir para aprobar. Ya tiene un texto sugerido: editalo si hace falta.">
              <textarea rows={3} value={c.evaluacion ?? ''} onChange={(e) => poner('evaluacion', e.target.value)} />
            </Campo>
          </>
        )}

        {/* 8 · Complementos (opcional) */}
        {paso === 7 && (
          <>
            <p className="g-intro">La <b>imagen representativa del curso es obligatoria</b> para poder enviar la propuesta. El resto es opcional, pero ayuda a que se apruebe más rápido.</p>
            <Campo obs={m('requisitos')} etiqueta="Requisitos para los cursantes" ejemplo="Certificado de aptitud física; arma provista, 2 cargadores y 50 cartuchos.">
              <textarea rows={2} value={c.requisitos ?? ''} onChange={(e) => poner('requisitos', e.target.value)} />
            </Campo>
            <Campo obs={m('normativa')} etiqueta="Normativa de referencia" ayuda="Leyes, decretos o protocolos, con número y año." ejemplo="Ley 24.449 de Tránsito">
              <textarea rows={2} value={c.normativa ?? ''} onChange={(e) => poner('normativa', e.target.value)} />
            </Campo>
            <Campo obs={m('certifica')} etiqueta="Certificación que se entrega" ejemplo="Certificado de aprobación con carga horaria">
              <input value={c.certifica ?? ''} onChange={(e) => poner('certifica', e.target.value)} />
            </Campo>
            <Campo obs={m('difusion')} etiqueta="Texto breve para Cursos disponibles" ayuda="Dos frases para invitar a anotarse (máx. 400 letras).">
              <textarea rows={2} maxLength={400} value={c.difusion ?? ''} onChange={(e) => poner('difusion', e.target.value)} />
            </Campo>
            <Campo obs={m('adjunto')} etiqueta="Proyecto / Programa oficial (opcional)" ayuda="Adjuntá el documento completo en PDF o Word (.pdf, .doc, .docx · máximo 10 MB). D.G.I.I. lo descarga para anexarlo a la Planificación Anual.">
              {inicial.proyecto_archivo_url && !quitar && !archivo && (
                <div className="g-archivo"><span>📎 Adjunto actual: <b>{inicial.proyecto_archivo_nombre || 'documento'}</b></span>
                  <button type="button" className="g-link" onClick={() => setQuitar(true)}>✕ Quitar</button></div>
              )}
              {inicial.proyecto_archivo_url && quitar && !archivo && (
                <div className="g-archivo"><span>Se quitará el adjunto al guardar.</span>
                  <button type="button" className="g-link" onClick={() => setQuitar(false)}>Deshacer</button></div>
              )}
              {archivo && (
                <div className="g-archivo"><span>📎 <b>{archivo.name}</b> · {mb(archivo.size)} <small>(se sube al guardar)</small></span>
                  <button type="button" className="g-link" onClick={() => elegirArchivo(null)}>✕ Quitar</button></div>
              )}
              <input ref={inputArchivo} type="file" accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                onChange={(e) => elegirArchivo(e.target.files?.[0] ?? null)} aria-label="Adjuntar proyecto o programa oficial" />
              {errArchivo && <Alerta nivel="rojo">{errArchivo}</Alerta>}
            </Campo>
            <Campo etiqueta="Imagen representativa del curso (obligatoria para enviar)"
              ayuda="Subí una foto representativa de la temática del curso (ej. práctica, aula o equipamiento); el sistema la integrará automáticamente de fondo con el logo de la Policía de Tucumán y los datos del curso. Mejor horizontal (1280×720 px, 16:9) y sin texto propio. JPG, PNG o WebP · máximo 5 MB.">
              {(bannerPrevia || (bannerActual && !quitarBanner)) && (
                <div className="g-archivo" style={{ display: 'block' }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={bannerPrevia || bannerActual || ''} alt="Vista previa del flyer"
                    style={{ width: '100%', maxWidth: 480, aspectRatio: '16 / 9', objectFit: 'contain', background: '#0f172a', borderRadius: 10, display: 'block' }} />
                  <div style={{ marginTop: 6, display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                    <span>{banner ? <>🖼️ <b>{banner.name}</b> · {mb(banner.size)} <small>(se sube al guardar)</small></> : '🖼️ Flyer actual'}</span>
                    <button type="button" className="g-link" onClick={() => { if (banner) elegirBanner(null); else setQuitarBanner(true); }}>✕ Quitar</button>
                  </div>
                </div>
              )}
              {bannerActual && quitarBanner && !banner && (
                <div className="g-archivo"><span>Se quitará el flyer al guardar.</span>
                  <button type="button" className="g-link" onClick={() => setQuitarBanner(false)}>Deshacer</button></div>
              )}
              <input ref={inputBanner} type="file" accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                onChange={(e) => elegirBanner(e.target.files?.[0] ?? null)} aria-label="Subir flyer o banner del curso" />
              {falta_banner && !errBanner && <Alerta nivel="ambar">Todavía no subiste la imagen: sin ella no vas a poder enviar la propuesta (sí podés guardar un borrador).</Alerta>}
              {errBanner && <Alerta nivel="rojo">{errBanner}</Alerta>}
              {avisoBanner && <Alerta nivel="ambar">{avisoBanner}</Alerta>}
            </Campo>
          </>
        )}

        {/* Vista previa tipo ficha oficial */}
        {esFinal && (
          <>
            {revision.errores.length > 0 && (
              <Alerta nivel="rojo"><b>Antes de enviar completá:</b>{revision.errores.map((e) => <div key={e}>• {e}</div>)}</Alerta>
            )}
            {notaActividadBreve(c) && <Alerta nivel="info">{notaActividadBreve(c)}</Alerta>}
            {revision.avisos.map((a) => <Alerta key={a} nivel="ambar">{a}</Alerta>)}
            {!revision.errores.length && !revision.avisos.length && <Alerta nivel="ok">La ficha está completa y sin observaciones.</Alerta>}
            <FichaOficial c={c} hd={hd} dias={dias} para={destinoEnvio} quien={solicitante} alEditar={ir} marcados={obs.pasos} />
            <div className={`g-adjunto-resumen${m('adjunto') ? ' obs' : ''}`}>
              📎 Proyecto adjunto: <b>{archivo ? archivo.name : quitar ? 'se quitará al guardar' : inicial.proyecto_archivo_nombre || 'ninguno (opcional)'}</b>
              <button type="button" className="g-link" onClick={() => ir(7)}>✏️ Cambiar</button>
            </div>
            <div className="g-adjunto-resumen">
              🖼️ Foto de la placa: <b>{banner ? banner.name : quitarBanner ? 'se quitará al guardar' : bannerActual ? 'el actual' : 'ninguna: es obligatoria para enviar'}</b>
              <button type="button" className="g-link" onClick={() => ir(7)}>✏️ Cambiar</button>
            </div>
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
          <div className="g-falta"><b>⏳ Para seguir, falta:</b>{pendientes.map((e) => <span key={e} className="g-falta-item">{e}</span>)}</div>
        )}
        {esFinal && !confirmo && revision.errores.length === 0 && <p className="g-falta">Marcá la casilla de confirmación para habilitar el envío.</p>}
        <p className="g-guardado">{guardado ? `💾 Avance guardado en este dispositivo a las ${guardado}.` : 'Tu avance se guarda solo en este dispositivo.'}</p>
      </div>
    </div>
  );
}
