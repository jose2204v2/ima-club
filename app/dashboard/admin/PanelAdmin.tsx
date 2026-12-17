'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  AlertTriangle,
  Banknote,
  Building2,
  CircleDollarSign,
  Scale,
  Clock,
  Handshake,
  LoaderCircle,
  Mail,
  Plus,
  ScrollText,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import {
  actualizarConfigPlataforma,
  actualizarDatosLegalesPlataforma,
  actualizarNivelAgenteEmpresa,
  crearAcuerdoGlobal,
  crearEmpresaPlataforma,
  crearUsuarioYMembresia,
} from '@/app/actions/admin';
import {
  BASES_COMISIONABLES,
  ETIQUETA_TIPO_EMPRESA,
  NIVELES_AGENTE,
  PERMISOS_EMPRESA,
  PUESTOS_EMPRESA,
  QUIEN_ASUME_STRIPE,
  TIPOS_EMPRESA,
  TIPOS_TASA_RESERVA,
  type NivelAgentePlataforma,
  type TipoEmpresaPlataforma,
} from '@/utils/admin';
import PageHeaderNautico from '../components/PageHeaderNautico';
import DepositosBrokerAdmin, { type DepositoBrokerAdmin } from './DepositosBrokerAdmin';

/** Datos que llegan del Server Component `/dashboard/admin`. */
export type MiembroAdmin = {
  membresiaId: string;
  usuarioId: string;
  nombre: string;
  email: string | null;
  puesto: string | null;
  activo: boolean;
};

export type EmpresaAdmin = {
  id: string;
  nombre: string;
  tipos: string[];
  /** THE TRIBE (0033/0034): `vip` = Joel/IMA Club; `simple` = agente de Marc. */
  nivelAgente: NivelAgentePlataforma;
  stripeConectado: boolean;
  razonSocial: string | null;
  cif: string | null;
  emailContacto: string | null;
  telefonoContacto: string | null;
  brandColor: string | null;
  tieneConfigArmador: boolean;
  tienePolitica: boolean;
  miembros: MiembroAdmin[];
};

export type AcuerdoAdmin = {
  id: string;
  armadorNombre: string;
  agenciaNombre: string;
  pctComision: number;
  baseComisionable: string;
  flotaCompleta: boolean;
};

export type ConfigAdmin = {
  tasaReserva: number;
  pctComisionExtras: number;
  quienAsumeStripe: string;
  /** `fijo` (importe en €) o `porcentaje` (sobre precio del barco + margen). */
  tipoTasaReserva: string;
  pctTasaReserva: number;
  /** THE TRIBE 0036: false = cobro 100% al armador (Marc); true = exigir Stripe de agencia. */
  exigirStripeAgencia?: boolean;
  /** Migración 0043: true = cobro en la cuenta maestra de la plataforma (sin Connect). */
  stripeCobroDirecto?: boolean;
  razonSocial?: string;
  nifCif?: string;
  domicilioFiscal?: string;
  emailLegal?: string;
  textoAvisoLegal?: string;
  textoPrivacidad?: string;
  textoCookies?: string;
  textoCondiciones?: string;
};

/** Fila de `public.registro_auditoria` (datos anteriores vs nuevos). */
export type AuditorioAdmin = {
  id: number;
  tablaAfectada: string;
  operacion: string;
  datosAnteriores: Record<string, unknown> | null;
  datosNuevos: Record<string, unknown> | null;
  usuarioId: string | null;
  usuarioNombre: string | null;
  usuarioEmail: string | null;
  fecha: string | null;
};

/** Evento ejecutado por el motor ARM (`automatizaciones_log`). */
export type EventoArm = {
  id: string;
  tipoEvento: string;
  entidadTipo: string;
  entidadId: string;
  destinatarioEmail: string | null;
  estado: string;
  ejecutadoEl: string;
  detalle: Record<string, unknown>;
};

type Pestana =
  | 'empresas'
  | 'usuarios'
  | 'parametros'
  | 'depositos'
  | 'automatizaciones'
  | 'auditoria';

const ETIQUETA_EVENTO_ARM: Record<string, string> = {
  salida_sin_capitan_48h: 'Salida sin capitán (48 h)',
  documento_30d: 'Documento a 30 días',
  documento_7d: 'Documento a 7 días',
  documento_vencido: 'Documento vencido',
  tbc_por_expirar: 'TBC a punto de expirar',
  recordatorio_pre_charter_24h: 'Recordatorio pre-charter 24 h',
  seguimiento_post_charter_24h: 'Seguimiento post-charter 24 h',
  incidencia_abierta: 'Incidencia abierta',
  incidencia_resuelta: 'Incidencia resuelta',
};

