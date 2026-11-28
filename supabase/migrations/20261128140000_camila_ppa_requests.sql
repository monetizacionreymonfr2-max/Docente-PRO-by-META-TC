-- Solicitudes especializadas de PPA: solo datos confirmados por el docente.
create table public.camila_ppa_requests (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references auth.users(id) on delete cascade,
  requisitos jsonb not null,
  estado text not null default 'pendiente' check (estado in ('pendiente','procesando','entregado','revision')),
  resultado text,
  observacion text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint camila_ppa_ficha check (
    jsonb_typeof(requisitos)='object'
    and requisitos ?& array['titulo','grado','seccion','matricula','diagnostico','duracion','proposito','contenidos','recursos','formato']
    and octet_length(requisitos::text) <= 65000
    and jsonb_typeof(requisitos->'titulo')='string' and length(trim(requisitos->>'titulo')) between 1 and 4000
    and jsonb_typeof(requisitos->'grado')='string' and length(trim(requisitos->>'grado')) between 1 and 4000
    and jsonb_typeof(requisitos->'seccion')='string' and length(trim(requisitos->>'seccion')) between 1 and 4000
    and jsonb_typeof(requisitos->'matricula')='string' and length(trim(requisitos->>'matricula')) between 1 and 4000
    and jsonb_typeof(requisitos->'diagnostico')='string' and length(trim(requisitos->>'diagnostico')) between 1 and 4000
    and jsonb_typeof(requisitos->'duracion')='string' and length(trim(requisitos->>'duracion')) between 1 and 4000
    and jsonb_typeof(requisitos->'proposito')='string' and length(trim(requisitos->>'proposito')) between 1 and 4000
    and jsonb_typeof(requisitos->'contenidos')='string' and length(trim(requisitos->>'contenidos')) between 1 and 4000
    and jsonb_typeof(requisitos->'recursos')='string' and length(trim(requisitos->>'recursos')) between 1 and 4000
    and jsonb_typeof(requisitos->'formato')='string' and length(trim(requisitos->>'formato')) between 1 and 4000
  ),
  constraint camila_ppa_entrega check ((estado='entregado' and resultado is not null and length(trim(resultado))>0) or (estado<>'entregado' and resultado is null))
);
create index camila_ppa_owner_idx on public.camila_ppa_requests(teacher_id,created_at desc);
create unique index camila_ppa_no_duplicate on public.camila_ppa_requests(teacher_id,md5(requisitos::text)) where estado in ('pendiente','procesando');
create index camila_ppa_queue_idx on public.camila_ppa_requests(estado,created_at);
alter table public.camila_ppa_requests enable row level security;
revoke all on public.camila_ppa_requests from public, anon, authenticated;
grant select on public.camila_ppa_requests to authenticated;
grant insert(teacher_id,requisitos) on public.camila_ppa_requests to authenticated;
grant all on public.camila_ppa_requests to service_role;
create policy camila_ppa_read_own on public.camila_ppa_requests for select to authenticated using (teacher_id=(select auth.uid()));
create policy camila_ppa_submit_own on public.camila_ppa_requests for insert to authenticated with check (
  teacher_id=(select auth.uid())
  and estado='pendiente' and resultado is null and observacion is null
  and (
    exists(select 1 from public.profiles p where p.id=(select auth.uid())::text and p.role='teacher' and p.is_active and p.access_level='pro' and p.plan_type in ('pro','plus') and p.expires_at>now()
    and not exists(select 1 from public.blacklist b where lower(b.email)=lower(p.email)))
    or (select private.is_docenty_admin())
  )
);
