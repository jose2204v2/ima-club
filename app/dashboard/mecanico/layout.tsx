import { verificarAccesoRuta } from '@/app/actions/sesion';

/**
 * Guard de servidor (Brief v1.0 §D): la vista mecánico solo la abren el
 * mecánico (puesto o rol), la empresa armadora con permiso y el admin de
 * plataforma; cualquier otro puesto vuelve a su vista por URL directa.
 */
export default async function MecanicoLayout({ children }: { children: React.ReactNode }) {
  await verificarAccesoRuta('/dashboard/mecanico');
  return <>{children}</>;
}
