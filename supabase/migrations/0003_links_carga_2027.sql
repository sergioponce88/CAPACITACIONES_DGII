-- ════════════════════════════════════════════════════════════════════
-- 0003: Links de Carga 2027 (Plan Anual de Capacitación · Etapa 1)
-- Idempotente: se puede correr varias veces sin romper nada.
-- Requiere 0001 (esquema) y 0002 (permisos).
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
