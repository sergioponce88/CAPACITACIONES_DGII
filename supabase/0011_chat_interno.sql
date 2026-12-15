-- ════════════════════════════════════════════════════════════════════
-- 0011: Pre-inscripción provisoria (alta pendiente de verificar) + Chat / Mensajería interna
-- Idempotente: se puede correr varias veces sin romper nada.
-- ════════════════════════════════════════════════════════════════════

-- ── A. Pre-inscripción provisoria ─────────────────────────────────────────────────────────────────────
-- A.1 Personal: origen y verificación (ya existían desde 0008; se repiten por si faltaran)
alter table personal add column if not exists origen     text    not null default 'BASE';
alter table personal add column if not exists verificado boolean not null default true;
create index if not exists personal_dni on personal (dni);
create index if not exists personal_no_verificado on personal (dependencia) where not verificado;

comment on column personal.origen is
  'BASE = cargado por la institución · autoinscripcion_pendiente = alta provisoria pedida por el propio efectivo (inactiva hasta verificar) · autoinscripcion_verificada = alta provisoria ya verificada · autoinscripcion_rechazada = alta rechazada';

-- A.2 Inscripciones: estado «pendiente de verificación de padrón» (no ocupa cupo ni cuenta como pedido de aval)
do $$
declare r record;
begin
  for r in
    select c.conname
      from pg_constraint c
     where c.conrelid = 'public.inscripciones'::regclass
       and c.contype = 'c'
       and pg_get_constraintdef(c.oid) ilike '%estado%'
       and pg_get_constraintdef(c.oid) ilike '%SOLICITADA%'
  loop
    execute format('alter table public.inscripciones drop constraint %I', r.conname);
  end loop;
  alter table public.inscripciones add constraint inscripciones_estado_check
    check (estado in ('PENDIENTE_PADRON','SOLICITADA','AVALADA','CONFIRMADA','ESPERA','RECHAZADA','BAJA',
                      'APROBADO','DESAPROBADO','AUSENTE'));
end $$;

create index if not exists inscripciones_pendiente_padron on inscripciones (legajo) where estado = 'PENDIENTE_PADRON';

grant all on personal, inscripciones to service_role;

-- ── B. Chat / Mensajería interna institucional ────────────────────────────────────────────────────────
-- Hilos: MESA_GENERAL (canal compartido D.G.I.I. + Escuelas/Institutos) o DIRECTO (privado entre dos dependencias).
create table if not exists chat_hilos (
  id                 uuid primary key default gen_random_uuid(),
  tipo               text not null check (tipo in ('MESA_GENERAL','DIRECTO')),
  asunto             text,
  dep_a              text,                                   -- dependencia que abre el hilo
  dep_b              text,                                   -- dependencia destinataria (solo DIRECTO)
  curso_id           uuid references cursos(id) on delete set null,
  fijo               boolean not null default false,         -- Mesa General base (una sola)
  creado_por         text,                                   -- legajo
  creado_at          timestamptz not null default now(),
  ultimo_mensaje_at  timestamptz not null default now(),
  check ((tipo = 'MESA_GENERAL' and dep_b is null)
      or (tipo = 'DIRECTO' and dep_a is not null and dep_b is not null and dep_a <> dep_b))
);
create index if not exists chat_hilos_tipo     on chat_hilos (tipo, ultimo_mensaje_at desc);
create index if not exists chat_hilos_dep_a    on chat_hilos (dep_a) where tipo = 'DIRECTO';
create index if not exists chat_hilos_dep_b    on chat_hilos (dep_b) where tipo = 'DIRECTO';
create index if not exists chat_hilos_curso    on chat_hilos (curso_id) where curso_id is not null;
create unique index if not exists chat_hilos_mesa_base on chat_hilos (fijo) where fijo;

