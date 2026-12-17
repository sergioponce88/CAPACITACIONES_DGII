'use client';

import { useState } from 'react';
import { embedDe, linkMaterial } from '@/lib/aula';

type Inicial = { titulo?: string; descripcion?: string | null; video_url?: string | null; material_url?: string | null };

/** Campos de una clase con vista previa inmediata de cómo la verá el alumno (van dentro de un <form> del servidor) */
export function CamposModulo({ inicial }: { inicial?: Inicial }) {
  const [titulo, setTitulo] = useState(inicial?.titulo ?? '');
  const [descripcion, setDescripcion] = useState(inicial?.descripcion ?? '');
  const [video, setVideo] = useState(inicial?.video_url ?? '');
  const [material, setMaterial] = useState(inicial?.material_url ?? '');
  const v = embedDe(video);
  const m = linkMaterial(material);
  return (
    <>
      <div className="campo">
        <label>Título de la clase *</label>
        <input name="titulo" value={titulo} onChange={(e) => setTitulo(e.target.value)} required minLength={3} maxLength={160} placeholder="Ej.: Clase 1 · Introducción al tema" />
      </div>
      <div className="campo">
        <label>Consigna o explicación (opcional)</label>
        <textarea name="descripcion" rows={3} value={descripcion} onChange={(e) => setDescripcion(e.target.value)} maxLength={2000}
          placeholder="Contale al alumno qué tiene que mirar o hacer en esta clase." />
      </div>
      <div className="campo">
        <label>Link del video (YouTube o Google Drive)</label>
        <input name="video_url" value={video} onChange={(e) => setVideo(e.target.value)} inputMode="url" maxLength={500} placeholder="https://www.youtube.com/watch?v=…" />
        <span className="tenue">Pegá la dirección completa. En Drive, el video tiene que estar compartido con «Cualquier persona con el vínculo».</span>
        {video.trim() && !v && <span style={{ color: '#b91c1c', fontWeight: 600 }}>⚠️ Ese link no parece de YouTube ni de Drive.</span>}
      </div>
      <div className="campo">
        <label>Link del material en PDF (opcional)</label>
        <input name="material_url" value={material} onChange={(e) => setMaterial(e.target.value)} inputMode="url" maxLength={500} placeholder="https://drive.google.com/file/d/…" />
        <span className="tenue">Subí el PDF a Google Drive, compartilo con «Cualquier persona con el vínculo» y pegá el link acá.</span>
        {material.trim() && !m && <span style={{ color: '#b91c1c', fontWeight: 600 }}>⚠️ Ese link no es válido.</span>}
      </div>

      <div className="aula-prev" aria-live="polite">
        <div className="tenue" style={{ marginBottom: 6 }}>👁️ Así lo verá el alumno</div>
        <h3 style={{ margin: '0 0 6px' }}>{titulo.trim() || 'Título de la clase'}</h3>
        {descripcion.trim() && <p style={{ whiteSpace: 'pre-wrap', margin: '0 0 8px' }}>{descripcion}</p>}
        {v ? (
          <div className="aula-video"><iframe src={v.src} title="Vista previa del video" loading="lazy" allowFullScreen /></div>
        ) : <p className="tenue" style={{ margin: '0 0 8px' }}>🎬 Sin video: pegá un link de YouTube o Drive y aparece acá.</p>}
        {m && <p style={{ margin: '8px 0 0' }}><a className="aula-btn" href={m.ver} target="_blank" rel="noreferrer">📄 Abrir material</a></p>}
      </div>
    </>
  );
}
