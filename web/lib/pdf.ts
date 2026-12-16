/** PDF de la ficha del curso, del acta de notificación y del comprobante de propuesta (pdf-lib: corre en el servidor y también en el navegador). */
import { degrees, PDFDocument, type PDFFont, type PDFPage, rgb, StandardFonts } from 'pdf-lib';
import { type Curso, INSTITUCION, SISTEMA } from './catalogos';
import { datosFicha, type PlanFila, resumenPorEscuela } from './fichaDatos';
import { fecha, fechaHora } from './formato';
import { lineaResolucion, MSG_PENDIENTE, type Resolucion, resolucionDe } from './resolucion';

const AZUL = rgb(0.043, 0.165, 0.333);
const GRIS = rgb(0.4, 0.45, 0.53);
const LINEA = rgb(0.8, 0.84, 0.88);
const limpio = (s: unknown) => String(s ?? '').replace(/[^\x20-\x7E -ÿ–—‘’“”•…]/g, '');

function partir(texto: string, fuente: PDFFont, tam: number, ancho: number) {
  const lineas: string[] = [];
  for (const parrafo of limpio(texto).split(/\r?\n/)) {
    let actual = '';
    for (const palabra of parrafo.split(' ')) {
      const prueba = actual ? `${actual} ${palabra}` : palabra;
      if (fuente.widthOfTextAtSize(prueba, tam) > ancho && actual) { lineas.push(actual); actual = palabra; } else actual = prueba;
    }
    lineas.push(actual);
  }
  return lineas;
}

class Hoja {
  doc!: PDFDocument; page!: PDFPage; f!: PDFFont; b!: PDFFont; y = 0;
  constructor(public ancho: number, public alto: number, public margen = 50) {}
  static async crear(ancho: number, alto: number) {
    const h = new Hoja(ancho, alto);
    h.doc = await PDFDocument.create();
    h.f = await h.doc.embedFont(StandardFonts.Helvetica);
    h.b = await h.doc.embedFont(StandardFonts.HelveticaBold);
    h.nueva();
    return h;
  }
  nueva() {
    this.page = this.doc.addPage([this.ancho, this.alto]);
    this.y = this.alto - this.margen;
    const n = this.doc.getPageCount();
    this.page.drawText(limpio(`${SISTEMA} · emitido ${fechaHora(new Date().toISOString())}`), { x: this.margen, y: 25, size: 7.5, font: this.f, color: GRIS });
    this.page.drawText(`Pág. ${n}`, { x: this.ancho - this.margen - 30, y: 25, size: 7.5, font: this.f, color: GRIS });
  }
  lugar(h: number) { if (this.y - h < 45) this.nueva(); }
  centrado(t: string, tam: number, fuente = this.f, color = GRIS) {
    const w = fuente.widthOfTextAtSize(limpio(t), tam);
    this.page.drawText(limpio(t), { x: (this.ancho - w) / 2, y: this.y, size: tam, font: fuente, color });
    this.y -= tam + 4;
  }
  parrafo(t: string, tam = 10, fuente = this.f, ancho = this.ancho - 2 * this.margen, x = this.margen) {
    for (const l of partir(t, fuente, tam, ancho)) {
      this.lugar(tam + 3);
      this.page.drawText(l, { x, y: this.y, size: tam, font: fuente, color: rgb(0.06, 0.1, 0.18) });
      this.y -= tam + 3;
    }
  }
  titulo(t: string) { this.lugar(30); this.y -= 6; this.page.drawText(limpio(t), { x: this.margen, y: this.y, size: 11.5, font: this.b, color: AZUL }); this.y -= 16; }
  encabezado(titulo: string, sub = '') {
    this.centrado('POLICÍA DE TUCUMÁN', 9);
    this.centrado(INSTITUCION, 8.5);
    this.y -= 6;
    for (const l of partir(titulo, this.b, 15, this.ancho - 2 * this.margen)) this.centrado(l, 15, this.b, AZUL);
    if (sub) this.centrado(sub, 9);
    this.y -= 6;
  }
  /** Tabla simple con anchos fijos y renglones que crecen según el texto */
  tabla(cols: number[], filas: string[][], opts: { cabecera?: boolean; tam?: number; alturaMin?: number } = {}) {
    const tam = opts.tam ?? 8.5;
    filas.forEach((fila, i) => {
      const lineas = fila.map((v, j) => partir(v ?? '', i === 0 && opts.cabecera ? this.b : this.f, tam, cols[j] - 6));
      const alto = Math.max(opts.alturaMin ?? 0, Math.max(...lineas.map((l) => l.length)) * (tam + 2) + 8);
      this.lugar(alto);
      let x = this.margen;
      fila.forEach((_, j) => {
        this.page.drawRectangle({ x, y: this.y - alto, width: cols[j], height: alto, borderColor: LINEA, borderWidth: 0.6,
          color: i === 0 && opts.cabecera ? rgb(0.89, 0.91, 0.94) : undefined });
        lineas[j].forEach((l, k) => this.page.drawText(l, { x: x + 3, y: this.y - 10 - k * (tam + 2), size: tam,
          font: i === 0 && opts.cabecera ? this.b : this.f, color: rgb(0.06, 0.1, 0.18) }));
        x += cols[j];
      });
      this.y -= alto;
    });
  }
}

