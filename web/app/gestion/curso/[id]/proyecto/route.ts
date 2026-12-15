import { NextResponse } from 'next/server';
import { curso, db, puedeGestionar, sesion } from '@/lib/datos';

/** Descarga del Proyecto / Programa oficial adjunto: valida el acceso y redirige a un enlace firmado de 2 minutos */
export const dynamic = 'force-dynamic';

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await sesion();
  const c = await curso(id);
  if (!c) return new NextResponse('El curso no existe.', { status: 404 });
  if (!puedeGestionar(s, c) && c.propone !== s.mia) return new NextResponse('No tiene acceso a este curso.', { status: 403 });

  const { data: adj } = await db().from('cursos').select('proyecto_archivo_url, proyecto_archivo_nombre').eq('id', id).maybeSingle();
  const ruta = (adj as any)?.proyecto_archivo_url as string | undefined;
  if (!ruta) return new NextResponse('Este curso no tiene proyecto adjunto.', { status: 404 });

  const nombre = ((adj as any)?.proyecto_archivo_nombre as string | undefined) || 'proyecto';
  const { data, error } = await db().storage.from('proyectos-adjuntos').createSignedUrl(ruta, 120, { download: nombre });
  if (error || !data?.signedUrl) return new NextResponse('No se pudo generar la descarga.', { status: 500 });
  return NextResponse.redirect(data.signedUrl);
}
