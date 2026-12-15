import { NextResponse } from 'next/server';
import { EDITABLES } from '@/lib/catalogos';
import { curso, db, sesion } from '@/lib/datos';

/**
 * Banner / flyer promocional del curso (JPG, PNG o WebP, máx. 5 MB) en el bucket PÚBLICO «banners-cursos».
 * Igual que el proyecto adjunto, la imagen NO pasa por el servidor:
 *   1) 'firmar'    → valida permiso, tipo y tamaño y devuelve una URL firmada de subida directa a Storage.
 *   2) el navegador sube la imagen a esa URL.
 *   3) 'confirmar' → verifica el objeto, guarda su URL pública en cursos.banner_url y borra el banner anterior.
 *   'quitar'       → borra el banner del curso.
 *   GET ?curso=id  → devuelve el banner actual (lo usa el formulario al editar).
 */
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const BUCKET = 'banners-cursos';
const MAX = 5 * 1024 * 1024;
const EXT = ['jpg', 'jpeg', 'png', 'webp'];
const MIMES = ['image/jpeg', 'image/png', 'image/webp'];
/** Quien carga por link no tiene sesión: puede subir solo a un curso recién creado (id imposible de adivinar) */
const VENTANA_LINK_MS = 2 * 60 * 60 * 1000;

const falla = (mensaje: string, status = 400) => NextResponse.json({ error: mensaje }, { status });
const extDe = (nombre: string) => nombre.split('.').pop()?.toLowerCase() ?? '';
const esId = (v: string) => /^[0-9a-f-]{36}$/i.test(v);

let bucketListo = false;
async function asegurarBucket() {
  if (bucketListo) return;
  const st = db().storage;
  const { data } = await st.getBucket(BUCKET);
  if (!data) {
    const { error } = await st.createBucket(BUCKET, { public: true, fileSizeLimit: MAX, allowedMimeTypes: MIMES } as any);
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

async function auditar(usuario: string, accion: string, id: string, detalle: string) {
  try { await db().from('auditoria').insert({ usuario, accion, entidad: 'curso', entidad_id: id, detalle }); } catch { /* la auditoría nunca frena el banner */ }
}

/** De la URL pública vuelve a la ruta dentro del bucket (para borrar el banner anterior) */
const rutaDeUrl = (url?: string | null) => {
  const m = String(url ?? '').split(`/${BUCKET}/`)[1];
  return m ? decodeURIComponent(m.split('?')[0]) : '';
};

export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get('curso') ?? '';
  if (!esId(id)) return falla('Curso inválido.');
  const { c, ok } = await autorizar(id);
  if (!c) return falla('El curso no existe.', 404);
  if (!ok) return falla('Sin permiso.', 403);
  const { data } = await db().from('cursos').select('banner_url').eq('id', id).maybeSingle();
  return NextResponse.json({ url: (data as any)?.banner_url ?? null });
}

export async function POST(req: Request) {
  let b: any;
  try { b = await req.json(); } catch { return falla('Solicitud inválida.'); }
  const id = String(b?.curso ?? '');
  if (!esId(id)) return falla('Curso inválido.');
  const { c, usuario, ok } = await autorizar(id);
  if (!c) return falla('El curso no existe.', 404);
  if (!ok) return falla('No tiene permiso para subir el banner de este curso.', 403);

  try {
    if (b.accion === 'firmar') {
      const nombre = String(b.nombre ?? '').slice(0, 200);
      const size = Number(b.size);
      if (!EXT.includes(extDe(nombre))) return falla('Solo se admiten imágenes JPG, PNG o WebP.');
      if (!(size > 0)) return falla('La imagen está vacía.');
      if (size > MAX) return falla('La imagen supera el máximo de 5 MB.');
      await asegurarBucket();
      const ext = extDe(nombre) === 'jpeg' ? 'jpg' : extDe(nombre);
      const path = `${c.ciclo}/${id}/${Date.now()}.${ext}`;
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
      if (!obj) return falla('No se encontró la imagen subida. Probá de nuevo.');
      const mime = String(obj.metadata?.mimetype ?? '');
      if (Number(obj.metadata?.size ?? 0) > MAX || (mime && !MIMES.includes(mime))) {
        await st.remove([path]);
        return falla(mime && !MIMES.includes(mime) ? 'El archivo no es una imagen JPG, PNG o WebP.' : 'La imagen supera el máximo de 5 MB.');
      }
      const url = st.getPublicUrl(path).data.publicUrl;
      const { data: previo } = await db().from('cursos').select('banner_url').eq('id', id).maybeSingle();
      const { error } = await db().from('cursos').update({ banner_url: url, actualizado_at: new Date().toISOString() }).eq('id', id);
      if (error) {
        await st.remove([path]);
        throw new Error(`No se pudo registrar el banner (¿se ejecutó el SQL de banners?): ${error.message}`);
      }
      const viejo = rutaDeUrl((previo as any)?.banner_url);
      if (viejo && viejo !== path) await st.remove([viejo]);
      await auditar(usuario, 'Subió banner', id, path);
      return NextResponse.json({ ok: true, url });
    }

    if (b.accion === 'quitar') {
      const { data: previo } = await db().from('cursos').select('banner_url').eq('id', id).maybeSingle();
      const { error } = await db().from('cursos').update({ banner_url: null, actualizado_at: new Date().toISOString() }).eq('id', id);
      if (error) throw new Error(error.message);
      const viejo = rutaDeUrl((previo as any)?.banner_url);
      if (viejo) await db().storage.from(BUCKET).remove([viejo]);
      await auditar(usuario, 'Quitó banner', id, '');
      return NextResponse.json({ ok: true });
    }

    return falla('Acción inválida.');
  } catch (e: any) {
    return falla(e?.message ?? 'No se pudo procesar la imagen.', 500);
  }
}
