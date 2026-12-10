"use client";

import { useState, useMemo } from "react";
import { createClient } from "@/utils/client";
import Link from "next/link";
import { toast, Toaster } from "sonner";
import { motion } from "framer-motion";
import { User, Mail, Lock, Anchor, CheckCircle2, ArrowLeft, Check, X } from "lucide-react";
import { PASSWORD_MIN_LONGITUD, requisitosPassword, validarPasswordSegura } from "@/utils/passwords";

export default function RegisterPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [role, setRole] = useState("agencia");
  const [loading, setLoading] = useState(false);
  const [registroExitoso, setRegistroExitoso] = useState(false);
  const [errorPassword, setErrorPassword] = useState<string | null>(null);

  const supabase = useMemo(() => createClient(), []);
  // Fase 8: checklist en vivo de la política de contraseñas.
  const requisitos = useMemo(() => requisitosPassword(password), [password]);
  const passwordSegura = requisitos.every((requisito) => requisito.cumple);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorPassword(null);

    // Fase 8: misma política que el servidor (`utils/altas.ts`): 10+ caracteres,
    // mayúscula, minúscula, número y sin contraseñas filtradas conocidas.
    const passwordValida = validarPasswordSegura(password);
    if (!passwordValida.ok) {
      setErrorPassword(passwordValida.error);
      toast.error(passwordValida.error);
      return;
    }

    setLoading(true);

    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          first_name: firstName,
          last_name: lastName,
          role: role,
        },
      },
    });

    if (error) {
      // Nunca se muestra el mensaje crudo de Supabase Auth.
      console.error("Registro · signUp:", error.message);
      toast.error(
        "No se pudo crear la cuenta. Revisa tus datos o inténtalo de nuevo en unos minutos."
      );
    } else {
      setRegistroExitoso(true);
    }
    setLoading(false);
  };

  // PANTALLA DE AVISO DE CORREO
  if (registroExitoso) {
    return (
      <div className="lux-legacy min-h-screen flex items-center justify-center p-4 relative overflow-hidden">
        <Toaster theme="light" position="bottom-right" richColors />
        <div className="pointer-events-none absolute -top-24 -left-16 h-72 w-72 rounded-full bg-ibiza-turquoise/25 blur-3xl float-slow" />
        <div className="pointer-events-none absolute bottom-0 right-0 h-80 w-80 rounded-full bg-ibiza-gold/15 blur-3xl" />

        <motion.div
          initial={{ scale: 0.94, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
          transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
          className="w-full max-w-md surface p-8 text-center relative"
        >
          <div className="w-20 h-20 rounded-2xl flex items-center justify-center mx-auto mb-6 text-ibiza-aqua bg-ibiza-turquoise/15 border border-ibiza-turquoise/30 shadow-[0_0_28px_rgba(14,165,233,0.35)]">
            <Mail size={38} />
          </div>

          <h2 className="text-2xl font-bold text-white mb-3 tracking-tight">Revisa tu correo</h2>
          <p className="text-slate-300 mb-6 text-sm">
            Hemos enviado un enlace de verificación a <span className="font-bold text-ibiza-aqua">{email}</span>.
            Por favor, haz clic en el enlace para activar tu cuenta en Boating Ibiza.
          </p>

          <div className="bg-ibiza-ink/70 p-4 rounded-xl mb-6 text-sm text-slate-400 border border-white/5">
            <p>¿No lo encuentras? Revisa tu carpeta de Spam.</p>
          </div>

          <Link
            href="/login"
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-ibiza-sea to-ibiza-turquoise py-3.5 font-semibold text-white transition-all hover:-translate-y-0.5 hover:shadow-[0_18px_35px_-18px_rgba(14,165,233,0.8)]"
          >
            <ArrowLeft size={18} /> Ir al Login
          </Link>
        </motion.div>
      </div>
    );
  }

  // FORMULARIO DE REGISTRO
  return (
    <div className="lux-legacy min-h-screen flex items-center justify-center p-4 relative overflow-hidden">
      <Toaster theme="light" position="bottom-right" richColors />

      <div className="pointer-events-none absolute -top-24 -left-16 h-72 w-72 rounded-full bg-ibiza-turquoise/25 blur-3xl float-slow" />
      <div className="pointer-events-none absolute bottom-0 right-0 h-80 w-80 rounded-full bg-ibiza-gold/15 blur-3xl" />

      <motion.div
        initial={{ y: 26, opacity: 0 }} animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
        className="w-full max-w-md surface p-8 relative"
      >
        <div className="flex flex-col items-center mb-8 text-center">
          <div className="w-14 h-14 rounded-2xl flex items-center justify-center text-ibiza-aqua bg-ibiza-turquoise/15 border border-ibiza-turquoise/30 shadow-[0_0_28px_rgba(14,165,233,0.35)] mb-4">
            <Anchor size={28} />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Boating Ibiza</h1>
          <div className="gold-line w-24 my-3" />
          <p className="text-[11px] uppercase tracking-[0.22em] font-semibold text-ibiza-gold/80">
            Crear cuenta
          </p>
        </div>

        <form onSubmit={handleRegister} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-1">Nombre</label>
              <div className="relative">
                <User className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" size={16} />
                <input type="text" required value={firstName} onChange={(e) => setFirstName(e.target.value)} className="w-full bg-ibiza-ink/70 text-white pl-10 pr-4 py-3 rounded-xl border border-white/10 outline-none transition-all text-sm focus:border-ibiza-turquoise/70 focus:ring-2 focus:ring-ibiza-turquoise/25" />
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-1">Apellido</label>
              <div className="relative">
                <User className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" size={16} />
                <input type="text" required value={lastName} onChange={(e) => setLastName(e.target.value)} className="w-full bg-ibiza-ink/70 text-white pl-10 pr-4 py-3 rounded-xl border border-white/10 outline-none transition-all text-sm focus:border-ibiza-turquoise/70 focus:ring-2 focus:ring-ibiza-turquoise/25" />
              </div>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-1">Tipo de Cuenta</label>
            <select value={role} onChange={(e) => setRole(e.target.value)} className="w-full bg-ibiza-ink/70 text-white px-4 py-3 rounded-xl border border-white/10 outline-none transition-all text-sm appearance-none cursor-pointer focus:border-ibiza-turquoise/70 focus:ring-2 focus:ring-ibiza-turquoise/25">
              <option value="agencia" className="bg-ibiza-navy">Agencia</option>
              <option value="armador" className="bg-ibiza-navy">Armador</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-1">Email</label>
            <div className="relative">
              <Mail className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" size={16} />
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="w-full bg-ibiza-ink/70 text-white pl-10 pr-4 py-3 rounded-xl border border-white/10 outline-none transition-all text-sm focus:border-ibiza-turquoise/70 focus:ring-2 focus:ring-ibiza-turquoise/25" />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-1">Contraseña</label>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" size={16} />
              <input
                type="password"
                required
                minLength={PASSWORD_MIN_LONGITUD}
                maxLength={72}
                autoComplete="new-password"
                aria-describedby="requisitos-password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (errorPassword) setErrorPassword(null);
                }}
                className="w-full bg-ibiza-ink/70 text-white pl-10 pr-4 py-3 rounded-xl border border-white/10 outline-none transition-all text-sm focus:border-ibiza-turquoise/70 focus:ring-2 focus:ring-ibiza-turquoise/25"
              />
            </div>

            {/* Fase 8: política de contraseñas visible antes de enviar el alta. */}
            <ul id="requisitos-password" className="mt-2 grid grid-cols-1 gap-1 sm:grid-cols-2">
              {requisitos.map((requisito) => (
                <li
                  key={requisito.clave}
                  className={`flex items-center gap-1.5 text-[11px] ${
                    requisito.cumple ? "text-emerald-300" : "text-slate-400"
                  }`}
                >
                  {requisito.cumple ? <Check size={12} /> : <X size={12} />}
                  {requisito.etiqueta}
                </li>
              ))}
            </ul>

            {errorPassword && (
              <p role="alert" className="mt-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-[11px] font-medium text-rose-300">
                {errorPassword}
              </p>
            )}
          </div>

          <button type="submit" disabled={loading || !passwordSegura} className="group mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-ibiza-sea to-ibiza-turquoise py-3.5 font-semibold text-white transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_18px_35px_-18px_rgba(14,165,233,0.8)] disabled:opacity-50">
            {loading ? "Creando cuenta..." : <><CheckCircle2 size={18}/> Registrarse</>}
          </button>
        </form>

        <p className="text-center text-slate-400 mt-6 text-sm">
          ¿Ya tienes cuenta? <Link href="/login" className="text-ibiza-aqua hover:text-white font-semibold transition-colors">Inicia sesión</Link>
        </p>
      </motion.div>
    </div>
  );
}