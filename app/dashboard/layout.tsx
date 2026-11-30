import { redirect } from 'next/navigation';
import { obtenerContextoSesion } from '@/app/actions/sesion';
import DashboardShell from './components/DashboardShell';

/**
 * Layout del dashboard: resuelve el contexto multiempresa en el servidor
 * (membresías, empresa activa por cookie) y lo pasa al shell cliente, que
 * adapta el menú a `tipos[]` + `puesto`/`permisos` (v3 §3.1–§3.3).
 */
export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const contexto = await obtenerContextoSesion();

  if (!contexto) redirect('/login');

  return <DashboardShell contexto={contexto}>{children}</DashboardShell>;
}
