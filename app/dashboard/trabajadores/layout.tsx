import { verificarAccesoRuta } from '@/app/actions/sesion';

/** Guard de servidor (v3 §3.2–§3.3): los trabajadores los gestiona el armador. */
export default async function TrabajadoresLayout({ children }: { children: React.ReactNode }) {
  await verificarAccesoRuta('/dashboard/trabajadores');
  return <>{children}</>;
}
