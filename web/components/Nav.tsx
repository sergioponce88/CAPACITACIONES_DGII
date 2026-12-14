'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

type Item = { href: string; texto: string; ico: string; globo?: number };

export function Nav({ items, movil = false }: { items: Item[]; movil?: boolean }) {
  const ruta = usePathname();
  const activo = (href: string) => (href === '/gestion' ? ruta === '/gestion' : ruta.startsWith(href));
  return (
    <nav className={movil ? 'barra-movil' : 'nav'}>
      {items.map((i) => (
        <Link key={i.href} href={i.href} className={activo(i.href) ? 'activo' : ''}>
          <span className="ico">{i.ico}</span>
          {i.texto}
          {!!i.globo && <span className="globo">{i.globo > 99 ? '99+' : i.globo}</span>}
        </Link>
      ))}
    </nav>
  );
}
