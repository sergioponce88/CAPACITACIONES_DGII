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

-- ════════════════════════════════════════════════════════════════════
-- 0003: Links de Carga 2027 (Plan Anual de Capacitación · Etapa 1)
-- Idempotente: se puede correr varias veces sin romper nada.
-- ════════════════════════════════════════════════════════════════════

-- ── 1. Links de carga: ciclo, estado, destino, referente y trazabilidad
alter table invitaciones add column if not exists ciclo            int;
alter table invitaciones add column if not exists estado           text not null default 'ACTIVO';
alter table invitaciones add column if not exists tipo_destino     text;
alter table invitaciones add column if not exists dependencia_id   bigint references dependencias(id) on delete set null;
alter table invitaciones add column if not exists referente_grado  text;
alter table invitaciones add column if not exists referente_nombre text;
alter table invitaciones add column if not exists referente_cargo  text;
alter table invitaciones add column if not exists accesos          int not null default 0;
alter table invitaciones add column if not exists ultimo_acceso_at timestamptz;
alter table invitaciones add column if not exists ultimo_uso_at    timestamptz;
alter table invitaciones add column if not exists cerrado_at       timestamptz;
alter table invitaciones add column if not exists cerrado_por      text;
alter table invitaciones add column if not exists motivo_cierre    text;
alter table invitaciones add column if not exists actualizado_at   timestamptz not null default now();

-- Links viejos: ciclo según la fecha de creación (desde octubre, el año siguiente) y estado según "activo"
update invitaciones
   set ciclo = extract(year from creado_at)::int + case when extract(month from creado_at) >= 10 then 1 else 0 end
 where ciclo is null;
update invitaciones set estado = 'CERRADO' where activo = false and estado = 'ACTIVO';
update invitaciones i set tipo_destino = d.tipo, dependencia_id = d.id
  from dependencias d
 where i.tipo_destino is null and d.nombre = i.destino;
update invitaciones set tipo_destino = 'externo' where tipo_destino is null;

alter table invitaciones alter column ciclo set default 2027;
alter table invitaciones alter column ciclo set not null;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'invitaciones_estado_chk') then
    alter table invitaciones add constraint invitaciones_estado_chk check (estado in ('ACTIVO','CERRADO'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'invitaciones_ciclo_chk') then
    alter table invitaciones add constraint invitaciones_ciclo_chk check (ciclo between 2020 and 2100);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'invitaciones_tipo_chk') then
    alter table invitaciones add constraint invitaciones_tipo_chk
      check (tipo_destino is null or tipo_destino in ('escuela','unidad','dependencia','externo'));
  end if;
end $$;

create index if not exists invitaciones_ciclo   on invitaciones (ciclo, estado);
create index if not exists invitaciones_destino on invitaciones (destino, ciclo);
create index if not exists invitaciones_escuela on invitaciones (escuela, ciclo);

-- "activo" se mantiene por compatibilidad y siempre refleja "estado"
create or replace function invitaciones_sincronizar() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.activo is distinct from old.activo and new.estado is not distinct from old.estado then
    new.estado := case when new.activo then 'ACTIVO' else 'CERRADO' end;
  end if;
  new.activo := (new.estado = 'ACTIVO');
  if new.estado = 'CERRADO' and new.cerrado_at is null then
    new.cerrado_at := now();
  end if;
  if new.estado = 'ACTIVO' then
    new.cerrado_at := null; new.cerrado_por := null; new.motivo_cierre := null;
  end if;
  return new;
end $$;
drop trigger if exists invitaciones_sincronizar on invitaciones;
create trigger invitaciones_sincronizar before insert or update on invitaciones
  for each row execute function invitaciones_sincronizar();

-- ── 2. Cada curso sabe con qué link se cargó
alter table cursos add column if not exists invitacion_token text references invitaciones(token) on delete set null;
create index if not exists cursos_invitacion on cursos (invitacion_token) where invitacion_token is not null;

-- Cursos viejos cargados por link (canal = 'link ' + primeros 6 caracteres del token)
update cursos c set invitacion_token = i.token
  from invitaciones i
 where c.invitacion_token is null
   and c.canal = 'link ' || left(i.token, 6)
   and c.propone = i.destino;

