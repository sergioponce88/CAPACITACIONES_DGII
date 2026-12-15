import type { Metadata, Viewport } from 'next';
import { cookies } from 'next/headers';
import './globals.css';

export const metadata: Metadata = {
  title: 'Capacitaciones · D.G.I.I. · Policía de Tucumán',
  description: 'Cursos disponibles, inscripción y Plan Anual de Capacitación de las escuelas de la Policía de Tucumán',
};

export const viewport: Viewport = { themeColor: '#0b1220', width: 'device-width', initialScale: 1 };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const tema = (await cookies()).get('tema')?.value === 'claro' ? 'claro' : 'oscuro';
  return (
    <html lang="es-AR" data-tema={tema}>
      <body>{children}</body>
    </html>
  );
}
