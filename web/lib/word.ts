/**
 * Documentos Word (.doc) del Plan Anual: HTML con el espacio de nombres de Office, que Microsoft Word abre como documento
 * editable (tablas, tipografía y saltos de página incluidos). Se arma en el servidor, sin dependencias.
 */
import { type Curso, INSTITUCION } from './catalogos';
import { datosFicha, type PlanFila, resumenPorEscuela } from './fichaDatos';
import { fecha, fechaHora } from './formato';

const esc = (v: unknown) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const lineas = (t: string) => esc(t).split(/\r?\n/).map((l) => `<p class="txt">${l || '&nbsp;'}</p>`).join('');

const BORDE = 'border-collapse:collapse;width:100%;border:1px solid #777';
const celda = (v: string, extra = '') => `<td style="border:1px solid #777;padding:3pt 5pt;vertical-align:top;${extra}">${esc(v) || '&nbsp;'}</td>`;

/** Tabla de pares etiqueta/valor en dos columnas (4 celdas por fila) */
function tablaDatos(filas: string[][]) {
  return `<table border="1" cellspacing="0" cellpadding="4" style="${BORDE}">${filas.map((f) =>
    `<tr>${f.map((v, j) => (j % 2 === 0 ? celda(v, 'width:16%;background:#E4E9F0;font-weight:bold;') : celda(v, 'width:34%;'))).join('')}</tr>`).join('')}</table>`;
}

function tablaGeneral(cab: string[], filas: string[][], anchos: number[], negritaUltima = false) {
  const th = cab.map((c, j) => `<td style="border:1px solid #777;padding:3pt 5pt;background:#E4E9F0;font-weight:bold;width:${anchos[j]}%">${esc(c)}</td>`).join('');
  const cuerpo = filas.map((f, i) => `<tr>${f.map((v) => celda(v, negritaUltima && i === filas.length - 1 ? 'font-weight:bold;' : '')).join('')}</tr>`).join('');
  return `<table border="1" cellspacing="0" cellpadding="4" style="${BORDE}"><tr>${th}</tr>${cuerpo}</table>`;
}

/** Encabezado oficial. Con `salto`, empieza en hoja nueva (es el primer elemento de cada ficha del consolidado) */
function encabezado(salto: boolean) {
  const s = salto ? 'page-break-before:always;' : '';
  return `<p style="${s}text-align:center;margin:0"><b style="font-size:12pt">POLICÍA DE TUCUMÁN</b></p>`
    + `<p style="text-align:center;margin:0 0 2pt 0">D.G.I.I. · ${esc(INSTITUCION)}</p>`
    + '<hr style="border:0;border-top:2px solid #0B2A55;margin:2pt 0 10pt 0" />';
}

/** Ficha completa de una propuesta, lista para editar */
export function fichaHtml(c: Curso, opt: { num?: string; cursada?: string; salto?: boolean } = {}) {
  const d = datosFicha(c);
  const titulo = `${opt.num ? `${opt.num} · ` : ''}${c.nombre}${c.edicion ? ` · ${c.edicion}` : ''}`;
  return encabezado(!!opt.salto)
    + `<h1 style="font-size:15pt;text-align:center;color:#0B2A55;margin:0 0 3pt 0">${esc(titulo)}</h1>`
    + `<p style="text-align:center;color:#555;margin:0 0 10pt 0">${esc(c.escuela)} · Ciclo lectivo ${esc(c.ciclo)}${opt.cursada ? ` · ${esc(opt.cursada)}` : ''}</p>`
    + tablaDatos(d.filas)
    + d.secciones.map(([t, v]) => `<h2>${esc(t)}</h2>${lineas(v)}`).join('')
    + (d.docentes.length
      ? `<h2>Docentes e instructores</h2>${tablaGeneral(['Nombre', 'Título / función', 'Organismo', 'Contacto'],
        d.docentes.map((x) => [x.nombre, x.titulo ?? '', x.organismo ?? '', x.contacto ?? '']), [28, 28, 24, 20])}`
      : '');
}