-- Contador atómico: cada curso nuevo con link suma 1 al link (sin carreras entre envíos simultáneos)
create or replace function cursos_contar_link() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.invitacion_token is not null then
    update invitaciones set usos = usos + 1, ultimo_uso_at = now() where token = new.invitacion_token;
  end if;
  return new;
end $$;
drop trigger if exists cursos_contar_link on cursos;
create trigger cursos_contar_link after insert on cursos
  for each row execute function cursos_contar_link();

update invitaciones i
   set usos = greatest(i.usos, (select count(*) from cursos c where c.invitacion_token = i.token));

-- Registro de aperturas del link (lo llama solo el servidor)
create or replace function link_carga_acceso(p_token text) returns setof invitaciones
language sql set search_path = public as $$
  update invitaciones
     set accesos = accesos + 1, ultimo_acceso_at = now()
   where token = p_token
  returning *;
$$;

-- ── 3. Vista de seguimiento: cuántos cursos cargó cada link y en qué estado están
drop view if exists v_links_carga;
create view v_links_carga with (security_invoker = true) as
select i.*,
       (i.estado = 'ACTIVO' and i.vence >= (now() at time zone 'America/Argentina/Tucuman')::date) as vigente,
       coalesce(k.cursos, 0)      as cursos_cargados,
       coalesce(k.en_revision, 0) as en_revision,
       coalesce(k.observados, 0)  as observados,
       coalesce(k.aprobados, 0)   as aprobados,
       coalesce(k.rechazados, 0)  as rechazados,
       k.ultimo_curso_at
  from invitaciones i
  left join lateral (
    select count(*) as cursos,
           count(*) filter (where c.estado in ('RECIBIDO','ENVIADO')) as en_revision,
           count(*) filter (where c.estado = 'OBSERVADO') as observados,
           count(*) filter (where c.estado in ('APROBADO','PUBLICADO','EN_CURSO','FINALIZADO')) as aprobados,
           count(*) filter (where c.estado = 'RECHAZADO') as rechazados,
           max(c.creado_at) as ultimo_curso_at
      from cursos c
     where c.invitacion_token = i.token
  ) k on true;

-- ── 4. Auditoría con entidad y datos estructurados
alter table auditoria add column if not exists entidad    text;
alter table auditoria add column if not exists entidad_id text;
alter table auditoria add column if not exists datos      jsonb;
create index if not exists auditoria_fecha   on auditoria (fecha desc);
create index if not exists auditoria_entidad on auditoria (entidad, entidad_id);

-- ── 5. Permisos: solo el servidor (service_role) toca links, vista, función y auditoría
alter table invitaciones enable row level security;
alter table auditoria    enable row level security;
revoke all on invitaciones, auditoria from anon, authenticated;
revoke all on v_links_carga from anon, authenticated;
revoke all on function link_carga_acceso(text) from public, anon, authenticated;

grant all on invitaciones, auditoria, cursos to service_role;
grant select on v_links_carga to service_role;
grant all on all sequences in schema public to service_role;
grant execute on function link_carga_acceso(text) to service_role;

-- ════════════════════════════════════════════════════════════════════
-- 0004: Circuito jerárquico de Links de Carga 2027 y acreditación de usuarios
--   D.G.I.I. -> Escuelas e Institutos -> Unidades Especiales
-- Idempotente: se puede correr varias veces sin romper nada.
-- ════════════════════════════════════════════════════════════════════

-- ── 1. Links: quién los emitió y para qué público es la capacitación
alter table invitaciones add column if not exists escuela_emisora text;
alter table invitaciones add column if not exists publico text;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'invitaciones_publico_chk') then
    alter table invitaciones add constraint invitaciones_publico_chk
      check (publico is null or publico in ('Oficiales','Suboficiales','Ambos'));
  end if;
end $$;

update invitaciones
   set escuela_emisora = case
         when tipo_destino = 'escuela'
           then coalesce((select nombre from dependencias where tipo = 'dgii' order by id limit 1),
                         'Dirección General de Institutos e Instrucción')
         else escuela end
 where escuela_emisora is null;

