"use client";

import { useEffect, useState, useMemo } from "react";
import { createClient } from "@/utils/client";
import { useRouter } from "next/navigation";
import { User } from "@supabase/supabase-js";
import { showToast } from "@/utils/toast"; // <-- IMPORTAMOS EL TOAST
import {
  conectarStripe,
  verificarStripe,
  type EstadoStripe,
} from "@/app/actions/stripe-connect";
import { obtenerContextoSesion } from "@/app/actions/sesion";
import PoliticaCancelacion from "./PoliticaCancelacion";
import FranjasHorarias from "./FranjasHorarias";
import HorariosTemporada from "./HorariosTemporada";
import ContactoComercial from "./ContactoComercial";
import DisenoCaptacion from "./DisenoCaptacion";
import TemaDashboardConfig from "./TemaDashboardConfig";
import ConfigArmador from "./ConfigArmador";
import { Settings } from "lucide-react";
import PerfilFoto from "./PerfilFoto";
import PageHeaderNautico from "../components/PageHeaderNautico";
import { StaggerGrid, StaggerItem } from "../components/MotionPrimitives";

export default function ConfigPage() {
  const [user, setUser] = useState<User | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [stripeEstado, setStripeEstado] = useState<EstadoStripe | null>(null);
  const [stripeCargando, setStripeCargando] = useState(false);
  const [stripeConectando, setStripeConectando] = useState(false);
  const [stripeError, setStripeError] = useState<string | null>(null);
  // THE TRIBE: el agente simple no ve los bloques premium (diseño de
  // captación white-label, tema del panel ni credenciales por empresa).
  const [esAgenteSimple, setEsAgenteSimple] = useState(false);
  // THE TRIBE 0036: false = Stripe de agencia opcional (cobro 100% a Marc).
  const [exigirStripeAgencia, setExigirStripeAgencia] = useState<boolean | null>(null);
  // Migración 0043: true = cobro en la cuenta maestra de la plataforma (sin
  // Stripe Connect); el onboarding Connect se oculta a todas las empresas.
  const [stripeCobroDirecto, setStripeCobroDirecto] = useState<boolean | null>(null);
  // THE TRIBE 0036: el armador cobra su Stripe siempre; solo se oculta el
  // onboarding a la agencia pura cuando exigir_stripe_agencia = false.
  const [esAgenciaPura, setEsAgenciaPura] = useState(false);

  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);

  useEffect(() => {
    const getUser = async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { router.push("/login"); return; }
      setUser(session.user);

      try {
        const contexto = await obtenerContextoSesion();
        const activa = contexto?.empresaActiva ?? null;
        setEsAgenteSimple(
          Boolean(activa?.tipos.includes("agencia") && activa.nivelAgente === "simple")
        );
        setEsAgenciaPura(
          Boolean(
            activa?.tipos.includes("agencia") && !activa.tipos.includes("armador")
          )
        );
        const { data: cfg } = await supabase
          .from("config_plataforma")
          .select("exigir_stripe_agencia, stripe_cobro_directo")
          .eq("id", 1)
          .maybeSingle();
        setExigirStripeAgencia(Boolean(cfg?.exigir_stripe_agencia ?? false));
        setStripeCobroDirecto(Boolean(cfg?.stripe_cobro_directo ?? false));
      } catch {
        setEsAgenteSimple(false);
        setEsAgenciaPura(false);
        setExigirStripeAgencia(false);
        setStripeCobroDirecto(false);
      }
    };
    getUser();
  }, [router, supabase]);

  useEffect(() => {
    if (!user) return;

    let activo = true;

    verificarStripe().then((resultado) => {
      if (!activo) return;
      if (resultado.ok) setStripeEstado(resultado.data);
      else showToast(resultado.error, "error");
    });

    const params = new URLSearchParams(window.location.search);
    if (params.get("stripe")) {
      showToast("Onboarding de Stripe finalizado. Verifica el estado de la cuenta.", "success");
      window.history.replaceState({}, "", "/dashboard/config");
    }

    return () => {
      activo = false;
    };
  }, [user]);

  const handleConectarStripe = async () => {
    setStripeConectando(true);
    setStripeError(null);

    try {
      const resultado = await conectarStripe();

      if (!resultado.ok) {
        setStripeError(resultado.error);
        showToast(resultado.error, "error");
        return;
      }

      window.location.href = resultado.url;
    } catch (error) {
      const mensaje =
        error instanceof Error ? error.message : "No se pudo iniciar el onboarding de Stripe.";
      setStripeError(mensaje);
      showToast(mensaje, "error");
    } finally {
      setStripeConectando(false);
    }
  };

  const handleVerificarStripe = async () => {
    setStripeCargando(true);
    const resultado = await verificarStripe();
    if (!resultado.ok) {
      showToast(resultado.error, "error");
    } else {
      setStripeEstado(resultado.data);
      showToast(
        resultado.data.charges_enabled
          ? "Stripe Connect está listo para cobrar."
          : "Cuenta conectada, pero aún no admite cobros.",
        resultado.data.charges_enabled ? "success" : "warning"
      );
    }
    setStripeCargando(false);
  };

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      showToast("Las contraseñas no coinciden.", "warning");
      return;
    }
    if (newPassword.length < 6) {
      showToast("La contraseña debe tener al menos 6 caracteres.", "warning");
      return;
    }

    setLoading(true);

    const { error } = await supabase.auth.updateUser({ password: newPassword });

    if (error) {
      showToast("Error: " + error.message, "error");
    } else {
      showToast("¡Contraseña actualizada con éxito!", "success");
      setNewPassword("");
      setConfirmPassword("");
    }
    setLoading(false);
  };

  if (!user) return <div className="text-white p-8">Cargando...</div>;

  return (
    <div className="space-y-6 max-w-4xl">
      <PageHeaderNautico
        eyebrow="Ajustes"
        titulo="Configuración"
        subtitulo="Tu perfil y foto, seguridad, cobros con Stripe, política de cancelación y franjas horarias."
        icono={Settings}
        compacto
      />

      <PerfilFoto />

      <ContactoComercial />

      {!esAgenteSimple && <DisenoCaptacion />}

      {!esAgenteSimple && <TemaDashboardConfig />}

      <StaggerGrid className="grid grid-cols-1 md:grid-cols-2 gap-6">
        
        {/* Información del Perfil */}
        <StaggerItem className="h-full">
        <div className="card-luxury card-luxury-hover h-full rounded-2xl overflow-hidden">
          <div className="p-5 md:p-6 border-b border-slate-900/8">
            <h2 className="font-display text-lg md:text-xl font-semibold tracking-tight text-white">
              Mi Perfil
            </h2>
          </div>
          <div className="p-5 md:p-6 space-y-4">
            <div>
              <label className="block text-xs md:text-sm text-slate-400 mb-1">Nombre</label>
              <div className="text-white font-medium text-base md:text-lg">
                {user.user_metadata?.first_name} {user.user_metadata?.last_name}
              </div>
            </div>
            <div>
              <label className="block text-xs md:text-sm text-slate-400 mb-1">Email</label>
              <div className="text-white font-medium text-sm md:text-base truncate">{user.email}</div>
            </div>
            <div>
              <label className="block text-xs md:text-sm text-slate-400 mb-1">Rol en la plataforma</label>
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border bg-blue-500/10 text-blue-400 border-blue-500/20 uppercase">
                {user.user_metadata?.role || 'Desconocido'}
              </span>
            </div>
          </div>
        </div>

        {/* Cambio de Contraseña */}
        </StaggerItem>
        <StaggerItem className="h-full">
        <div className="card-luxury card-luxury-hover h-full rounded-2xl overflow-hidden">
          <div className="p-5 md:p-6 border-b border-slate-900/8">
            <h2 className="font-display text-lg md:text-xl font-semibold tracking-tight text-white">
              Seguridad
            </h2>
            <p className="mt-1 text-xs md:text-sm text-slate-500">Cambia tu contraseña de acceso.</p>
          </div>
          <form onSubmit={handleUpdatePassword} className="p-5 md:p-6 space-y-4">
            <div>
              <label className="block text-xs md:text-sm text-slate-300 mb-1">Nueva Contraseña</label>
              <input 
                type="password" 
                required
                value={newPassword} 
                onChange={(e) => setNewPassword(e.target.value)} 
                className="w-full rounded-xl border border-slate-900/12 bg-white px-4 py-2.5 text-sm text-lux-ink outline-none transition-colors focus:border-lux-sea focus:ring-2 focus:ring-lux-turquoise/20" 
                placeholder="Mínimo 6 caracteres"
              />
            </div>
            <div>
              <label className="block text-xs md:text-sm text-slate-300 mb-1">Confirmar Nueva Contraseña</label>
              <input 
                type="password" 
                required
                value={confirmPassword} 
                onChange={(e) => setConfirmPassword(e.target.value)} 
                className="w-full rounded-xl border border-slate-900/12 bg-white px-4 py-2.5 text-sm text-lux-ink outline-none transition-colors focus:border-lux-sea focus:ring-2 focus:ring-lux-turquoise/20" 
              />
            </div>
            <button 
              type="submit" 
              disabled={loading}
              className="btn-lux mt-2 w-full"
            >
              {loading ? "Actualizando..." : "Actualizar Contraseña"}
            </button>
          </form>
        </div>
        </StaggerItem>

      </StaggerGrid>

      <ConfigArmador />

      {/* Stripe Connect: THE TRIBE 0036 — si no se exige el Stripe de la
          agencia, su cobro va 100% al armador y se oculta el onboarding.
          Migración 0043: con `stripe_cobro_directo = true` los cobros entran
          en la cuenta maestra de la plataforma, así que el onboarding Connect
          de la empresa no hace falta y se oculta a todo el mundo. */}
      {stripeCobroDirecto !== true && (exigirStripeAgencia !== false || !esAgenciaPura) ? (
      <div data-seccion-tour="stripe-config" className="surface lux-elevated min-w-0 overflow-x-clip rounded-2xl">
        <div className="p-5 md:p-6 border-b border-slate-900/8 flex items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-lg md:text-xl font-semibold tracking-tight text-white">
              Cobros con Stripe
            </h2>
            <p className="mt-1 text-xs md:text-sm text-slate-500">
              Conecta la cuenta de Stripe (Express, modo prueba) de tu empresa para cobrar las reservas.
            </p>
          </div>
          {stripeEstado ? (
            <span
              className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold border whitespace-nowrap ${
                stripeEstado.charges_enabled
                  ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
                  : "bg-amber-500/10 text-amber-400 border-amber-500/20"
              }`}
            >
              {stripeEstado.charges_enabled
                ? "Operativa"
                : stripeEstado.cuenta
                  ? "Pendiente"
                  : "Sin conectar"}
            </span>
          ) : null}
        </div>

        <div className="p-5 md:p-6 space-y-4">
          {!stripeEstado ? (
            <p className="text-sm text-slate-400">Comprobando estado de Stripe...</p>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <p className="text-xs text-slate-400 mb-1">Empresa</p>
                  <p className="text-white font-medium">{stripeEstado.empresa}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-400 mb-1">Cuenta Connect</p>
                  <p className="text-white font-mono text-sm truncate">
                    {stripeEstado.cuenta ?? "Sin conectar"}
                  </p>
                </div>
              </div>

              {!stripeEstado.configurado ? (
                <p className="text-sm text-amber-400 bg-amber-500/10 border border-amber-500/20 rounded-lg p-3">
                  Faltan variables de entorno: {stripeEstado.requisitos.join(", ")}.
                </p>
              ) : stripeEstado.requisitos.length > 0 ? (
                <div className="text-sm text-slate-300 bg-white/5 border border-white/10 rounded-lg p-3">
                  <p className="font-medium mb-1">Pendiente en Stripe:</p>
                  <ul className="list-disc list-inside text-xs text-slate-400 space-y-0.5">
                    {stripeEstado.requisitos.slice(0, 6).map((requisito) => (
                      <li key={requisito}>{requisito}</li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {stripeError && (
                <p
                  role="alert"
                  className="text-sm text-red-300 bg-red-500/10 border border-red-500/40 rounded-lg p-3 whitespace-pre-wrap"
                >
                  {stripeError}
                </p>
              )}

              <div className="flex flex-col sm:flex-row gap-3">
                <button
                  onClick={handleConectarStripe}
                  disabled={stripeConectando || !stripeEstado.configurado}
                  className="btn-lux flex-1"
                >
                  {stripeConectando
                    ? "Abriendo Stripe..."
                    : stripeEstado.cuenta
                      ? "Continuar onboarding"
                      : "Conectar Stripe"}
                </button>
                <button
                  onClick={handleVerificarStripe}
                  disabled={stripeCargando || !stripeEstado.configurado}
                  className="btn-lux-ghost flex-1"
                >
                  {stripeCargando ? "Verificando..." : "Verificar estado"}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
      ) : null}

      <PoliticaCancelacion />

      <FranjasHorarias />

      <HorariosTemporada />
    </div>
  );
}