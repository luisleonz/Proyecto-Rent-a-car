-- ═══════════════════════════════════════════════════════════════════
--  Conductores adicionales en las reservas
--  Ejecutar en Supabase → SQL Editor (Run as: postgres). Se puede ejecutar varias veces.
--  Lista de {nombre, licencia, licencia_vence, telefono, identificacion};
--  nombre, licencia y vigencia son obligatorios (lo revisa la app).
-- ═══════════════════════════════════════════════════════════════════
alter table reservas add column if not exists conductores_adicionales jsonb not null default '[]'::jsonb;
