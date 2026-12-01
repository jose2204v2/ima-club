"use client";

import { useState, useMemo } from "react";
import { createClient } from "@/utils/client";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast, Toaster } from "sonner";
import { motion } from "framer-motion";
import { Mail, Lock, Anchor, ArrowRight, LoaderCircle } from "lucide-react";

/**
 * Acceso a Boating Ibiza (v3 §0 y §1) con el sistema visual "Superyacht Charter":
 * tarjeta blanca sobre marfil, marca en azul marino y acentos turquesa/champán.
 * Branding de plataforma: IMA Club queda como agencia dentro de los datos.
 */
export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    const { data, error } = await supabase.auth.signInWithPassword({ email, password });

    if (error) {
      toast.error("Credenciales incorrectas o cuenta no verificada.");
      setLoading(false);
      return;
    }

    if (data.session) {
      localStorage.setItem("charter_token", data.session.access_token);
      localStorage.setItem(
        "charter_usuario",
        JSON.stringify({
          id: data.user.id,
          email: data.user.email,
          rol: data.user.user_metadata?.role ?? "cliente",
          nombre: data.user.user_metadata?.first_name ?? "Usuario",
        })
      );

      toast.success("¡Bienvenido de nuevo!");
      router.push("/dashboard");
    }
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden px-4 py-10">
      <Toaster theme="light" position="bottom-right" richColors />

      {/* Orbes mediterráneos de fondo */}
      <div className="pointer-events-none absolute -left-16 -top-24 h-72 w-72 rounded-full bg-lux-turquoise/12 blur-3xl float-slow" />
      <div className="pointer-events-none absolute -bottom-24 -right-16 h-80 w-80 rounded-full bg-lux-champagne/18 blur-3xl" />

      <motion.div
        initial={{ y: 26, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
        className="card-luxury relative w-full max-w-sm overflow-hidden p-8"
      >
        <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-lux-turquoise via-lux-champagne to-transparent" />

        <div className="mb-8 flex flex-col items-center text-center">
          <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-lux-navy to-lux-sea text-white shadow-[0_18px_36px_-18px_rgba(7,26,47,0.9)] ring-1 ring-white/40">
            <Anchor size={30} />
          </div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-lux-ink">
            Boating Ibiza
          </h1>
          <div className="gold-line my-3 w-24" />
          <p className="lux-eyebrow">Plataforma náutica</p>
        </div>

        <form onSubmit={handleLogin} className="space-y-5">
          <div>
            <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Email
            </label>
            <div className="relative">
              <Mail className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-xl border border-slate-900/10 bg-white py-3 pl-10 pr-4 text-sm text-lux-ink outline-none transition-all placeholder:text-slate-400 focus:border-lux-sea focus:ring-2 focus:ring-lux-turquoise/20"
                placeholder="tu@email.com"
                autoComplete="email"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Contraseña
            </label>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-xl border border-slate-900/10 bg-white py-3 pl-10 pr-4 text-sm text-lux-ink outline-none transition-all placeholder:text-slate-400 focus:border-lux-sea focus:ring-2 focus:ring-lux-turquoise/20"
                placeholder="••••••••"
                autoComplete="current-password"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="group mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-lux-sea to-lux-turquoise py-3.5 font-semibold text-white shadow-[var(--shadow-glow-sea)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_22px_44px_-20px_rgba(2,132,199,0.85)] disabled:opacity-50"
          >
            {loading ? (
              <>
                <LoaderCircle size={18} className="animate-spin" /> Entrando...
              </>
            ) : (
              <>
                Iniciar sesión
                <ArrowRight size={18} className="transition-transform group-hover:translate-x-1" />
              </>
            )}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-slate-600">
          ¿No tienes cuenta?{" "}
          <Link
            href="/register"
            className="font-semibold text-lux-sea transition-colors hover:text-lux-navy"
          >
            Regístrate aquí
          </Link>
        </p>
      </motion.div>
    </div>
  );
}
