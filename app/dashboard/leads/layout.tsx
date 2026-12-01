import { verificarAccesoRuta } from '@/app/actions/sesion';

/** Guard de servidor (v3 §3.2–§3.3): el CRM de leads es de la agencia. */
export default async function LeadsLayout({ children }: { children: React.ReactNode }) {
  await verificarAccesoRuta('/dashboard/leads');
  return <>{children}</>;
}
