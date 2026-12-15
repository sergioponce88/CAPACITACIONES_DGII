-- 0009 · Carreras plurianuales en el Plan Anual (idempotente: se puede correr varias veces)
-- La aplicación deduce los años desde `ciclo` + `fecha_fin`; estas columnas son un espejo (lo completa un disparador)
-- para consultas y reportes SQL: «¿qué carreras abarca el ciclo 2028?».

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

-- Completa los cursos ya cargados
update cursos set ciclo_fin = greatest(ciclo, coalesce(extract(year from fecha_fin)::int, ciclo)),
                  duracion_anios = greatest(ciclo, coalesce(extract(year from fecha_fin)::int, ciclo)) - ciclo + 1
 where ciclo_fin is null or duracion_anios is null;

create index if not exists cursos_ciclo_fin on cursos (ciclo, ciclo_fin);

grant all on cursos to service_role;
