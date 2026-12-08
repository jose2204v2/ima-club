import { PageTransition } from "./components/MotionPrimitives";

/**
 * Plantilla del dashboard (Fase 6).
 *
 * En Next.js, `template.tsx` se remonta en **cada navegación** dentro del
 * segmento, así que envolver `{children}` en `PageTransition` da una transición
 * cinematográfica a todas las secciones sin tocar una sola página: el `layout`
 * (y su sidebar) permanece estable y solo entra el contenido.
 */
export default function DashboardTemplate({ children }: { children: React.ReactNode }) {
  return (
    <PageTransition className="h-full">
      {children}
    </PageTransition>
  );
}
