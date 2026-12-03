-- ============================================================================
-- Migración: Auditoría persistente de predicciones ML (PROY · apf3-g04-v2)
-- Cumple Condición 2 y Sección 4: trazabilidad de inferencias en base de datos
-- sin datos personales identificables (Ley N.° 29733).
-- ============================================================================

create table if not exists public.auditoria_predicciones_ml (
  id_auditoria uuid primary key default gen_random_uuid(),
  id_cita text not null,
  servicio text not null check (servicio in ('sauna', 'gimnasio')),
  sede text not null,
  entrada jsonb not null default '{}'::jsonb,
  prob_no_show numeric(6, 4) not null check (prob_no_show >= 0 and prob_no_show <= 1),
  umbral numeric(6, 4) not null check (umbral >= 0 and umbral <= 1),
  pred_no_show smallint not null check (pred_no_show in (0, 1)),
  nivel_riesgo text not null check (nivel_riesgo in ('alto', 'bajo')),
  segmento_cliente text not null default 'Sin segmentar',
  version_modelo text not null default 'apf3-g04-v2',
  modo_respaldo boolean not null default false,
  fecha_hora_prediccion timestamptz not null default now()
);

create index if not exists idx_auditoria_ml_fecha
  on public.auditoria_predicciones_ml (fecha_hora_prediccion desc);

create index if not exists idx_auditoria_ml_cita
  on public.auditoria_predicciones_ml (id_cita, version_modelo, fecha_hora_prediccion desc);

alter table public.auditoria_predicciones_ml enable row level security;

-- Lectura para personal operativo autenticado (administrador y recepcionista)
drop policy if exists "personal_lee_auditoria_ml" on public.auditoria_predicciones_ml;
create policy "personal_lee_auditoria_ml"
  on public.auditoria_predicciones_ml
  for select
  to authenticated
  using (true);

-- Inserción desde la aplicación cuando recepción o administración evalúan citas
drop policy if exists "personal_inserta_auditoria_ml" on public.auditoria_predicciones_ml;
create policy "personal_inserta_auditoria_ml"
  on public.auditoria_predicciones_ml
  for insert
  to authenticated
  with check (true);