-- ════════════════════════════════════════════════════════════════════
-- 0007: Destino de publicación (Cartelera vs. Calendario Anual / Plan Anual)
--       y versión / visado del proyecto adjunto.
-- Idempotente: se puede correr varias veces sin romper nada.
-- Correr en Supabase → SQL Editor.
-- ════════════════════════════════════════════════════════════════════

-- ── 1. Destino del curso aprobado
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

-- ── 2. Versión y visado del documento adjunto del proyecto
alter table cursos add column if not exists proyecto_version     int not null default 1;
alter table cursos add column if not exists proyecto_visado_por  text;
alter table cursos add column if not exists proyecto_visado_at   timestamptz;

comment on column cursos.proyecto_version    is 'Número de versión del documento adjunto (sube al reemplazarlo)';
comment on column cursos.proyecto_visado_por is 'Quien de D.G.I.I. subió la última versión corregida / visada';
comment on column cursos.proyecto_visado_at  is 'Fecha de la última versión corregida / visada';

grant all on cursos to service_role;
