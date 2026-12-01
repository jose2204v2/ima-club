import { verificarAccesoRuta } from '@/app/actions/sesion';

/** Guard de servidor (v3 §3.2–§3.3): los acuerdos los define el armador. */
export default async function AcuerdosLayout({ children }: { children: React.ReactNode }) {
  await verificarAccesoRuta('/dashboard/acuerdos');
  return <>{children}</>;
}
