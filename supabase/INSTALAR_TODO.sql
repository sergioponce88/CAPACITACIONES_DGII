-- ════════════════════════════════════════════════════════════════════
-- Capacitaciones D.G.I.I. · Policía de Tucumán
-- 0001: esquema completo. Correr una sola vez en Supabase → SQL Editor.
-- La app lee y escribe desde el servidor (service role) y controla los
-- permisos por rol; RLS queda activa para que la clave pública no lea nada.
-- ════════════════════════════════════════════════════════════════════

create extension if not exists pgcrypto;

-- ── Dependencias (escuelas, unidades especiales, dependencias, externos)
create table if not exists dependencias (
  id         bigserial primary key,
  nombre     text not null unique,
  sigla      text,
  tipo       text not null default 'dependencia'
             check (tipo in ('dgii','escuela','unidad','dependencia','externo')),
  email      text,
  whatsapp   text,
  jefe       text,
  activa     boolean not null default true
);

-- ── Usuarios del sistema (ingresan con legajo; el login lo maneja Supabase Auth)
create table if not exists perfiles (
  id              uuid primary key references auth.users(id) on delete cascade,
  legajo          text not null unique,
  grado           text,
  apellido        text not null,
  nombre          text,
  rol             text not null default 'dependencia'
                  check (rol in ('admin','dgii','escuela','unidad','dependencia')),
  dependencia_id  bigint references dependencias(id),
  email           text,
  whatsapp        text,
  activo          boolean not null default true,
  creado_at       timestamptz not null default now()
);

-- ── Personal en actividad (base que valida la autoinscripción con legajo + DNI)
create table if not exists personal (
  legajo       text primary key,
  dni          text not null,
  apellido     text,
  nombre       text,
  jerarquia    text,
  escalafon    text,
  dependencia  text,
  promocion    text,
  email        text,
  celular      text,
  activo       boolean not null default true,
  actualizado  timestamptz not null default now()
);
create index if not exists personal_dependencia on personal (dependencia) where activo;
create index if not exists personal_promocion on personal (promocion) where activo;

-- ── Cursos (ficha única)
create table if not exists cursos (
  id                 uuid primary key default gen_random_uuid(),
  ciclo              int not null,
  estado             text not null default 'BORRADOR'
                     check (estado in ('BORRADOR','RECIBIDO','ENVIADO','OBSERVADO','APROBADO','PUBLICADO',
                                       'EN_CURSO','FINALIZADO','RECHAZADO','SUSPENDIDO')),
  caracter           text not null check (caracter in ('Obligatorio','Voluntario')),
  propone            text not null,
  escuela            text not null,
  organiza           text,
  nombre             text not null,
  edicion            text,
  tipo               text,
  area               text,
  modalidad          text,
  destinatarios      text[] not null default '{}',
  promociones        text,
  cupo               int not null default 30 check (cupo > 0),
  horas              numeric(7,1) not null default 0,
  internado          boolean not null default false,
  fecha_inicio       date,
  fecha_fin          date,
  horario            text,
  lugar              text,
  inscripcion_desde  date,
  inscripcion_hasta  date,
  docentes           jsonb not null default '[]',
  objetivos          text,
  contenidos         text,
  normativa          text,
  evaluacion         text,
  requisitos         text,
  certifica          text,
  difusion           text,
  observaciones      text,
  historial          jsonb not null default '[]',
  canal              text,
  creado_por         text,
  creado_at          timestamptz not null default now(),
  actualizado_at     timestamptz not null default now(),
  check (fecha_fin is null or fecha_inicio is null or fecha_fin >= fecha_inicio)
);
create index if not exists cursos_ciclo on cursos (ciclo, estado);
create index if not exists cursos_escuela on cursos (escuela);
create index if not exists cursos_propone on cursos (propone);
create index if not exists cursos_inicio on cursos (fecha_inicio);

-- ── Links de carga para Unidades Especiales y organismos externos
create table if not exists invitaciones (
  token       text primary key,
  creado_por  text,
  escuela     text not null,
  destino     text not null,
  email       text,
  whatsapp    text,
  vence       date not null,
  usos        int not null default 0,
  activo      boolean not null default true,
  creado_at   timestamptz not null default now()
);

