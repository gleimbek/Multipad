-- Multipad: almacenamiento privado de entregas Student/Teacher.
-- Ejecutar en Supabase SQL Editor del proyecto configurado en js/aula-cloud.js.

create table if not exists public.multipad_submissions (
  id uuid primary key default gen_random_uuid(),
  assignment_id text not null,
  assignment_title text not null,
  student_id text not null,
  student_name text not null,
  submitted_at timestamptz not null,
  file_name text not null,
  storage_path text not null unique,
  file_size bigint not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists multipad_submissions_assignment_date_idx
  on public.multipad_submissions (assignment_id, submitted_at desc);
create index if not exists multipad_submissions_date_idx
  on public.multipad_submissions (submitted_at desc);

alter table public.multipad_submissions enable row level security;
-- No se crean políticas para anon/authenticated: la lectura/escritura se hace
-- exclusivamente desde la Edge Function con SUPABASE_SERVICE_ROLE_KEY.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('multipad-submissions', 'multipad-submissions', false, 15728640, array['application/zip','application/x-zip-compressed'])
on conflict (id) do update set
  public = false,
  file_size_limit = 15728640,
  allowed_mime_types = array['application/zip','application/x-zip-compressed'];

revoke all on table public.multipad_submissions from anon, authenticated;
grant all on table public.multipad_submissions to service_role;
