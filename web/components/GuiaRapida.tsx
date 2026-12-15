'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';

export type RolGuia = 'gestion' | 'escuela' | 'unidad' | 'otro';

type Consulta = {
  id: string;
  grupo: string;
  ico: string;
  titulo: string;
  claves: string;
  pasos: string[];
  ruta: string;
  boton: string;
  roles?: RolGuia[];
  soloChat?: boolean;
};

const CONSULTAS: Consulta[] = [
  {
    id: 'cargar', grupo: 'Cargar y corregir', ico: '➕', titulo: 'Cargar un curso, carrera o charla breve',
    claves: 'nuevo nueva crear cargar curso carrera charla taller propuesta agregar',
    pasos: [
      'Entrá a «Nueva propuesta» (menú lateral o botón de abajo).',
      'Elegí si es un curso, una carrera o una charla breve.',
      'Completá nombre, fechas, lugar y cupo. Si te falta algo, guardalo como borrador y seguís después.',
      'Enviala: queda en revisión y vas a ver su estado en el Inicio.',
    ],
    ruta: '/gestion/nueva', boton: 'Cargar ahora',
    roles: ['escuela', 'unidad', 'gestion'],
  },
  {
    id: 'corregir', grupo: 'Cargar y corregir', ico: '✏️', titulo: 'Corregir una propuesta que fue observada',
    claves: 'observada observado observacion corregir correccion devuelta rechazada arreglar modificar',
    pasos: [
      'Abrí la pestaña «Observados» del Inicio.',
      'Entrá a la propuesta con «Abrir» y leé la observación de quien la revisó.',
      'Corregí los datos que se piden.',
      'Volvé a enviarla: sale de «Observados» y vuelve a revisión.',
    ],
    ruta: '/gestion?estado=OBSERVADO', boton: 'Ver mis observados',
    roles: ['escuela', 'unidad'],
  },
  {
    id: 'link-dgii', grupo: 'Link de Carga 2027', ico: '🔗', titulo: 'Generar un Link de Carga 2027 (D.G.I.I. → Escuelas)',
    claves: 'link enlace carga 2027 generar escuelas plan anual compartir dgii',
    pasos: [
      'Entrá a «Propuestas».',
      'Generá el Link de Carga 2027 para cada Escuela o Instituto.',
      'Copiá el link y envíaselo a la Escuela por el medio habitual.',
      'Seguí desde ahí qué Escuelas ya cargaron su propuesta.',
    ],
    ruta: '/gestion/propuestas', boton: 'Ir a Propuestas',
    roles: ['gestion'],
  },
  {
    id: 'link-escuela', grupo: 'Link de Carga 2027', ico: '🔗', titulo: 'Generar un Link de Carga 2027 (Escuelas → Unidades)',
    claves: 'link enlace carga 2027 generar unidades especiales compartir escuela',
    pasos: [
      'Entrá a «Propuestas».',
      'Generá el Link de Carga 2027 para la Unidad Especial.',
      'Copiá el link y envíaselo a la Unidad.',
      'Cuando la Unidad cargue su propuesta, te va a aparecer para dar tu aval.',
    ],
    ruta: '/gestion/propuestas', boton: 'Ir a Propuestas',
    roles: ['escuela'],
  },
  {
    id: 'avalar', grupo: 'Revisar y aprobar', ico: '📥', titulo: 'Avalar y elevar una propuesta recibida de una Unidad Especial',
    claves: 'avalar aval elevar recibida unidad especial revisar aprobar propuesta unidades',
    pasos: [
      'Abrí la pestaña «Recibidos» del Inicio: son las propuestas de Unidades que esperan tu aval.',
      'Abrí cada una y revisá los datos.',
      'Si está bien, avalala y elevala a la D.G.I.I.',
      'Si falta algo, devolvela con una observación para que la Unidad la corrija.',
    ],
    ruta: '/gestion?estado=RECIBIDO', boton: 'Ver propuestas recibidas',
    roles: ['escuela'],
  },
  {
    id: 'revisar-dgii', grupo: 'Revisar y aprobar', ico: '✅', titulo: 'Revisar, aprobar y publicar propuestas',
    claves: 'revisar aprobar publicar propuesta pendiente bandeja aprobados dgii',
    pasos: [
      'En la Bandeja, abrí la pestaña «Enviados»: son las propuestas pendientes de revisión.',
      'Abrí cada una; aprobala o devolvela con una observación.',
      'Luego, en «Aprobados», publicá los cursos para que se puedan inscribir.',
    ],
    ruta: '/gestion?estado=ENVIADO', boton: 'Revisar pendientes',
    roles: ['gestion'],
  },
  {
    id: 'designar', grupo: 'Personal y cursantes', ico: '👮', titulo: 'Designar cursantes por promoción o listado de DNIs con fecha límite',
    claves: 'designar cursantes promocion dni listado fecha limite inscribir personal anotar',
    pasos: [
      'Abrí el curso publicado desde el Inicio (pestaña «Publicados»).',
      'Elegí designar personal: por promoción completa o pegando un listado de DNIs.',
      'Indicá la fecha límite para que el personal confirme.',
      'Guardá: cada efectivo lo verá en «Mis cursos».',
    ],
    ruta: '/gestion?estado=PUBLICADO', boton: 'Elegir el curso',
    roles: ['escuela', 'unidad', 'gestion'],
  },
  {
    id: 'fuera-padron', grupo: 'Personal y cursantes', ico: '🔎', titulo: 'Verificar efectivos autoinscriptos fuera de padrón',
    claves: 'verificar autoinscriptos fuera padron efectivos solicitud aval inscripcion confirmar',
    pasos: [
      'Entrá a «Mi personal».',
      'Buscá las solicitudes pendientes de aval (también aparecen como número rojo en el menú).',
      'Comprobá que sea personal de tu dependencia y que corresponda al curso.',
      'Confirmá o rechazá cada solicitud.',
    ],
    ruta: '/gestion/personal', boton: 'Ver mi personal',
    roles: ['escuela', 'unidad', 'gestion'],
  },
  {
    id: 'descargas', grupo: 'Descargas', ico: '📄', titulo: 'Descargar planillas de notificados o el Plan Anual en PDF/Word',
    claves: 'descargar planilla notificados plan anual pdf word imprimir exportar listado',
    pasos: [
      'Entrá a «Plan anual» para descargar el Plan Anual en PDF o Word.',
      'Para la planilla de notificados, abrí el curso y buscá el botón de descarga.',
      'Elegí el formato (PDF o Word) y guardá el archivo.',
    ],
    ruta: '/gestion/plan', boton: 'Abrir Plan Anual',
    roles: ['escuela', 'unidad', 'gestion'],
  },
  {
    id: 'plan', grupo: 'Descargas', ico: '🗓️', titulo: 'Abrir el Plan Anual 2027',
    claves: 'plan anual 2027 ver calendario cursos del año',
    pasos: [
      'Entrá a «Plan anual» desde el menú.',
      'Revisá los cursos previstos para 2027.',
      'Desde ahí mismo podés descargarlo.',
    ],
    ruta: '/gestion/plan', boton: 'Abrir Plan Anual',
    roles: ['escuela', 'unidad', 'gestion'],
  },
  {
    id: 'chat', grupo: 'Comunicación', ico: '💬', titulo: 'Usar el chat interno entre Escuelas y Unidades',
    claves: 'chat mensajes mensaje escribir comunicar consultar escuela unidad',
    pasos: [
      'Entrá a «Mensajes» (menú lateral).',
      'Elegí con quién querés hablar.',
      'Escribí tu mensaje y enviá. Los no leídos aparecen como número en el menú.',
    ],
    ruta: '/gestion/mensajes', boton: 'Abrir mensajes', soloChat: true,
  },
];