-- ── Inscripciones
create table if not exists inscripciones (
  id              uuid primary key default gen_random_uuid(),
  curso_id        uuid not null references cursos(id) on delete cascade,
  legajo          text not null references personal(legajo),
  via             text not null check (via in ('AUTO','DEPENDENCIA','ESCUELA')),
  estado          text not null check (estado in ('SOLICITADA','AVALADA','CONFIRMADA','ESPERA','RECHAZADA','BAJA',
                                                    'APROBADO','DESAPROBADO','AUSENTE')),
  motivo          text,
  asistencia      numeric(5,1),
  nota            numeric(4,1) check (nota is null or nota between 1 and 10),
  usuario         text,
  creado_at       timestamptz not null default now(),
  actualizado_at  timestamptz not null default now(),
  unique (curso_id, legajo)
);
create index if not exists inscripciones_legajo on inscripciones (legajo);

-- ── Registro de notificaciones enviadas
create table if not exists notificaciones (
  id        bigserial primary key,
  curso_id  uuid references cursos(id) on delete cascade,
  legajo    text,
  canal     text,
  destino   text,
  asunto    text,
  mensaje   text,
  estado    text,
  usuario   text,
  fecha     timestamptz not null default now()
);

-- ── Auditoría
create table if not exists auditoria (
  id       bigserial primary key,
  fecha    timestamptz not null default now(),
  usuario  text,
  accion   text,
  detalle  text
);

-- ── Ocupación del cupo (confirmados y ya calificados)
create or replace view v_ocupacion as
  select curso_id,
         count(*) filter (where estado in ('CONFIRMADA','APROBADO','DESAPROBADO','AUSENTE')) as ocupados,
         count(*) filter (where estado in ('SOLICITADA','AVALADA')) as pendientes,
         count(*) filter (where estado = 'ESPERA') as espera
    from inscripciones group by curso_id;

-- ── RLS: activa en todo. Solo lectura de cartelera y dependencias para usuarios logueados.
alter table dependencias   enable row level security;
alter table perfiles       enable row level security;
alter table personal       enable row level security;
alter table cursos         enable row level security;
alter table invitaciones   enable row level security;
alter table inscripciones  enable row level security;
alter table notificaciones enable row level security;
alter table auditoria      enable row level security;

drop policy if exists dep_lectura on dependencias;
create policy dep_lectura on dependencias for select to authenticated using (true);
drop policy if exists perfil_propio on perfiles;
create policy perfil_propio on perfiles for select to authenticated using (id = auth.uid());
drop policy if exists cursos_publicados on cursos;
create policy cursos_publicados on cursos for select to authenticated
  using (estado in ('PUBLICADO','EN_CURSO','FINALIZADO'));

-- ── Dependencias iniciales (se editan desde Configuración)
insert into dependencias (nombre, sigla, tipo) values
  ('Dirección General de Institutos e Instrucción', 'D.G.I.I.', 'dgii'),
  ('Escuela Superior de Policía', 'E.S.P.', 'escuela'),
  ('Escuela de Suboficiales y Agentes "Agte. Juan José Vides"', 'E.Sy.A.', 'escuela'),
  ('Centro de Instrucción de Tiro Táctico Urbano', 'C.I.T.T.U.', 'escuela'),
  ('Instituto de Enseñanza Superior de Policía "Gral. José F. de San Martín"', 'I.E.S.P.', 'escuela'),
  ('Dirección Jardín Materno Infantil "Pollitos Azules"', 'Pollitos Azules', 'escuela'),
  ('C.E.R.O.', 'C.E.R.O.', 'unidad'),
  ('G.E.A.M.', 'G.E.A.M.', 'unidad'),
  ('D.O.M.T.', 'D.O.M.T.', 'unidad'),
  ('Dirección de Caballería y Canes', 'D.C.C.', 'unidad'),
  ('Dirección General de Bomberos', 'D.G.B.', 'unidad'),
  ('Dirección de Seguridad Vial', 'Seg. Vial', 'unidad'),
  ('Departamento Inteligencia Criminal D-2', 'D-2', 'unidad'),
  ('Cuerpo de Infantería', 'Infantería', 'unidad'),
  ('Dirección General de Drogas Peligrosas', 'D.G.D.P.', 'unidad'),
  ('Dirección General de Trata de Personas y Violencia de Género', 'D.G.T.P. y V.G.', 'unidad'),
  ('Asesoría Letrada General', 'Asesoría Letrada', 'unidad'),
  ('Ministerio de Seguridad de Tucumán', 'MinSeg', 'externo'),
  ('Ministerio Público Fiscal', 'MPF', 'externo')
on conflict (nombre) do nothing;
-- 0002: permisos para la clave del servidor (service_role).
-- Los proyectos nuevos de Supabase no dan permisos automáticos sobre las tablas creadas por SQL.
-- Correr una vez en Supabase → SQL Editor (se puede repetir sin problema).
grant usage on schema public to anon, authenticated, service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant all on all functions in schema public to service_role;
grant select on dependencias, cursos, perfiles to authenticated;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant all on functions to service_role;