create index if not exists invitaciones_emisora on invitaciones (escuela_emisora, ciclo);

-- ── 2. Usuario acreditado desde un link: queda asociado a ese link
alter table perfiles add column if not exists invitacion_token text references invitaciones(token) on delete set null;
create index if not exists perfiles_invitacion on perfiles (invitacion_token) where invitacion_token is not null;

-- ── 3. Escuelas e Institutos emisores con su nombre exacto
update dependencias set tipo = 'escuela', activa = true
 where sigla in ('E.S.P.', 'E.Sy.A.', 'C.I.T.T.U.', 'Pollitos Azules');

do $$
declare
  v_old text;
  v_new constant text := 'Centro de Instrucción y Tiro Táctico';
begin
  select nombre into v_old from dependencias where sigla = 'C.I.T.T.U.' order by id limit 1;
  if v_old is not null and v_old <> v_new and not exists (select 1 from dependencias where nombre = v_new) then
    update dependencias set nombre = v_new where sigla = 'C.I.T.T.U.' and nombre = v_old;
    update cursos set propone  = v_new where propone  = v_old;
    update cursos set escuela  = v_new where escuela  = v_old;
    update cursos set organiza = v_new where organiza = v_old;
    update invitaciones set destino         = v_new where destino         = v_old;
    update invitaciones set escuela         = v_new where escuela         = v_old;
    update invitaciones set escuela_emisora = v_new where escuela_emisora = v_old;
    update personal set dependencia = v_new where dependencia = v_old;
  end if;
end $$;

insert into dependencias (nombre, sigla, tipo)
select v.nombre, v.sigla, 'escuela'
  from (values
    ('Escuela Superior de Policía', 'E.S.P.'),
    ('Escuela de Suboficiales y Agentes "Agte. Juan José Vides"', 'E.Sy.A.'),
    ('Centro de Instrucción y Tiro Táctico', 'C.I.T.T.U.'),
    ('Dirección Jardín Materno Infantil "Pollitos Azules"', 'Pollitos Azules')
  ) as v(nombre, sigla)
 where not exists (select 1 from dependencias d where d.sigla = v.sigla)
   and not exists (select 1 from dependencias d where d.nombre = v.nombre);

-- ── 4. Vista de seguimiento con usuarios acreditados por link
drop view if exists v_links_carga;
create view v_links_carga with (security_invoker = true) as
select i.*,
       (i.estado = 'ACTIVO' and i.vence >= (now() at time zone 'America/Argentina/Tucuman')::date) as vigente,
       coalesce(k.cursos, 0)      as cursos_cargados,
       coalesce(k.en_revision, 0) as en_revision,
       coalesce(k.observados, 0)  as observados,
       coalesce(k.aprobados, 0)   as aprobados,
       coalesce(k.rechazados, 0)  as rechazados,
       k.ultimo_curso_at,
       coalesce(u.usuarios, 0)    as usuarios_acreditados
  from invitaciones i
  left join lateral (
    select count(*) as cursos,
           count(*) filter (where c.estado in ('RECIBIDO','ENVIADO')) as en_revision,
           count(*) filter (where c.estado = 'OBSERVADO') as observados,
           count(*) filter (where c.estado in ('APROBADO','PUBLICADO','EN_CURSO','FINALIZADO')) as aprobados,
           count(*) filter (where c.estado = 'RECHAZADO') as rechazados,
           max(c.creado_at) as ultimo_curso_at
      from cursos c
     where c.invitacion_token = i.token
  ) k on true
  left join lateral (
    select count(*) as usuarios from perfiles p where p.invitacion_token = i.token
  ) u on true;

revoke all on v_links_carga from anon, authenticated;
grant select on v_links_carga to service_role;
grant all on invitaciones, perfiles, dependencias, cursos, personal to service_role;

-- ════════════════════════════════════════════════════════════════════
-- 0005: Tipos de capacitación extensibles (Plan Anual 2027)
-- Idempotente: se puede correr varias veces sin romper nada.
-- Los tipos viven en esta tabla; cualquier referente suma uno nuevo desde el formulario («+ Otro tipo»)
-- y D.G.I.I. lo renombra o desactiva desde Configuración → Tipos de capacitación.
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

