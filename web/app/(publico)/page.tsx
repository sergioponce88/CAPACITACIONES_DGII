import Link from 'next/link';
import { CarteleraPublica, type ItemCartelera } from '@/components/CarteleraPublica';
import { VitrinaPortada } from '@/components/VitrinaPortada';
import { AVISO_CIERRE_DIAS, type Curso, EN_CARTELERA } from '@/lib/catalogos';
import { db, ocupacion } from '@/lib/datos';
import { fecha, hoyISO, MESES_CORTOS } from '@/lib/formato';
import { etiquetaCartelera } from '@/lib/validar';

export const dynamic = 'force-dynamic';

type Filtros = { q?: string; f?: string; escuela?: string; area?: string; caracter?: string };

export default async function Cartelera({ searchParams }: { searchParams: Promise<Filtros> }) {
  const p = await searchParams;
  const hoy = hoyISO();
  const { data } = await db().from('cursos').select('*').in('estado', EN_CARTELERA).gte('fecha_fin', hoy).order('fecha_inicio');
  const todos = (data ?? []) as (Curso & { id: string; estado: string; banner_url?: string | null })[];
  const ocup = await ocupacion(todos.map((c) => c.id));

  const items: ItemCartelera[] = todos.map((c) => {
    const e = etiquetaCartelera(c, hoy);
    const d = c.fecha_inicio ? new Date(c.fecha_inicio + 'T12:00:00') : null;
    const voluntario = c.caracter === 'Voluntario';
    return {
      id: c.id, nombre: c.nombre, edicion: c.edicion ?? null, escuela: c.escuela, caracter: c.caracter,
      modalidad: c.modalidad ?? null, area: c.area ?? null, tipo: c.tipo ?? null, lugar: c.lugar ?? '',
      dia: d ? String(d.getDate()) : '', mes: d ? MESES_CORTOS[d.getMonth()] : '',
      rango: `${fecha(c.fecha_inicio)} al ${fecha(c.fecha_fin)}`,
      horario: c.horario ?? '', horas: Number(c.horas),
      etiqueta: e,
      libres: voluntario ? Math.max(0, c.cupo - (ocup[c.id]?.ocupados ?? 0)) : null,
      cupo: c.cupo,
      hasta: voluntario && c.inscripcion_hasta ? fecha(c.inscripcion_hasta) : '',
      proximo: !!c.fecha_inicio && c.fecha_inicio > hoy,
      cierra: e.clase === 'rojo' && e.abierta,
      banner: c.banner_url ?? null,
    };
  });

  // Vitrina: próximos cursos publicados (aún sin empezar o con inscripción abierta); primero los que cierran pronto y los que tienen flyer.
  // Si ninguno subió flyer se muestran 3 con la cabecera institucional para que la portada no quede vacía.
  const candidatos = items.filter((c) => c.proximo || (c.caracter === 'Voluntario' && c.etiqueta.abierta));
  const orden = (c: ItemCartelera) => (c.cierra ? 0 : 1) + (c.banner ? 0 : 2);
  const ordenados = [...candidatos].sort((a, b) => orden(a) - orden(b));
  const conFlyer = ordenados.filter((c) => c.banner).slice(0, 8);
  const vitrina = conFlyer.length ? conFlyer : ordenados.slice(0, 3);

  const abiertos = items.filter((c) => c.caracter === 'Voluntario' && c.etiqueta.abierta).length;
  const mes = hoy.slice(0, 7);
  const esteMes = todos.filter((c) => (c.fecha_inicio ?? '').startsWith(mes)).length;
  const cierran = items.filter((c) => c.cierra).length;
  // Enlaces viejos con ?caracter=Obligatorio siguen funcionando
  const f = p.f ?? (p.caracter === 'Obligatorio' ? 'obligatorios' : undefined);

  return (
    <>
      <VitrinaPortada items={vitrina} />
      <section className="cz-heroe">
        <h1>Cartelera de capacitaciones</h1>
        <p>Elegí un curso, inscribite con tu legajo y DNI y seguí tu inscripción desde el celular.</p>
        <div className="cz-accesos">
          <Link href="/mis-cursos" className="cz-acceso"><span className="ico">👤</span><b>Mis cursos</b><small>Mi estado y mis notas</small></Link>
          <Link href="/calendario" className="cz-acceso"><span className="ico">📅</span><b>Calendario</b><small>Todo el año</small></Link>
        </div>
        <div className="cz-stats">
          <span><b>{items.length}</b> publicados</span>
          <span><b>{abiertos}</b> con inscripción abierta</span>
          <span><b>{esteMes}</b> empiezan este mes</span>
          {cierran > 0 && <span>⏰ <b>{cierran}</b> cierran en {AVISO_CIERRE_DIAS} días o menos</span>}
        </div>
      </section>

      <CarteleraPublica items={items} inicial={{ q: p.q, f, escuela: p.escuela, area: p.area }} />
    </>
  );
}
