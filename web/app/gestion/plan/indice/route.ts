import { sesion } from '@/lib/datos';
import { cicloActual } from '@/lib/catalogos';
import { fecha } from '@/lib/formato';
import { etiquetaDestino, planAprobado } from '@/lib/proyectos';

export const dynamic = 'force-dynamic';
const cel = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`;

/** Índice consolidado del Plan Anual: un renglón por proyecto aprobado, con su documento listo para anexar */
export async function GET(req: Request) {
  const s = await sesion();
  const ciclo = Number(new URL(req.url).searchParams.get('ciclo')) || cicloActual();
  const filas = (await planAprobado(ciclo)).filter((f) => s.esGestion || [f.c.escuela, f.c.propone].includes(s.mia));
  const cab = ['N°', 'Escuela / Unidad', 'Curso', 'Edición', 'Carácter', 'Inicio', 'Fin', 'Horas', 'Cupo', 'Estado', 'Destino', 'Documento adjunto', 'Nombre para anexar', 'Visado D.G.I.I.', 'Versión', 'Cursada (carreras plurianuales)'];
  const lineas = filas.map((f) => [
    f.n, f.escuela, f.c.nombre, f.c.edicion ?? '', f.c.caracter, fecha(f.c.fecha_inicio), fecha(f.c.fecha_fin), f.c.horas, f.c.cupo,
    f.c.estado, etiquetaDestino(f), f.tieneDoc ? 'LISTO' : 'FALTA', f.descarga ?? '', f.visado ? 'Sí' : 'No', f.tieneDoc ? (f.c.proyecto_version ?? 1) : '', f.cursada?.etiqueta ?? '',
  ].map(cel).join(';'));
  const csv = '﻿' + [cab.map(cel).join(';'), ...lineas].join('\r\n');
  return new Response(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="Indice_Plan_Anual_${ciclo}.csv"`,
    },
  });
}
