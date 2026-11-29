-- Migración 0002: Crear las 14 tablas faltantes de v3 §4
-- Versión: 2026-11-27

-- 1. membresias (N:M usuario–empresa, base freelance)
CREATE TABLE public.membresias (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  usuario_id uuid NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
  empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE CASCADE,
  puesto text,
  permisos jsonb DEFAULT '{}'::jsonb,
  activo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (usuario_id, empresa_id)
);
ALTER TABLE public.membresias ENABLE ROW LEVEL SECURITY;

INSERT INTO public.membresias (usuario_id, empresa_id, puesto, activo)
SELECT u.id, u.empresa_id, u.role::text, true
FROM public.usuarios u
WHERE u.empresa_id IS NOT NULL
ON CONFLICT (usuario_id, empresa_id) DO NOTHING;

-- 2. documentos_trabajador
CREATE TABLE public.documentos_trabajador (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  membresia_id uuid REFERENCES public.membresias(id) ON DELETE CASCADE,
  usuario_id uuid REFERENCES public.usuarios(id) ON DELETE CASCADE,
  tipo text NOT NULL,
  archivo text,
  caduca_el date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.documentos_trabajador ENABLE ROW LEVEL SECURITY;

-- 3. dias_libres
CREATE TABLE public.dias_libres (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  usuario_id uuid NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
  empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE CASCADE,
  fecha_desde date NOT NULL,
  fecha_hasta date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.dias_libres ENABLE ROW LEVEL SECURITY;

-- 4. franjas_horarias
CREATE TABLE public.franjas_horarias (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  empresa_id uuid REFERENCES public.empresas(id) ON DELETE CASCADE,
  puerto text,
  nombre text NOT NULL,
  hora_inicio time NOT NULL,
  hora_fin time NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.franjas_horarias ENABLE ROW LEVEL SECURITY;

-- 5. config_armador
CREATE TABLE public.config_armador (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE CASCADE,
  pct_deposito numeric(5,2) NOT NULL DEFAULT 30.00,
  minutos_tbc integer NOT NULL DEFAULT 30,
  politica_cancelacion_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (empresa_id)
);
ALTER TABLE public.config_armador ENABLE ROW LEVEL SECURITY;

-- 6. acuerdos_agencia
CREATE TABLE public.acuerdos_agencia (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  armador_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE CASCADE,
  agencia_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE CASCADE,
  barcos uuid[],
  flota_completa boolean NOT NULL DEFAULT false,
  pct_comision numeric(5,2),
  base_comisionable text,
  conceptos_excluidos text[],
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.acuerdos_agencia ENABLE ROW LEVEL SECURITY;

-- 7. lineas_reserva
CREATE TABLE public.lineas_reserva (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  reserva_id uuid NOT NULL REFERENCES public.reservas(id) ON DELETE CASCADE,
  tipo text NOT NULL CHECK (tipo IN ('barco','extra','producto_agencia','tarifa_agencia','tasa_plataforma')),
  referencia_id uuid,
  empresa_cobradora_id uuid REFERENCES public.empresas(id),
  importe numeric(12,2) NOT NULL DEFAULT 0,
  pct_deposito numeric(5,2),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.lineas_reserva ENABLE ROW LEVEL SECURITY;

-- 8. reembolsos
CREATE TABLE public.reembolsos (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  pago_id uuid REFERENCES public.pagos(id) ON DELETE SET NULL,
  importe numeric(12,2) NOT NULL DEFAULT 0,
  motivo text,
  incluye_tasa boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.reembolsos ENABLE ROW LEVEL SECURITY;

-- 9. politicas_cancelacion
CREATE TABLE public.politicas_cancelacion (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE CASCADE,
  tramos jsonb DEFAULT '[]'::jsonb,
  causas_fuerza_mayor text[],
  texto_cliente text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.politicas_cancelacion ENABLE ROW LEVEL SECURITY;

-- 10. productos_agencia
CREATE TABLE public.productos_agencia (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  agencia_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE CASCADE,
  tipo text NOT NULL CHECK (tipo IN ('villa','pack','servicio')),
  nombre text NOT NULL,
  precio numeric(12,2) NOT NULL DEFAULT 0,
  componentes text[],
  visibilidad text NOT NULL DEFAULT 'solo_agencia',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.productos_agencia ENABLE ROW LEVEL SECURITY;

-- 11. asignaciones
CREATE TABLE public.asignaciones (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  reserva_id uuid NOT NULL REFERENCES public.reservas(id) ON DELETE CASCADE,
  usuario_id uuid NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
  puesto text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.asignaciones ENABLE ROW LEVEL SECURITY;

-- 12. cambios_operativos
CREATE TABLE public.cambios_operativos (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  reserva_id uuid REFERENCES public.reservas(id) ON DELETE CASCADE,
  descripcion text NOT NULL,
  solicitado_por uuid REFERENCES public.usuarios(id),
  aprobado_por uuid REFERENCES public.usuarios(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.cambios_operativos ENABLE ROW LEVEL SECURITY;

-- 13. metodos_cobro_trabajador
CREATE TABLE public.metodos_cobro_trabajador (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  usuario_id uuid NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
  tipo text NOT NULL,
  url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.metodos_cobro_trabajador ENABLE ROW LEVEL SECURITY;

-- 14. config_plataforma
CREATE TABLE public.config_plataforma (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  tasa_reserva numeric(10,2) NOT NULL DEFAULT 20.00,
  pct_comision_extras numeric(5,2),
  asume_stripe text DEFAULT 'default',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.config_plataforma ENABLE ROW LEVEL SECURITY;

-- Índices clave
CREATE INDEX IF NOT EXISTS idx_membresias_usuario ON public.membresias(usuario_id);
CREATE INDEX IF NOT EXISTS idx_membresias_empresa ON public.membresias(empresa_id);
CREATE INDEX IF NOT EXISTS idx_dias_libres_usuario ON public.dias_libres(usuario_id);
CREATE INDEX IF NOT EXISTS idx_franjas_empresa ON public.franjas_horarias(empresa_id);
CREATE INDEX IF NOT EXISTS idx_lineas_reserva_reserva ON public.lineas_reserva(reserva_id);
CREATE INDEX IF NOT EXISTS idx_reembolsos_pago ON public.reembolsos(pago_id);
CREATE INDEX IF NOT EXISTS idx_productos_agencia_agencia ON public.productos_agencia(agencia_id);
CREATE INDEX IF NOT EXISTS idx_asignaciones_reserva ON public.asignaciones(reserva_id);
CREATE INDEX IF NOT EXISTS idx_cambios_operativos_reserva ON public.cambios_operativos(reserva_id);
CREATE INDEX IF NOT EXISTS idx_metodos_cobro_usuario ON public.metodos_cobro_trabajador(usuario_id);