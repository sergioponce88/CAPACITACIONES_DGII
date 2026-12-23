-- ════════════════════════════════════════════════════════════════════
-- 0016: Asistencia por QR (una marca por cursante y por día de cursada)
-- Idempotente: se puede correr varias veces sin romper nada.
-- El QR se genera en el sistema (código firmado por curso y fecha): no hace falta guardar nada más.
-- ════════════════════════════════════════════════════════════════════

create table if not exists asistencias (
  id          bigint generated always as identity primary key,
  curso_id    uuid        not null,
  legajo      text        not null,
  fecha       date        not null,
  marcada_at  timestamptz not null default now(),
  via         text        not null default 'QR',
  unique (curso_id, legajo, fecha)
);

create index if not exists asistencias_curso_fecha on asistencias (curso_id, fecha);

alter table asistencias enable row level security;
grant all on asistencias to service_role;
