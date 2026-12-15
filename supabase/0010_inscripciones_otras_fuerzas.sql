-- 0010 · Canal especial para Servicio Penitenciario de Tucumán y otras fuerzas (provinciales o federales)
-- Idempotente: se puede correr más de una vez.
--
-- Las inscripciones externas NO tocan «personal» (padrón de la Policía de Tucumán) ni «inscripciones»:
-- van a su propia tabla, con la fuerza de origen y el estado «PENDIENTE_VALIDACION» hasta que la Escuela
-- o la D.G.I.I. las apruebe manualmente.

do $$
declare
  tipo_id text;
begin
  -- Usa el mismo tipo de dato que cursos.id (uuid o text), así la clave foránea siempre calza
  select format_type(a.atttypid, a.atttypmod) into tipo_id
    from pg_attribute a
   where a.attrelid = 'public.cursos'::regclass and a.attname = 'id' and not a.attisdropped;

  execute format($f$
    create table if not exists public.inscripciones_externas (
      id uuid primary key default gen_random_uuid(),
      curso_id %s not null references public.cursos(id) on delete cascade,
      fuerza_origen text not null,
      detalle_fuerza text,
      dni text not null,
      legajo_institucional text not null,
      jerarquia text not null,
      apellido text not null,
      nombre text not null,
      unidad_destino text not null,
      celular text not null,
      email text not null,
      estado text not null default 'PENDIENTE_VALIDACION',
      motivo text,
      validado_por text,
      validado_at timestamptz,
      creado_at timestamptz not null default now()
    )
  $f$, tipo_id);
end $$;

-- Valores permitidos (se recrean para que el script sea repetible)
alter table public.inscripciones_externas drop constraint if exists inscripciones_externas_estado_chk;
alter table public.inscripciones_externas add constraint inscripciones_externas_estado_chk
  check (estado in ('PENDIENTE_VALIDACION', 'CONFIRMADA', 'RECHAZADA', 'BAJA'));

alter table public.inscripciones_externas drop constraint if exists inscripciones_externas_fuerza_chk;
alter table public.inscripciones_externas add constraint inscripciones_externas_fuerza_chk
  check (fuerza_origen in ('Servicio Penitenciario de Tucumán', 'Policía de otra provincia', 'Fuerza Federal'));

-- Una sola solicitud viva por persona y curso (si la rechazan o se da de baja, puede volver a pedir)
create unique index if not exists inscripciones_externas_uq_vivas
  on public.inscripciones_externas (curso_id, dni)
  where estado in ('PENDIENTE_VALIDACION', 'CONFIRMADA');

create index if not exists inscripciones_externas_curso_idx on public.inscripciones_externas (curso_id, estado);
create index if not exists inscripciones_externas_dni_idx on public.inscripciones_externas (dni);

-- Datos personales (DNI, contacto): sin políticas públicas. El servidor accede con la clave de servicio.
alter table public.inscripciones_externas enable row level security;
