-- ═══════════════════════════════════════════════════════════════════
--  Dar de baja vehículos (sin borrarlos)
--  Ejecutar en Supabase → SQL Editor (Run as: postgres). Se puede ejecutar varias veces.
--  Un auto dado de baja deja de ofrecerse para reservar, cotizar y en la página pública,
--  pero conserva su historial de rentas y se puede reactivar desde la app.
-- ═══════════════════════════════════════════════════════════════════
alter table vehiculos add column if not exists activo      boolean not null default true;
alter table vehiculos add column if not exists baja_motivo text;
alter table vehiculos add column if not exists baja_fecha  timestamptz;
alter table vehiculos add column if not exists baja_por    text;

create or replace function public.vehiculos_publicos()
returns table (id uuid, modelo text, anio int, segmento text, transmision text, asientos int,
               tarifa_diaria numeric, foto_url text, disponible_hoy boolean)
language sql stable security definer set search_path = public as $$
  select v.id, v.modelo, v.anio, v.segmento, v.transmision, v.asientos, v.tarifa_diaria, v.foto_url,
         v.status = 'disponible'
  from vehiculos v where v.status <> 'taller' and v.activo order by v.tarifa_diaria nulls last, v.modelo
$$;
grant execute on function public.vehiculos_publicos() to anon, authenticated;