/** Fecha/hora determinista (Europe/Madrid) sin depender del ICU del navegador. */
function formatearFechaHoraArm(iso: string): string {
  const fecha = new Date(iso);
  if (Number.isNaN(fecha.getTime())) return iso;

  const partes = new Intl.DateTimeFormat('es-ES', {
    timeZone: 'Europe/Madrid',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(fecha);

  const valor = (tipo: Intl.DateTimeFormatPartTypes) =>
    partes.find((parte) => parte.type === tipo)?.value ?? '';

  return `${valor('day')}/${valor('month')}/${valor('year')} ${valor('hour')}:${valor('minute')}`;
}

/** Resumen legible del `detalle` jsonb de un evento ARM. */
const valorLegible = (valor: unknown): string => {
  if (valor === null || valor === undefined) return '—';
  if (valor instanceof Date) return valor.toISOString();
  if (typeof valor === 'object') return JSON.stringify(valor);
  return String(valor);
};

const esRegistroAuditoria = (valor: unknown): valor is Record<string, unknown> =>
  Boolean(valor && typeof valor === 'object' && !Array.isArray(valor));

/** Cambios campo a campo entre `datos_anteriores` y `datos_nuevos`. */
function cambiosAuditoria(registro: AuditorioAdmin): { campo: string; antes: string; nuevo: string }[] {
  const antes = esRegistroAuditoria(registro.datosAnteriores) ? registro.datosAnteriores : {};
  const nuevo = esRegistroAuditoria(registro.datosNuevos) ? registro.datosNuevos : {};
  const campos = Array.from(new Set([...Object.keys(antes), ...Object.keys(nuevo)])).sort();
  return campos
    .map((campo) => ({ campo, antes: valorLegible(antes[campo]), nuevo: valorLegible(nuevo[campo]) }))
    .filter((cambio) => cambio.antes !== cambio.nuevo);
}

function etiquetaOperacion(operacion: string): string {
  const normalizada = operacion.toLowerCase();
  if (normalizada === 'insert') return 'Alta';
  if (normalizada === 'update') return 'Cambio';
  if (normalizada === 'delete') return 'Borrado';
  return operacion;
}

function resumenEventoArm(evento: EventoArm): string {
  const texto = (clave: string) => {
    const valor = evento.detalle[clave];
    return typeof valor === 'string' && valor.trim() !== '' ? valor.trim() : null;
  };

  const fecha = texto('fecha');
  const fechaLegible = fecha ? fecha.split('-').reverse().join('/') : null;

  const partes = [
    texto('barco'),
    fechaLegible,
    texto('clave_franja'),
    texto('tipo_documento'),
    texto('trabajador'),
  ].filter(Boolean);

  return partes.length > 0 ? partes.join(' · ') : evento.entidadId.slice(0, 8);
}

const INPUT =
  'w-full rounded-xl border border-slate-900/10 bg-white px-3 py-2 text-sm text-lux-ink outline-none transition-colors placeholder:text-slate-400 focus:border-lux-sea focus:ring-2 focus:ring-lux-turquoise/20';
const LABEL = 'mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-500';
const BOTON_PRIMARIO =
  'inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-lux-sea to-lux-turquoise px-4 py-2.5 text-sm font-semibold text-white shadow-[var(--shadow-glow-sea)] transition-all hover:-translate-y-0.5 disabled:opacity-50';

export default function PanelAdmin({
  empresas,
  acuerdos,
  config,
  eventos,
  auditoria = [],
  depositos = [],
}: {
  empresas: EmpresaAdmin[];
  acuerdos: AcuerdoAdmin[];
  config: ConfigAdmin;
  eventos: EventoArm[];
  auditoria?: AuditorioAdmin[];
  /** Brief v1.0 (0044): depósitos declarados por brokers pendientes de verificar. */
  depositos?: DepositoBrokerAdmin[];
}) {
  const router = useRouter();
  const [pestana, setPestana] = useState<Pestana>('empresas');
  const [filtroTabla, setFiltroTabla] = useState('');
  const [filtroOperacion, setFiltroOperacion] = useState('');
  const [filtroUsuario, setFiltroUsuario] = useState('');
  const [registroExpandido, setRegistroExpandido] = useState<number | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [guardandoNivel, setGuardandoNivel] = useState<string | null>(null);

  // Formulario de empresa
  const [nombre, setNombre] = useState('');
  const [tipos, setTipos] = useState<TipoEmpresaPlataforma[]>(['agencia']);
  const [nivelAgente, setNivelAgente] = useState<NivelAgentePlataforma>('simple');
  const [razonSocial, setRazonSocial] = useState('');
  const [cif, setCif] = useState('');
  const [emailContacto, setEmailContacto] = useState('');
  const [telefonoContacto, setTelefonoContacto] = useState('');
  const [brandColor, setBrandColor] = useState('#0284C7');
  const [pctDeposito, setPctDeposito] = useState('30');
  const [minutosTbc, setMinutosTbc] = useState('60');

  // Formulario de usuario
  const [usuarioEmail, setUsuarioEmail] = useState('');
  const [usuarioPassword, setUsuarioPassword] = useState('');
  const [usuarioNombre, setUsuarioNombre] = useState('');
  const [usuarioApellidos, setUsuarioApellidos] = useState('');
  const [usuarioEmpresa, setUsuarioEmpresa] = useState('');
  const [usuarioPuesto, setUsuarioPuesto] = useState<string>(PUESTOS_EMPRESA[0]);
  const [usuarioRol, setUsuarioRol] = useState('');
  const [permisos, setPermisos] = useState<Record<string, boolean>>({
    ver_comisiones: true,
    crear_productos: false,
    asignar_trabajadores: true,
  });

  // Parámetros de plataforma
  const [tipoTasa, setTipoTasa] = useState<string>(config.tipoTasaReserva);
  const [tasaReserva, setTasaReserva] = useState(String(config.tasaReserva));
  const [pctTasa, setPctTasa] = useState(String(config.pctTasaReserva));
  const [pctExtras, setPctExtras] = useState(String(config.pctComisionExtras));
  const [quienAsume, setQuienAsume] = useState(config.quienAsumeStripe);
  const [exigirStripeAgencia, setExigirStripeAgencia] = useState(
    config.exigirStripeAgencia ?? false
  );
  // Migración 0043: modo «cobro directo» en la cuenta maestra de la plataforma.
  const [stripeCobroDirecto, setStripeCobroDirecto] = useState(
    config.stripeCobroDirecto ?? false
  );
  const [legal, setLegal] = useState({
    razonSocial: config.razonSocial ?? '',
    nifCif: config.nifCif ?? '',
    domicilioFiscal: config.domicilioFiscal ?? '',
    emailLegal: config.emailLegal ?? '',
    textoAvisoLegal: config.textoAvisoLegal ?? '',
    textoPrivacidad: config.textoPrivacidad ?? '',
    textoCookies: config.textoCookies ?? '',
    textoCondiciones: config.textoCondiciones ?? '',
  });

  // Acuerdo armador ↔ agencia
  const [armadorId, setArmadorId] = useState('');
  const [agenciaId, setAgenciaId] = useState('');
  const [flotaCompleta, setFlotaCompleta] = useState(true);
  const [pctComision, setPctComision] = useState('20');
  const [baseComisionable, setBaseComisionable] = useState<string>('solo_barco');

  const armadores = useMemo(() => empresas.filter((e) => e.tipos.includes('armador')), [empresas]);
  const agencias = useMemo(() => empresas.filter((e) => e.tipos.includes('agencia')), [empresas]);

  /**
   * Previsualización en vivo de la tasa de plataforma con el ejemplo de v3 §6.3
   * (barco de 1.000 € + 50 € de margen de agencia).
   */
  const tasaEjemplo = useMemo(() => {
    const pct = Number(pctTasa) || 0;
    const valor = tipoTasa === 'porcentaje' ? (1050 * pct) / 100 : Number(tasaReserva) || 0;
    return (Math.round(valor * 100) / 100).toFixed(2).replace('.', ',');
  }, [tipoTasa, pctTasa, tasaReserva]);

  const alternarTipo = (tipo: TipoEmpresaPlataforma) => {
    setTipos((previo) =>
      previo.includes(tipo) ? previo.filter((valor) => valor !== tipo) : [...previo, tipo]
    );
  };

  const handleEmpresa = async (evento: React.FormEvent) => {
    evento.preventDefault();
    setGuardando(true);

    const resultado = await crearEmpresaPlataforma({
      nombre,
      tipos,
      nivelAgente,
      razonSocial,
      cif,
      emailContacto,
      telefonoContacto,
      brandColor,
      pctDeposito: Number(pctDeposito),
      minutosTbc: Number(minutosTbc),
    });

    setGuardando(false);

    if (!resultado.ok) {
      toast.error(resultado.error);
      return;
    }

    toast.success('Empresa creada', {
      description: 'Configuración, Stripe Connect y política de cancelación listos.',
    });
    setNombre('');
    setRazonSocial('');
    setCif('');
    setEmailContacto('');
    setTelefonoContacto('');
    setTipos(['agencia']);
    setNivelAgente('simple');
    router.refresh();
  };

  /** THE TRIBE: promueve/degrada una agencia entre VIP y simple sin SQL. */
  const handleNivelAgente = async (empresa: EmpresaAdmin, nivel: NivelAgentePlataforma) => {
    if (empresa.nivelAgente === nivel) return;
    setGuardandoNivel(empresa.id);
    const resultado = await actualizarNivelAgenteEmpresa({ empresaId: empresa.id, nivelAgente: nivel });
    setGuardandoNivel(null);

    if (!resultado.ok) {
      toast.error(resultado.error);
      return;
    }

    toast.success(
      nivel === 'vip'
        ? `${empresa.nombre} ahora es agente VIP (acceso completo).`
        : `${empresa.nombre} ahora es agente simple (menú esencial).`
    );
    router.refresh();
  };

  const handleUsuario = async (evento: React.FormEvent) => {
    evento.preventDefault();
    setGuardando(true);

    const resultado = await crearUsuarioYMembresia({
      email: usuarioEmail,
      password: usuarioPassword,
      nombre: usuarioNombre,
      apellidos: usuarioApellidos,
      empresaId: usuarioEmpresa,
      puesto: usuarioPuesto as (typeof PUESTOS_EMPRESA)[number],
      permisos,
      rol: usuarioRol,
    });

    setGuardando(false);

    if (!resultado.ok) {
      toast.error(resultado.error);
      return;
    }

    toast.success(resultado.data.creado ? 'Usuario creado y vinculado' : 'Membresía añadida', {
      description: 'El usuario puede iniciar sesión con la contraseña indicada.',
    });
    setUsuarioEmail('');
    setUsuarioPassword('');
    setUsuarioNombre('');
    setUsuarioApellidos('');
    router.refresh();
  };

  const handleConfig = async (evento: React.FormEvent) => {
    evento.preventDefault();
    setGuardando(true);

    const resultado = await actualizarConfigPlataforma({
      tasaReserva: Number(tasaReserva),
      pctComisionExtras: Number(pctExtras),
      quienAsumeStripe: quienAsume as (typeof QUIEN_ASUME_STRIPE)[number]['valor'],
      tipoTasaReserva: tipoTasa as (typeof TIPOS_TASA_RESERVA)[number]['valor'],
      pctTasaReserva: Number(pctTasa),
      exigirStripeAgencia,
      stripeCobroDirecto,
    });

    setGuardando(false);

    if (!resultado.ok) {
      toast.error(resultado.error);
      return;
    }

    toast.success('Parámetros actualizados');
    router.refresh();
  };

  const handleLegal = async (evento: React.FormEvent) => {
    evento.preventDefault();
    setGuardando(true);
    const resultado = await actualizarDatosLegalesPlataforma(legal);
    setGuardando(false);
    if (!resultado.ok) {
      toast.error(resultado.error);
      return;
    }
    toast.success('Datos legales actualizados', {
      description: 'Las páginas /legal/* ya muestran la nueva identidad y textos.',
    });
    router.refresh();
  };

  const handleAcuerdo = async (evento: React.FormEvent) => {
    evento.preventDefault();
    setGuardando(true);

    const resultado = await crearAcuerdoGlobal({
      armadorId,
      agenciaId,
      flotaCompleta,
      pctComision: Number(pctComision),
      baseComisionable: baseComisionable as (typeof BASES_COMISIONABLES)[number]['valor'],
    });

    setGuardando(false);

    if (!resultado.ok) {
      toast.error(resultado.error);
      return;
    }

    toast.success(resultado.data.actualizado ? 'Acuerdo actualizado' : 'Acuerdo creado');
    router.refresh();
  };

  const pestanas: { id: Pestana; label: string; icon: typeof Building2 }[] = [
    { id: 'empresas', label: 'Empresas', icon: Building2 },
    { id: 'usuarios', label: 'Usuarios y accesos', icon: Users },
    { id: 'parametros', label: 'Parámetros y acuerdos', icon: CircleDollarSign },
    { id: 'depositos', label: 'Depósitos broker', icon: Banknote },
    { id: 'automatizaciones', label: 'Automatizaciones ARM', icon: Sparkles },
    { id: 'auditoria', label: 'Auditoría', icon: ScrollText },
  ];

  const tablasAuditoria = useMemo(
    () => Array.from(new Set(auditoria.map((registro) => registro.tablaAfectada))).sort(),
    [auditoria]
  );
  const operacionesAuditoria = useMemo(
    () => Array.from(new Set(auditoria.map((registro) => registro.operacion))).sort(),
    [auditoria]
  );
  const auditoriaFiltrada = useMemo(() => {
    const texto = filtroUsuario.trim().toLowerCase();
    return auditoria.filter((registro) => {
      if (filtroTabla && registro.tablaAfectada !== filtroTabla) return false;
      if (filtroOperacion && registro.operacion !== filtroOperacion) return false;
      if (!texto) return true;
      const usuario = `${registro.usuarioNombre ?? ''} ${registro.usuarioEmail ?? ''} ${registro.usuarioId ?? ''}`.toLowerCase();
      return usuario.includes(texto);
    });
  }, [auditoria, filtroOperacion, filtroTabla, filtroUsuario]);

  return (
    <div className="space-y-6">
      <PageHeaderNautico
        eyebrow="Administración de plataforma"
        titulo="Panel Admin"
        subtitulo="Alta de empresas, usuarios y acuerdos, y parámetros globales — todo desde la UI."
        icono={ShieldCheck}
        compacto
      />

      {/* Pestañas */}
      <div data-seccion-tour="pestanas-admin" className="flex flex-wrap gap-2">
        {pestanas.map((item) => {
          const Icono = item.icon;
          const activa = pestana === item.id;
          return (
            <button
              key={item.id}
              type="button"
              data-tour-tab={`admin-${item.id}`}
              onClick={() => setPestana(item.id)}
              className={`inline-flex min-h-11 items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold transition-all ${
                activa
                  ? 'border-lux-sea/30 bg-white text-lux-sea shadow-[var(--shadow-card)]'
                  : 'border-slate-900/8 bg-white/60 text-slate-600 hover:border-lux-sea/30 hover:text-lux-ink'
              }`}
            >
              <Icono size={16} /> {item.label}
            </button>
          );
        })}
      </div>

      {pestana === 'empresas' && (
        <div className="grid gap-4 xl:grid-cols-[1.5fr_1fr]">
          <section className="card-luxury min-w-0 overflow-x-clip">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-900/8 p-5">
              <div className="min-w-0">
                <h2 className="font-display text-xl font-semibold text-lux-ink">Empresas</h2>
                <p className="mt-1 text-xs text-slate-500">
                  {empresas.length} empresa(s) · agencias, armadores y proveedores.
                </p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left align-middle">
                <thead>
                  <tr className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                    <th className="px-3 py-2.5 font-semibold">Empresa</th>
                    <th className="px-3 py-2.5 font-semibold">Tipos</th>
                    <th className="px-3 py-2.5 font-semibold">Stripe</th>
                    <th className="px-3 py-2.5 font-semibold">Miembros</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-900/6">
                  {empresas.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-8 text-center text-sm text-slate-500">
                        Aún no hay empresas. Crea la primera con el formulario.
                      </td>
                    </tr>
                  ) : (
                    empresas.map((empresa) => (
                      <tr key={empresa.id} className="align-top transition-colors hover:bg-slate-50">
                        <td className="px-3 py-2.5">
                          <p className="text-sm font-semibold text-lux-ink">{empresa.nombre}</p>
                          <p className="text-[11px] text-slate-500">
                            {empresa.cif ?? 'Sin CIF'} · {empresa.emailContacto ?? 'Sin email'}
                          </p>
                          <p className="mt-1 text-[11px] text-slate-500">
                            {empresa.tieneConfigArmador ? 'Config. armador ✓' : 'Sin config. armador'}{' '}
                            · {empresa.tienePolitica ? 'Política ✓' : 'Sin política'}
                          </p>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex flex-wrap gap-1">
                            {empresa.tipos.length === 0 ? (
                              <span className="text-[11px] text-slate-500">—</span>
                            ) : (
                              empresa.tipos.map((tipo) => (
                                <span
                                  key={tipo}
                                  className="rounded-full border border-slate-900/10 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-600"
                                >
                                  {ETIQUETA_TIPO_EMPRESA[tipo as TipoEmpresaPlataforma] ?? tipo}
                                </span>
                              ))
                            )}
                          </div>
                          {empresa.tipos.includes('agencia') && (
                            <div className="mt-1.5" data-seccion-tour="nivel-agente-admin">
                              <span
                                className={`lux-pill ${
                                  empresa.nivelAgente === 'vip'
                                    ? 'border-lux-champagne/40 bg-lux-champagne/10 text-lux-champagne'
                                    : 'border-slate-900/10 bg-slate-50 text-slate-600'
                                }`}
                              >
                                {empresa.nivelAgente === 'vip' ? 'Agente VIP' : 'Agente simple'}
                              </span>
                              <select
                                value={empresa.nivelAgente}
                                disabled={guardandoNivel === empresa.id}
                                onChange={(e) => void handleNivelAgente(empresa, e.target.value as NivelAgentePlataforma)}
                                aria-label={`Nivel de agente de ${empresa.nombre}`}
                                className="mt-1 block w-full rounded-lg border border-slate-900/10 bg-white px-2 py-1 text-[11px] text-lux-ink outline-none focus:border-lux-sea disabled:opacity-50"
                              >
                                {NIVELES_AGENTE.map((nivel) => (
                                  <option key={nivel.valor} value={nivel.valor}>
                                    {nivel.etiqueta}
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5">
                          <span
                            className={`lux-pill ${
                              empresa.stripeConectado
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                : 'border-amber-200 bg-amber-50 text-amber-800'
                            }`}
                          >
                            {empresa.stripeConectado ? 'Conectado' : 'Pendiente'}
                          </span>
                        </td>
                        <td className="px-3 py-2.5">
                          <p className="text-xs font-semibold text-lux-ink">
                            {empresa.miembros.length} miembro(s)
                          </p>
                          <p className="mt-1 text-[11px] text-slate-500">
                            {empresa.miembros.length === 0
                              ? 'Sin accesos todavía'
                              : empresa.miembros
                                  .map((m) => `${m.nombre}${m.puesto ? ` (${m.puesto})` : ''}`)
                                  .join(' · ')}
                          </p>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <form data-seccion-tour="empresas-admin" onSubmit={handleEmpresa} className="card-luxury space-y-3 p-5">
            <h2 className="flex items-center gap-2 font-display text-xl font-semibold text-lux-ink">
              <Plus size={18} className="text-lux-sea" /> Nueva empresa
            </h2>

            <div>
              <label className={LABEL} htmlFor="empresa-nombre">Nombre</label>
              <input
                id="empresa-nombre"
                required
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
                className={INPUT}
                placeholder="Ej. IMA Club"
              />
            </div>

            <div>
              <span className={LABEL}>Tipos</span>
              <div className="flex flex-wrap gap-2">
                {TIPOS_EMPRESA.map((tipo) => (
                  <label
                    key={tipo}
                    className={`inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                      tipos.includes(tipo)
                        ? 'border-lux-sea/40 bg-lux-turquoise/10 text-lux-sea'
                        : 'border-slate-900/10 bg-white text-slate-600'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={tipos.includes(tipo)}
                      onChange={() => alternarTipo(tipo)}
                      className="h-4 w-4 accent-sky-600"
                    />
                    {ETIQUETA_TIPO_EMPRESA[tipo]}
                  </label>
                ))}
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className={LABEL} htmlFor="empresa-cif">CIF</label>
                <input
                  id="empresa-cif"
                  value={cif}
                  onChange={(e) => setCif(e.target.value)}
                  className={INPUT}
                />
              </div>
              <div>
                <label className={LABEL} htmlFor="empresa-color">Color de marca</label>
                <input
                  id="empresa-color"
                  type="color"
                  value={brandColor}
                  onChange={(e) => setBrandColor(e.target.value)}
                  className="h-11 w-full cursor-pointer rounded-xl border border-slate-900/10 bg-white p-1"
                />
              </div>
            </div>

            <div>
              <label className={LABEL} htmlFor="empresa-razon">Razón social</label>
              <input
                id="empresa-razon"
                value={razonSocial}
                onChange={(e) => setRazonSocial(e.target.value)}
                className={INPUT}
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className={LABEL} htmlFor="empresa-email">Email de contacto</label>
                <input
                  id="empresa-email"
                  type="email"
                  value={emailContacto}
                  onChange={(e) => setEmailContacto(e.target.value)}
                  className={INPUT}
                  placeholder="hola@empresa.com"
                />
              </div>
              <div>
                <label className={LABEL} htmlFor="empresa-tel">Teléfono</label>
                <input
                  id="empresa-tel"
                  value={telefonoContacto}
                  onChange={(e) => setTelefonoContacto(e.target.value)}
                  className={INPUT}
                  placeholder="+34 600 000 000"
                />
              </div>
            </div>

            {tipos.includes('agencia') && (
              <div>
                <label className={LABEL} htmlFor="empresa-nivel-agente">Nivel de agente (THE TRIBE)</label>
                <select
                  id="empresa-nivel-agente"
                  value={nivelAgente}
                  onChange={(e) => setNivelAgente(e.target.value as NivelAgentePlataforma)}
                  className={INPUT}
                >
                  {NIVELES_AGENTE.map((nivel) => (
                    <option key={nivel.valor} value={nivel.valor}>
                      {nivel.etiqueta}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[11px] text-slate-500">
                  VIP = acceso completo (Joel / IMA Club). Simple = menú esencial para agentes externos creados por Marc.
                </p>
              </div>
            )}

            {tipos.includes('armador') && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className={LABEL} htmlFor="empresa-deposito">% depósito armador</label>
                  <input
                    id="empresa-deposito"
                    type="number"
                    min={0}
                    max={100}
                    value={pctDeposito}
                    onChange={(e) => setPctDeposito(e.target.value)}
                    className={INPUT}
                  />
                </div>
                <div>
                  <label className={LABEL} htmlFor="empresa-tbc">Minutos de TBC</label>
                  <input
                    id="empresa-tbc"
                    type="number"
                    min={5}
                    max={1440}
                    value={minutosTbc}
                    onChange={(e) => setMinutosTbc(e.target.value)}
                    className={INPUT}
                  />
                </div>
              </div>
            )}

            <button type="submit" disabled={guardando} className={`${BOTON_PRIMARIO} w-full`}>
              {guardando ? <LoaderCircle size={16} className="animate-spin" /> : <Plus size={16} />}
              Crear empresa
            </button>
            <p className="text-[11px] text-slate-500">
              Se crea también la política de cancelación inicial y, si es armador, su configuración
              de depósito y TBC. El onboarding de Stripe se completa en Configuración.
            </p>
          </form>
        </div>
      )}

      {pestana === 'usuarios' && (
        <div className="grid gap-4 xl:grid-cols-[1fr_1.2fr]">
          <form onSubmit={handleUsuario} className="card-luxury space-y-3 p-5">
            <h2 className="flex items-center gap-2 font-display text-xl font-semibold text-lux-ink">
              <Users size={18} className="text-lux-sea" /> Usuario y membresía
            </h2>
            <p className="text-[11px] text-slate-500">
              Si el email ya existe se reutiliza el usuario y solo se añade el acceso a la empresa.
            </p>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className={LABEL} htmlFor="usuario-nombre">Nombre</label>
                <input
                  id="usuario-nombre"
                  required
                  value={usuarioNombre}
                  onChange={(e) => setUsuarioNombre(e.target.value)}
                  className={INPUT}
                />
              </div>
              <div>
                <label className={LABEL} htmlFor="usuario-apellidos">Apellidos</label>
                <input
                  id="usuario-apellidos"
                  value={usuarioApellidos}
                  onChange={(e) => setUsuarioApellidos(e.target.value)}
                  className={INPUT}
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className={LABEL} htmlFor="usuario-email">Email</label>
                <input
                  id="usuario-email"
                  type="email"
                  required
                  value={usuarioEmail}
                  onChange={(e) => setUsuarioEmail(e.target.value)}
                  className={INPUT}
                  placeholder="persona@empresa.com"
                />
              </div>
              <div>
                <label className={LABEL} htmlFor="usuario-password">Contraseña temporal</label>
                <input
                  id="usuario-password"
                  type="text"
                  required
                  minLength={8}
                  value={usuarioPassword}
                  onChange={(e) => setUsuarioPassword(e.target.value)}
                  className={INPUT}
                  placeholder="Mínimo 8 caracteres"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className={LABEL} htmlFor="usuario-empresa">Empresa</label>
                <select
                  id="usuario-empresa"
                  required
                  value={usuarioEmpresa}
                  onChange={(e) => setUsuarioEmpresa(e.target.value)}
                  className={INPUT}
                >
                  <option value="">Elige empresa</option>
                  {empresas.map((empresa) => (
                    <option key={empresa.id} value={empresa.id}>
                      {empresa.nombre}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={LABEL} htmlFor="usuario-puesto">Puesto</label>
                <select
                  id="usuario-puesto"
                  value={usuarioPuesto}
                  onChange={(e) => setUsuarioPuesto(e.target.value)}
                  className={INPUT}
                >
                  {PUESTOS_EMPRESA.map((puesto) => (
                    <option key={puesto} value={puesto}>
                      {puesto}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className={LABEL} htmlFor="usuario-rol">Rol de plataforma</label>
              <select
                id="usuario-rol"
                value={usuarioRol}
                onChange={(e) => setUsuarioRol(e.target.value)}
                className={INPUT}
              >
                <option value="">Automático según el puesto</option>
                <option value="agencia">Agencia</option>
                <option value="armador">Armador</option>
                <option value="coordinador">Coordinador</option>
                <option value="capitan">Capitán / tripulación</option>
                <option value="cliente">Cliente</option>
                <option value="admin">Administrador de plataforma</option>
              </select>
            </div>

            <div>
              <span className={LABEL}>Permisos activables</span>
              <div className="space-y-2">
                {PERMISOS_EMPRESA.map((permiso) => (
                  <label
                    key={permiso.clave}
                    className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-slate-900/10 bg-white px-3 py-2 text-xs font-medium text-slate-600"
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(permisos[permiso.clave])}
                      onChange={(e) =>
                        setPermisos((previo) => ({ ...previo, [permiso.clave]: e.target.checked }))
                      }
                      className="h-4 w-4 accent-sky-600"
                    />
                    {permiso.etiqueta}
                  </label>
                ))}
              </div>
            </div>

            <button type="submit" disabled={guardando} className={`${BOTON_PRIMARIO} w-full`}>
              {guardando ? <LoaderCircle size={16} className="animate-spin" /> : <Users size={16} />}
              Crear usuario y vincular
            </button>
          </form>

          <section className="card-luxury min-w-0 overflow-x-clip">
            <div className="border-b border-slate-900/8 p-5">
              <h2 className="font-display text-xl font-semibold text-lux-ink">Accesos por empresa</h2>
              <p className="mt-1 text-xs text-slate-500">
                {empresas.reduce((total, empresa) => total + empresa.miembros.length, 0)}{' '}
                membresía(s) en {empresas.length} empresa(s).
              </p>
            </div>
            <div className="max-h-[520px] overflow-y-auto">
              {empresas.map((empresa) => (
                <div key={empresa.id} className="border-b border-slate-900/6 p-4">
                  <p className="text-sm font-semibold text-lux-ink">{empresa.nombre}</p>
                  {empresa.miembros.length === 0 ? (
                    <p className="mt-1 text-[11px] text-slate-500">Sin accesos todavía.</p>
                  ) : (
                    <ul className="mt-2 space-y-1">
                      {empresa.miembros.map((miembro) => (
                        <li
                          key={miembro.membresiaId}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2"
                        >
                          <span className="text-xs text-slate-700">
                            {miembro.nombre}
                            {miembro.email ? (
                              <span className="text-slate-400"> · <span className="cell-truncate align-baseline">{miembro.email}</span></span>
                            ) : null}
                          </span>
                          <span className="flex items-center gap-1">
                            <span className="rounded-full border border-slate-900/10 bg-white px-2 py-0.5 text-[10px] font-semibold uppercase text-slate-500">
                              {miembro.puesto ?? 'sin puesto'}
                            </span>
                            {!miembro.activo && (
                              <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold uppercase text-amber-800">
                                inactivo
                              </span>
                            )}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {pestana === 'parametros' && (
        <div className="grid gap-4 xl:grid-cols-2">
          <form data-seccion-tour="acuerdos-admin" onSubmit={handleConfig} className="card-luxury space-y-3 p-5">
            <h2 className="flex items-center gap-2 font-display text-xl font-semibold text-lux-ink">
              <CircleDollarSign size={18} className="text-lux-champagne" /> Parámetros globales
            </h2>
            <p className="text-[11px] text-slate-500">
              Se leen de la configuración de plataforma en cada cobro: no hay importes fijos en el
              código.
            </p>

            <div>
              <label className={LABEL} htmlFor="config-tasa-tipo">
                Tasa de plataforma
              </label>
              <select
                id="config-tasa-tipo"
                value={tipoTasa}
                onChange={(e) => setTipoTasa(e.target.value)}
                className={INPUT}
              >
                {TIPOS_TASA_RESERVA.map((opcion) => (
                  <option key={opcion.valor} value={opcion.valor}>
                    {opcion.etiqueta}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className={LABEL} htmlFor="config-tasa">
                {tipoTasa === 'porcentaje' ? 'Porcentaje de la tasa (%)' : 'Monto fijo por reserva (€)'}
              </label>
              {tipoTasa === 'porcentaje' ? (
                <input
                  id="config-tasa"
                  type="number"
                  step="0.01"
                  min={0}
                  max={100}
                  required
                  value={pctTasa}
                  onChange={(e) => setPctTasa(e.target.value)}
                  className={INPUT}
                />
              ) : (
                <input
                  id="config-tasa"
                  type="number"
                  step="0.01"
                  min={0}
                  required
                  value={tasaReserva}
                  onChange={(e) => setTasaReserva(e.target.value)}
                  className={INPUT}
                />
              )}
              <div className="mt-2 rounded-xl border border-slate-900/8 bg-slate-50 px-3 py-2 text-[11px] leading-relaxed text-slate-600">
                {tipoTasa === 'porcentaje' ? (
                  <>
                    Se aplica sobre <strong>precio del barco + margen de agencia</strong>. Ejemplo
                    (1.000 € + 50 €): <strong className="text-lux-ink">{tasaEjemplo} €</strong> de
                    tasa en el pago del cliente.
                  </>
                ) : (
                  <>
                    Se suma el mismo importe en cada reserva, sin importar el precio del barco:{' '}
                    <strong className="text-lux-ink">{tasaEjemplo} €</strong> por reserva.
                  </>
                )}
              </div>
            </div>

            <div>
              <label className={LABEL} htmlFor="config-extras">% comisión de extras</label>
              <input
                id="config-extras"
                type="number"
                step="0.01"
                min={0}
                max={100}
                required
                value={pctExtras}
                onChange={(e) => setPctExtras(e.target.value)}
                className={INPUT}
              />
            </div>

            <div>
              <label className={LABEL} htmlFor="config-stripe">
                Quién asume las comisiones de Stripe
              </label>
              <select
                id="config-stripe"
                value={quienAsume}
                onChange={(e) => setQuienAsume(e.target.value)}
                className={INPUT}
              >
                {QUIEN_ASUME_STRIPE.map((opcion) => (
                  <option key={opcion.valor} value={opcion.valor}>
                    {opcion.etiqueta}
                  </option>
                ))}
              </select>
            </div>

            <div data-seccion-tour="exigir-stripe-agencia">
              <span className={LABEL}>Cobro THE TRIBE (0036)</span>
              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-900/10 bg-white px-3 py-2.5 text-xs font-medium text-slate-600">
                <input
                  type="checkbox"
                  checked={exigirStripeAgencia}
                  onChange={(e) => setExigirStripeAgencia(e.target.checked)}
                  className="h-4 w-4 accent-sky-600"
                />
                Exigir Stripe de agencia
              </label>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                Desactivado (actual): el 100% del cobro va al armador (Marc), impuestos incluidos, y
                el onboarding Stripe de la agencia es opcional. Con las tasas a 0 € no hay comisión de
                plataforma.
              </p>
            </div>

            <div data-seccion-tour="config-cobro-directo">
              <span className={LABEL}>Cobro directo en cuenta maestra (0043)</span>
              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-900/10 bg-white px-3 py-2.5 text-xs font-medium text-slate-600">
                <input
                  type="checkbox"
                  checked={stripeCobroDirecto}
                  onChange={(e) => setStripeCobroDirecto(e.target.checked)}
                  className="h-4 w-4 accent-sky-600"
                />
                Cobrar en la cuenta maestra de la plataforma
              </label>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                Activado: todos los cargos con tarjeta entran en la cuenta Stripe de la plataforma
                (cuenta maestra), sin Stripe Connect, sin application_fee y sin transferencias a las
                empresas. El onboarding Connect de las empresas se oculta en Configuración.
                Desactivado: se mantiene el cobro Connect por empresa.
              </p>
            </div>

            <button type="submit" disabled={guardando} className={`${BOTON_PRIMARIO} w-full`}>
              {guardando ? (
                <LoaderCircle size={16} className="animate-spin" />
              ) : (
                <CircleDollarSign size={16} />
              )}
              Guardar parámetros
            </button>
          </form>

          <form onSubmit={handleAcuerdo} className="card-luxury space-y-3 p-5">
            <h2 className="flex items-center gap-2 font-display text-xl font-semibold text-lux-ink">
              <Handshake size={18} className="text-lux-sea" /> Acuerdo armador ↔ agencia
            </h2>
            <p className="text-[11px] text-slate-500">
              Vincula cualquier agencia con cualquier armador y fija la comisión (v3 §7).
            </p>

            <div>
              <label className={LABEL} htmlFor="acuerdo-armador">Armador</label>
              <select
                id="acuerdo-armador"
                required
                value={armadorId}
                onChange={(e) => setArmadorId(e.target.value)}
                className={INPUT}
              >
                <option value="">Elige armador</option>
                {armadores.map((empresa) => (
                  <option key={empresa.id} value={empresa.id}>
                    {empresa.nombre}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className={LABEL} htmlFor="acuerdo-agencia">Agencia</label>
              <select
                id="acuerdo-agencia"
                required
                value={agenciaId}
                onChange={(e) => setAgenciaId(e.target.value)}
                className={INPUT}
              >
                <option value="">Elige agencia</option>
                {agencias.map((empresa) => (
                  <option key={empresa.id} value={empresa.id}>
                    {empresa.nombre}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className={LABEL} htmlFor="acuerdo-pct">% comisión</label>
                <input
                  id="acuerdo-pct"
                  type="number"
                  step="0.01"
                  min={0}
                  max={100}
                  required
                  value={pctComision}
                  onChange={(e) => setPctComision(e.target.value)}
                  className={INPUT}
                />
              </div>
              <div>
                <label className={LABEL} htmlFor="acuerdo-base">Base comisionable</label>
                <select
                  id="acuerdo-base"
                  value={baseComisionable}
                  onChange={(e) => setBaseComisionable(e.target.value)}
                  className={INPUT}
                >
                  {BASES_COMISIONABLES.map((base) => (
                    <option key={base.valor} value={base.valor}>
                      {base.etiqueta}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-slate-900/10 bg-white px-3 py-2 text-xs font-medium text-slate-600">
              <input
                type="checkbox"
                checked={flotaCompleta}
                onChange={(e) => setFlotaCompleta(e.target.checked)}
                className="h-4 w-4 accent-sky-600"
              />
              Acceso a toda la flota del armador
            </label>

            <button type="submit" disabled={guardando} className={`${BOTON_PRIMARIO} w-full`}>
              {guardando ? (
                <LoaderCircle size={16} className="animate-spin" />
              ) : (
                <Handshake size={16} />
              )}
              Guardar acuerdo
            </button>
          </form>

          <section className="card-luxury min-w-0 overflow-x-clip xl:col-span-2">
            <div className="border-b border-slate-900/8 p-5">
              <h2 className="font-display text-xl font-semibold text-lux-ink">Acuerdos activos</h2>
              <p className="mt-1 text-xs text-slate-500">
                {acuerdos.length} acuerdo(s) armador ↔ agencia.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left align-middle">
                <thead>
                  <tr className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                    <th className="px-3 py-2.5 font-semibold">Armador</th>
                    <th className="px-3 py-2.5 font-semibold">Agencia</th>
                    <th className="px-3 py-2.5 font-semibold">Comisión</th>
                    <th className="px-3 py-2.5 font-semibold">Base</th>
                    <th className="px-3 py-2.5 font-semibold">Flota</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-900/6">
                  {acuerdos.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-sm text-slate-500">
                        Todavía no hay acuerdos entre armadores y agencias.
                      </td>
                    </tr>
                  ) : (
                    acuerdos.map((acuerdo) => (
                      <tr key={acuerdo.id} className="transition-colors hover:bg-slate-50">
                        <td className="px-3 py-2.5 text-sm font-semibold text-lux-ink">
                          {acuerdo.armadorNombre}
                        </td>
                        <td className="px-3 py-2.5 text-sm text-slate-700">{acuerdo.agenciaNombre}</td>
                        <td className="px-3 py-2.5 text-sm text-slate-700">{acuerdo.pctComision}%</td>
                        <td className="px-3 py-2.5 text-xs text-slate-500">
                          {acuerdo.baseComisionable === 'solo_barco'
                            ? 'Solo barco'
                            : 'Barco + capitán + combustible + IVA'}
                        </td>
                        <td className="px-3 py-2.5">
                          <span
                            className={`lux-pill ${
                              acuerdo.flotaCompleta
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                : 'border-slate-900/10 bg-slate-50 text-slate-600'
                            }`}
                          >
                            {acuerdo.flotaCompleta ? 'Completa' : 'Parcial'}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <form
            data-seccion-tour="legal-admin"
            onSubmit={handleLegal}
            className="card-luxury space-y-4 p-5 xl:col-span-2"
          >
            <h2 className="flex items-center gap-2 font-display text-xl font-semibold text-lux-ink">
              <Scale size={18} className="text-lux-sea" /> Identidad fiscal y textos legales (LSSI / RGPD)
            </h2>
            <p className="text-[11px] leading-relaxed text-slate-500">
              Se publican en <code>/legal/aviso-legal</code>, <code>/legal/privacidad</code>,{' '}
              <code>/legal/cookies</code> y <code>/legal/condiciones</code>. Lo que dejes vacío conserva el
              texto base de la página.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div><label className={LABEL} htmlFor="legal-razon">Razón social</label><input id="legal-razon" value={legal.razonSocial} onChange={(e) => setLegal({ ...legal, razonSocial: e.target.value })} className={INPUT} placeholder="Boating Ibiza, S.L." /></div>
              <div><label className={LABEL} htmlFor="legal-nif">NIF/CIF</label><input id="legal-nif" value={legal.nifCif} onChange={(e) => setLegal({ ...legal, nifCif: e.target.value })} className={INPUT} placeholder="B12345678" /></div>
              <div><label className={LABEL} htmlFor="legal-domicilio">Domicilio fiscal</label><input id="legal-domicilio" value={legal.domicilioFiscal} onChange={(e) => setLegal({ ...legal, domicilioFiscal: e.target.value })} className={INPUT} /></div>
              <div><label className={LABEL} htmlFor="legal-email">Email legal (privacidad/derechos)</label><input id="legal-email" type="email" value={legal.emailLegal} onChange={(e) => setLegal({ ...legal, emailLegal: e.target.value })} className={INPUT} placeholder="legal@boatingibiza.com" /></div>
            </div>
            <div className="grid gap-3 xl:grid-cols-2">
              <div><label className={LABEL} htmlFor="legal-aviso">Texto adicional · Aviso legal</label><textarea id="legal-aviso" rows={4} value={legal.textoAvisoLegal} onChange={(e) => setLegal({ ...legal, textoAvisoLegal: e.target.value })} className={`${INPUT} resize-none`} placeholder="Párrafos extra al final del Aviso legal…" /></div>
              <div><label className={LABEL} htmlFor="legal-privacidad">Texto adicional · Privacidad</label><textarea id="legal-privacidad" rows={4} value={legal.textoPrivacidad} onChange={(e) => setLegal({ ...legal, textoPrivacidad: e.target.value })} className={`${INPUT} resize-none`} placeholder="Párrafos extra al final de la Política de privacidad…" /></div>
              <div><label className={LABEL} htmlFor="legal-cookies">Texto adicional · Cookies</label><textarea id="legal-cookies" rows={4} value={legal.textoCookies} onChange={(e) => setLegal({ ...legal, textoCookies: e.target.value })} className={`${INPUT} resize-none`} placeholder="Párrafos extra al final de la Política de cookies…" /></div>
              <div><label className={LABEL} htmlFor="legal-condiciones">Texto adicional · Condiciones</label><textarea id="legal-condiciones" rows={4} value={legal.textoCondiciones} onChange={(e) => setLegal({ ...legal, textoCondiciones: e.target.value })} className={`${INPUT} resize-none`} placeholder="Párrafos extra al final de las Condiciones de contratación…" /></div>
            </div>
            <button type="submit" disabled={guardando} className={`${BOTON_PRIMARIO} w-full`}>
              {guardando ? <LoaderCircle size={16} className="animate-spin" /> : <Scale size={16} />}
              Guardar datos legales
            </button>
          </form>
        </div>
      )}

      {pestana === 'automatizaciones' && (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[
              {
                icon: AlertTriangle,
                titulo: 'Salidas sin capitán',
                detalle: 'Reservas confirmadas que zarpan en menos de 48 h y siguen sin capitán.',
                periodo: 'Cada 15 min',
              },
              {
                icon: Clock,
                titulo: 'TBC por expirar',
                detalle: 'Aviso a la agencia cuando un bloqueo TBC tiene menos de 15 min.',
                periodo: 'Cada 15 min',
              },
              {
                icon: Mail,
                titulo: 'Emails 24 h',
                detalle: 'Recordatorio pre-charter y seguimiento post-charter con branding.',
                periodo: 'Diario · 09:00 UTC',
              },
              {
                icon: Sparkles,
                titulo: 'Documentación',
                detalle: 'Avisos de titulaciones y seguros a 30 días, 7 días o ya vencidos.',
                periodo: 'Cada 15 min',
              },
            ].map((automatizacion) => {
              const Icono = automatizacion.icon;
              return (
                <article key={automatizacion.titulo} className="card-luxury p-5">
                  <div className="flex items-center gap-2">
                    <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-lux-sea/10 text-lux-sea">
                      <Icono size={18} />
                    </span>
                    <h3 className="text-sm font-semibold text-lux-ink">{automatizacion.titulo}</h3>
                  </div>
                  <p className="mt-3 text-xs leading-relaxed text-slate-600">
                    {automatizacion.detalle}
                  </p>
                  <p className="mt-3 text-[11px] font-bold uppercase tracking-wider text-lux-sea">
                    {automatizacion.periodo}
                  </p>
                </article>
              );
            })}
          </div>

          <section data-seccion-tour="automatizaciones-admin" className="card-luxury min-w-0 overflow-x-clip">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-900/8 p-5">
              <div className="min-w-0">
                <h2 className="font-display text-xl font-semibold text-lux-ink">
                  Automatizaciones ARM activas
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  Últimos eventos ejecutados por el motor ARM · {eventos.length} registro(s).
                </p>
              </div>
              <span className="lux-pill border-emerald-200 bg-emerald-50 text-emerald-700">
                pg_cron + cron Vercel
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left align-middle">
                <thead>
                  <tr className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                    <th className="px-3 py-2.5 font-semibold">Cuándo</th>
                    <th className="px-3 py-2.5 font-semibold">Evento</th>
                    <th className="px-3 py-2.5 font-semibold">Detalle</th>
                    <th className="px-3 py-2.5 font-semibold">Destinatario</th>
                    <th className="px-3 py-2.5 font-semibold">Estado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-900/6">
                  {eventos.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-sm text-slate-500">
                        Todavía no hay eventos ARM. El primer cron de alertas se ejecuta cada 15
                        minutos.
                      </td>
                    </tr>
                  ) : (
                    eventos.map((evento) => (
                      <tr key={evento.id} className="transition-colors hover:bg-slate-50">
                        <td className="whitespace-nowrap px-3 py-2.5 text-xs text-slate-500">
                          {formatearFechaHoraArm(evento.ejecutadoEl)}
                        </td>
                        <td className="px-3 py-2.5 text-sm font-semibold text-lux-ink">
                          {ETIQUETA_EVENTO_ARM[evento.tipoEvento] ?? evento.tipoEvento}
                          <span className="ml-2 text-[10px] font-medium uppercase tracking-wide text-slate-400">
                            {evento.entidadTipo}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-xs text-slate-600">
                          {resumenEventoArm(evento)}
                        </td>
                        <td className="px-3 py-2.5 text-xs text-slate-600">
                          <span className="cell-truncate" title={evento.destinatarioEmail ?? undefined}>
                            {evento.destinatarioEmail ?? '—'}
                          </span>
                        </td>
                        <td className="px-3 py-2.5">
                          <span
                            className={`lux-pill ${
                              evento.estado === 'ejecutado'
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                : evento.estado === 'error'
                                  ? 'border-rose-200 bg-rose-50 text-rose-700'
                                  : 'border-amber-200 bg-amber-50 text-amber-700'
                            }`}
                          >
                            {evento.estado}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {pestana === 'depositos' && <DepositosBrokerAdmin solicitudes={depositos} />}

      {pestana === 'auditoria' && (
        <section data-seccion-tour="auditoria-admin" className="card-luxury min-w-0 overflow-x-clip">
          <div className="border-b border-slate-900/8 p-5">
            <h2 className="flex items-center gap-2 font-display text-xl font-semibold text-lux-ink"><ScrollText size={18} className="text-lux-sea" /> Auditoría</h2>
            <p className="mt-1 text-xs text-slate-500">Últimos {auditoria.length} registro(s) de <code>public.registro_auditoria</code>. Pulsa un registro para ver la comparativa campo a campo.</p>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <div><label className={LABEL} htmlFor="auditoria-tabla">Tabla afectada</label><select id="auditoria-tabla" value={filtroTabla} onChange={(e) => setFiltroTabla(e.target.value)} className={INPUT}><option value="">Todas las tablas</option>{tablasAuditoria.map((tabla) => <option key={tabla} value={tabla}>{tabla}</option>)}</select></div>
              <div><label className={LABEL} htmlFor="auditoria-operacion">Operación</label><select id="auditoria-operacion" value={filtroOperacion} onChange={(e) => setFiltroOperacion(e.target.value)} className={INPUT}><option value="">Todas</option>{operacionesAuditoria.map((op) => <option key={op} value={op}>{etiquetaOperacion(op)} ({op})</option>)}</select></div>
              <div><label className={LABEL} htmlFor="auditoria-usuario">Usuario</label><input id="auditoria-usuario" value={filtroUsuario} onChange={(e) => setFiltroUsuario(e.target.value)} placeholder="Nombre, email o ID" className={INPUT} /></div>
            </div>
          </div>
          <div className="divide-y divide-slate-900/6">
            {auditoriaFiltrada.length === 0 ? (
              <p className="px-5 py-10 text-center text-sm text-slate-500">{auditoria.length === 0 ? 'Todavía no hay registros de auditoría.' : 'Ningún registro coincide con los filtros.'}</p>
            ) : auditoriaFiltrada.map((registro) => {
              const cambios = cambiosAuditoria(registro);
              const expandido = registroExpandido === registro.id;
              return (
                <article key={registro.id} className="px-5 py-4">
                  <button type="button" onClick={() => setRegistroExpandido(expandido ? null : registro.id)} className="flex w-full flex-wrap items-center justify-between gap-3 text-left" aria-expanded={expandido}>
                    <span>
                      <span className="font-mono text-sm font-semibold text-lux-ink">{registro.tablaAfectada}</span>{' '}
                      <span className="lux-pill border-slate-900/10 bg-slate-50 text-slate-700">{etiquetaOperacion(registro.operacion)}</span>
                      <span className="ml-2 text-[11px] text-slate-500">{registro.fecha ? formatearFechaHoraArm(registro.fecha) : 'Sin fecha'} · {cambios.length} cambio(s)</span>
                    </span>
                    <span className="text-xs text-slate-500">{registro.usuarioNombre ?? registro.usuarioEmail ?? registro.usuarioId?.slice(0, 8) ?? 'Sistema'} {expandido ? '▾' : '▸'}</span>
                  </button>
                  {expandido ? (
                    <div className="mt-3 space-y-3">
                      {cambios.length === 0 ? (
                        <p className="rounded-xl bg-slate-50 px-3 py-2 text-[11px] text-slate-500">Sin diferencias calculables entre datos anteriores y nuevos.</p>
                      ) : (
                        <div className="overflow-x-auto rounded-xl border border-slate-900/8"><table className="w-full border-collapse text-left"><thead><tr className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500"><th className="px-3 py-2 font-semibold">Campo</th><th className="px-3 py-2 font-semibold">Antes</th><th className="px-3 py-2 font-semibold">Ahora</th></tr></thead><tbody className="divide-y divide-slate-900/6">{cambios.map((cambio) => <tr key={cambio.campo}><td className="break-all px-3 py-2 font-mono text-[11px] font-semibold text-lux-ink">{cambio.campo}</td><td className="max-w-[240px] break-all px-3 py-2 text-[11px] text-rose-700 line-through decoration-rose-200">{cambio.antes}</td><td className="max-w-[240px] break-all px-3 py-2 text-[11px] font-medium text-emerald-700">{cambio.nuevo}</td></tr>)}</tbody></table></div>
                      )}
                      <details className="text-[11px] text-slate-500"><summary className="cursor-pointer font-semibold">JSON completo (datos_anteriores / datos_nuevos)</summary><pre className="mt-2 max-h-64 overflow-auto rounded-xl bg-slate-950/5 p-3">{JSON.stringify({ datos_anteriores: registro.datosAnteriores, datos_nuevos: registro.datosNuevos }, null, 2)}</pre></details>
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

