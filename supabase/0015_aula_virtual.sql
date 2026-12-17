-- ════════════════════════════════════════════════════════════════════
-- 0015: Aula Virtual (cursos de modalidad Virtual o Semipresencial)
--       Ultraliviano: el video se incrusta desde YouTube / Drive y el material es un link (PDF en Drive u otro https):
--       en la base solo se guardan textos y progreso, no archivos.
-- Idempotente: se puede correr varias veces sin romper nada.
-- ════════════════════════════════════════════════════════════════════

-- ── Cursos: link directo para el instructor y interruptor del examen final ──
alter table cursos add column if not exists aula_token             text;
alter table cursos add column if not exists aula_examen_habilitado boolean not null default false;
comment on column cursos.aula_token is 'Token opcional del link directo para el instructor (/docente/[token]): carga clases y preguntas sin usuario de la Escuela';
comment on column cursos.aula_examen_habilitado is 'true = los cursantes pueden rendir el examen final del aula virtual';
create unique index if not exists cursos_aula_token_uq on cursos (aula_token) where aula_token is not null;

-- ── Clases / módulos ──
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

-- ── Preguntas del examen final (opción múltiple) ──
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

-- ── Progreso: una fila por clase vista por cada inscripción ──
create table if not exists aula_progreso (
  inscripcion_id  uuid not null references inscripciones(id) on delete cascade,
  modulo_id       uuid not null references aula_modulos(id) on delete cascade,
  completado_at   timestamptz not null default now(),
  primary key (inscripcion_id, modulo_id)
);
create index if not exists aula_progreso_modulo on aula_progreso (modulo_id);

-- ── Inscripciones: intento y nota del examen (el recuperatorio se habilita con un clic) ──
alter table inscripciones add column if not exists aula_intentos      int not null default 0;
alter table inscripciones add column if not exists aula_nota          numeric(4,1) check (aula_nota is null or aula_nota between 1 and 10);
alter table inscripciones add column if not exists aula_examen_at     timestamptz;
alter table inscripciones add column if not exists aula_recuperatorio boolean not null default false;
alter table inscripciones add column if not exists aula_respuestas    jsonb;
comment on column inscripciones.aula_intentos is 'Cantidad de veces que rindió el examen final del aula virtual';
comment on column inscripciones.aula_recuperatorio is 'true = la Escuela habilitó un nuevo intento (recuperatorio); se apaga al rendirlo';

-- ── Seguridad: RLS activa y sin políticas (la clave pública no lee nada); la app usa service_role desde el servidor ──
alter table aula_modulos   enable row level security;
alter table aula_preguntas enable row level security;
alter table aula_progreso  enable row level security;

grant all on aula_modulos, aula_preguntas, aula_progreso to service_role;
grant all on cursos, inscripciones to service_role;
