import Link from 'next/link';
import { type Curso, EN_CARTELERA } from '@/lib/catalogos';
import { db } from '@/lib/datos';
import { hoyISO, MESES } from '@/lib/formato';

export const dynamic = 'force-dynamic';
const COLORES = ['#0077b6', '#0d9488', '#7c3aed', '#c2410c', '#2563eb', '#be123c', '#15803d', '#a16207'];
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export default async function Calendario({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  const { mes } = await searchParams;
  const hoy = hoyISO();
  const [anio, m] = (/^\d{4}-\d{2}$/.test(mes ?? '') ? mes! : hoy.slice(0, 7)).split('-').map(Number);
  const primero = new Date(anio, m - 1, 1, 12);
  const desde = new Date(primero); desde.setDate(1 - ((primero.getDay() + 6) % 7));
  const dias = Array.from({ length: 42 }, (_, i) => { const d = new Date(desde); d.setDate(desde.getDate() + i); return d; });
  const ini = iso(dias[0]), fin = iso(dias[41]);
  const { data } = await db().from('cursos').select('id, nombre, caracter, fecha_inicio, fecha_fin, inscripcion_hasta, estado')
    .in('estado', [...EN_CARTELERA, 'FINALIZADO']).lte('fecha_inicio', fin).gte('fecha_fin', ini).order('fecha_inicio');
  const { data: cierres } = await db().from('cursos').select('id, nombre, inscripcion_hasta').eq('estado', 'PUBLICADO')
    .eq('caracter', 'Voluntario').gte('inscripcion_hasta', ini).lte('inscripcion_hasta', fin);
  // Reservados en el Calendario Anual (aprobados, aún sin publicar): se ven como «programados», sin inscripción
  const { data: prog } = await db().from('cursos').select('id, nombre, caracter, fecha_inicio, fecha_fin, estado')
    .eq('estado', 'APROBADO').eq('en_plan_anual', true).lte('fecha_inicio', fin).gte('fecha_fin', ini).order('fecha_inicio');
  const programados = (prog ?? []) as (Curso & { id: string })[];
  const cursos = (data ?? []) as (Curso & { id: string })[];
  const color = Object.fromEntries(cursos.map((c, i) => [c.id, COLORES[i % COLORES.length]]));
  const ant = m === 1 ? `${anio - 1}-12` : `${anio}-${String(m - 1).padStart(2, '0')}`;
  const sig = m === 12 ? `${anio + 1}-01` : `${anio}-${String(m + 1).padStart(2, '0')}`;
  const semanas = [0, 1, 2, 3, 4, 5].filter((s) => s < 5 || dias[s * 7].getMonth() === m - 1);

  return (
    <>
      <div className="cabecera">
        <div><h1>Calendario de capacitaciones</h1><p>Se actualiza solo con cada curso publicado.</p></div>
        <div className="fila" style={{ flex: 'none' }}>
          <Link className="btn chico" href={`/calendario?mes=${ant}`}>←</Link>
          <b style={{ flex: 'none', minWidth: 130, textAlign: 'center' }}>{MESES[m - 1]} {anio}</b>
          <Link className="btn chico" href={`/calendario?mes=${sig}`}>→</Link>
        </div>
      </div>
      <div className="panel" style={{ padding: 8, overflowX: 'auto' }}>
        <table className="calendario">
          <thead><tr>{['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].map((d) => <th key={d}>{d}</th>)}</tr></thead>
          <tbody>
            {semanas.map((s) => (
              <tr key={s}>
                {dias.slice(s * 7, s * 7 + 7).map((d) => {
                  const k = iso(d);
                  return (
                    <td key={k} className={`${d.getMonth() !== m - 1 ? 'fuera' : ''} ${k === hoy ? 'hoy' : ''}`}>
                      <span className="dia">{d.getDate()}</span>
                      {cursos.filter((c) => (c.fecha_inicio ?? '') <= k && k <= (c.fecha_fin ?? '')).map((c) => (
                        <Link key={c.id} href={`/curso/${c.id}`} className="ev" style={{ background: color[c.id] }} title={c.nombre}>{c.nombre}</Link>
                      ))}
                      {programados.filter((c) => (c.fecha_inicio ?? '') <= k && k <= (c.fecha_fin ?? '')).map((c) => (
                        <span key={`p${c.id}`} className="ev" style={{ background: 'transparent', color: '#334155', border: '1px dashed #64748b' }}
                          title={`Programado en el Plan Anual: ${c.nombre} (inscripción aún no abierta)`}>🗓️ {c.nombre}</span>
                      ))}
                      {(cierres ?? []).filter((c: any) => c.inscripcion_hasta === k).map((c: any) => (
                        <Link key={`x${c.id}`} href={`/curso/${c.id}`} className="cierre" title={`Cierra la inscripción: ${c.nombre}`}>⏰ {c.nombre}</Link>
                      ))}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p><a className="btn chico" href="/calendario/ics">📅 Agregar a mi calendario (.ics)</a> <span className="tenue">Descargalo o suscribite con este enlace desde Google Calendar u Outlook: se actualiza con cada curso publicado.</span></p>
      <p className="tenue">Barras de color: días de cursada. Recuadro rojo ⏰: último día de inscripción a un curso voluntario. Recuadro punteado 🗓️: curso programado en el Plan Anual, con inscripción aún no abierta.</p>
    </>
  );
}
