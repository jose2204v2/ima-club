-- Migración persistente del idioma por perfil (Fase 12, v3 §8)
-- Añade la columna 'idioma' a la tabla 'public.usuarios' con restricción CHECK
ALTER TABLE public.usuarios ADD COLUMN IF NOT EXISTS idioma text NOT NULL DEFAULT 'es' CHECK (idioma IN ('es', 'en'));