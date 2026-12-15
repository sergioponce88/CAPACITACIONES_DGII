-- ════════════════════════════════════════════════════════════════════
-- 0008: Flyer / banner promocional por curso + inscripción pública completa
-- Idempotente: se puede correr varias veces sin romper nada.
-- Correr en Supabase → SQL Editor.
-- ════════════════════════════════════════════════════════════════════

-- ── 1. Banner del curso: URL pública de la imagen en Storage
alter table cursos add column if not exists banner_url text;
comment on column cursos.banner_url is 'URL pública del flyer / banner promocional (bucket banners-cursos)';
grant all on cursos to service_role;

-- ── 2. Bucket PÚBLICO «banners-cursos» (JPG, PNG o WebP · máx. 5 MB)
-- Lectura pública por URL; escritura solo con la clave del servidor (sin políticas sobre storage.objects).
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

-- ── 3. Personal: origen del registro (los que se anotan solos quedan sin verificar para que la dependencia/escuela los revise)
alter table personal add column if not exists origen     text    not null default 'BASE';
alter table personal add column if not exists verificado boolean not null default true;
create index if not exists personal_dni on personal (dni);
create index if not exists personal_no_verificado on personal (dependencia) where not verificado;

comment on column personal.origen     is 'BASE = cargado por la institución · AUTOINSCRIPCION = alta hecha por el propio efectivo al inscribirse';
comment on column personal.verificado is 'false = alta por autoinscripción pendiente de verificar contra la base oficial';

grant all on personal to service_role;
