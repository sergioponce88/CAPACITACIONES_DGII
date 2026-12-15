import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { agregarHistorial, auditar, curso, db, puedeGestionar, sesion } from '@/lib/datos';
import { BUCKET, decideDGII, esPdf, extDe, MAX_ADJUNTO, nombreDescarga } from '@/lib/proyectos';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

const quien = (s: any) => `${s.grado ?? ''} ${s.apellido ?? ''} (${s.legajo ?? ''})`.trim();
const MIME: Record<string, string> = {
  pdf: 'application/pdf', doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

/** GET ?modo=ver → vista previa (solo PDF) · sin modo → descarga con nombre normalizado */
export async function GET(req: Request, { params }: Ctx) {
  const { id } = await params;
  const s = await sesion();
  const c = await curso(id);
  if (!c) return new Response('El curso no existe.', { status: 404 });
  if (!(puedeGestionar(s, c) || [c.propone, c.escuela].includes(s.mia))) return new Response('Sin acceso.', { status: 403 });
  const { data } = await db().from('cursos').select('proyecto_archivo_url, proyecto_archivo_nombre').eq('id', id).maybeSingle();
  const ruta = (data as any)?.proyecto_archivo_url as string | undefined;
  const original = ((data as any)?.proyecto_archivo_nombre as string | null) ?? null;
  if (!ruta) return new Response('El curso no tiene proyecto adjunto.', { status: 404 });
  const ver = new URL(req.url).searchParams.get('modo') === 'ver' && esPdf(original);
  const plan = Number(new URL(req.url).searchParams.get('ciclo')) || undefined; // año del Plan Anual desde el que se descarga (carreras plurianuales)
  const nombre = await nombreDescarga(c as any, original, plan);
  const { data: f, error } = await db().storage.from(BUCKET).createSignedUrl(ruta, 120, ver ? undefined : { download: nombre });
  if (error || !f?.signedUrl) return new Response('No se pudo generar el enlace del documento.', { status: 502 });
  return NextResponse.redirect(f.signedUrl, 302);
}

/** POST multipart → D.G.I.I. sube o reemplaza el proyecto con una versión corregida / visada */
export async function POST(req: Request, { params }: Ctx) {
  const { id } = await params;
  const s = await sesion();
  const form = await req.formData();
  const pedido = String(form.get('volver') ?? '');
  const base = pedido.startsWith('/gestion/') && !pedido.startsWith('//') ? pedido : `/gestion/curso/${id}`;
  const ir = (msg: string, ok = true) => {
    const u = new URL(base, req.url);
    u.searchParams.set(ok ? 'ok' : 'error', msg);
    return NextResponse.redirect(u, 303);
  };

  const c = await curso(id);
  if (!c) return ir('El curso no existe.', false);
  if (!decideDGII(s)) return ir('Solo D.G.I.I. puede reemplazar el documento del proyecto.', false);
  const archivo = form.get('archivo');
  if (!(archivo instanceof File) || !archivo.size) return ir('Elegí un archivo PDF o Word.', false);
  const ext = extDe(archivo.name);
  if (!['pdf', 'doc', 'docx'].includes(ext)) return ir('El documento debe ser PDF o Word (.doc / .docx).', false);
  if (archivo.size > MAX_ADJUNTO) return ir('El archivo supera el máximo de 10 MB.', false);

  const { data: prev } = await db().from('cursos').select('proyecto_archivo_url, proyecto_archivo_nombre').eq('id', id).maybeSingle();
  const anterior = (prev as any)?.proyecto_archivo_nombre as string | null;
  let version = 1;
  { const { data: v } = await db().from('cursos').select('proyecto_version').eq('id', id).maybeSingle();
    version = anterior ? Number((v as any)?.proyecto_version ?? 1) + 1 : Number((v as any)?.proyecto_version ?? 1); }

  // La versión anterior queda en el bucket (trazabilidad); solo cambia la referencia del curso
  const ruta = `${c.ciclo}/${id}/v${version}_${Date.now()}.${ext}`;
  const { error: eSub } = await db().storage.from(BUCKET).upload(ruta, Buffer.from(await archivo.arrayBuffer()), { contentType: MIME[ext], upsert: false });
  if (eSub) return ir(`No se pudo subir el archivo: ${eSub.message}`, false);

  const base_upd = { proyecto_archivo_url: ruta, proyecto_archivo_nombre: archivo.name.slice(0, 200), actualizado_at: new Date().toISOString() };
  let { error } = await db().from('cursos').update({ ...base_upd, proyecto_version: version, proyecto_visado_por: quien(s), proyecto_visado_at: new Date().toISOString() }).eq('id', id);
  let aviso = '';
  if (error) {
    ({ error } = await db().from('cursos').update(base_upd).eq('id', id));
    aviso = ' (falta ejecutar el SQL de destino/visado en Supabase para registrar versión y visado)';
  }
  if (error) return ir(error.message, false);

  await agregarHistorial(id, quien(s), `Proyecto adjunto ${anterior ? 'reemplazado por versión visada' : 'cargado'} (v${version}): ${archivo.name}`, anterior ? `Anterior: ${anterior}` : '');
  await auditar(quien(s), 'proyecto adjunto', `${id} v${version} ${archivo.name}`);
  revalidatePath(`/gestion/curso/${id}`);
  revalidatePath('/gestion/plan');
  return ir(`Documento del proyecto actualizado (versión ${version}).${aviso}`);
}
