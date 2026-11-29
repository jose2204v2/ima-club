-- Migración 0002: Datos iniciales v3 — configuración, franjas horarias iniciales
-- Versión: 2026-11-28

-- 1. Config_plataforma iniciales
INSERT INTO public.config_plataforma (id, tasa_reserva, pct_comision_extras, quien_asume_stripe, created_at, updated_at)
VALUES (1, 20.00, 10.00, 'empresa', now(), now())
ON CONFLICT (id) DO NOTHING;

UPDATE public.config_plataforma
SET tasa_reserva = 20.00, pct_comision_extras = 10.00, quien_asume_stripe = 'empresa'
WHERE id = 1;

-- 2. Franjas horarias iniciales San Antonio (5)
INSERT INTO public.franjas_horarias (puerto, nombre, clave, hora_inicio, hora_fin) VALUES
  ('San Antonio', 'Morning',       '10:00-13:30 (Morning)',        '10:00', '13:30'),
  ('San Antonio', 'Afternoon',     '14:00-17:30 (Afternoon)',      '14:00', '17:30'),
  ('San Antonio', 'Sunset',        '18:00-21:30 (Sunset)',         '18:00', '21:30'),
  ('San Antonio', 'Full Day Mañana','10:00-17:00 (Full Day Mañana)','10:00', '17:00'),
  ('San Antonio', 'Full Day Tarde', '14:00-21:00 (Full Day Tarde)', '14:00', '21:00')
ON CONFLICT (clave) DO NOTHING;

-- 3. Ruta de 8 horas Ibiza ciudad → Formentera
INSERT INTO public.franjas_horarias (puerto, nombre, clave, hora_inicio, hora_fin)
VALUES ('Ibiza city','Formentera','Ibiza ciudad–Formentera 8h','08:00','16:00')
ON CONFLICT (clave) DO NOTHING;