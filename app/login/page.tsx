"use client";

import { useState, useMemo } from "react";
import { createClient } from "@/utils/client";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast, Toaster } from "sonner";
import { motion } from "framer-motion";
import { Mail, Lock, Anchor, ArrowRight, LoaderCircle } from "lucide-react";

/**
 * Acceso a Boating Ibiza (v3 §0 y §1).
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
    <div className="min-h-screen flex items-center justify-center p-4 relative overflow-hidden">
      <Toaster theme="dark" position="bottom-right" richColors />

      {/* Orbes mediterráneos de fondo */}
      <div className="pointer-events-none absolute -top-24 -left-16 h-72 w-72 rounded-full bg-ibiza-turquoise/25 blur-3xl float-slow" />
      <div className="pointer-events-none absolute bottom-0 right-0 h-80 w-80 rounded-full bg-ibiza-gold/15 blur-3xl" />

      <motion.div
        initial={{ y: 26, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
        className="w-full max-w-sm surface p-8 shadow-2xl relative"
      >
        <div className="flex flex-col items-center mb-8 text-center">
          <div className="w-16 h-16 rounded-2xl flex items-center justify-center text-ibiza-aqua bg-ibiza-turquoise/15 border border-ibiza-turquoise/30 shadow-[0_0_28px_rgba(14,165,233,0.35)] mb-4">
            <Anchor size={30} />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Boating Ibiza</h1>
          <div className="gold-line w-24 my-3" />
          <p className="text-[11px] uppercase tracking-[0.22em] font-semibold text-ibiza-gold/80">
            Plataforma náutica
          </p>
        </div>

        <form onSubmit={handleLogin} className="space-y-5">
          <div>
            <label className="block text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-1">
              Email
            </label>
            <div className="relative">
              <Mail className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" size={16} />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full bg-ibiza-ink/70 text-white pl-10 pr-4 py-3 rounded-xl border border-white/10 outline-none transition-all text-sm focus:border-ibiza-turquoise/70 focus:ring-2 focus:ring-ibiza-turquoise/25"
                placeholder="tu@email.com"
                autoComplete="email"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-1">
              Contraseña
            </label>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" size={16} />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full bg-ibiza-ink/70 text-white pl-10 pr-4 py-3 rounded-xl border border-white/10 outline-none transition-all text-sm focus:border-ibiza-turquoise/70 focus:ring-2 focus:ring-ibiza-turquoise/25"
                placeholder="••••••••"
                autoComplete="current-password"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="group w-full text-white font-semibold py-3.5 rounded-xl transition-all duration-200 disabled:opacity-50 mt-2 flex items-center justify-center gap-2 bg-gradient-to-r from-ibiza-sea to-ibiza-turquoise hover:shadow-[0_18px_35px_-18px_rgba(14,165,233,0.8)] hover:-translate-y-0.5"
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

        <p className="text-center text-slate-400 mt-6 text-sm">
          ¿No tienes cuenta?{" "}
          <Link href="/register" className="text-ibiza-aqua hover:text-white font-semibold transition-colors">
            Regístrate aquí
          </Link>
        </p>
      </motion.div>
    </div>
  );
}