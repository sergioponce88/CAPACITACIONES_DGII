'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { normalizar } from '@/lib/acreditacion';
import { JERARQUIAS } from '@/lib/catalogos';
import { auditar, db } from '@/lib/datos';
import { legajoAEmail, limpiarDoc, mensajeError } from '@/lib/formato';
import { type LinkCarga, MAX_USUARIOS_LINK, refToken, tokenValido, vigente } from '@/lib/links';
import { supabaseServidor } from '@/lib/supabase/server';

export type ResAcceso = { ok: boolean; error?: string; aviso?: string };
/** Resultado de revisar legajo + DNI contra «personal»: sirve para autocompletar, nunca para bloquear el alta */
export type ResConsulta = {
  ok: boolean; error?: string; encontrado?: boolean; conUsuario?: boolean;
  grado?: string; apellido?: string; nombre?: string; email?: string; whatsapp?: string;
};

const VENTANA_MIN = 15;
const MAX_FALLOS = 8;
const ACCION_FALLO = 'link de carga · acceso fallido';
const trato = (v: unknown, max = 200) => String(v ?? '').trim().slice(0, max);

/** Solo un link vigente (activo y sin vencer) permite acreditarse o ingresar */
async function linkAbierto(token: string): Promise<LinkCarga | null> {
  if (!tokenValido(token)) return null;
  const { data } = await db().from('invitaciones').select('*').eq('token', token).maybeSingle();
  const l = data as LinkCarga | null;
  return l && vigente(l) ? l : null;
}

/** Freno a quien prueba legajos, DNI o contraseñas: pocos fallos por link en una ventana corta */
async function demasiadosFallos(l: LinkCarga) {
  const desde = new Date(Date.now() - VENTANA_MIN * 60_000).toISOString();
  const { count } = await db().from('auditoria').select('id', { count: 'exact', head: true })
    .eq('accion', ACCION_FALLO).eq('entidad_id', refToken(l.token)).gte('fecha', desde);
  return (count ?? 0) >= MAX_FALLOS;
}
const fallo = (l: LinkCarga, usuario: string, motivo: string) =>
  auditar(usuario, ACCION_FALLO, `${l.destino}: ${motivo}`, { entidad: 'link_carga', entidad_id: refToken(l.token), datos: { motivo } });

const SIN_LINK = 'El link no es válido, venció o fue cerrado. Pedí uno nuevo a quien te lo envió.';
const BLOQUEO = `Demasiados intentos fallidos con este link. Esperá ${VENTANA_MIN} minutos o pedí ayuda a quien te lo envió.`;

/** Escuela, Instituto o Unidad a la que pertenece el link */
async function dependenciaDe(l: LinkCarga) {
  const q = db().from('dependencias').select('id, nombre, tipo, activa');
  const { data } = l.dependencia_id ? await q.eq('id', l.dependencia_id).maybeSingle() : await q.eq('nombre', l.destino).maybeSingle();
  return data && data.activa ? data : null;
}

const soloDigitos = (v: string) => /^\d{6,9}$/.test(v);

/**
 * Paso previo de «Soy nuevo»: si legajo + DNI ya están en «personal» devuelve los datos para autocompletar.
 * Si no están, no es un error: la persona completa sus datos y el alta los registra.
 * Solo se frena cuando el legajo existe con otro DNI (se cuenta como intento fallido del link).
 */
export async function consultarEfectivoLink(token: string, legajoIngresado: string, dniIngresado: string): Promise<ResConsulta> {
  const l = await linkAbierto(token);
  if (!l) return { ok: false, error: SIN_LINK };
  if (await demasiadosFallos(l)) return { ok: false, error: BLOQUEO };
  const legajo = limpiarDoc(legajoIngresado), dni = limpiarDoc(dniIngresado);
  if (!legajo) return { ok: false, error: 'Escribí tu legajo.' };
  if (!soloDigitos(dni)) return { ok: false, error: 'El DNI son solo números, sin puntos (entre 6 y 9 cifras).' };

  const admin = db();
  const { data: ya } = await admin.from('perfiles').select('id').eq('legajo', legajo).maybeSingle();
  if (ya) return { ok: true, conUsuario: true };
  const { data: reg } = await admin.from('personal').select('*').eq('legajo', legajo).maybeSingle();
  if (!reg) return { ok: true, encontrado: false };
  if (limpiarDoc(reg.dni) !== dni) {
    await fallo(l, `legajo ${legajo}`, 'el DNI no coincide con el legajo registrado en personal');
    return { ok: false, error: 'El DNI no coincide con el que figura para ese legajo. Revisá los números.' };
  }
  return {
    ok: true, encontrado: true,
    grado: reg.jerarquia ?? '', apellido: reg.apellido ?? '', nombre: reg.nombre ?? '',
    email: reg.email ?? '', whatsapp: reg.celular ?? '',
  };
}