insert into tipos_capacitacion (nombre, clave, orden, bloqueado, creado_por) values
  ('Capacitación por promoción de egreso',      'capacitacion por promocion de egreso',      10, true,  'sistema'),
  ('Curso extracurricular / especial',          'curso extracurricular / especial',          20, false, 'sistema'),
  ('Jornada / taller',                          'jornada / taller',                          30, false, 'sistema'),
  ('Especialidad (Unidad Especial)',            'especialidad (unidad especial)',            40, false, 'sistema'),
  ('Diplomatura / trayecto acreditado',         'diplomatura / trayecto acreditado',         50, false, 'sistema'),
  ('Externo (otra provincia u organismo)',      'externo (otra provincia u organismo)',      60, false, 'sistema')
on conflict (clave) do nothing;

alter table tipos_capacitacion enable row level security;
revoke all on tipos_capacitacion from anon, authenticated;
grant all on tipos_capacitacion to service_role;
grant all on all sequences in schema public to service_role;

-- ════════════════════════════════════════════════════════════════════
-- 0006: Proyecto / Programa oficial adjunto (PDF o Word) en cada curso
-- Idempotente: se puede correr varias veces sin romper nada.
-- El archivo vive en Supabase Storage (bucket privado «proyectos-adjuntos», máx. 10 MB);
-- en cursos se guarda la ruta dentro del bucket y el nombre original para mostrarlo.
-- La descarga la entrega la app con un enlace firmado de corta duración.
-- ════════════════════════════════════════════════════════════════════

alter table cursos add column if not exists proyecto_archivo_url    text;
alter table cursos add column if not exists proyecto_archivo_nombre text;

comment on column cursos.proyecto_archivo_url    is 'Ruta del archivo en el bucket proyectos-adjuntos (ciclo/curso_id/archivo)';
comment on column cursos.proyecto_archivo_nombre is 'Nombre original del archivo adjunto (PDF o Word)';

-- Bucket privado, 10 MB por archivo. Sin políticas sobre storage.objects: solo el servidor (service_role) lo toca.
do $$ begin
  insert into storage.buckets (id, name, public, file_size_limit)
  values ('proyectos-adjuntos', 'proyectos-adjuntos', false, 10485760)
  on conflict (id) do update set public = false, file_size_limit = 10485760;
exception when undefined_column then
  insert into storage.buckets (id, name, public)
  values ('proyectos-adjuntos', 'proyectos-adjuntos', false)
  on conflict (id) do update set public = false;
end $$;

grant all on cursos to service_role;

-- ════════════════════════════════════════════════════════════════════
-- 0007: Destino de publicación (Cartelera vs. Calendario Anual / Plan Anual)
--       y versión / visado del proyecto adjunto.
-- Idempotente: se puede correr varias veces sin romper nada.
-- ════════════════════════════════════════════════════════════════════

alter table cursos add column if not exists en_plan_anual       boolean not null default false;
alter table cursos add column if not exists destino_publicacion text;
alter table cursos add column if not exists plan_anual_at       timestamptz;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'cursos_destino_publicacion_chk') then
    alter table cursos add constraint cursos_destino_publicacion_chk
      check (destino_publicacion is null or destino_publicacion in ('CARTELERA','PLAN_ANUAL','AMBOS'));
  end if;
end $$;

comment on column cursos.en_plan_anual       is 'true = integra el Calendario Anual / Gran Propuesta del Plan Anual del ciclo';
comment on column cursos.destino_publicacion is 'Destino elegido por D.G.I.I. al aprobar: CARTELERA, PLAN_ANUAL o AMBOS';
comment on column cursos.plan_anual_at       is 'Cuándo se incorporó al Calendario Anual';

create index if not exists cursos_plan_anual on cursos (ciclo, en_plan_anual) where en_plan_anual;

-- Cursos ya aprobados antes de esta mejora: quedan integrados al plan (los publicados, en ambos destinos)
update cursos
   set en_plan_anual = true,
       plan_anual_at = coalesce(plan_anual_at, now()),
       destino_publicacion = case when estado in ('PUBLICADO','EN_CURSO','FINALIZADO') then 'AMBOS' else 'PLAN_ANUAL' end
 where destino_publicacion is null
   and estado in ('APROBADO','PUBLICADO','EN_CURSO','FINALIZADO');

