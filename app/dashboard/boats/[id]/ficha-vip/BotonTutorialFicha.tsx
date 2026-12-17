"use client";

import { Compass } from "lucide-react";
import { solicitarTutorialSeccion } from "@/utils/tutoriales-seccion";

/**
 * Botón «Tutorial de esta sección» de la ficha white-label VIP (migración
 * 0046). La ficha no usa `PageHeaderNautico`, así que dispara aquí el mismo
 * evento `EVENTO_ABRIR_TUTORIAL_SECCION` que escucha `TutorialSeccionModal`.
 */
export default function BotonTutorialFicha() {
  return (
    <button
      type="button"
      data-seccion-tour="ficha-vip-tutorial"
      onClick={solicitarTutorialSeccion}
      className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:border-slate-400 hover:text-slate-900"
    >
      <Compass size={15} className="text-slate-500" /> Tutorial de esta sección
    </button>
  );
}
