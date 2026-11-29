-- Migración 0006: normalización de claves de `franjas_horarias`
-- Versión: 2026-11-28
-- Motivo: la semilla inicial guardó los caracteres especiales escapados
-- literalmente (`\u00f1`, `\u2013`) en lugar de `ñ` y `–`. Eso hacía que la clave
-- de "Full Day Mañana" no coincidiera con el slot real de la UI ni con el motor
-- de TBC (`public.reservar_tbc` casa por `franjas_horarias.clave`).
--
-- Idempotente: solo actúa sobre filas que aún contienen la secuencia `\u`.

UPDATE public.franjas_horarias
SET nombre = replace(replace(nombre, '\u00f1', 'ñ'), '\u2013', '–'),
    clave  = replace(replace(clave,  '\u00f1', 'ñ'), '\u2013', '–')
WHERE strpos(nombre, '\u') > 0
   OR strpos(clave, '\u') > 0;

COMMENT ON COLUMN public.franjas_horarias.clave IS
    'Clave exacta de la franja (coincide con disponibilidad.clave_franja y con el slot que envía la UI). Fuente de verdad de las horas para el motor de TBC.';

NOTIFY pgrst, 'reload schema';
