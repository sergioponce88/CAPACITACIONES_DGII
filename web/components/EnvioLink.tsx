'use client';

import { useState } from 'react';

type Props = {
  /** Mensaje completo para WhatsApp (enlace, instrucciones y fecha límite) */
  texto: string;
  link: string;
  wa: string;
  mail?: string | null;
  /** Acción de servidor que deja constancia del envío en notificaciones y auditoría */
  registrar: (canal: string) => Promise<void>;
  compacto?: boolean;
};

async function alPortapapeles(t: string) {
  try {
    await navigator.clipboard.writeText(t);
  } catch {
    // Navegadores sin permiso de portapapeles (http o celulares viejos)
    const a = document.createElement('textarea');
    a.value = t;
    a.style.position = 'fixed';
    a.style.opacity = '0';
    document.body.appendChild(a);
    a.select();
    document.execCommand('copy');
    a.remove();
  }
}

/** Botones para enviar un Link de Carga: copiar el mensaje listo, copiar solo el link, abrir WhatsApp o email */
export function EnvioLink({ texto, link, wa, mail, registrar, compacto }: Props) {
  const [hecho, setHecho] = useState('');
  const marcar = (canal: string) => {
    setHecho(canal);
    setTimeout(() => setHecho(''), 2200);
    registrar(canal).catch(() => {});
  };
  const copiar = async (t: string, canal: string) => { await alPortapapeles(t); marcar(canal); };
  const estilo = { flex: 'none' } as const;

  return (
    <div className="fila" style={{ flexWrap: compacto ? 'nowrap' : 'wrap' }}>
      <button type="button" className="btn chico primario" style={estilo} onClick={() => copiar(texto, 'copia mensaje')}>
        {hecho === 'copia mensaje' ? '✓ Mensaje copiado' : compacto ? '📋 Mensaje' : '📋 Copiar mensaje para WhatsApp'}
      </button>
      <button type="button" className="btn chico" style={estilo} onClick={() => copiar(link, 'copia link')}>
        {hecho === 'copia link' ? '✓ Copiado' : '🔗 Link'}
      </button>
      <a className="btn chico" style={estilo} href={wa} target="_blank" rel="noreferrer" onClick={() => marcar('WhatsApp')}>
        {compacto ? 'WhatsApp' : '💬 Abrir WhatsApp'}
      </a>
      {mail && !compacto && (
        <a className="btn chico" style={estilo} href={mail} onClick={() => marcar('Email')}>✉️ Email</a>
      )}
    </div>
  );
}
