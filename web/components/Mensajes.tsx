/** Aviso de resultado de una acción (?ok= / ?error= en la URL) */
export function Mensajes({ ok, error }: { ok?: string; error?: string }) {
  return (
    <>
      {ok && <div className="aviso ok">{ok}</div>}
      {error && <div className="aviso error">{error}</div>}
    </>
  );
}