/** Dibuja la ficha de un curso a partir de la posición actual de la hoja (la usan la ficha individual y el Plan Anual completo) */
function fichaEn(h: Hoja, c: Curso, num?: string, cursada?: string) {
  h.encabezado(`${num ? `${num} · ` : ''}${c.nombre}${c.edicion ? ` · ${c.edicion}` : ''}`, `${c.escuela} · Ciclo lectivo ${c.ciclo}${cursada ? ` · ${cursada}` : ''}`);
  // Aprobación por Resolución de Jefatura / Subjefatura: nombre y número en la carátula de la ficha
  const res = resolucionDe(c);
  if (res) { h.centrado(`Aprobado por ${lineaResolucion(res)}`, 9, h.b, AZUL); h.y -= 4; }
  const d = datosFicha(c);
  h.tabla([80, 167, 80, 168], d.filas);
  for (const [t, v] of d.secciones) { h.titulo(t); h.parrafo(v); }
  if (d.docentes.length) {
    h.titulo('Docentes e instructores');
    h.tabla([150, 130, 120, 95], [['Nombre', 'Título / función', 'Organismo', 'Contacto'],
      ...d.docentes.map((x) => [x.nombre, x.titulo ?? '', x.organismo ?? '', x.contacto ?? ''])], { cabecera: true });
  }
}

/** Marca cada hoja como borrador sin valor oficial (curso todavía sin aprobación y resolución en el sistema) */
function marcarBorrador(h: Hoja) {
  const aviso = limpio(`BORRADOR SIN VALOR OFICIAL · ${MSG_PENDIENTE}`);
  for (const p of h.doc.getPages()) {
    const { width, height } = p.getSize();
    p.drawText('BORRADOR', { x: width * 0.2, y: height * 0.3, size: 100, font: h.b, color: rgb(0.8, 0.15, 0.15), opacity: 0.12, rotate: degrees(45) });
    const w = h.b.widthOfTextAtSize(aviso, 8.5);
    p.drawText(aviso, { x: Math.max(10, (width - w) / 2), y: height - 26, size: 8.5, font: h.b, color: rgb(0.75, 0.15, 0.15) });
  }
}

/** Con `borrador` la ficha sale como vista previa sin valor oficial; sin él, es la ficha oficial definitiva */
export async function pdfFicha(c: Curso, num?: string, cursada?: string, opts: { borrador?: boolean } = {}) {
  const h = await Hoja.crear(595.28, 841.89);
  fichaEn(h, c, num, cursada);
  if (opts.borrador) marcarBorrador(h);
  return h.doc.save();
}

/**
 * Plan Anual completo (A4): carátula institucional, cuadro resumen por escuela/unidad, índice y todas las propuestas aprobadas
 * numeradas, cada una en hoja nueva. `logo` es el PNG del escudo (opcional; se lee en el servidor).
 */
export async function pdfPlan(ciclo: number, filas: PlanFila[], logo?: Uint8Array) {
  const h = await Hoja.crear(595.28, 841.89);
  const r = resumenPorEscuela(filas);
  const ancho = h.ancho - 2 * h.margen;

  // Carátula
  if (logo) {
    try {
      const img = await h.doc.embedPng(logo);
      const w = 110, k = w / img.width;
      h.page.drawImage(img, { x: (h.ancho - w) / 2, y: h.alto - 110 - img.height * k, width: w, height: img.height * k });
    } catch { /* sin escudo: la carátula sigue siendo válida */ }
  }
  h.y = h.alto - 330;
  h.centrado('POLICÍA DE TUCUMÁN', 14, h.b, AZUL);
  h.centrado(`D.G.I.I. · ${INSTITUCION}`, 10);
  h.y -= 50;
  for (const l of partir(`PLAN ANUAL DE CAPACITACIÓN ${ciclo}`, h.b, 28, ancho)) h.centrado(l, 28, h.b, AZUL);
  h.y -= 12;
  h.centrado('D.G.I.I. – POLICÍA DE TUCUMÁN', 14, h.b, GRIS);
  h.y -= 50;
  h.centrado(`${filas.length} propuestas aprobadas · ${r.escuelas} escuelas y unidades`, 11);
  h.centrado(`Emitido el ${fechaHora(new Date().toISOString())}`, 9);

  // Cuadro resumen general + índice
  h.nueva();
  h.encabezado('CUADRO RESUMEN GENERAL', `Plan Anual de Capacitación ${ciclo}`);
  h.tabla([195, 60, 65, 65, 55, 55], [r.cab, ...r.filas], { cabecera: true });
  if (r.heredadas) {
    h.y -= 6;
    h.parrafo(`No incluye ${r.heredadas} carrera(s) de años anteriores que continúan cursándose en ${ciclo}; figuran en el índice y en las fichas.`, 8.5);
  }
  h.titulo('Índice de propuestas');
  h.tabla([30, 105, 220, 100, 40], [['N°', 'Escuela / Unidad', 'Curso', 'Fechas', 'Hs'],
    ...filas.map((f) => [f.n, f.escuela, `${f.c.nombre}${f.c.edicion ? ` · ${f.c.edicion}` : ''}${f.cursada ? ` (${f.cursada})` : ''}`,
      `${fecha(f.c.fecha_inicio)} al ${fecha(f.c.fecha_fin)}`, String(f.c.horas ?? '')])], { cabecera: true });

  // Una propuesta por hoja, numeradas
  for (const f of filas) { h.nueva(); fichaEn(h, f.c, f.n, f.cursada); }
  return h.doc.save();
}

