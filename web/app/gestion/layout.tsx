import { cookies } from 'next/headers';
import './panel.css';
import { MenuMovil } from '@/components/MenuMovil';
import { Nav } from '@/components/Nav';
import { Tema } from '@/components/Tema';
import { ROLES } from '@/lib/catalogos';
import { noLeidosChat, puedeChatear } from '@/lib/chat';
import { db, sesion } from '@/lib/datos';
import { salir } from '../login/actions';

export default async function GestionLayout({ children }: { children: React.ReactNode }) {
  const s = await sesion();
  const propone = s.esGestion || ['escuela', 'unidad'].includes(s.rol);
  const { count: avales } = await db().from('inscripciones').select('id, personal!inner(dependencia)', { count: 'exact', head: true })
    .eq('estado', 'SOLICITADA').eq('personal.dependencia', s.mia);
  const { count: bandeja } = s.esGestion ? await db().from('cursos').select('id', { count: 'exact', head: true }).eq('estado', 'ENVIADO') : { count: 0 };
  const noLeidos = await noLeidosChat(s);
  const items = [
    { href: '/gestion', texto: s.esGestion ? 'Bandeja D.G.I.I.' : 'Inicio', ico: '📥', globo: bandeja ?? 0 },
    ...(propone ? [
      { href: '/gestion/nueva', texto: 'Nueva propuesta', ico: '🆕' },
      { href: '/gestion/propuestas', texto: 'Propuestas', ico: '📝' },
      { href: '/gestion/plan', texto: 'Plan anual', ico: '🗓️' },
    ] : []),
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
        {children}
      </main>
      <Nav items={movil} movil />
    </div>
  );
}
