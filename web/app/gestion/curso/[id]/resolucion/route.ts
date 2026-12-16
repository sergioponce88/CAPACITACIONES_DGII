/**
 * Aprobación por Resolución de Jefatura / Subjefatura de Policía.
 *   GET  /gestion/curso/[id]/resolucion?modo=ver|descargar → archivo escaneado y firmado (enlace firmado de corta duración)
 *   POST multipart  accion=registrar | archivo | quitar    → solo roles dgii / admin; cada movimiento queda en el historial y la auditoría
 */
import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { agregarHistorial, auditar, curso, db, puedeGestionar, sesion } from '@/lib/datos';
import { hoyISO } from '@/lib/formato';
import { decideDGII, extDe, juntar } from '@/lib/proyectos';
import {
  ARCHIVO_OBLIGATORIO, AUTORIDADES, BUCKET_RESOLUCIONES, estaAprobado, EXT_RESOLUCION, LIMPIAR_RESOLUCION, lineaResolucion,
  MAX_ARCHIVO_RESOLUCION, MIME_RESOLUCION, nombreResolucion, resolucionDe,
} from '@/lib/resolucion';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

const quien = (s: any) => `${s.grado ?? ''} ${s.apellido ?? ''} (${s.legajo ?? ''})`.trim();
const AYUDA_SQL = ' ¿Ejecutaste en Supabase el SQL 0014 (supabase/0014_resolucion_aprobacion.sql)?';

export async function GET(req: Request, { params }: Ctx) {
  const { id } = await params;
  const s = await sesion();
  const c = await curso(id);
  if (!c) return new Response('El curso no existe.', { status: 404 });
  if (!(puedeGestionar(s, c) || [c.propone, c.escuela].includes(s.mia))) return new Response('Sin acceso.', { status: 403 });
  const r = resolucionDe(c);
  if (!r?.archivo) return new Response('La resolución no tiene archivo escaneado.', { status: 404 });
  const descargar = new URL(req.url).searchParams.get('modo') === 'descargar';
  const nombre = `Resolucion_${juntar(r.numero, 20)}${r.anio ? `-${r.anio}` : ''}_${juntar(c.nombre, 40)}.${extDe(r.archivoNombre)}`;
  const { data: f, error } = await db().storage.from(BUCKET_RESOLUCIONES).createSignedUrl(r.archivo, 120, descargar ? { download: nombre } : undefined);
  if (error || !f?.signedUrl) return new Response('No se pudo generar el enlace del archivo.', { status: 502 });
  return NextResponse.redirect(f.signedUrl, 302);
}

