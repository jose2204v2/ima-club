"use client";

import { Printer } from "lucide-react";

/**
 * Botón «Imprimir / Guardar PDF» de la ficha white-label VIP (Brief v1.0).
 *
 * La opción (b) del brief evita añadir dependencias de PDF: la propia ficha es
 * una hoja A4 vertical con `@media print`, y el navegador se encarga de
 * imprimirla o de «Guardar como PDF» desde el diálogo de impresión.
 */
export default function BotonImprimirFicha() {
  return (
    <button
      type="button"
      data-seccion-tour="ficha-vip-imprimir"
      onClick={() => window.print()}
      className="btn-lux"
    >
      <Printer size={18} /> Imprimir / Guardar PDF
    </button>
  );
}