alter table cursos add column if not exists proyecto_version     int not null default 1;
alter table cursos add column if not exists proyecto_visado_por  text;
alter table cursos add column if not exists proyecto_visado_at   timestamptz;

comment on column cursos.proyecto_version    is 'Número de versión del documento adjunto (sube al reemplazarlo)';
comment on column cursos.proyecto_visado_por is 'Quien de D.G.I.I. subió la última versión corregida / visada';
comment on column cursos.proyecto_visado_at  is 'Fecha de la última versión corregida / visada';

grant all on cursos to service_role;

-- ════════════════════════════════════════════════════════════════════
-- 0008: Flyer / banner promocional por curso + inscripción pública completa
-- Idempotente: se puede correr varias veces sin romper nada.
-- ════════════════════════════════════════════════════════════════════

alter table cursos add column if not exists banner_url text;
comment on column cursos.banner_url is 'URL pública del flyer / banner promocional (bucket banners-cursos)';
grant all on cursos to service_role;

-- Bucket PÚBLICO «banners-cursos» (JPG, PNG o WebP · máx. 5 MB). Lectura pública por URL; escritura solo con la clave del servidor.
do $$ begin
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('banners-cursos', 'banners-cursos', true, 5242880, array['image/jpeg','image/png','image/webp'])
  on conflict (id) do update
    set public = true, file_size_limit = 5242880, allowed_mime_types = array['image/jpeg','image/png','image/webp'];
exception when undefined_column then
  insert into storage.buckets (id, name, public)
  values ('banners-cursos', 'banners-cursos', true)
  on conflict (id) do update set public = true;
end $$;

-- Personal: origen del registro (los que se anotan solos quedan sin verificar)
alter table personal add column if not exists origen     text    not null default 'BASE';
alter table personal add column if not exists verificado boolean not null default true;
create index if not exists personal_dni on personal (dni);
create index if not exists personal_no_verificado on personal (dependencia) where not verificado;

comment on column personal.origen     is 'BASE = cargado por la institución · AUTOINSCRIPCION = alta hecha por el propio efectivo al inscribirse';
comment on column personal.verificado is 'false = alta por autoinscripción pendiente de verificar contra la base oficial';

grant all on personal to service_role;

-- ============================================================
-- 0009 · Carreras plurianuales en el Plan Anual (idempotente)
-- ============================================================
alter table cursos add column if not exists duracion_anios integer;
alter table cursos add column if not exists ciclo_fin integer;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'cursos_duracion_anios_chk') then
    alter table cursos add constraint cursos_duracion_anios_chk check (duracion_anios is null or duracion_anios between 1 and 10);
  end if;
end $$;

comment on column cursos.duracion_anios is 'Años calendario que abarca la cursada (1 = un solo año). Se calcula de ciclo y fecha_fin.';
comment on column cursos.ciclo_fin is 'Último ciclo (año) en que se cursa. Una carrera figura en el Plan Anual de cada ciclo entre ciclo y ciclo_fin.';

create or replace function cursos_calcular_duracion() returns trigger language plpgsql as $f$
begin
  new.ciclo_fin := greatest(new.ciclo, coalesce(extract(year from new.fecha_fin)::int, new.ciclo));
  new.duracion_anios := new.ciclo_fin - new.ciclo + 1;
  return new;
end $f$;

drop trigger if exists cursos_duracion on cursos;
create trigger cursos_duracion before insert or update of ciclo, fecha_fin on cursos
  for each row execute function cursos_calcular_duracion();

update cursos set ciclo_fin = greatest(ciclo, coalesce(extract(year from fecha_fin)::int, ciclo)),
                  duracion_anios = greatest(ciclo, coalesce(extract(year from fecha_fin)::int, ciclo)) - ciclo + 1
 where ciclo_fin is null or duracion_anios is null;

create index if not exists cursos_ciclo_fin on cursos (ciclo, ciclo_fin);

grant all on cursos to service_role;

