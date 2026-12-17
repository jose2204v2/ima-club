"use client";

import { useIdioma } from "./IdiomaProvider";
import { resolverOrigenFlota } from "@/utils/origen-flota";

/**
 * Pastilla de origen de un registro de la flota (migración `0049`): «Directo»
 * cuando lo creó una empresa propia, o el nombre de la agencia colaboradora.
 *
 * Solo se pinta en modo flota (armador puro o admin): en una cuenta de agencia
 * el origen es siempre la propia agencia y no aporta información.
 */
export default function OrigenFlotaBadge({
  agenciaId,
  empresasPropias,
  nombresEmpresas,
  tourId,
}: {
  agenciaId: string | null | undefined;
  empresasPropias: string[];
  nombresEmpresas: Record<string, string>;
  tourId?: string;
}) {
  const { t } = useIdioma();
  const { directo, nombreAgencia } = resolverOrigenFlota(agenciaId, empresasPropias, nombresEmpresas);
  const etiqueta = directo ? t("origen.directo") : nombreAgencia ?? t("origen.agencia");
  const titulo = directo ? t("origen.titulo-directo") : t("origen.titulo-agencia");

  return (
    <span
      data-seccion-tour={tourId}
      title={titulo}
      className={
        directo
          ? "inline-flex items-center rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-600"
          : "inline-flex items-center rounded-full border border-violet-500/40 bg-violet-500/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-violet-600"
      }
    >
      {etiqueta}
    </span>
  );
}
