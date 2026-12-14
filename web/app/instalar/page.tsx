import { redirect } from 'next/navigation';
import { DGII } from '@/lib/catalogos';
import { db } from '@/lib/datos';
import { legajoAEmail, mensajeError } from '@/lib/formato';

export const dynamic = 'force-dynamic';

/** Alta del primer administrador. Solo funciona mientras no haya ningún usuario y con INSTALACION_CLAVE. */
async function crearAdmin(form: FormData) {
  'use server';
  const t = (k: string) => String(form.get(k) ?? '').trim();
  const { count } = await db().from('perfiles').select('id', { count: 'exact', head: true });
  if (count) redirect('/login');
  if (!process.env.INSTALACION_CLAVE || t('instalacion') !== process.env.INSTALACION_CLAVE) redirect('/instalar?error=' + encodeURIComponent('Clave de instalación incorrecta.'));
  if (t('clave').length < 8) redirect('/instalar?error=' + encodeURIComponent('La contraseña debe tener al menos 8 caracteres.'));
  const { data: dep } = await db().from('dependencias').select('id').eq('nombre', DGII).maybeSingle();
  const { data, error } = await db().auth.admin.createUser({ email: legajoAEmail(t('legajo')), password: t('clave'), email_confirm: true });
  if (error || !data?.user) redirect('/instalar?error=' + encodeURIComponent(mensajeError(error)));
  const { error: e2 } = await db().from('perfiles').insert({
    id: data.user.id, legajo: t('legajo'), grado: t('grado'), apellido: t('apellido').toUpperCase(), nombre: t('nombre'), rol: 'admin', dependencia_id: dep?.id ?? null,
  });
  if (e2) { await db().auth.admin.deleteUser(data.user.id); redirect('/instalar?error=' + encodeURIComponent(mensajeError(e2))); }
  redirect('/login?volver=/gestion');
}

export default async function Instalar({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const { count } = await db().from('perfiles').select('id', { count: 'exact', head: true });
  if (count) redirect('/login');
  return (
    <main className="login">
      <div className="panel">
        <h1 style={{ marginBottom: 12 }}>Primer administrador</h1>
        {error && <div className="aviso error">{error}</div>}
        <form action={crearAdmin}>
          <div className="campo"><label>Clave de instalación (INSTALACION_CLAVE)</label><input name="instalacion" type="password" required /></div>
          <div className="fila">
            <div className="campo"><label>Legajo</label><input name="legajo" required /></div>
            <div className="campo"><label>Jerarquía</label><input name="grado" placeholder="Oficial Auxiliar" /></div>
          </div>
          <div className="fila">
            <div className="campo"><label>Apellido</label><input name="apellido" required /></div>
            <div className="campo"><label>Nombre</label><input name="nombre" /></div>
          </div>
          <div className="campo"><label>Contraseña</label><input name="clave" type="password" minLength={8} required /></div>
          <button className="btn primario" style={{ width: '100%' }}>Crear administrador</button>
        </form>
      </div>
    </main>
  );
}
