import { NextResponse } from 'next/server';
import { EDITABLES } from '@/lib/catalogos';
import { curso, db, sesion } from '@/lib/datos';

/**
 * Proyecto / Programa oficial adjunto (PDF o Word, máx. 10 MB).
 * El archivo NO pasa por el servidor (los límites de cuerpo de las funciones lo cortarían a ~4 MB):
 *   1) 'firmar'    → valida permiso, nombre y tamaño y devuelve una URL firmada de subida directa a Storage.
 *   2) el navegador sube el archivo a esa URL.
 *   3) 'confirmar' → verifica que el objeto exista, registra ruta y nombre en cursos y borra el adjunto anterior.
 *   'quitar'       → borra el adjunto del curso.
 */
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const BUCKET = 'proyectos-adjuntos';
const MAX = 10 * 1024 * 1024;
const EXT = ['pdf', 'doc', 'docx'];
/** Quien carga por link no tiene sesión: puede adjuntar solo a un curso recién creado (id imposible de adivinar) */
const VENTANA_LINK_MS = 2 * 60 * 60 * 1000;

const falla = (mensaje: string, status = 400) => NextResponse.json({ error: mensaje }, { status });

let bucketListo = false;
async function asegurarBucket() {
  if (bucketListo) return;
  const st = db().storage;
  const { data } = await st.getBucket(BUCKET);
  if (!data) {
    const { error } = await st.createBucket(BUCKET, { public: false, fileSizeLimit: MAX } as any);
    if (error && !/already exists|duplicate/i.test(error.message)) throw new Error(error.message);
  }
  bucketListo = true;
}

async function autorizar(id: string) {
  const c: any = await curso(id);
  if (!c) return { c: null as any, usuario: '', ok: false };
  let s: any = null;
  try { s = await sesion(); } catch { s = null; }
  const usuario = s ? `${s.grado ?? ''} ${s.apellido ?? ''}`.trim() : 'link de carga';
  const propio = !!s && !!(s.esGestion || ([c.propone, c.escuela].includes(s.mia) && (EDITABLES as readonly string[]).includes(c.estado)));
  const edad = Date.now() - new Date(c.creado_at ?? 0).getTime();
  const reciente = !propio && edad >= 0 && edad < VENTANA_LINK_MS && ['BORRADOR', 'RECIBIDO', 'ENVIADO'].includes(String(c.estado));
  return { c, usuario, ok: propio || reciente };
}

const extDe = (nombre: string) => nombre.split('.').pop()?.toLowerCase() ?? '';

async function auditar(usuario: string, accion: string, id: string, detalle: string) {
  try { await db().from('auditoria').insert({ usuario, accion, entidad: 'curso', entidad_id: id, detalle }); } catch { /* la auditoría nunca frena el adjunto */ }
}

export async function POST(req: Request) {
  let b: any;
  try { b = await req.json(); } catch { return falla('Solicitud inválida.'); }
  const id = String(b?.curso ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(id)) return falla('Curso inválido.');
  const { c, usuario, ok } = await autorizar(id);
  if (!c) return falla('El curso no existe.', 404);
  if (!ok) return falla('No tiene permiso para adjuntar archivos a este curso.', 403);

  try {
    if (b.accion === 'firmar') {
      const nombre = String(b.nombre ?? '').slice(0, 200);
      const size = Number(b.size);
      if (!EXT.includes(extDe(nombre))) return falla('Solo se admite PDF o Word (.pdf, .doc, .docx).');
      if (!(size > 0)) return falla('El archivo está vacío.');
      if (size > MAX) return falla('El archivo supera el máximo de 10 MB.');
      await asegurarBucket();
      const base = nombre.replace(/\.[^.]+$/, '').normalize('NFD').replace(/[̀-ͯ]/g, '')
        .replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'proyecto';
      const path = `${c.ciclo}/${id}/${Date.now()}-${base}.${extDe(nombre)}`;
      const { data, error } = await db().storage.from(BUCKET).createSignedUploadUrl(path);
      if (error || !data) throw new Error(error?.message ?? 'No se pudo preparar la subida.');
      return NextResponse.json({ signedUrl: data.signedUrl, path: data.path ?? path });
    }

    if (b.accion === 'confirmar') {
      const path = String(b.path ?? '');
      if (!path.startsWith(`${c.ciclo}/${id}/`) || path.includes('..') || !EXT.includes(extDe(path))) return falla('Ruta inválida.');
      const corte = path.lastIndexOf('/');
      const carpeta = path.slice(0, corte);
      const archivo = path.slice(corte + 1);
      const st = db().storage.from(BUCKET);
      const { data: lista } = await st.list(carpeta, { search: archivo, limit: 5 });
      const obj: any = (lista ?? []).find((x: any) => x.name === archivo);
      if (!obj) return falla('No se encontró el archivo subido. Probá de nuevo.');
      if (Number(obj.metadata?.size ?? 0) > MAX) {
        await st.remove([path]);
        return falla('El archivo supera el máximo de 10 MB.');
      }
      const nombre = String(b.nombre ?? archivo).slice(0, 200);
      const { data: previo } = await db().from('cursos').select('proyecto_archivo_url').eq('id', id).maybeSingle();
      const { error } = await db().from('cursos')
        .update({ proyecto_archivo_url: path, proyecto_archivo_nombre: nombre, actualizado_at: new Date().toISOString() }).eq('id', id);
      if (error) {
        await st.remove([path]);
        throw new Error(`No se pudo registrar el archivo (¿se ejecutó el SQL del proyecto adjunto?): ${error.message}`);
      }
      const viejo = (previo as any)?.proyecto_archivo_url as string | undefined;
      if (viejo && viejo !== path) await st.remove([viejo]);
      await auditar(usuario, 'Adjuntó proyecto', id, nombre);
      return NextResponse.json({ ok: true });
    }

    if (b.accion === 'quitar') {
      const { data: previo } = await db().from('cursos').select('proyecto_archivo_url').eq('id', id).maybeSingle();
      const { error } = await db().from('cursos')
        .update({ proyecto_archivo_url: null, proyecto_archivo_nombre: null, actualizado_at: new Date().toISOString() }).eq('id', id);
      if (error) throw new Error(error.message);
      const viejo = (previo as any)?.proyecto_archivo_url as string | undefined;
      if (viejo) await db().storage.from(BUCKET).remove([viejo]);
      await auditar(usuario, 'Quitó proyecto adjunto', id, '');
      return NextResponse.json({ ok: true });
    }

    return falla('Acción inválida.');
  } catch (e: any) {
    return falla(e?.message ?? 'No se pudo procesar el archivo.', 500);
  }
}