/**
 * «Soy nuevo / Acreditarme»: alta autogestionada. Si el legajo + DNI ya están en «personal» se usan esos datos;
 * si no, la persona queda registrada en «personal» (vinculada a la dependencia del link) y en «perfiles».
 * Rol según el link: Escuela/Instituto → «escuela»; Unidad Especial → «unidad». Todo queda en auditoría.
 * Solo se exige: link vigente, datos completos y que el legajo no tenga ya un usuario.
 */
export async function acreditarse(token: string, d: Record<string, string>): Promise<ResAcceso> {
  const l = await linkAbierto(token);
  if (!l) return { ok: false, error: SIN_LINK };
  if (await demasiadosFallos(l)) return { ok: false, error: BLOQUEO };

  const legajo = limpiarDoc(d.legajo), dni = limpiarDoc(d.dni);
  const grado = trato(d.grado, 80);
  const apellido = trato(d.apellido, 100).toUpperCase();
  const nombre = trato(d.nombre, 100);
  const whatsapp = trato(d.whatsapp, 30).replace(/\D/g, '');
  const email = trato(d.email, 200).toLowerCase();
  const clave = String(d.clave ?? '');

  if (!legajo || !dni) return { ok: false, error: 'Completá el legajo y el DNI.' };
  if (!soloDigitos(dni)) return { ok: false, error: 'El DNI son solo números, sin puntos (entre 6 y 9 cifras).' };
  if (!Object.keys(JERARQUIAS).includes(grado)) return { ok: false, error: 'Elegí tu jerarquía de la lista.' };
  if (apellido.length < 2 || nombre.length < 2) return { ok: false, error: 'Completá apellido y nombre.' };
  if (whatsapp.length < 8) return { ok: false, error: 'Ingresá un WhatsApp válido (con característica, sin 0 ni 15).' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: 'Ingresá un email válido.' };
  if (clave.length < 8) return { ok: false, error: 'La contraseña debe tener al menos 8 caracteres.' };

  const dep = await dependenciaDe(l);
  if (!dep) return { ok: false, error: 'Este link no está vinculado a una dependencia activa. Pedí uno nuevo.' };

  const admin = db();
  const { data: ya } = await admin.from('perfiles').select('id').eq('legajo', legajo).maybeSingle();
  if (ya) return { ok: false, error: 'Ese legajo ya tiene usuario. Elegí «Ya tengo usuario» e ingresá con tu contraseña.' };

  // «personal» ya no es requisito: si el legajo existe, el DNI debe coincidir; si no existe, se da de alta más abajo
  const { data: reg } = await admin.from('personal').select('*').eq('legajo', legajo).maybeSingle();
  if (reg && limpiarDoc(reg.dni) !== dni) {
    await fallo(l, `legajo ${legajo}`, 'el DNI no coincide con el legajo registrado en personal');
    return { ok: false, error: 'El DNI no coincide con el que figura para ese legajo. Revisá los números.' };
  }
  const p = { legajo, dependencia: (reg?.dependencia as string | null | undefined) ?? null };

  const { count: usados } = await admin.from('perfiles').select('id', { count: 'exact', head: true }).eq('invitacion_token', l.token);
  if ((usados ?? 0) >= MAX_USUARIOS_LINK) {
    await fallo(l, `legajo ${p.legajo}`, `el link ya tiene ${MAX_USUARIOS_LINK} usuarios acreditados`);
    return { ok: false, error: `Este link ya alcanzó el máximo de ${MAX_USUARIOS_LINK} usuarios acreditados. Pedí a quien te lo envió que lo revise.` };
  }

  const correo = legajoAEmail(p.legajo);
  const { data: nuevo, error: e1 } = await admin.auth.admin.createUser({ email: correo, password: clave, email_confirm: true });
  if (e1 || !nuevo?.user) {
    const existe = /already|registered|exists/i.test(e1?.message ?? '');
    return { ok: false, error: existe ? 'Ese legajo ya tiene un acceso creado. Pedí a la D.G.I.I. que lo habilite.' : mensajeError(e1) };
  }
  const rol = dep.tipo === 'escuela' ? 'escuela' : 'unidad';
  const { error: e2 } = await admin.from('perfiles').insert({
    id: nuevo.user.id, legajo: p.legajo, grado, apellido, nombre, rol, dependencia_id: dep.id,
    email, whatsapp, invitacion_token: l.token,
  });
  if (e2) {
    await admin.auth.admin.deleteUser(nuevo.user.id);
    return { ok: false, error: mensajeError(e2) };
  }

  // Alta en «personal» (vinculada a la dependencia del link) cuando el legajo todavía no estaba
  if (!reg) {
    const { error: e4 } = await admin.from('personal').insert({
      legajo, dni, apellido, nombre, jerarquia: grado, dependencia: dep.nombre, email, celular: whatsapp, activo: true,
    });
    if (e4) {
      await admin.auth.admin.deleteUser(nuevo.user.id); // borra también el perfil (on delete cascade)
      return { ok: false, error: mensajeError(e4) };
    }
  } else if (!reg.email || !reg.celular) {
    // Datos que ya estaban se respetan; solo se completan los contactos que faltaban
    await admin.from('personal').update({ email: reg.email || email, celular: reg.celular || whatsapp, actualizado: new Date().toISOString() }).eq('legajo', legajo);
  }

  // Si el personal figura en otra dependencia se acredita igual, pero queda marcado para que lo revise quien emitió el link
  const coincide = !p.dependencia || normalizar(p.dependencia) === normalizar(dep.nombre);
  const altaNueva = !reg;
  await auditar(
    `legajo ${p.legajo}`,
    altaNueva ? 'link de carga · alta autogestionada' : 'link de carga · acreditación',
    `${grado} ${apellido} → ${dep.nombre} (rol ${rol})${altaNueva ? ' · alta en personal por link' : ''}${coincide ? '' : ' · figura en otra dependencia'}${reg && reg.activo === false ? ' · figuraba inactivo en personal' : ''}`,
    {
      entidad: 'usuario', entidad_id: p.legajo,
      datos: {
        link: refToken(l.token), dependencia: dep.nombre, rol, autogestionada: true, alta_personal: altaNueva,
        dependencia_en_personal: p.dependencia ?? null, coincide, personal_activo: reg ? reg.activo !== false : true,
      },
    },
  );

  const sb = await supabaseServidor();
  const { error: e3 } = await sb.auth.signInWithPassword({ email: correo, password: clave });
  revalidatePath(`/carga/${token}`);
  revalidatePath('/gestion/propuestas');
  return e3 ? { ok: true, aviso: 'Usuario creado. Ingresá con «Ya tengo usuario».' } : { ok: true };
}

