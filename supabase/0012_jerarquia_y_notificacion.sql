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
-- Fecha límite que fija D.G.I.I. / la escuela al designar o notificar a la promoción
alter table cursos add column if not exists fecha_limite_notificacion date;
comment on column cursos.fecha_limite_notificacion is 'Fecha límite para que el personal designado se notifique (cursos obligatorios). Null = sin fecha límite.';

-- Constancia de notificación de cada efectivo designado
alter table inscripciones add column if not exists notificado_at  timestamptz;
alter table inscripciones add column if not exists notificado_via text;
comment on column inscripciones.notificado_at  is 'Fecha y hora exactas en que el efectivo confirmó su notificación obligatoria (Mis cursos)';
comment on column inscripciones.notificado_via is 'Canal de la notificación: MIS_CURSOS';

create index if not exists inscripciones_sin_notificar on inscripciones (curso_id) where notificado_at is null;

grant all on cursos, inscripciones to service_role;
