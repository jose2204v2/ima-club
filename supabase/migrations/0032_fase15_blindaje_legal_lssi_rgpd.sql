-- 0032: Fase 15 — Blindaje legal LSSI-CE, RGPD/LOPDGDD, TRLGDCU art. 103.l y PSD2.
-- 1) Identidad fiscal y textos legales configurables de la plataforma.
alter table public.config_plataforma
  add column if not exists razon_social text default 'Boating Ibiza (Pendiente datos fiscales SL)',
  add column if not exists nif_cif text default 'Pendiente NIF/CIF',
  add column if not exists domicilio_fiscal text default 'Ibiza, Illes Balears, España',
  add column if not exists email_legal text default 'legal@boatingibiza.com',
  add column if not exists texto_aviso_legal text,
  add column if not exists texto_privacidad text,
  add column if not exists texto_cookies text,
  add column if not exists texto_condiciones_plataforma text;
comment on column public.config_plataforma.razon_social is 'Razón social del titular de la plataforma (LSSI-CE art. 10). Editable en /dashboard/admin.';
comment on column public.config_plataforma.nif_cif is 'NIF/CIF del titular de la plataforma (LSSI-CE art. 10).';
comment on column public.config_plataforma.domicilio_fiscal is 'Domicilio fiscal del titular de la plataforma (LSSI-CE art. 10).';
comment on column public.config_plataforma.email_legal is 'Email legal del titular de la plataforma (LSSI-CE art. 10 y ejercicio de derechos RGPD).';
comment on column public.config_plataforma.texto_aviso_legal is 'Texto adicional configurable del Aviso Legal público (/legal/aviso-legal).';
comment on column public.config_plataforma.texto_privacidad is 'Texto adicional configurable de la Política de Privacidad (/legal/privacidad).';
comment on column public.config_plataforma.texto_cookies is 'Texto adicional configurable de la Política de Cookies (/legal/cookies).';
comment on column public.config_plataforma.texto_condiciones_plataforma is 'Texto adicional configurable de las Condiciones Generales (/legal/condiciones).';
update public.config_plataforma
  set razon_social = coalesce(razon_social, 'Boating Ibiza (Pendiente datos fiscales SL)'),
      nif_cif = coalesce(nif_cif, 'Pendiente NIF/CIF'),
      domicilio_fiscal = coalesce(domicilio_fiscal, 'Ibiza, Illes Balears, España'),
      email_legal = coalesce(email_legal, 'legal@boatingibiza.com')
  where id = 1;

-- 2) Consentimiento RGPD auditable en el formulario público de captación.
alter table public.leads
  add column if not exists consentimiento_rgpd boolean not null default false,
  add column if not exists consentimiento_rgpd_at timestamptz;
comment on column public.leads.consentimiento_rgpd is 'True cuando el interesado marcó la casilla obligatoria de privacidad (RGPD/LOPDGDD) en /inquire/[agenciaId].';
comment on column public.leads.consentimiento_rgpd_at is 'Marca temporal del consentimiento RGPD registrado para el lead.';

-- 3) Aceptación auditable de condiciones en el portal del cliente (antes del pago).
alter table public.propuestas
  add column if not exists terminos_aceptados_at timestamptz,
  add column if not exists version_terminos text;
comment on column public.propuestas.terminos_aceptados_at is 'Momento en que el cliente aceptó las Condiciones de Contratación, la política de cancelación y la excepción del art. 103.l) TRLGDCU antes de pagar en /client/[id].';
comment on column public.propuestas.version_terminos is 'Versión/hash de los términos aceptados por el cliente (auditoría TRLGDCU/PSD2).';

notify pgrst, 'reload schema';
