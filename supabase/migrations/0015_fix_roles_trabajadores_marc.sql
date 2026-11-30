-- Migración 0015: Fase 2 — Rol de plataforma del personal de armadores/proveedores
-- Versión: 2026-11-30
--
-- Las cuentas de prueba de Marc se crearon con `usuarios.role = 'agencia'`, lo
-- que hacía que la UI las tratase como agencia. El rol global se deriva del
-- puesto de la membresía cuando el usuario **no pertenece a ninguna agencia**
-- (los equipos de IMA Club conservan su rol porque tienen una empresa `agencia`).

UPDATE public.usuarios u
SET role = CASE lower(m.puesto)
        WHEN 'capitán' THEN 'capitan'::public.user_role
        WHEN 'capitan' THEN 'capitan'::public.user_role
        WHEN 'marinero/azafata' THEN 'capitan'::public.user_role
        WHEN 'marinero' THEN 'capitan'::public.user_role
        WHEN 'azafata' THEN 'capitan'::public.user_role
        WHEN 'coordinador' THEN 'coordinador'::public.user_role
        WHEN 'coordinador de oficina' THEN 'coordinador'::public.user_role
        WHEN 'armador' THEN 'armador'::public.user_role
        WHEN 'mantenimiento/limpieza' THEN 'coordinador'::public.user_role
        WHEN 'comercial' THEN 'agencia'::public.user_role
        ELSE u.role
    END,
    updated_at = now()
FROM public.membresias m
WHERE m.usuario_id = u.id
  AND m.activo = true
  AND m.puesto IS NOT NULL
  AND lower(m.puesto) IN ('capitán', 'capitan', 'marinero/azafata', 'marinero', 'azafata', 'coordinador', 'coordinador de oficina', 'armador', 'mantenimiento/limpieza', 'comercial')
  AND u.role <> 'admin'
  AND NOT EXISTS (
      SELECT 1
      FROM public.membresias m2
      JOIN public.empresas e2 ON e2.id = m2.empresa_id
      WHERE m2.usuario_id = u.id
        AND m2.activo = true
        AND 'agencia' = ANY (COALESCE(e2.tipos, '{}'::text[]))
  );

NOTIFY pgrst, 'reload schema';
