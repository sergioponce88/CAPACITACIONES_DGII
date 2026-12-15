import { GuiaRapida, type RolGuia } from '@/components/GuiaRapida';
import { puedeChatear } from '@/lib/chat';
import { sesion } from '@/lib/datos';

export const dynamic = 'force-dynamic';

export default async function Ayuda() {
  const s = await sesion();
  const rol: RolGuia = s.esGestion ? 'gestion' : s.rol === 'escuela' ? 'escuela' : s.rol === 'unidad' ? 'unidad' : 'otro';
  return (
    <>
      <div className="cabecera">
        <div>
          <h1>💡 ¿Cómo hago...?</h1>
          <p>Elegí qué querés hacer y te mostramos los pasos, con un botón para ir directo.</p>
        </div>
      </div>
      <GuiaRapida rol={rol} chat={puedeChatear(s)} compacta />
    </>
  );
}