/**
 * «Ya tengo usuario»: ingreso con legajo y contraseña dentro de un link vigente.
 * Un usuario activo de otra dependencia (p. ej. D.G.I.I. que también cumple funciones en el I.E.S.P.) NO se bloquea:
 * carga bajo la dependencia destino del link y queda vinculado como referente autorizado, con auditoría de
 * legajo, dependencia de origen y dependencia destino.
 */
export async function ingresarEnLink(token: string, legajoIngresado: string, clave: string): Promise<ResAcceso> {
  const l = await linkAbierto(token);
  if (!l) return { ok: false, error: SIN_LINK };
  if (await demasiadosFallos(l)) return { ok: false, error: BLOQUEO };

  const legajo = limpiarDoc(legajoIngresado);
  if (!legajo || !clave) return { ok: false, error: 'Completá legajo y contraseña.' };

  const admin = db();
  const { data: perfil } = await admin.from('perfiles')
    .select('id, legajo, activo, dependencia_id, dependencia:dependencias(nombre)')
    .in('legajo', [legajo, trato(legajoIngresado, 40)]).limit(1).maybeSingle();

  let correo = legajoAEmail(legajo);
  if (perfil?.id) {
    const { data } = await admin.auth.admin.getUserById(perfil.id);
    if (data?.user?.email) correo = data.user.email;
  }
  const sb = await supabaseServidor();
  const { error } = await sb.auth.signInWithPassword({ email: correo, password: clave });
  if (error || !perfil) {
    await fallo(l, `legajo ${legajo}`, 'legajo o contraseña incorrectos');
    return { ok: false, error: 'Legajo o contraseña incorrectos.' };
  }
  if (!perfil.activo) {
    await sb.auth.signOut();
    return { ok: false, error: 'Tu usuario no está habilitado. Consultá a la D.G.I.I.' };
  }

  const nombreDep = (perfil as any).dependencia?.nombre as string | undefined;
  const propia = l.dependencia_id != null ? perfil.dependencia_id === l.dependencia_id : nombreDep === l.destino;

  await auditar(`legajo ${perfil.legajo}`, 'link de carga · ingreso', l.destino, {
    entidad: 'link_carga', entidad_id: refToken(l.token),
    datos: { legajo: perfil.legajo, dependencia_origen: nombreDep ?? null, dependencia_destino: l.destino, multidependencia: !propia },
  });
  if (!propia) {
    await auditar(
      `legajo ${perfil.legajo}`, 'link de carga · referente vinculado',
      `${nombreDep ?? 'otra dependencia'} → ${l.destino} (funciones en más de una dependencia)`,
      {
        entidad: 'link_carga', entidad_id: refToken(l.token),
        datos: { legajo: perfil.legajo, dependencia_origen: nombreDep ?? null, dependencia_destino: l.destino, link: refToken(l.token), referente_autorizado: true },
      },
    );
  }
  revalidatePath(`/carga/${token}`);
  return { ok: true };
}

export async function salirDelLink(token: string) {
  const sb = await supabaseServidor();
  await sb.auth.signOut();
  redirect(tokenValido(token) ? `/carga/${token}` : '/');
}
