import { verificarAccesoRuta } from '@/app/actions/sesion';

/** Guard de servidor (v3 §3.2–§3.3): tarifas y temporadas son del armador. */
export default async function RatesLayout({ children }: { children: React.ReactNode }) {
  await verificarAccesoRuta('/dashboard/rates');
  return <>{children}</>;
}