-- ════════════════════════════════════════════════════════════════════
-- 0011: Pre-inscripción provisoria (alta pendiente de verificar) + Chat / Mensajería interna
-- Idempotente: se puede correr varias veces sin romper nada.
-- ════════════════════════════════════════════════════════════════════

-- ── A. Pre-inscripción provisoria
alter table personal add column if not exists origen     text    not null default 'BASE';
alter table personal add column if not exists verificado boolean not null default true;
create index if not exists personal_dni on personal (dni);
create index if not exists personal_no_verificado on personal (dependencia) where not verificado;

comment on column personal.origen is
  'BASE = cargado por la institución · autoinscripcion_pendiente = alta provisoria pedida por el propio efectivo (inactiva hasta verificar) · autoinscripcion_verificada = alta provisoria ya verificada · autoinscripcion_rechazada = alta rechazada';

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

-- ── B. Chat / Mensajería interna institucional
create table if not exists chat_hilos (
  id                 uuid primary key default gen_random_uuid(),
  tipo               text not null check (tipo in ('MESA_GENERAL','DIRECTO')),
  asunto             text,
  dep_a              text,
  dep_b              text,
  curso_id           uuid references cursos(id) on delete set null,
  fijo               boolean not null default false,
  creado_por         text,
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
  dependencia    text not null,
  texto          text not null check (char_length(texto) between 1 and 2000),
  creado_at      timestamptz not null default now()
);
create index if not exists chat_mensajes_hilo on chat_mensajes (hilo_id, id);

create table if not exists chat_lecturas (
  hilo_id        uuid not null references chat_hilos(id) on delete cascade,
  usuario        text not null,
  ultimo_id      bigint not null default 0,
  actualizado_at timestamptz not null default now(),
  primary key (hilo_id, usuario)
);

insert into chat_hilos (tipo, asunto, dep_a, fijo)
select 'MESA_GENERAL', 'Mesa General · Escuelas y D.G.I.I.',
       coalesce((select nombre from dependencias where tipo = 'dgii' order by id limit 1), 'Dirección General de Institutos e Instrucción'),
       true
 where not exists (select 1 from chat_hilos where fijo);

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

-- ════════════════════════════════════════════════════════════════════
-- 0012: Jerarquía «Oficial Subayudante» + Notificación obligatoria por promoción
-- Idempotente: se puede correr varias veces sin romper nada.
-- ════════════════════════════════════════════════════════════════════

-- ── A. Jerarquía: en la Policía de Tucumán no existe «Oficial Subinspector»; la inicial de oficiales es «Oficial Subayudante»
update personal
   set jerarquia = 'Oficial Subayudante'
 where lower(regexp_replace(trim(jerarquia), '\s+', ' ', 'g')) in ('oficial subinspector', 'subinspector', 'subayudante');

update perfiles
   set grado = 'Oficial Subayudante'
 where lower(regexp_replace(trim(grado), '\s+', ' ', 'g')) in ('oficial subinspector', 'subinspector', 'subayudante');

-- ── B. Notificación obligatoria por promoción (cursos de carácter «Obligatorio»)
alter table cursos add column if not exists fecha_limite_notificacion date;
comment on column cursos.fecha_limite_notificacion is 'Fecha límite para que el personal designado se notifique (cursos obligatorios). Null = sin fecha límite.';

alter table inscripciones add column if not exists notificado_at  timestamptz;
alter table inscripciones add column if not exists notificado_via text;
comment on column inscripciones.notificado_at  is 'Fecha y hora exactas en que el efectivo confirmó su notificación obligatoria (Mis cursos)';
comment on column inscripciones.notificado_via is 'Canal de la notificación: MIS_CURSOS';

create index if not exists inscripciones_sin_notificar on inscripciones (curso_id) where notificado_at is null;

grant all on cursos, inscripciones to service_role;


-- ============================================================================
-- 0013 · Notificación obligatoria oficial: fecha y hora límite, uniforme, examen,
--        observaciones operativas y fecha de nacimiento del personal. (Idempotente)
-- ============================================================================
alter table cursos add column if not exists fecha_limite_notificacion_at timestamptz;
alter table cursos add column if not exists notif_uniforme text;
alter table cursos add column if not exists notif_examen text;
alter table cursos add column if not exists notif_observaciones text;
alter table personal add column if not exists fecha_nacimiento date;

