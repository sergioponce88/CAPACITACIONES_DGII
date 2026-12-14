-- ════════════════════════════════════════════════════════════════════
-- 0004: Circuito jerárquico de Links de Carga 2027 y acreditación de usuarios
--   D.G.I.I. -> Escuelas e Institutos -> Unidades Especiales
-- Idempotente: se puede correr varias veces sin romper nada.
-- Requiere 0001, 0002 y 0003.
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

-- Links anteriores: los de Escuelas los emitió D.G.I.I.; los de Unidades, quien figuraba como revisor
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

-- C.I.T.T.U. = Centro de Instrucción y Tiro Táctico. El nuevo nombre se replica donde se guardó el anterior.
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

-- Si alguna emisora no existe todavía en el catálogo, se crea (se reconocen por sigla)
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
