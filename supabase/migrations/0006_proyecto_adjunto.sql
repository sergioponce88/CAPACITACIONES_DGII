-- ════════════════════════════════════════════════════════════════════
-- 0006: Proyecto / Programa oficial adjunto (PDF o Word) en cada curso
-- Idempotente: se puede correr varias veces sin romper nada.
-- El archivo vive en Supabase Storage (bucket privado «proyectos-adjuntos», máx. 10 MB);
-- en cursos se guarda la ruta dentro del bucket y el nombre original para mostrarlo.
-- La descarga la entrega la app con un enlace firmado de corta duración.
-- ════════════════════════════════════════════════════════════════════

alter table cursos add column if not exists proyecto_archivo_url    text;
alter table cursos add column if not exists proyecto_archivo_nombre text;

comment on column cursos.proyecto_archivo_url    is 'Ruta del archivo en el bucket proyectos-adjuntos (ciclo/curso_id/archivo)';
comment on column cursos.proyecto_archivo_nombre is 'Nombre original del archivo adjunto (PDF o Word)';

-- Bucket privado, 10 MB por archivo. Sin políticas sobre storage.objects: solo el servidor (service_role) lo toca.
do $$ begin
  insert into storage.buckets (id, name, public, file_size_limit)
  values ('proyectos-adjuntos', 'proyectos-adjuntos', false, 10485760)
  on conflict (id) do update set public = false, file_size_limit = 10485760;
exception when undefined_column then
  insert into storage.buckets (id, name, public)
  values ('proyectos-adjuntos', 'proyectos-adjuntos', false)
  on conflict (id) do update set public = false;
end $$;

grant all on cursos to service_role;
