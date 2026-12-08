"use client";

import { AlertTriangle, X } from "lucide-react";
import { LuxuryModalWrapper } from "./MotionPrimitives";

/**
 * Diálogo de confirmación (Fase 6): usa `LuxuryModalWrapper`, así que hereda el
 * fondo con `backdrop-blur-md` y la entrada con física de resorte del sistema.
 */

interface ConfirmDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: string;
  confirmText?: string;
  type?: "danger" | "info";
}

export default function ConfirmDialog({
  isOpen,
  onClose,
  onConfirm,
  title,
  message,
  confirmText = "Confirmar",
  type = "danger",
}: ConfirmDialogProps) {
  return (
    <LuxuryModalWrapper
      open={isOpen}
      onClose={onClose}
      labelledBy="confirm-dialog-title"
      className="max-w-md rounded-2xl"
    >
      <div className="p-6">
        <div className="flex items-start gap-4">
          <div
            className={`shrink-0 rounded-full p-3 ${
              type === "danger"
                ? "bg-rose-50 text-rose-600 ring-1 ring-rose-200"
                : "bg-lux-turquoise/10 text-lux-sea ring-1 ring-lux-turquoise/20"
            }`}
          >
            <AlertTriangle size={24} />
          </div>
          <div className="flex-1">
            <h3
              id="confirm-dialog-title"
              className="mb-1 font-display text-lg font-semibold tracking-tight text-lux-ink"
            >
              {title}
            </h3>
            <p className="text-sm leading-relaxed text-slate-600">{message}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-900/5 hover:text-lux-ink"
          >
            <X size={18} />
          </button>
        </div>
      </div>

      <div className="flex justify-end gap-3 border-t border-slate-900/8 bg-slate-50 p-4">
        <button type="button" onClick={onClose} className="btn-lux-ghost">
          Cancelar
        </button>
        <button
          type="button"
          onClick={() => {
            onConfirm();
            onClose();
          }}
          className={
            type === "danger"
              ? "inline-flex min-h-11 items-center justify-center rounded-xl bg-gradient-to-r from-rose-600 to-rose-500 px-4 text-sm font-semibold text-white shadow-[0_14px_30px_-18px_rgba(225,29,72,0.8)] transition-transform hover:-translate-y-0.5 active:scale-[0.985]"
              : "btn-lux"
          }
        >
          {confirmText}
        </button>
      </div>
    </LuxuryModalWrapper>
  );
}
