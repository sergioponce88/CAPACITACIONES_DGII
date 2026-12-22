/** Certificados de aprobación en PDF con código QR de verificación (sin cambios en la base: el código se calcula con una clave del servidor). */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { PDFDocument, rgb, StandardFonts, type PDFFont } from 'pdf-lib';
import QRCode from 'qrcode';
import { type Curso, INSTITUCION, SISTEMA } from './catalogos';
import { fecha, urlBase } from './formato';
import { lineaResolucion, type Resolucion } from './resolucion';

const AZUL = rgb(0.043, 0.165, 0.333);
const GRIS = rgb(0.4, 0.45, 0.53);
const TINTA = rgb(0.06, 0.1, 0.18);
const limpio = (s: unknown) => String(s ?? '').replace(/[^\x20-\x7E -ÿ–—‘’“”•…]/g, '');

const secreto = () => process.env.CERT_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || '';

/** Código corto e infalsificable de un certificado (HMAC del curso y el legajo), por ejemplo A1B2-C3D4-E5F6 */
export function codigoCertificado(cursoId: string, legajo: string) {
  const h = createHmac('sha256', secreto()).update(`cert:${cursoId}:${legajo}`).digest('hex').slice(0, 12).toUpperCase();
  return `${h.slice(0, 4)}-${h.slice(4, 8)}-${h.slice(8, 12)}`;
}

export function codigoValido(cursoId: string, legajo: string, codigo: string) {
  if (!secreto()) return false;
  const a = Buffer.from(codigoCertificado(cursoId, legajo));
  const b = Buffer.from(String(codigo).trim().toUpperCase());
  return a.length === b.length && timingSafeEqual(a, b);
}

export const urlVerificacion = (cursoId: string, legajo: string) =>
  `${urlBase()}/verificar?${new URLSearchParams({ c: cursoId, l: legajo, k: codigoCertificado(cursoId, legajo) })}`;

export type Cursante = { legajo: string; jerarquia?: string | null; apellido?: string | null; nombre?: string | null; dni?: string | null; nota?: number | null };

function partir(texto: string, fuente: PDFFont, tam: number, ancho: number) {
  const lineas: string[] = [];
  let actual = '';
  for (const palabra of limpio(texto).split(/\s+/)) {
    const prueba = actual ? `${actual} ${palabra}` : palabra;
    if (fuente.widthOfTextAtSize(prueba, tam) > ancho && actual) { lineas.push(actual); actual = palabra; } else actual = prueba;
  }
  if (actual) lineas.push(actual);
  return lineas;
}

/** Un PDF apaisado (A4) con una hoja por cursante aprobado */
export async function pdfCertificados(c: Curso & { id: string }, personas: Cursante[], res: Resolucion | null) {
  const doc = await PDFDocument.create();
  const f = await doc.embedFont(StandardFonts.Helvetica);
  const b = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 842, H = 595;

  for (const p of personas) {
    const page = doc.addPage([W, H]);
    const centro = (t: string, y: number, tam: number, fuente = f, color = TINTA) => {
      const w = fuente.widthOfTextAtSize(limpio(t), tam);
      page.drawText(limpio(t), { x: (W - w) / 2, y, size: tam, font: fuente, color });
    };
    // Marco doble
    page.drawRectangle({ x: 24, y: 24, width: W - 48, height: H - 48, borderColor: AZUL, borderWidth: 3 });
    page.drawRectangle({ x: 32, y: 32, width: W - 64, height: H - 64, borderColor: AZUL, borderWidth: 0.8 });

    centro('POLICÍA DE TUCUMÁN', H - 70, 12, b, AZUL);
    centro(INSTITUCION, H - 86, 10, f, GRIS);
    centro('CERTIFICADO DE APROBACIÓN', H - 135, 30, b, AZUL);
    centro('Se certifica que', H - 175, 13, f, GRIS);

    const nombre = `${p.jerarquia ?? ''} ${p.apellido ?? ''}, ${p.nombre ?? ''}`.replace(/\s+/g, ' ').replace(/^,\s*/, '').trim();
    centro(nombre, H - 212, 24, b);
    centro(`Legajo ${p.legajo}${p.dni ? ` · D.N.I. ${p.dni}` : ''}`, H - 232, 11, f, GRIS);

    centro('ha aprobado el curso', H - 262, 13, f, GRIS);
    let y = H - 290;
    for (const l of partir(`«${c.nombre}${c.edicion ? ` · ${c.edicion}` : ''}»`, b, 19, W - 160)) { centro(l, y, 19, b, AZUL); y -= 24; }

    const detalle = [
      `Realizado del ${fecha(c.fecha_inicio)} al ${fecha(c.fecha_fin)}`, `con una carga horaria de ${Number(c.horas)} horas`,
      c.modalidad ? `modalidad ${String(c.modalidad).toLowerCase()}` : '', p.nota ? `y calificación ${p.nota}` : '',
    ].filter(Boolean).join(', ') + '.';
    y -= 4;
    for (const l of partir(detalle, f, 12, W - 200)) { centro(l, y, 12); y -= 16; }
    if (c.organiza || c.escuela) { centro(`Organizó: ${c.organiza || c.escuela}`, y - 2, 11, f, GRIS); y -= 18; }
    if (res) for (const l of partir(lineaResolucion(res), f, 10, W - 200)) { centro(l, y - 2, 10, f, GRIS); y -= 14; }

    // QR de verificación
    const url = urlVerificacion(c.id, p.legajo);
    const png = await QRCode.toBuffer(url, { margin: 1, width: 260, errorCorrectionLevel: 'M' });
    const qr = await doc.embedPng(png);
    page.drawImage(qr, { x: W - 150, y: 58, width: 86, height: 86 });
    page.drawText('Verificá este certificado', { x: W - 160, y: 48, size: 7.5, font: b, color: AZUL });
    page.drawText(`Código ${codigoCertificado(c.id, p.legajo)}`, { x: W - 160, y: 39, size: 7.5, font: f, color: GRIS });

    page.drawText(limpio(`${SISTEMA} · Escaneá el QR o ingresá en ${urlBase()}/verificar`), { x: 52, y: 44, size: 7.5, font: f, color: GRIS });
    page.drawLine({ start: { x: 120, y: 105 }, end: { x: 330, y: 105 }, thickness: 0.7, color: GRIS });
    page.drawText('Director / Autoridad', { x: 175, y: 92, size: 9, font: f, color: GRIS });
  }
  return doc.save();
}
