import { verificarAccesoRuta } from '@/app/actions/sesion';

/** Guard de servidor (v3 §3.2–§3.3): los productos propios son de la agencia. */
export default async function ProductosLayout({ children }: { children: React.ReactNode }) {
  await verificarAccesoRuta('/dashboard/productos');
  return <>{children}</>;
}
