import { obtenerContextoConGuard } from '@/app/actions/sesion';
import DashboardShell from './components/DashboardShell';
import { createClient } from '@/utils/server';
import { resolverTemaDashboard, variablesCssTemaDashboard } from '@/utils/tema-dashboard';

/**
 * Layout del dashboard: resuelve el contexto multiempresa en el servidor
 * (membresías, empresa activa por cookie), aplica la **protección de rutas por
 * rol** (v3 §3.2–§3.3) y lo pasa al shell cliente, que adapta el menú a
 * `tipos[]` + `puesto`/`permisos`.
 *
 * El guard usa `x-pathname` (inyectada por `proxy.ts`) porque un layout no
 * recibe la ruta actual. Cubre el acceso directo por URL a cualquier pantalla
 * del dashboard; los `layout.tsx` de los segmentos sensibles lo refuerzan.
 */
export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const contexto = await obtenerContextoConGuard();

  // Fase 10: tema visual por empresa (variables CSS del shell). Se lee el
  // jsonb de la empresa activa; cualquier fallo degrada al tema por defecto.
  let variablesTema: Record<string, string> | undefined;
  const empresaId = contexto.empresaActiva?.empresaId ?? contexto.empresaActivaId;
  if (empresaId) {
    try {
      const supabase = await createClient();
      const { data } = await supabase
        .from('empresas')
        .select('captacion_visual')
        .eq('id', empresaId)
        .maybeSingle();
      if (data) {
        variablesTema = variablesCssTemaDashboard(
          resolverTemaDashboard(data.captacion_visual ?? {})
        );
      }
    } catch {
      variablesTema = undefined;
    }
  }

  return (
    <DashboardShell contexto={contexto} variablesTema={variablesTema}>
      {children}
    </DashboardShell>
  );
}
