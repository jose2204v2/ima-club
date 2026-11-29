-- Migración 0001: Renombrar tablas y columnas clave a español snake_case (v3 §4)
-- Versión: 2026-11-27

-- 1. Renombrar tablas
ALTER TABLE public.companies RENAME TO public.empresas;
ALTER TABLE public.users RENAME TO public.usuarios;
ALTER TABLE public.clients RENAME TO public.clientes;
ALTER TABLE public.leads RENAME TO public.leads;
ALTER TABLE public.boats RENAME TO public.barcos;
ALTER TABLE public.boat_access RENAME TO public.acceso_barcos;
ALTER TABLE public.availability RENAME TO public.disponibilidad;
ALTER TABLE public.proposals RENAME TO public.proposiciones;
ALTER TABLE public.reservations RENAME TO public.reservas;
ALTER TABLE public.conversations RENAME TO public.conversaciones;
ALTER TABLE public.messages RENAME TO public.mensajes;
ALTER TABLE public.passengers RENAME TO public.pasajeros;
ALTER TABLE public.contracts RENAME TO public.contratos;
ALTER TABLE public.payments RENAME TO public.pagos;
ALTER TABLE public.commissions RENAME TO public.comisiones;
ALTER TABLE public.services_extras RENAME TO public.extras_servicios;
ALTER TABLE public.tasks RENAME TO public.tareas;
ALTER TABLE public.incidents RENAME TO public.incidencias;
ALTER TABLE public.tips_closures RENAME TO public.propinias_cerradas;
ALTER TABLE public.tips RENAME TO public.propinas;
ALTER TABLE public.notifications RENAME TO public.notificaciones;
ALTER TABLE public.extras RENAME TO public.extras;
ALTER TABLE public.reservation_extras RENAME TO public.reservacion_extras;
ALTER TABLE public.seasons RENAME TO public.temporadas;
ALTER TABLE public.rates RENAME TO public.tarifas;
ALTER TABLE public.registro_auditoria RENAME TO public.registro_auditoria;

-- 2. Renombrar columnas clave a español snake_case
ALTER TABLE public.users RENAME COLUMN company_id TO empresa_id;
ALTER TABLE public.companies RENAME COLUMN id TO id;
ALTER TABLE public.boats RENAME COLUMN id TO id;
ALTER TABLE public.availability RENAME COLUMN id TO id;
ALTER TABLE public.proposals RENAME COLUMN id TO id;
ALTER TABLE public.reservations RENAME COLUMN id TO id;
ALTER TABLE public.conversations RENAME COLUMN id TO id;
ALTER TABLE public.messages RENAME COLUMN id TO id;
ALTER TABLE public.passengers RENAME COLUMN id TO id;
ALTER TABLE public.contracts RENAME COLUMN id TO id;
ALTER TABLE public.payments RENAME COLUMN id TO id;
ALTER TABLE public.commissions RENAME COLUMN id TO id;
ALTER TABLE public.services_extras RENAME COLUMN id TO id;
ALTER TABLE public.tasks RENAME COLUMN id TO id;
ALTER TABLE public.incidents RENAME COLUMN id TO id;
ALTER TABLE public.tips_closures RENAME COLUMN id TO id;
ALTER TABLE public.tips RENAME COLUMN id TO id;
ALTER TABLE public.notifications RENAME COLUMN id TO id;
ALTER TABLE public.extras RENAME COLUMN id TO id;
ALTER TABLE public.reservation_extras RENAME COLUMN id TO id;
ALTER TABLE public.seasons RENAME COLUMN id TO id;
ALTER TABLE public.rates RENAME COLUMN id TO id;
ALTER TABLE public.registro_auditoria RENAME COLUMN id TO id;