-- Si el efectivo asciende y cambia su legajo, sus inscripciones lo acompañan (antes el cambio fallaba con inscripciones previas)
do $$
declare r record;
begin
  for r in
    select c.conname
      from pg_constraint c
     where c.conrelid = 'public.inscripciones'::regclass
       and c.contype = 'f'
       and c.confrelid = 'public.personal'::regclass
       and c.confupdtype <> 'c'
  loop
    execute format('alter table public.inscripciones drop constraint %I', r.conname);
    alter table public.inscripciones
      add constraint inscripciones_legajo_fkey foreign key (legajo) references public.personal(legajo) on update cascade;
  end loop;
end $$;

grant all on cursos, personal, inscripciones to service_role;

-- ════════════════════════════════════════════════════════════════════
-- 0014: Aprobación por Resolución de Jefatura / Subjefatura de Policía
--       Primero aprobación y resolución en el sistema, después papel:
--       sin resolución registrada, la app bloquea la ficha oficial, el acta, la planilla y la publicación definitiva.
-- Idempotente: se puede correr varias veces sin romper nada.
-- ════════════════════════════════════════════════════════════════════

alter table cursos add column if not exists resolucion_nombre          text;
alter table cursos add column if not exists resolucion_numero          text;
alter table cursos add column if not exists resolucion_anio            int;
alter table cursos add column if not exists resolucion_fecha           date;
alter table cursos add column if not exists resolucion_autoridad       text;
alter table cursos add column if not exists resolucion_registrada_por  text;
alter table cursos add column if not exists resolucion_registrada_at   timestamptz;
alter table cursos add column if not exists resolucion_archivo_url     text;
alter table cursos add column if not exists resolucion_archivo_nombre  text;

