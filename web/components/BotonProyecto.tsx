/** Botón de descarga del Proyecto / Programa oficial adjunto (ficha del curso y bandeja de D.G.I.I.) */
export function BotonProyecto({ id, nombre, chico }: { id: string; nombre?: string | null; chico?: boolean }) {
  return (
    <a className={`btn primario${chico ? ' chico' : ''}`} href={`/gestion/curso/${id}/proyecto`} rel="noreferrer" title={nombre ?? undefined}>
      📎 Descargar Proyecto Adjunto
    </a>
  );
}
