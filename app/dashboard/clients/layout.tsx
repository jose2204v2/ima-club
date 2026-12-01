import { verificarAccesoRuta } from '@/app/actions/sesion';

/** Guard de servidor (v3 §3.2–§3.3): el directorio de clientes es de la agencia. */
export default async function ClientsLayout({ children }: { children: React.ReactNode }) {
  await verificarAccesoRuta('/dashboard/clients');
  return <>{children}</>;
}
