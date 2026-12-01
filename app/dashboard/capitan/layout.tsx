import { verificarAccesoRuta } from '@/app/actions/sesion';

/**
 * Guard de servidor (v3 §3.2–§3.3): la vista capitán solo la abren la
 * tripulación y las empresas armadoras; una agencia sin flota propia queda
 * fuera aunque escriba la URL a mano.
 */
export default async function CapitanLayout({ children }: { children: React.ReactNode }) {
  await verificarAccesoRuta('/dashboard/capitan');
  return <>{children}</>;
}