export type ComprobanteDatos = {
  ciclo: string | number;
  /** Pares [etiqueta, valor] del bloque de recepción (código, estado, dependencia, referente…) */
  recepcion: string[][];
  /** Secciones de la ficha: cada fila es [etiqueta, valor] */
  secciones: { sec: string; filas: string[][] }[];
};

/** Comprobante oficial de propuesta de capacitación (A4). Se genera en el navegador, sin pasar por el servidor. */
export async function pdfComprobante(d: ComprobanteDatos) {
  const h = await Hoja.crear(595.28, 841.89);
  h.encabezado('COMPROBANTE OFICIAL DE PROPUESTA DE CAPACITACIÓN', `Plan Anual de Capacitación ${d.ciclo}`);
  h.titulo('Recepción de la propuesta');
  h.tabla([150, 345], [...d.recepcion.map(([k, v]) => [k, v || '—']), ['Fecha y hora de emisión', fechaHora(new Date().toISOString())]]);
  for (const s of d.secciones) {
    if (!s.filas.length) continue;
    h.titulo(s.sec);
    const largo = (v: string) => (v ?? '').length > 160 || (v ?? '').includes('\n');
    const cortas = s.filas.filter(([, v]) => !largo(v));
    if (cortas.length) h.tabla([150, 345], cortas.map(([k, v]) => [k, v || '—']));
    for (const [k, v] of s.filas.filter(([, v]) => largo(v))) {
      h.y -= 4;
      h.parrafo(k, 9, h.b);
      h.parrafo(v);
    }
  }
  h.y -= 12;
  h.parrafo('Este comprobante es una constancia de la carga realizada. La propuesta queda sujeta a revisión y aprobación por parte de la D.G.I.I.', 8.5);
  return h.doc.save();
}

export async function pdfActa(c: Curso, personas: any[], dependencia = '', resolucion: Resolucion | null = null) {
  const h = await Hoja.crear(841.89, 595.28);
  h.margen = 40;
  h.y = h.alto - 40;
  h.encabezado('ACTA DE NOTIFICACIÓN', dependencia);
  if (resolucion) { h.centrado(`Curso aprobado por ${lineaResolucion(resolucion)}`, 9, h.b, AZUL); h.y -= 4; }
  h.parrafo(`En San Miguel de Tucumán, a los ____ días del mes de __________ de ${new Date().getFullYear()}, se notifica al personal que se detalla ` +
    `del curso "${c.nombre}" (${c.caracter}), organizado por ${c.escuela}${resolucion ? `, aprobado por ${lineaResolucion(resolucion)}` : ''}, a desarrollarse del ${fecha(c.fecha_inicio)} al ${fecha(c.fecha_fin)}, ` +
    `en el horario de ${c.horario ?? ''}, en ${c.lugar || c.modalidad || ''}. La asistencia es obligatoria. Deberá presentarse 15 minutos antes, ` +
    'correctamente uniformado/a. Superar dos (2) inasistencias injustificadas es causal de inhabilitación. Firman de conformidad:', 10);
  h.y -= 8;
  h.tabla([28, 60, 100, 180, 70, 140, 70, 113],
    [['N°', 'Legajo', 'Jerarquía', 'Apellido y nombre', 'DNI', 'Dependencia', 'Fecha', 'Firma'],
      ...personas.map((p, i) => [String(i + 1), p.legajo ?? '', p.jerarquia ?? '', `${p.apellido ?? ''}, ${p.nombre ?? ''}`, p.dni ?? '', p.dependencia ?? '', '', ''])],
    { cabecera: true, alturaMin: 24 });
  h.lugar(70);
  h.y -= 55;
  h.page.drawText('______________________________', { x: 90, y: h.y, size: 10, font: h.f });
  h.page.drawText('______________________________', { x: 500, y: h.y, size: 10, font: h.f });
  h.y -= 13;
  h.page.drawText('Firma y sello del notificador', { x: 105, y: h.y, size: 9, font: h.f, color: GRIS });
  h.page.drawText('Jefe de la dependencia', { x: 530, y: h.y, size: 9, font: h.f, color: GRIS });
  return h.doc.save();
}
