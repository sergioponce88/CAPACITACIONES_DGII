'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import { enviarMensaje } from '@/app/gestion/mensajes/acciones';

/** Refresca la pantalla cada `cada` ms, solo mientras la pestaña está visible. Al volver a la pestaña refresca en el acto. */
export function ChatRefresco({ cada = 15000 }: { cada?: number }) {
  const router = useRouter();
  useEffect(() => {
    let t: ReturnType<typeof setInterval> | null = null;
    const visible = () => document.visibilityState === 'visible';
    const parar = () => { if (t) { clearInterval(t); t = null; } };
    const iniciar = () => { parar(); if (visible()) t = setInterval(() => router.refresh(), cada); };
    const alCambiar = () => { if (visible()) { router.refresh(); iniciar(); } else parar(); };
    iniciar();
    document.addEventListener('visibilitychange', alCambiar);
    return () => { parar(); document.removeEventListener('visibilitychange', alCambiar); };
  }, [router, cada]);
  return null;
}

/** Deja la lista de mensajes abajo al abrir la conversación y cuando llegan nuevos (salvo que la persona esté leyendo más arriba) */
export function AutoScroll({ id, n }: { id: string; n: number }) {
  const pegado = useRef(true);
  const previo = useRef(-1);
  useEffect(() => {
    const el = document.getElementById(id);
    if (!el) return;
    const alScroll = () => { pegado.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; };
    el.addEventListener('scroll', alScroll);
    return () => el.removeEventListener('scroll', alScroll);
  }, [id]);
  useEffect(() => {
    const el = document.getElementById(id);
    if (!el) return;
    if (previo.current === -1 || (n > previo.current && pegado.current)) el.scrollTop = el.scrollHeight;
    previo.current = n;
  }, [id, n]);
  return null;
}

/** Cuadro de escritura: Enviar o Ctrl/Cmd + Enter */
export function ChatCompositor({ hiloId }: { hiloId: string }) {
  const router = useRouter();
  const [texto, setTexto] = useState('');
  const [error, setError] = useState('');
  const [enviando, empezar] = useTransition();
  const enviar = () => {
    const t = texto.trim();
    if (!t || enviando) return;
    setError('');
    empezar(async () => {
      const r = await enviarMensaje(hiloId, t);
      if (!r.ok) { setError(r.error ?? 'No se pudo enviar el mensaje.'); return; }
      setTexto('');
      router.refresh();
    });
  };
  return (
    <form className="chat-compo" onSubmit={(e) => { e.preventDefault(); enviar(); }}>
      {error && <p className="aviso error" role="alert" style={{ margin: '0 0 6px' }}>⛔ {error}</p>}
      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
        <textarea
          rows={2} maxLength={2000} value={texto} placeholder="Escribí tu mensaje… (Ctrl + Enter para enviar)" aria-label="Mensaje"
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); enviar(); } }}
          style={{ flex: 1, resize: 'vertical', minHeight: 44 }}
        />
        <button className="btn primario" style={{ flex: 'none' }} disabled={enviando || !texto.trim()}>{enviando ? 'Enviando…' : 'Enviar'}</button>
      </div>
    </form>
  );
}
