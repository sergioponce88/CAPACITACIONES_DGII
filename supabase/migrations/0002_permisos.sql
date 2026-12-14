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
