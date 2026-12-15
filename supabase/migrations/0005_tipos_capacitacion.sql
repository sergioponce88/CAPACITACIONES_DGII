-- ════════════════════════════════════════════════════════════════════
-- 0005: Tipos de capacitación extensibles (Plan Anual 2027)
-- Idempotente: se puede correr varias veces sin romper nada.
-- Antes los 6 tipos eran un catálogo fijo en el código; ahora viven en esta tabla
-- y cualquier referente puede sumar uno nuevo desde el formulario («+ Otro tipo»).
-- ════════════════════════════════════════════════════════════════════

create table if not exists tipos_capacitacion (
  id          bigserial primary key,
  nombre      text not null,
  -- Clave normalizada (minúsculas, sin tildes ni espacios dobles): evita duplicados tipo «Jornada» / «jornada » / «JORNADA»
  clave       text not null unique,
  orden       int  not null default 100,
  activo      boolean not null default true,
  -- El tipo «por promoción de egreso» dispara reglas propias (pide promociones): no se renombra ni se desactiva
  bloqueado   boolean not null default false,
  creado_por  text,
  creado_at   timestamptz not null default now()
);

create index if not exists tipos_capacitacion_orden on tipos_capacitacion (activo, orden, nombre);

-- Los 6 tipos que ya existían
insert into tipos_capacitacion (nombre, clave, orden, bloqueado, creado_por) values
  ('Capacitación por promoción de egreso',      'capacitacion por promocion de egreso',      10, true,  'sistema'),
  ('Curso extracurricular / especial',          'curso extracurricular / especial',          20, false, 'sistema'),
  ('Jornada / taller',                          'jornada / taller',                          30, false, 'sistema'),
  ('Especialidad (Unidad Especial)',            'especialidad (unidad especial)',            40, false, 'sistema'),
  ('Diplomatura / trayecto acreditado',         'diplomatura / trayecto acreditado',         50, false, 'sistema'),
  ('Externo (otra provincia u organismo)',      'externo (otra provincia u organismo)',      60, false, 'sistema')
on conflict (clave) do nothing;

-- Permisos: solo el servidor (service_role) lee y escribe; la clave pública no ve nada
alter table tipos_capacitacion enable row level security;
revoke all on tipos_capacitacion from anon, authenticated;
grant all on tipos_capacitacion to service_role;
grant all on all sequences in schema public to service_role;
