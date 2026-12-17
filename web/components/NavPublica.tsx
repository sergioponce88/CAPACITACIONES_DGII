'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

/** Única barra de navegación pública: Cursos disponibles · Plan Anual · Calendario · Mis cursos · acceso de Escuelas / D.G.I.I. */
export function NavPublica() {
  const ruta = usePathname() ?? '/';
  const activa = (href: string) => (href === '/' ? ruta === '/' || ruta.startsWith('/curso') : ruta.startsWith(href));
  const enlace = (href: string, texto: string) => (
    <Link href={href} className={activa(href) ? 'activo' : ''} aria-current={activa(href) ? 'page' : undefined}>{texto}</Link>
  );
  return (
    <nav aria-label="Navegación principal">
      {enlace('/', '📢 Cursos disponibles')}
      {enlace('/plan', '🗂️ Plan Anual')}
      {enlace('/calendario', '📅 Calendario')}
      {enlace('/mis-cursos', '👤 Mis cursos')}
      <Link href="/gestion" className="nav-gestion">🔐 Escuelas / D.G.I.I.</Link>
    </nav>
  );
}
