import { obtenerContextoConGuard } from '@/app/actions/sesion';
import DashboardShell from './components/DashboardShell';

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

  return <DashboardShell contexto={contexto}>{children}</DashboardShell>;
}
