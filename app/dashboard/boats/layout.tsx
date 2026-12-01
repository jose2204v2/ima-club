import { verificarAccesoRuta } from '@/app/actions/sesion';

/** Guard de servidor (v3 §3.2–§3.3): la flota es solo de armadores. */
export default async function BoatsLayout({ children }: { children: React.ReactNode }) {
  await verificarAccesoRuta('/dashboard/boats');
  return <>{children}</>;
}
