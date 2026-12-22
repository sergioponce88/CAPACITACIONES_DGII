import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { supabaseServidor } from '@/lib/supabase/server';
import './panel.css';
import { Bienvenida } from '@/components/Bienvenida';
import { MenuMovil } from '@/components/MenuMovil';
import { Nav } from '@/components/Nav';
import { Tema } from '@/components/Tema';
import { ROLES } from '@/lib/catalogos';
import { noLeidosChat, puedeChatear } from '@/lib/chat';
import { db, sesion } from '@/lib/datos';
import { salir } from '../login/actions';

function pasosBienvenida(gestion: boolean, propone: boolean) {
  const base = [
    { ico: '📅', titulo: 'Plan Anual de Capacitación', texto: 'Acá se cargan, revisan y aprueban los cursos del año. Ningún curso se imprime ni se notifica en papel hasta que esté aprobado y tenga su Resolución registrada en el sistema.' },
  ];
  const carga = propone ? [
    { ico: '🆕', titulo: 'Cargá una propuesta', texto: 'Usá «Nueva propuesta»: el formulario te muestra arriba qué paso vas y qué te falta para poder enviarla. Podés guardar borradores.' },
    { ico: '📝', titulo: 'Seguí el estado', texto: 'En «Propuestas» ves cada curso con su color: azul para decidir, ámbar si fue observado, verde si está aprobado.' },
  ] : [];
  const rev = gestion ? [
    { ico: '📥', titulo: 'Bandeja de revisión', texto: 'Las propuestas llegan por escuela. Podés aprobarlas, observarlas o rechazarlas, y el sistema avisa si hay cursos repetidos.' },
    { ico: '🔗', titulo: 'Links de carga y recordatorios', texto: 'Generá los links para cada escuela y, si alguna no cargó nada, mandále el recordatorio por WhatsApp con un toque.' },
  ] : [];
  const fin = [
    { ico: '👮', titulo: 'Mi personal', texto: 'Desde acá avalas las inscripciones de tu dependencia y controlás quién hace cada curso.' },
    { ico: '💡', titulo: '¿Dudas?', texto: 'En «¿Cómo hago...?» está la ayuda paso a paso. Esta guía se vuelve a abrir con «Ver guía de inicio».' },
  ];
  return [...base, ...carga, ...rev, ...fin];
}

export default async function GestionLayout({ children }: { children: React.ReactNode }) {
  const s = await sesion();
  // Usuarios creados con contraseña temporal: primero deben elegir la suya
  const { data: { user } } = await (await supabaseServidor()).auth.getUser();
  if (user?.user_metadata?.cambiar_clave === true) redirect('/cambiar-clave');
  const propone = s.esGestion || ['escuela', 'unidad'].includes(s.rol);
  const { count: avales } = await db().from('inscripciones').select('id, personal!inner(dependencia)', { count: 'exact', head: true })
    .eq('estado', 'SOLICITADA').ilike('personal.dependencia', s.mia);
  const { count: bandeja } = s.esGestion ? await db().from('cursos').select('id', { count: 'exact', head: true }).eq('estado', 'ENVIADO') : { count: 0 };
  const noLeidos = await noLeidosChat(s);
  const items = [
    { href: '/gestion', texto: s.esGestion ? 'Bandeja D.G.I.I.' : 'Inicio', ico: '📥', globo: bandeja ?? 0 },
    ...(propone ? [
      { href: '/gestion/nueva', texto: 'Nueva propuesta', ico: '🆕' },
      { href: '/gestion/propuestas', texto: 'Propuestas', ico: '📝' },
      { href: '/gestion/plan', texto: 'Plan anual', ico: '🗓️' },
    ] : []),
    ...(s.esGestion ? [{ href: '/gestion/tablero', texto: 'Tablero', ico: '📊' }] : []),
    { href: '/gestion/buscar', texto: 'Buscar', ico: '🔎' },
    { href: '/gestion/personal', texto: 'Mi personal', ico: '👮', globo: avales ?? 0 },
    ...(puedeChatear(s) ? [{ href: '/gestion/mensajes', texto: 'Mensajes', ico: '💬', globo: noLeidos }] : []),
    ...(s.esGestion ? [{ href: '/gestion/config', texto: 'Configuración', ico: '⚙️' }] : []),
    { href: '/gestion/ayuda', texto: '¿Cómo hago...?', ico: '💡' },
    { href: '/', texto: 'Ver cursos disponibles', ico: '📢' },
  ];
  const movil = items.filter((i) => ['/gestion', '/gestion/nueva', '/gestion/propuestas', '/gestion/personal', '/gestion/mensajes'].includes(i.href)).slice(0, 5);
  const tema = (await cookies()).get('tema')?.value === 'claro' ? 'claro' : 'oscuro';
  const cuenta = (
    <div className="usuario">
      <b>{s.grado} {s.apellido}</b>
      {ROLES[s.rol]} · {s.dependencia?.sigla || s.mia || 'sin dependencia'}
      <Tema inicial={tema} />
      <form action={salir} style={{ marginTop: 10 }}><button className="btn chico" style={{ width: '100%' }}>Salir</button></form>
    </div>
  );
  return (
    <div className="app">
      {/* Celular (< 768 px): barra superior compacta con menú desplegable */}
      <MenuMovil titulo="Capacitaciones D.G.I.I." pendientes={(bandeja ?? 0) + (avales ?? 0) + noLeidos}>
        <Nav items={items} />
        {cuenta}
      </MenuMovil>
      <aside className="lateral">
        <div className="marca">
          <img src="/logo.png" alt="Policía de Tucumán" className="escudo-img" />
          <div><b>Capacitaciones</b><small>D.G.I.I. · Policía de Tucumán</small></div>
        </div>
        <Nav items={items} />
        {cuenta}
      </aside>
      <main className="contenido">
        {!s.mia && <div className="aviso error">Su usuario no tiene dependencia asignada. Pida al administrador que la cargue.</div>}
        <Bienvenida clave={`bienvenida-${s.rol}-v1`} pasos={pasosBienvenida(s.esGestion, propone)} />
        {children}
      </main>
      <Nav items={movil} movil />
    </div>
  );
}