const sinTildes = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function GuiaRapida({ rol, chat = false, compacta = false }: { rol: RolGuia; chat?: boolean; compacta?: boolean }) {
  const [q, setQ] = useState('');
  const [sel, setSel] = useState<string | null>(null);

  const disponibles = useMemo(
    () => CONSULTAS.filter((c) => (!c.roles || c.roles.includes(rol)) && (!c.soloChat || chat)),
    [rol, chat],
  );
  const filtradas = useMemo(() => {
    const palabras = sinTildes(q).split(/\s+/).filter(Boolean);
    if (!palabras.length) return disponibles;
    return disponibles.filter((c) => {
      const texto = sinTildes(`${c.titulo} ${c.claves} ${c.grupo}`);
      return palabras.every((p) => texto.includes(p));
    });
  }, [q, disponibles]);
  const grupos = useMemo(() => [...new Set(filtradas.map((c) => c.grupo))], [filtradas]);
  const actual = disponibles.find((c) => c.id === sel) ?? null;

  const borde = '1px solid rgba(128,128,128,.35)';

  if (actual) {
    return (
      <div className="panel" style={{ padding: 18 }}>
        <button type="button" className="btn chico" onClick={() => setSel(null)}>← Volver a las consultas</button>
        <h2 style={{ margin: '14px 0 10px' }}>{actual.ico} {actual.titulo}</h2>
        <ol style={{ paddingLeft: 22, display: 'grid', gap: 10, fontSize: '1.02rem', lineHeight: 1.45 }}>
          {actual.pasos.map((p, i) => <li key={i}>{p}</li>)}
        </ol>
        <Link href={actual.ruta} className="btn primario"
          style={{ display: 'block', textAlign: 'center', marginTop: 18, padding: '14px 18px', fontSize: '1.1rem' }}>
          {actual.boton} →
        </Link>
      </div>
    );
  }

  return (
    <div className="panel" style={{ padding: 18 }}>
      {!compacta && <h2 style={{ marginTop: 0 }}>💡 ¿Cómo hago...?</h2>}
      <input
        type="search" value={q} onChange={(e) => setQ(e.target.value)}
        placeholder="Escribí lo que querés hacer: link, observada, DNI, plan, chat…"
        aria-label="Buscar una consulta"
        style={{ width: '100%', padding: '12px 14px', fontSize: '1rem', marginBottom: 14, boxSizing: 'border-box' }}
      />
      {!filtradas.length && (
        <p style={{ opacity: 0.8 }}>No encontré nada con «{q}». Probá con otra palabra (por ejemplo: curso, link, aval, DNI, plan).</p>
      )}
      {grupos.map((g) => (
        <section key={g} style={{ marginBottom: 14 }}>
          <h3 style={{ fontSize: '.85rem', textTransform: 'uppercase', letterSpacing: '.04em', opacity: 0.7, margin: '0 0 8px' }}>{g}</h3>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {filtradas.filter((c) => c.grupo === g).map((c) => (
              <button key={c.id} type="button" className="btn" onClick={() => setSel(c.id)}
                style={{ border: borde, textAlign: 'left', padding: '10px 14px' }}>
                {c.ico} {c.titulo}
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