create table if not exists chat_mensajes (
  id             bigserial primary key,
  hilo_id        uuid not null references chat_hilos(id) on delete cascade,
  autor_legajo   text,
  autor_grado    text,
  autor_apellido text,
  dependencia    text not null,                              -- dependencia desde la que escribe
  texto          text not null check (char_length(texto) between 1 and 2000),
  creado_at      timestamptz not null default now()
);
create index if not exists chat_mensajes_hilo on chat_mensajes (hilo_id, id);

-- Hasta qué mensaje leyó cada usuario en cada hilo (para el contador de no leídos)
create table if not exists chat_lecturas (
  hilo_id        uuid not null references chat_hilos(id) on delete cascade,
  usuario        text not null,                              -- legajo
  ultimo_id      bigint not null default 0,
  actualizado_at timestamptz not null default now(),
  primary key (hilo_id, usuario)
);

-- Mesa General base (se crea una sola vez)
insert into chat_hilos (tipo, asunto, dep_a, fijo)
select 'MESA_GENERAL', 'Mesa General · Escuelas y D.G.I.I.',
       coalesce((select nombre from dependencias where tipo = 'dgii' order by id limit 1), 'Dirección General de Institutos e Instrucción'),
       true
 where not exists (select 1 from chat_hilos where fijo);

-- Total de mensajes sin leer (globo del menú)
create or replace function chat_no_leidos(p_legajo text, p_dep text, p_mesa boolean) returns integer
language sql stable set search_path = public as $$
  select coalesce(count(*), 0)::int
    from chat_mensajes m
    join chat_hilos h on h.id = m.hilo_id
    left join chat_lecturas l on l.hilo_id = h.id and l.usuario = p_legajo
   where m.id > coalesce(l.ultimo_id, 0)
     and m.autor_legajo is distinct from p_legajo
     and ((h.tipo = 'MESA_GENERAL' and p_mesa)
       or (h.tipo = 'DIRECTO' and (h.dep_a = p_dep or h.dep_b = p_dep)));
$$;

-- Lista de conversaciones visibles, con último mensaje y no leídos de cada una
drop function if exists chat_resumen(text, text, boolean);
create function chat_resumen(p_legajo text, p_dep text, p_mesa boolean)
returns table (hilo_id uuid, tipo text, asunto text, dep_a text, dep_b text, curso_id uuid, fijo boolean,
               ultimo_mensaje_at timestamptz, ultimo_texto text, ultimo_autor text, no_leidos integer)
language sql stable set search_path = public as $$
  select h.id, h.tipo, h.asunto, h.dep_a, h.dep_b, h.curso_id, h.fijo, h.ultimo_mensaje_at,
         u.texto, u.autor_apellido,
         (select count(*) from chat_mensajes m
           where m.hilo_id = h.id and m.id > coalesce(l.ultimo_id, 0)
             and m.autor_legajo is distinct from p_legajo)::int
    from chat_hilos h
    left join chat_lecturas l on l.hilo_id = h.id and l.usuario = p_legajo
    left join lateral (select m2.texto, m2.autor_apellido from chat_mensajes m2
                        where m2.hilo_id = h.id order by m2.id desc limit 1) u on true
   where (h.tipo = 'MESA_GENERAL' and p_mesa)
      or (h.tipo = 'DIRECTO' and (h.dep_a = p_dep or h.dep_b = p_dep))
   order by (h.tipo = 'MESA_GENERAL') desc, h.ultimo_mensaje_at desc
   limit 200;
$$;

-- RLS activa; solo el servidor (service_role) lee y escribe
alter table chat_hilos     enable row level security;
alter table chat_mensajes  enable row level security;
alter table chat_lecturas  enable row level security;
revoke all on chat_hilos, chat_mensajes, chat_lecturas from anon, authenticated;
grant all on chat_hilos, chat_mensajes, chat_lecturas to service_role;
grant all on all sequences in schema public to service_role;
revoke all on function chat_no_leidos(text, text, boolean) from public, anon, authenticated;
revoke all on function chat_resumen(text, text, boolean)   from public, anon, authenticated;
grant execute on function chat_no_leidos(text, text, boolean) to service_role;
grant execute on function chat_resumen(text, text, boolean)   to service_role;
