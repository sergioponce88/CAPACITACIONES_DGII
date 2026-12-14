'use client';

/** Barra de pasos del asistente (como SIGAP): número, nombre y ✓ en los completos */
export function BarraPasos({ pasos, actual, ir }: { pasos: string[]; actual: number; ir: (n: number) => void }) {
  return (
    <div className="pasos">
      {pasos.map((t, i) => (
        <button type="button" key={t} onClick={() => ir(i)} className={i === actual ? 'activo' : i < actual ? 'hecho' : ''}>
          <span>{i < actual ? '✓' : i + 1}</span>{t}
        </button>
      ))}
    </div>
  );
}

export function Navegar({ paso, ir, siguiente = 'Siguiente', deshabilitado = false }: {
  paso: number; ir: (n: number) => void; siguiente?: string; deshabilitado?: boolean;
}) {
  return (
    <div className="fila" style={{ marginTop: 16, justifyContent: 'space-between' }}>
      {paso > 0 ? <button type="button" className="btn" style={{ flex: 'none' }} onClick={() => ir(paso - 1)}>← Volver</button> : <span />}
      <button type="button" className="btn primario" style={{ flex: 'none', minWidth: 150 }} disabled={deshabilitado} onClick={() => ir(paso + 1)}>
        {siguiente} →
      </button>
    </div>
  );
}

/** Valida los campos visibles de un contenedor; devuelve false en el primero inválido */
export function validarCaja(caja: HTMLElement | null) {
  if (!caja) return true;
  const campos = Array.from(caja.querySelectorAll('input:not([type=hidden]), select, textarea')) as HTMLInputElement[];
  for (const c of campos) if (!c.disabled && !c.reportValidity()) return false;
  return true;
}