export async function POST(req: Request, { params }: Ctx) {
  const { id } = await params;
  const s = await sesion();
  const form = await req.formData();
  const base = `/gestion/curso/${id}`;
  const ir = (msg: string, ok = true) => {
    const u = new URL(base, req.url);
    u.searchParams.set(ok ? 'ok' : 'error', msg);
    return NextResponse.redirect(u, 303);
  };
  const t = (k: string) => String(form.get(k) ?? '').trim();

  const c = await curso(id);
  if (!c) return ir('El curso no existe.', false);
  if (!decideDGII(s)) return ir('Solo D.G.I.I. registra o quita la resolución de aprobación.', false);
  if (!estaAprobado(c)) return ir('El curso tiene que estar aprobado antes de registrar su resolución.', false);

  const accion = t('accion');
  const actual = resolucionDe(c);
  const por = quien(s);

  /** Valida y sube el escaneo firmado (PDF o imagen) al bucket privado */
  type Subida = { ruta: string; nombre: string; error?: undefined } | { error: string; ruta?: undefined; nombre?: undefined };
  const subir = async (archivo: FormDataEntryValue | null): Promise<Subida | null> => {
    if (!(archivo instanceof File) || !archivo.size) return null;
    const ext = extDe(archivo.name);
    if (!EXT_RESOLUCION.includes(ext)) return { error: 'El escaneo debe ser PDF o imagen (JPG, PNG o WebP).' };
    if (archivo.size > MAX_ARCHIVO_RESOLUCION) return { error: 'El archivo supera el máximo de 10 MB.' };
    const ruta = `${c.ciclo}/${id}/res_${Date.now()}.${ext}`;
    const { error } = await db().storage.from(BUCKET_RESOLUCIONES).upload(ruta, Buffer.from(await archivo.arrayBuffer()), { contentType: MIME_RESOLUCION[ext], upsert: false });
    if (error) return { error: `No se pudo subir el archivo: ${error.message}.${AYUDA_SQL}` };
    return { ruta, nombre: archivo.name.slice(0, 200) };
  };
  const descartar = (ruta?: string) => { if (ruta) void db().storage.from(BUCKET_RESOLUCIONES).remove([ruta]); };
  const refrescar = () => { revalidatePath(base); revalidatePath('/gestion/propuestas'); revalidatePath('/gestion/plan'); };

  // ── Registrar la resolución (aprobación por Jefatura / Subjefatura)
  if (accion === 'registrar') {
    if (actual) return ir('El curso ya tiene una resolución registrada: quitala primero (queda en el historial) o reemplazá solo el archivo.', false);
    const autoridad = t('autoridad');
    if (!(AUTORIDADES as readonly string[]).includes(autoridad)) return ir('Elegí la autoridad que aprobó: Jefe o Subjefe de Policía.', false);

    let numero = t('numero');
    let anio = Number(t('anio')) || 0;
    const junto = /^(\d{1,8})\s*\/\s*(\d{4})$/.exec(numero); // «245/2026» en un solo campo
    if (junto) { numero = junto[1]; anio = anio || Number(junto[2]); }
    if (!/^[\p{L}\p{N}.\-]{1,20}$/u.test(numero)) return ir('Escribí el número de la resolución (hasta 20 caracteres, sin barras: el año va aparte).', false);

    const fechaRes = t('fecha');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fechaRes) || Number.isNaN(Date.parse(fechaRes))) return ir('Indicá la fecha de la resolución.', false);
    if (fechaRes > hoyISO()) return ir('La fecha de la resolución no puede ser posterior a hoy.', false);
    anio = anio || Number(fechaRes.slice(0, 4));
    if (anio < 2000 || anio > 2100) return ir('El año de la resolución no es válido.', false);
    if (anio !== Number(fechaRes.slice(0, 4))) return ir(`El año (${anio}) no coincide con la fecha de la resolución (${fechaRes.split('-').reverse().join('/')}).`, false);

    const nombre = (t('nombre') || nombreResolucion(numero, anio, autoridad)).slice(0, 200);
    const sube = await subir(form.get('archivo'));
    if (sube?.error) return ir(sube.error, false);
    if (ARCHIVO_OBLIGATORIO && !sube) return ir('Adjuntá el escaneo firmado de la resolución (PDF o imagen).', false);

    const ahora = new Date().toISOString();
    const { error } = await db().from('cursos').update({
      resolucion_nombre: nombre, resolucion_numero: numero, resolucion_anio: anio, resolucion_fecha: fechaRes, resolucion_autoridad: autoridad,
      resolucion_registrada_por: por, resolucion_registrada_at: ahora,
      resolucion_archivo_url: sube?.ruta ?? null, resolucion_archivo_nombre: sube?.nombre ?? null, actualizado_at: ahora,
    }).eq('id', id);
    if (error) { descartar(sube?.ruta); return ir(`${error.message}.${AYUDA_SQL}`, false); }

    const nueva = resolucionDe({ resolucion_nombre: nombre, resolucion_numero: numero, resolucion_anio: anio, resolucion_fecha: fechaRes, resolucion_registrada_at: ahora })!;
    await agregarHistorial(id, por, `Aprobación por resolución registrada: ${lineaResolucion(nueva)}`, `Autoridad: ${autoridad}${sube ? ` · archivo: ${sube.nombre}` : ' · sin archivo escaneado'}`);
    await auditar(por, 'resolución · registro', `${id} ${c.nombre} · ${nombre} · ${autoridad}`, {
      entidad: 'curso', entidad_id: id,
      datos: { nombre, numero, anio, fecha: fechaRes, autoridad, archivo: sube?.ruta ?? null, archivo_nombre: sube?.nombre ?? null },
    });
    refrescar();
    return ir(`Resolución registrada: ${nombre}. Quedan habilitadas la ficha oficial, el acta y la planilla.`);
  }

  // ── Adjuntar o reemplazar el escaneo firmado de una resolución ya registrada
  if (accion === 'archivo') {
    if (!actual) return ir('Primero registrá la resolución.', false);
    const sube = await subir(form.get('archivo'));
    if (!sube) return ir('Elegí el archivo escaneado (PDF o imagen).', false);
    if (sube.error !== undefined) return ir(sube.error, false);
    const { error } = await db().from('cursos').update({ resolucion_archivo_url: sube.ruta, resolucion_archivo_nombre: sube.nombre, actualizado_at: new Date().toISOString() }).eq('id', id);
    if (error) { descartar(sube.ruta); return ir(`${error.message}.${AYUDA_SQL}`, false); }
    // El archivo anterior queda en el bucket (trazabilidad); solo cambia la referencia del curso
    await agregarHistorial(id, por, `Archivo firmado de la resolución ${actual.archivo ? 'reemplazado' : 'adjuntado'}: ${sube.nombre}`, actual.archivoNombre ? `Anterior: ${actual.archivoNombre}` : '');
    await auditar(por, 'resolución · archivo', `${id} ${actual.nombre} · ${sube.nombre}`, {
      entidad: 'curso', entidad_id: id, datos: { nombre: actual.nombre, archivo: sube.ruta, anterior: actual.archivo },
    });
    refrescar();
    return ir('Archivo firmado de la resolución actualizado.');
  }

  // ── Quitar la aprobación por resolución: vuelve a bloquear las descargas oficiales
  if (accion === 'quitar') {
    if (!actual) return ir('El curso no tiene resolución registrada.', false);
    const motivo = t('motivo').slice(0, 300);
    if (motivo.length < 3) return ir('Escribí el motivo por el que se quita la resolución.', false);
    const { error } = await db().from('cursos').update({ ...LIMPIAR_RESOLUCION, actualizado_at: new Date().toISOString() }).eq('id', id);
    if (error) return ir(`${error.message}.${AYUDA_SQL}`, false);
    await agregarHistorial(id, por, `Resolución quitada: ${lineaResolucion(actual)}`, motivo);
    await auditar(por, 'resolución · baja', `${id} ${c.nombre} · ${actual.nombre} · ${motivo}`, {
      entidad: 'curso', entidad_id: id,
      datos: { motivo, nombre: actual.nombre, numero: actual.numero, anio: actual.anio, fecha: actual.fecha, autoridad: actual.autoridad, registrada_por: actual.por, registrada_at: actual.at, archivo: actual.archivo },
    });
    refrescar();
    return ir('Resolución quitada: las descargas oficiales vuelven a quedar bloqueadas hasta registrar una nueva.');
  }

  return ir('Acción no válida.', false);
}