comment on column cursos.resolucion_nombre         is 'Nombre completo de la resolución (ej.: Resolución N.º 245/2026 – Jefatura de Policía)';
comment on column cursos.resolucion_numero         is 'Número de la resolución (sin año)';
comment on column cursos.resolucion_anio           is 'Año de la resolución';
comment on column cursos.resolucion_fecha          is 'Fecha de la resolución';
comment on column cursos.resolucion_autoridad      is 'Autoridad que aprobó: Jefe de Policía o Subjefe de Policía';
comment on column cursos.resolucion_registrada_por is 'Quién registró la resolución en el sistema';
comment on column cursos.resolucion_registrada_at  is 'Cuándo se registró la resolución en el sistema (null = sin resolución)';
comment on column cursos.resolucion_archivo_url    is 'Ruta del archivo escaneado y firmado en el bucket resoluciones-cursos (ciclo/curso_id/archivo)';
comment on column cursos.resolucion_archivo_nombre is 'Nombre original del archivo escaneado (PDF o imagen)';

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'cursos_resolucion_autoridad_chk') then
    alter table cursos add constraint cursos_resolucion_autoridad_chk
      check (resolucion_autoridad is null or resolucion_autoridad in ('Jefe de Policía','Subjefe de Policía'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'cursos_resolucion_anio_chk') then
    alter table cursos add constraint cursos_resolucion_anio_chk
      check (resolucion_anio is null or resolucion_anio between 2000 and 2100);
  end if;
  -- Un número de resolución siempre queda con su registro (quién y cuándo)
  if not exists (select 1 from pg_constraint where conname = 'cursos_resolucion_registro_chk') then
    alter table cursos add constraint cursos_resolucion_registro_chk
      check (resolucion_numero is null or resolucion_registrada_at is not null);
  end if;
end $$;

-- Acelera el filtro «Aprobados, pendientes de resolución / papel» de la bandeja
create index if not exists cursos_pendientes_resolucion on cursos (ciclo, estado)
  where resolucion_registrada_at is null and estado in ('APROBADO','PUBLICADO','EN_CURSO','FINALIZADO');

-- Bucket PRIVADO «resoluciones-cursos» (PDF o imagen escaneada · máx. 10 MB). Solo el servidor (service_role) lo toca;
-- la app entrega el archivo con un enlace firmado de corta duración.
do $$ begin
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('resoluciones-cursos', 'resoluciones-cursos', false, 10485760,
          array['application/pdf','image/jpeg','image/png','image/webp'])
  on conflict (id) do update
    set public = false, file_size_limit = 10485760,
        allowed_mime_types = array['application/pdf','image/jpeg','image/png','image/webp'];
exception when undefined_column then
  insert into storage.buckets (id, name, public)
  values ('resoluciones-cursos', 'resoluciones-cursos', false)
  on conflict (id) do update set public = false;
end $$;

grant all on cursos to service_role;


-- ════════════════════════════════════════════════════════════════════
-- 0015: Aula Virtual (cursos de modalidad Virtual o Semipresencial)
--       Ultraliviano: el video se incrusta desde YouTube / Drive y el material es un link (PDF en Drive u otro https):
--       en la base solo se guardan textos y progreso, no archivos.
-- Idempotente: se puede correr varias veces sin romper nada.
-- ════════════════════════════════════════════════════════════════════

alter table cursos add column if not exists aula_token             text;
alter table cursos add column if not exists aula_examen_habilitado boolean not null default false;
comment on column cursos.aula_token is 'Token opcional del link directo para el instructor (/docente/[token]): carga clases y preguntas sin usuario de la Escuela';
comment on column cursos.aula_examen_habilitado is 'true = los cursantes pueden rendir el examen final del aula virtual';
create unique index if not exists cursos_aula_token_uq on cursos (aula_token) where aula_token is not null;

create table if not exists aula_modulos (
  id              uuid primary key default gen_random_uuid(),
  curso_id        uuid not null references cursos(id) on delete cascade,
  orden           int  not null default 1,
  titulo          text not null check (char_length(btrim(titulo)) >= 3),
  descripcion     text,
  video_url       text,
  material_url    text,
  activo          boolean not null default true,
  creado_at       timestamptz not null default now(),
  actualizado_at  timestamptz not null default now()
);
create index if not exists aula_modulos_curso on aula_modulos (curso_id, orden);

create table if not exists aula_preguntas (
  id                 uuid primary key default gen_random_uuid(),
  curso_id           uuid not null references cursos(id) on delete cascade,
  orden              int  not null default 1,
  pregunta           text not null check (char_length(btrim(pregunta)) >= 3),
  opciones           jsonb not null default '[]' check (jsonb_typeof(opciones) = 'array'),
  respuesta_correcta int  not null default 0 check (respuesta_correcta >= 0 and respuesta_correcta < jsonb_array_length(opciones)),
  creado_at          timestamptz not null default now(),
  actualizado_at     timestamptz not null default now()
);
create index if not exists aula_preguntas_curso on aula_preguntas (curso_id, orden);

create table if not exists aula_progreso (
  inscripcion_id  uuid not null references inscripciones(id) on delete cascade,
  modulo_id       uuid not null references aula_modulos(id) on delete cascade,
  completado_at   timestamptz not null default now(),
  primary key (inscripcion_id, modulo_id)
);
create index if not exists aula_progreso_modulo on aula_progreso (modulo_id);

alter table inscripciones add column if not exists aula_intentos      int not null default 0;
alter table inscripciones add column if not exists aula_nota          numeric(4,1) check (aula_nota is null or aula_nota between 1 and 10);
alter table inscripciones add column if not exists aula_examen_at     timestamptz;
alter table inscripciones add column if not exists aula_recuperatorio boolean not null default false;
alter table inscripciones add column if not exists aula_respuestas    jsonb;
comment on column inscripciones.aula_intentos is 'Cantidad de veces que rindió el examen final del aula virtual';
comment on column inscripciones.aula_recuperatorio is 'true = la Escuela habilitó un nuevo intento (recuperatorio); se apaga al rendirlo';

alter table aula_modulos   enable row level security;
alter table aula_preguntas enable row level security;
alter table aula_progreso  enable row level security;

grant all on aula_modulos, aula_preguntas, aula_progreso to service_role;
grant all on cursos, inscripciones to service_role;
