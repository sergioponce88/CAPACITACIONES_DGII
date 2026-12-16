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
