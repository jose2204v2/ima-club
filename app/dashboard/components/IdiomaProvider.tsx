"use client";

import { createContext, useCallback, useContext, useMemo, useState } from "react";
import type { Idioma } from "@/utils/i18n";
import { tTexto, traducir, type ClaveTraduccion } from "@/utils/i18n";
import { guardarIdiomaUsuario } from "@/app/actions/empresa";

/**
 * Idioma persistente del dashboard (Fase 12).
 * Se inicializa desde `ContextoSesion.idioma` (BD `usuarios.idioma`) y, al
 * cambiar, guarda en servidor vía `guardarIdiomaUsuario` para persistir entre
 * dispositivos/sesiones.
 */
type ContextoIdioma = {
  idioma: Idioma;
  t: (clave: ClaveTraduccion) => string;
  tTexto: (textoEs: string) => string;
  cambiarIdioma: (nuevo: Idioma) => Promise<boolean>;
  guardandoIdioma: boolean;
};

const IdiomaContexto = createContext<ContextoIdioma | null>(null);

export function IdiomaProvider({
  inicial,
  children,
}: {
  inicial: Idioma;
  children: React.ReactNode;
}) {
  const [idioma, setIdioma] = useState<Idioma>(inicial);
  const [guardandoIdioma, setGuardandoIdioma] = useState(false);

  const cambiarIdioma = useCallback(
    async (nuevo: Idioma) => {
      if (nuevo === idioma) return true;
      setGuardandoIdioma(true);
      const resultado = await guardarIdiomaUsuario(nuevo);
      setGuardandoIdioma(false);
      if (!resultado.ok) return false;
      setIdioma(nuevo);
      return true;
    },
    [idioma],
  );

  const valor = useMemo<ContextoIdioma>(
    () => ({
      idioma,
      t: (clave) => traducir(idioma, clave),
      tTexto: (textoEs) => tTexto(idioma, textoEs),
      cambiarIdioma,
      guardandoIdioma,
    }),
    [idioma, cambiarIdioma, guardandoIdioma],
  );

  return <IdiomaContexto.Provider value={valor}>{children}</IdiomaContexto.Provider>;
}

export function useIdioma(): ContextoIdioma {
  const ctx = useContext(IdiomaContexto);
  if (!ctx) {
    return {
      idioma: "es",
      t: (clave) => traducir("es", clave),
      tTexto: (textoEs) => textoEs,
      cambiarIdioma: async () => false,
      guardandoIdioma: false,
    };
  }
  return ctx;
}