/** Envoltorio: documento Word en A4 con márgenes de correspondencia y tipografía formal */
export function documentoWord(titulo: string, cuerpo: string) {
  return `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
<head>
<meta http-equiv="Content-Type" content="text/html; charset=utf-8">
<meta name="ProgId" content="Word.Document">
<title>${esc(titulo)}</title>
<!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View><w:Zoom>100</w:Zoom><w:DoNotOptimizeForBrowser/></w:WordDocument></xml><![endif]-->
<style>
@page Section1 { size: 21.0cm 29.7cm; margin: 2.0cm 2.0cm 2.0cm 2.5cm; }
div.Section1 { page: Section1; }
body { font-family: Arial, Helvetica, sans-serif; font-size: 10.5pt; color: #111; }
h1 { font-family: Arial, Helvetica, sans-serif; }
h2 { font-family: Arial, Helvetica, sans-serif; font-size: 11.5pt; color: #0B2A55; margin: 12pt 0 3pt 0; border-bottom: 1px solid #B8C2D1; }
p { margin: 0 0 4pt 0; }
p.txt { text-align: justify; }
table { font-size: 9.5pt; }
</style>
</head>
<body><div class="Section1">
${cuerpo}
</div></body></html>`;
}

/** Documento maestro: carátula, cuadro resumen, índice y todas las fichas (cada una en hoja nueva) */
export function planWord(ciclo: number, filas: PlanFila[]) {
  const r = resumenPorEscuela(filas);
  const portada = `<p style="margin-top:110pt;text-align:center;margin-bottom:0"><b style="font-size:14pt">POLICÍA DE TUCUMÁN</b></p>`
    + `<p style="text-align:center;font-size:11pt">D.G.I.I. · ${esc(INSTITUCION)}</p>`
    + `<h1 style="font-size:28pt;text-align:center;color:#0B2A55;margin:60pt 0 10pt 0">PLAN ANUAL DE CAPACITACIÓN ${ciclo}</h1>`
    + '<p style="text-align:center;font-size:14pt;color:#555"><b>D.G.I.I. – POLICÍA DE TUCUMÁN</b></p>'
    + `<p style="text-align:center;margin-top:50pt">${filas.length} propuestas aprobadas · ${r.escuelas} escuelas y unidades</p>`
    + `<p style="text-align:center;color:#555">Emitido el ${esc(fechaHora(new Date().toISOString()))}</p>`;
  const resumen = `<p style="page-break-before:always;margin:0"></p><h1 style="font-size:15pt;color:#0B2A55;margin:0 0 6pt 0">Cuadro resumen general</h1>`
    + tablaGeneral(r.cab, r.filas, [34, 12, 14, 14, 13, 13], true)
    + (r.heredadas ? `<p style="margin-top:6pt;color:#555">No incluye ${r.heredadas} carrera(s) de años anteriores que continúan cursándose en ${ciclo}; figuran igualmente en el índice y en las fichas.</p>` : '')
    + '<h2>Índice de propuestas</h2>'
    + tablaGeneral(['N°', 'Escuela / Unidad', 'Curso', 'Fechas', 'Hs'],
      filas.map((f) => [f.n, f.escuela, `${f.c.nombre}${f.c.edicion ? ` · ${f.c.edicion}` : ''}${f.cursada ? ` (${f.cursada})` : ''}`,
        `${fecha(f.c.fecha_inicio)} al ${fecha(f.c.fecha_fin)}`, String(f.c.horas ?? '')]), [7, 22, 41, 23, 7]);
  const fichas = filas.map((f) => fichaHtml(f.c, { num: f.n, cursada: f.cursada, salto: true })).join('');
  return documentoWord(`Plan Anual de Capacitación ${ciclo}`, portada + resumen + fichas);
}
