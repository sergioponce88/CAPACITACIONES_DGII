/** Aviso llamativo para efectivos que se anotaron sin figurar en el padrón (personal.verificado = false) */
export function BadgeVerificar({ corto = false }: { corto?: boolean }) {
  return (
    <span
      role="status"
      style={{
        display: 'inline-block', padding: '2px 10px', borderRadius: 999, fontWeight: 700, fontSize: 12.5, lineHeight: 1.5,
        background: '#fde68a', color: '#78350f', border: '1px solid #d97706', whiteSpace: 'normal',
      }}
    >
      ⚠️ Verificar identidad{corto ? '' : ' — no figuraba en padrón'}
    </span>
  );
}
